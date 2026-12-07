import express from "express";
import database from "../database.js";
import { droitSurAgenda, peutEcrire, agendasAccessibles } from "../acces.js";
import { notifierMembresAgenda } from "./sse.js";

const router = express.Router();

function toJson(row) {
    return {
        idActivite: row.id_activite,
        idAgenda: row.id_agenda,
        titre: row.titre,
        debut: row.debut,
        fin: row.fin,
        lieu: row.lieu,
        description: row.description,
        frequence: row.frequence,
        finRecurrence: row.fin_recurrence,
        journeeEntiere: row.journee_entiere === 1
    };
}

const FREQUENCES = [ "quotidien", "hebdomadaire", "mensuel" ];

function checkFrequences(frequence, finRecurrence, debutUtc){
    // Pas de répétition -> activité normale
    if (frequence === undefined || frequence === null || frequence === "") {
        return { frequence: null, finRecurrence: null };
    }
    if (!FREQUENCES.includes(frequence)) {
        return { erreur: "Répétition invalide" };
    }
    // Pas de date de fin
    if (finRecurrence === undefined || finRecurrence === null || finRecurrence === "") {
        return { frequence: frequence, finRecurrence: null };
    }
    if (typeof finRecurrence !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(finRecurrence) || toUtc(finRecurrence) === null) {
        return { erreur: "Date de fin de répétition invalide" };
    }
    if (finRecurrence < debutUtc.slice(0, 10)) {
        return { erreur: "La répétition doit finir après le début" };
    }
    return { frequence: frequence, finRecurrence: finRecurrence };
}


// Convertit une date reçue en texte ISO UTC ("...Z"), ou null si elle est invalide
function toUtc(value) {
    const date = new Date(value);
    return isNaN(date.getTime()) ? null : date.toISOString();
}

// Convertit la borne de fin en ISO UTC.
// Convention : si une date seule ("YYYY-MM-DD") est envoyée, le serveur inclut toute
// la journée en prenant le lendemain à 00:00:00.000Z (borne supérieure exclusive : debut < end).
function toEndUtc(value) {
    if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
        const date = new Date(value + "T00:00:00.000Z");
        if (isNaN(date.getTime())) return null;
        date.setUTCDate(date.getUTCDate() + 1);
        return date.toISOString();
    }
    return toUtc(value);
}

// Garde une date sans heure (YYYY-MM-DD) si elle existe vraiment, sinon null
function toJour(value) {
    if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
        return null;
    }
    const utc = toUtc(value);
    return utc !== null && utc.slice(0, 10) === value ? value : null;
}

// Début et fin à enregistrer : des dates sans heure pour une journée entière
// (fin exclue : une activité le 15 va du 15 au 16), sinon des dates UTC
function lireDates(debut, fin, journeeEntiere) {
    if (journeeEntiere) {
        return { debut: toJour(debut), fin: toJour(fin) };
    }
    return { debut: toUtc(debut), fin: toUtc(fin) };
}

// Vérifie les champs d'une activité : renvoie le message d'erreur, ou null si tout est bon
function checkActivite(titre, debutUtc, finUtc) {
    if (typeof titre !== "string" || titre.trim() === "" || debutUtc === null || finUtc === null) {
        return "Champs manquants";
    }
    if (finUtc <= debutUtc) {
        return "La fin doit être après le début";
    }
    return null;
}

// Agenda d'une activité, ou undefined si l'activité n'existe pas
function getAgendaDeActivite(idActivite) {
    return database.prepare(
        "SELECT id_agenda FROM activite WHERE id_activite = ?"
    ).get(idActivite);
}

// Activité sur laquelle l'utilisateur peut écrire. Renvoie { activite } ou { statut, erreur }
function activiteModifiable(idUtilisateur, idActivite) {
    const activite = database.prepare("SELECT * FROM activite WHERE id_activite = ?").get(idActivite);
    if (activite === undefined) {
        return { statut: 404, erreur: "Activité introuvable" };
    }
    const droit = droitSurAgenda(idUtilisateur, activite.id_agenda);
    if (droit === null) {
        return { statut: 404, erreur: "Activité introuvable" };
    }
    if (!peutEcrire(droit)) {
        return { statut: 403, erreur: "Droit insuffisant" };
    }
    return { activite: activite };
}

// Ajoute une exception (date de l'occurrence à ne plus afficher) ; rien si elle existe déjà
function ajouterException(idActivite, date) {
    database.prepare(
        "INSERT OR IGNORE INTO exception_activite (id_activite, date_occurrence) VALUES (?, ?)"
    ).run(idActivite, date);
}

// Vérifie qu'une activité récurrente a au moins une occurrence qui chevauche [startIso, endIso[
function touchePeriode(row, startIso, endIso) {
    if (!row.frequence || (startIso === null && endIso === null)) {
        return true;
    }

    const debutInit = new Date(row.debut);
    const duree = new Date(row.fin).getTime() - debutInit.getTime();
    const startMs = startIso !== null ? new Date(startIso).getTime() : -Infinity;
    const endMs = endIso !== null ? new Date(endIso).getTime() : Infinity;
    const limiteMs = row.fin_recurrence
        ? new Date(row.fin_recurrence + "T23:59:59.999Z").getTime()
        : Infinity;

    const jourInitial = debutInit.getUTCDate();
    let occDebut = new Date(debutInit.getTime());
    let indexMois = 0;

    // Avance rapide près de startMs pour éviter de parcourir des années d'historique
    const cibleMs = startMs - duree;
    if (cibleMs > debutInit.getTime()) {
        if (row.frequence === "quotidien") {
            const jours = Math.floor((cibleMs - debutInit.getTime()) / (1000*60*60*24)); // ms dans 1 journée
            if (jours > 1) occDebut.setUTCDate(occDebut.getUTCDate() + jours - 1);
        } else if (row.frequence === "hebdomadaire") {
            const semaines = Math.floor((cibleMs - debutInit.getTime()) / (7 * 1000*60*60*24)); // ms dans une semaine
            if (semaines > 1) occDebut.setUTCDate(occDebut.getUTCDate() + (semaines - 1) * 7);
        } else if (row.frequence === "mensuel") {
            const cibleDate = new Date(cibleMs);
            const ecart = (cibleDate.getUTCFullYear() - debutInit.getUTCFullYear()) * 12
                + (cibleDate.getUTCMonth() - debutInit.getUTCMonth());
            indexMois = Math.max(0, ecart - 1);
        }
    }

    while (true) {
        if (row.frequence === "mensuel") {
            occDebut = new Date(Date.UTC(
                debutInit.getUTCFullYear(),
                debutInit.getUTCMonth() + indexMois,
                jourInitial,
                debutInit.getUTCHours(),
                debutInit.getUTCMinutes(),
                debutInit.getUTCSeconds(),
                debutInit.getUTCMilliseconds()
            ));
            indexMois += 1;
            if (occDebut.getUTCDate() !== jourInitial) continue;
        }

        const occDebutMs = occDebut.getTime();
        if (occDebutMs >= endMs || occDebutMs > limiteMs) {
            return false;
        }
        if (occDebutMs + duree > startMs) {
            return true;
        }

        if (row.frequence === "quotidien") {
            occDebut.setUTCDate(occDebut.getUTCDate() + 1);
        } else if (row.frequence === "hebdomadaire") {
            occDebut.setUTCDate(occDebut.getUTCDate() + 7);
        }
    }
}

/**
 * Recherche dans les activités accessibles (ses agendas + agendas partagés)
 * GET /activites/recherche?q=...&start=...&end=...&idAgenda=...
 * Tous les paramètres sont facultatifs. idAgenda peut être répété pour chercher
 * dans plusieurs agendas à la fois (?idAgenda=1&idAgenda=3).
 */
router.get("/activites/recherche", function (request, response) {
    // On ne cherche que dans les agendas auxquels l'utilisateur a accès
    const accessibles = agendasAccessibles(response.locals.user.id).map(function (a) {
        return a.id_agenda;
    });
    if (accessibles.length === 0) {
        return response.json([]);
    }

    // Filtre agenda : un ou plusieurs ?idAgenda=1&idAgenda=3 (Express donne une string ou un tableau).
    // Chaque agenda demandé doit faire partie des agendas accessibles.
    let ids = accessibles;
    if (request.query.idAgenda !== undefined) {
        const demandes = [].concat(request.query.idAgenda).map(Number);
        if (demandes.some(function (id) { return !accessibles.includes(id); })) {
            return response.status(404).json({ erreur: "Agenda introuvable" });
        }
        ids = demandes;
    }

    const conditions = ["id_agenda IN (" + ids.map(function () { return "?"; }).join(", ") + ")"];
    const params = ids.slice();

    // Mots-clés : titre, lieu ou description
    const q = request.query.q;
    if (typeof q === "string" && q.trim() !== "") {
        const motif = "%" + q.trim() + "%";
        conditions.push("(titre LIKE ? OR lieu LIKE ? OR description LIKE ?)");
        params.push(motif, motif, motif);
    }

    // Période : on ne garde que les activités qui chevauchent [start, end[
    const start = toUtc(request.query.start);
    const end = toEndUtc(request.query.end);
    if ((request.query.start !== undefined && start === null) ||
        (request.query.end !== undefined && end === null)) {
        return response.status(400).json({ erreur: "Période invalide" });
    }
    if (start !== null) {
        conditions.push(
            "(fin > ? OR (frequence IS NOT NULL AND (fin_recurrence IS NULL OR fin_recurrence >= date(?, '-1 day'))))"
        );
        params.push(start, start);
    }
    if (end !== null) {
        conditions.push("debut < ?");
        params.push(end);
    }

    const rows = database.prepare(
        "SELECT * FROM activite WHERE " + conditions.join(" AND ") + " ORDER BY debut"
    ).all(...params);

    const filtrees = rows.filter(function (row) {
        return touchePeriode(row, start, end);
    });
    response.json(filtrees.map(toJson));
});

/**
 * Recupère les activitées de l'agenda
 * GET
 */
router.get("/agendas/:idAgenda/activites", function (request, response) {
    const start = toUtc(request.query.start);
    const end = toUtc(request.query.end);
    if (start === null || end === null) {
        return response.status(400).json({ erreur: "Période invalide" });
    }
    // Lire les activités : il faut au moins un droit de lecture sur l'agenda
    if (droitSurAgenda(response.locals.user.id, request.params.idAgenda) === null) {
        return response.status(404).json({ erreur: "Agenda introuvable" });
    }
    // Activités qui chevauchent la période + séries qui peuvent la toucher
    const rows = database.prepare(
        "SELECT * FROM activite WHERE id_agenda = ? AND debut < ? AND (fin > ? OR " +
        "(frequence IS NOT NULL AND (fin_recurrence IS NULL OR fin_recurrence >= date(?, '-1 day'))))"
    ).all(request.params.idAgenda, end, start, start);
    const lireExceptions = database.prepare(
        "SELECT date_occurrence FROM exception_activite WHERE id_activite = ? ORDER BY date_occurrence"
    );
    response.json(rows.map(function (row) {
        const activite = toJson(row);
        // Dates des occurrences à ne pas afficher (supprimées ou détachées)
        activite.exceptions = lireExceptions.all(row.id_activite).map(function (e) {
            return e.date_occurrence;
        });
        return activite;
    }));
});

/**
 * Création d'une activité ratachée à un agenda
 * POST
 */
router.post("/agendas/:idAgenda/activites", function (request, response) {
    const { titre, debut, fin, lieu, description, frequence, finRecurrence, journeeEntiere } = request.body ?? {};
    const dates = lireDates(debut, fin, journeeEntiere === true);
    const debutUtc = dates.debut;
    const finUtc = dates.fin;

    // Test val null et cohérence des dates
    const erreur = checkActivite(titre, debutUtc, finUtc);
    if (erreur !== null) {
        return response.status(400).json({ erreur: erreur });
    }
    const recurrence = checkFrequences(frequence, finRecurrence, debutUtc);
    if (recurrence.erreur !== undefined) {
        return response.status(400).json({ erreur: recurrence.erreur });
    }

    // Créer une activité : il faut voir l'agenda (sinon 404), et pouvoir y écrire (sinon 403)
    const droit = droitSurAgenda(response.locals.user.id, request.params.idAgenda);
    if (droit === null) {
        return response.status(404).json({ erreur: "Agenda introuvable" });
    }
    if (!peutEcrire(droit)) {
        return response.status(403).json({ erreur: "Droit insuffisant" });
    }

    // Insertation dans bd
    const result = database.prepare(
        "INSERT INTO activite (titre, debut, fin, lieu, description, frequence, fin_recurrence, journee_entiere, id_agenda) " +
        "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)"
        ).run(titre.trim(), debutUtc, finUtc, lieu ?? null, description ?? null,
        recurrence.frequence, recurrence.finRecurrence, journeeEntiere === true ? 1 : 0, request.params.idAgenda);
    
    //Récupération de l'élément crée pour le renvoyer 
    const row = database.prepare("SELECT * FROM activite WHERE id_activite = ?").get(result.lastInsertRowid);
    const nameAgenda = database.prepare("SELECT nom FROM agenda WHERE id_agenda = ?").get(request.params.idAgenda);
    notifierMembresAgenda(Number(request.params.idAgenda), {type: "addActivity", nameAgenda: nameAgenda?.nom, titre: row.titre, idAgenda: Number(request.params.idAgenda)}, response.locals.user.id);
    response.status(201).json(toJson(row));
});

/**
 * Modifie une activité (titre, horaires, lieu, description), sans changer d'agenda
 * PUT
 */
router.put("/activites/:idActivite", function (request, response) {
    const { titre, debut, fin, lieu, description, frequence, finRecurrence, journeeEntiere } = request.body ?? {};
    const dates = lireDates(debut, fin, journeeEntiere === true);
    const debutUtc = dates.debut;
    const finUtc = dates.fin;

    const erreur = checkActivite(titre, debutUtc, finUtc);
    if (erreur !== null) {
        return response.status(400).json({ erreur: erreur });
    }
    const recurrence = checkFrequences(frequence, finRecurrence, debutUtc);
    if (recurrence.erreur !== undefined) {
        return response.status(400).json({ erreur: recurrence.erreur });
    }

    // On modifie seulement si l'activité existe et qu'on peut écrire sur son agenda
    const activite = getAgendaDeActivite(request.params.idActivite);
    if (activite === undefined) {
        return response.status(404).json({ erreur: "Activité introuvable" });
    }
    const droit = droitSurAgenda(response.locals.user.id, activite.id_agenda);
    if (droit === null) {
        return response.status(404).json({ erreur: "Activité introuvable" });
    }
    if (!peutEcrire(droit)) {
        return response.status(403).json({ erreur: "Droit insuffisant" });
    }
    database.prepare(
        "UPDATE activite SET titre = ?, debut = ?, fin = ?, lieu = ?, description = ?, frequence = ?, fin_recurrence = ?, " +
        "journee_entiere = ? WHERE id_activite = ?"
    ).run(titre.trim(), debutUtc, finUtc, lieu ?? null, description ?? null,
        recurrence.frequence, recurrence.finRecurrence, journeeEntiere === true ? 1 : 0,
        request.params.idActivite);

    const row = database.prepare("SELECT * FROM activite WHERE id_activite = ?").get(request.params.idActivite);
    const nameAgenda = database.prepare("SELECT nom FROM agenda WHERE id_agenda = ?").get(activite.id_agenda);
    notifierMembresAgenda(Number(activite.id_agenda), {type: "modifyActivity", nameAgenda: nameAgenda?.nom, titre: row.titre, idAgenda: Number(activite.id_agenda)}, response.locals.user.id);
    response.json(toJson(row));
});

/**
 * Delete une activité de la DB en fonction de id_activite
 */
router.delete("/activites/:idActivite", function (request, response) {
    // On supprime seulement si l'activité existe et qu'on peut écrire sur son agenda
    const activite = getAgendaDeActivite(request.params.idActivite);
    if (activite === undefined) {
        return response.status(404).json({ erreur: "Activité introuvable" });
    }
    const droit = droitSurAgenda(response.locals.user.id, activite.id_agenda);
    if (droit === null) {
        return response.status(404).json({ erreur: "Activité introuvable" });
    }
    if (!peutEcrire(droit)) {
        return response.status(403).json({ erreur: "Droit insuffisant" });
    }
    const titleActivite = database.prepare("SELECT titre FROM activite WHERE id_activite = ?").get(request.params.idActivite);
    database.prepare("DELETE FROM activite WHERE id_activite = ?").run(request.params.idActivite);
    const nameAgenda = database.prepare("SELECT nom FROM agenda WHERE id_agenda = ?").get(activite.id_agenda);
    notifierMembresAgenda(Number(activite.id_agenda), {type: "removeActivity", nameAgenda: nameAgenda?.nom, titre: titleActivite?.titre, idAgenda: Number(activite.id_agenda)}, response.locals.user.id);
    response.status(204).end(); // Succes
});

/**
 * Modifie une seule occurrence d'une série : l'occurrence est retirée de la série
 * (exception) et remplacée par une activité simple avec les nouvelles valeurs.
 * POST /activites/:idActivite/occurrences   body { date, titre, debut, fin, lieu, description, journeeEntiere }
 */
router.post("/activites/:idActivite/occurrences", function (request, response) {
    const { date, titre, debut, fin, lieu, description, journeeEntiere } = request.body ?? {};
    const dates = lireDates(debut, fin, journeeEntiere === true);
    const activite = getAgendaDeActivite(request.params.idActivite);

    const erreur = checkActivite(titre, dates.debut, dates.fin);
    if (erreur !== null) {
        return response.status(400).json({ erreur: erreur });
    }
    if (toJour(date) === null) {
        return response.status(400).json({ erreur: "Date de l'occurrence invalide" });
    }

    const resultat = activiteModifiable(response.locals.user.id, request.params.idActivite);
    if (resultat.erreur !== undefined) {
        return response.status(resultat.statut).json({ erreur: resultat.erreur });
    }
    if (resultat.activite.frequence === null) {
        return response.status(400).json({ erreur: "L'activité n'est pas récurrente" });
    }

    // Les deux écritures vont ensemble : soit tout passe, soit rien ne change
    const detacher = database.transaction(function () {
        ajouterException(resultat.activite.id_activite, date);
        return database.prepare(
            "INSERT INTO activite (titre, debut, fin, lieu, description, journee_entiere, id_agenda) " +
            "VALUES (?, ?, ?, ?, ?, ?, ?)"
        ).run(titre.trim(), dates.debut, dates.fin, lieu ?? null, description ?? null,
            journeeEntiere === true ? 1 : 0, resultat.activite.id_agenda).lastInsertRowid;
    });
    const idNouvelle = detacher();

    const row = database.prepare("SELECT * FROM activite WHERE id_activite = ?").get(idNouvelle);
    const nameAgenda = database.prepare("SELECT nom FROM agenda WHERE id_agenda = ?").get(resultat.activite.id_agenda);
    notifierMembresAgenda(Number(resultat.activite.id_agenda), {type: "modifyActivity", nameAgenda: nameAgenda?.nom, titre: row.titre, idAgenda: Number(activite.id_agenda)}, response.locals.user.id);
    response.status(201).json(toJson(row));
});

/**
 * Supprime une seule occurrence d'une série (les autres restent)
 * DELETE /activites/:idActivite/occurrences/:date   (date au format YYYY-MM-DD)
 */
router.delete("/activites/:idActivite/occurrences/:date", function (request, response) {
    if (toJour(request.params.date) === null) {
        return response.status(400).json({ erreur: "Date de l'occurrence invalide" });
    }
    const resultat = activiteModifiable(response.locals.user.id, request.params.idActivite);
    if (resultat.erreur !== undefined) {
        return response.status(resultat.statut).json({ erreur: resultat.erreur });
    }
    if (resultat.activite.frequence === null) {
        return response.status(400).json({ erreur: "L'activité n'est pas récurrente" });
    }
    ajouterException(resultat.activite.id_activite, request.params.date);
    const nameAgenda = database.prepare("SELECT nom FROM agenda WHERE id_agenda = ?").get(resultat.activite.id_agenda);
    notifierMembresAgenda(Number(resultat.activite.id_agenda), {type: "removeActivity", nameAgenda: nameAgenda?.nom, titre: resultat.activite.titre, idAgenda: Number(resultat.activite.id_agenda)}, response.locals.user.id);
    response.status(204).end();
});

export default router;
