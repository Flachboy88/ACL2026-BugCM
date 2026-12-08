import express from "express";
import database from "../database.js";
import { agendasAccessibles } from "../acces.js";

const router = express.Router();

function getIdUtilisateur(response) {
    return response.locals.user.id;
}

// On crée un nom de fichier safe depuis le nom de l'agenda
function nettoyerNomFichier(nom, idAgenda) {
    const propre = String(nom ?? "")
        .toLowerCase()
        .replace(/[^a-z0-9-_]+/gi, "_")
        .replace(/^_|_$/g, "");
    return propre || `agenda-${idAgenda}`;
}

router.get("/agendas/:id/export", function (request, response) {
    const idUtilisateur = getIdUtilisateur(response);
    const idAgenda = Number(request.params.id);

    if (!Number.isInteger(idAgenda) || idAgenda <= 0) {
        return response.status(400).json({ erreur: "Identifiant d'agenda invalide" });
    }

    const agenda = agendasAccessibles(idUtilisateur).find(function (row) {
        return row.id_agenda === idAgenda;
    });

    if (agenda === undefined) {
        return response.status(404).json({ erreur: "Agenda introuvable" });
    }

    const activites = database
        .prepare("SELECT * FROM activite WHERE id_agenda = ?")
        .all(idAgenda);

    const lireExceptions = database.prepare(
        "SELECT date_occurrence FROM exception_activite WHERE id_activite = ? ORDER BY date_occurrence"
    );

    const activitesExportees = activites.map(function (activite) {
        const exceptions = lireExceptions
            .all(activite.id_activite)
            .map(function (row) {
                return row.date_occurrence;
            });

        return {
            titre: activite.titre,
            debut: activite.debut,
            fin: activite.fin,
            lieu: activite.lieu,
            description: activite.description,
            frequence: activite.frequence,
            finRecurrence: activite.fin_recurrence,
            journee_entiere: activite.journee_entiere,
            exceptions
        };
    });

    const payload = {
        version: 1,
        exportedAt: new Date().toISOString(),
        agenda: {
            nom: agenda.nom,
            couleur: agenda.couleur,
            description: agenda.description
        },
        activites: activitesExportees
    };

    const nomFichier = nettoyerNomFichier(agenda.nom, idAgenda);

    response.status(200);
    response.setHeader("Content-Type", "application/json; charset=utf-8");
    response.setHeader("Content-Disposition", `attachment; filename="${nomFichier}.calendar"`);
    response.send(JSON.stringify(payload, null, 2));
});

export default router;