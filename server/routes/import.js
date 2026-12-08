import express from "express";
import database from "../database.js";

const router = express.Router();

const COULEUR_VALIDE = /^#[0-9a-fA-F]{6}$/;
const COULEUR_PAR_DEFAUT = "#3788d8";

function getIdUtilisateur(response) {
    return response.locals.user.id;
}

function toUtc(value) {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function toJour(value) {
    if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
        return null;
    }
    const utc = toUtc(value);
    return utc !== null && utc.slice(0, 10) === value ? value : null;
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
            if (!estJourneeEntiereValide(act.journee_entiere)) {
                throw new Error(`Valeur "journee_entiere" invalide pour l'activité "${act.titre.trim()}"`);
            }

            const estJourneeEntiere = normaliserJourneeEntiere(act.journee_entiere) === 1;
            const debutFormate = estJourneeEntiere ? toJour(act.debut) : toUtc(act.debut);
            const finFormatee = estJourneeEntiere ? toJour(act.fin) : toUtc(act.fin);

            if (debutFormate === null || finFormatee === null) {
                throw new Error(`Dates invalides pour l'activité "${act.titre.trim()}"`);
            }
            if (finFormatee <= debutFormate) {
                throw new Error(`La date de fin est antérieure ou égale au début pour "${act.titre.trim()}"`);
            }

            const frequenceValide = act.frequence === undefined || act.frequence === null || ["quotidien", "hebdomadaire", "mensuel"].includes(act.frequence);
            if (!frequenceValide) {
                throw new Error(`Fréquence invalide pour l'activité "${act.titre.trim()}"`);
            }

            const finRecurrenceAbsente = act.finRecurrence === undefined || act.finRecurrence === null || act.finRecurrence === "";
            if (!finRecurrenceAbsente && toJour(act.finRecurrence) === null) {
                throw new Error(`Date de fin de récurrence invalide pour l'activité "${act.titre.trim()}"`);
            }

            if (act.exceptions !== undefined) {
                if (!Array.isArray(act.exceptions)) {
                    throw new Error(`La liste des exceptions doit être un tableau pour "${act.titre.trim()}"`);
                }
                for (const dateException of act.exceptions) {
                    if (toJour(dateException) === null) {
                        throw new Error(`Date d'exception invalide ("${dateException}") pour "${act.titre.trim()}"`);
                    }
                }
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
        const insertException = database.prepare(
            "INSERT OR IGNORE INTO exception_activite (id_activite, date_occurrence) VALUES (?, ?)"
        );

        for (const act of listeActivites) {
            const journeeEntiere = normaliserJourneeEntiere(act.journee_entiere);
            const debut = journeeEntiere === 1 ? toJour(act.debut) : toUtc(act.debut);
            const fin = journeeEntiere === 1 ? toJour(act.fin) : toUtc(act.fin);
            const finRecurrence = (act.finRecurrence === undefined || act.finRecurrence === null || act.finRecurrence === "")
                ? null
                : toJour(act.finRecurrence);

            const resActivite = insertActivite.run(
                nouvelAgendaId,
                act.titre.trim(),
                debut,
                fin,
                act.lieu ?? null,
                act.description ?? null,
                act.frequence ?? null,
                finRecurrence,
                journeeEntiere
            );

            if (Array.isArray(act.exceptions)) {
                for (const dateException of act.exceptions) {
                    const dateValide = toJour(dateException);
                    if (dateValide !== null) {
                        insertException.run(resActivite.lastInsertRowid, dateValide);
                    }
                }
            }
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