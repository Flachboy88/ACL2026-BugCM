import express from "express";
import database from "../database.js";

const router = express.Router();

const COULEUR_VALIDE = /^#[0-9a-fA-F]{6}$/;
const COULEUR_PAR_DEFAUT = "#3788d8";

function getIdUtilisateur(response) {
    return response.locals.user.id;
}

function estDateValide(valeur) {
    if (typeof valeur !== "string" || valeur.trim() === "") {
        return false;
    }
    return !Number.isNaN(Date.parse(valeur));
}

function estJourneeEntiereValide(valeur) {
    return (
        valeur === undefined ||
        valeur === null ||
        valeur === 0 ||
        valeur === 1 ||
        typeof valeur === "boolean"
    );
}

function normaliserJourneeEntiere(valeur) {
    if (valeur === true || valeur === 1) {
        return 1;
    }
    return 0;
}

function validerPayload(body) {
    if (!body || typeof body !== "object") {
        throw new Error("Format de fichier .calendar invalide");
    }

    const { agenda, activites } = body;

    if (!agenda || typeof agenda !== "object" || typeof agenda.nom !== "string" || agenda.nom.trim() === "") {
        throw new Error("Nom d'agenda manquant ou invalide");
    }

    if (agenda.description !== undefined && agenda.description !== null && typeof agenda.description !== "string") {
        throw new Error("Description d'agenda invalide");
    }

    if (activites !== undefined && !Array.isArray(activites)) {
        throw new Error("La liste des activités doit être un tableau");
    }

    if (Array.isArray(activites)) {
        for (const act of activites) {
            if (!act || typeof act !== "object") {
                throw new Error("Une activité est corrompue");
            }
            if (typeof act.titre !== "string" || act.titre.trim() === "") {
                throw new Error("Titre d'activité manquant ou invalide");
            }
            if (!estDateValide(act.debut) || !estDateValide(act.fin)) {
                throw new Error(`Dates invalides pour l'activité "${act.titre.trim()}"`);
            }
            if (new Date(act.fin) < new Date(act.debut)) {
                throw new Error(`La date de fin est antérieure au début pour "${act.titre.trim()}"`);
            }
            const frequenceValide = act.frequence === undefined || act.frequence === null || ["quotidien", "hebdomadaire", "mensuel"].includes(act.frequence);
            if (!frequenceValide) {
                throw new Error(`Fréquence invalide pour l'activité "${act.titre.trim()}"`);
            }
            const finRecurrenceAbsente = act.finRecurrence === undefined || act.finRecurrence === null || estDateValide(act.finRecurrence);
            if (!finRecurrenceAbsente) {
                throw new Error(`Date de fin de récurrence invalide pour l'activité "${act.titre.trim()}"`);
            }
            if (!estJourneeEntiereValide(act.journee_entiere)) {
                throw new Error(`Valeur "journee_entiere" invalide pour l'activité "${act.titre.trim()}"`);
            }
        }
    }
}

router.post("/agendas/import", function (request, response) {
    const idUtilisateur = getIdUtilisateur(response);

    try {
        validerPayload(request.body);
    } catch (err) {
        return response.status(400).json({ erreur: err.message });
    }

    const { agenda, activites = [] } = request.body;
    const nomAgenda = agenda.nom.trim();
    const couleurAgenda = COULEUR_VALIDE.test(agenda.couleur ?? "")
        ? agenda.couleur
        : COULEUR_PAR_DEFAUT;
    const descriptionAgenda = agenda.description ?? null;

    const importerAgenda = database.transaction(function (donneesAgenda, listeActivites) {
        const resAgenda = database.prepare(
            "INSERT INTO agenda (nom, couleur, description, id_utilisateur, par_defaut) VALUES (?, ?, ?, ?, 0)"
        ).run(
            donneesAgenda.nom,
            donneesAgenda.couleur,
            donneesAgenda.description,
            idUtilisateur
        );

        const nouvelAgendaId = resAgenda.lastInsertRowid;

        const insertActivite = database.prepare(
            "INSERT INTO activite (id_agenda, titre, debut, fin, lieu, description, frequence, fin_recurrence, journee_entiere) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)"
        );

        for (const act of listeActivites) {
            insertActivite.run(
                nouvelAgendaId,
                act.titre.trim(),
                act.debut,
                act.fin,
                act.lieu ?? null,
                act.description ?? null,
                act.frequence ?? null,
                act.finRecurrence ?? null,
                normaliserJourneeEntiere(act.journee_entiere)
            );
        }

        return nouvelAgendaId;
    });

    try {
        const nouvelAgendaId = importerAgenda(
            {
                nom: nomAgenda,
                couleur: couleurAgenda,
                description: descriptionAgenda
            },
            activites
        );

        return response.status(201).json({
            idAgenda: nouvelAgendaId,
            nom: nomAgenda,
            nbActivites: activites.length
        });
    } catch (err) {
        return response.status(400).json({
            erreur: err.message || "Import annulé : données corrompues"
        });
    }
});

export default router;