import express from "express";
import database from "../database.js";
import { agendasAccessibles } from "../acces.js";
import { notifierMembresAgenda } from "./sse.js";

const router = express.Router();

// Format #RRGGBB, comme dans conception.md (c'est aussi ce que donne <input type="color">)
const COULEUR_VALIDE = /^#[0-9a-fA-F]{6}$/;

// Agenda créé à l'inscription : il ne peut pas être supprimé (colonne par_defaut)
const NOM_AGENDA_PAR_DEFAUT = "Mon agenda";
const COULEUR_AGENDA_PAR_DEFAUT = "#3788d8";

// Crée « Mon agenda » pour un nouvel utilisateur (appelé à l'inscription, dans auth.js)
export function creerAgendaParDefaut(idUtilisateur) {
    database.prepare(
        "INSERT INTO agenda (nom, couleur, description, id_utilisateur, par_defaut) VALUES (?, ?, NULL, ?, 1)"
    ).run(NOM_AGENDA_PAR_DEFAUT, COULEUR_AGENDA_PAR_DEFAUT, idUtilisateur);
}

// Id de l'utilisateur connecté, lu dans le token par le middleware auth de middlewares/auth.js
function getIdUtilisateur(response) {
    return response.locals.user.id;
}

// Une ligne de la table + le droit de l'utilisateur -> le JSON décrit dans conception.md
function toJson(row, droit) {
    return {
        idAgenda: row.id_agenda,
        nom: row.nom,
        couleur: row.couleur,
        description: row.description,
        droit: droit,
        parDefaut: row.par_defaut === 1
    };
}

// Liste des agendas accessibles à l'utilisateur connecté : les siens et ceux partagés avec lui,
// chacun avec son droit ('proprietaire', 'lecture' ou 'ecriture').
// Pour un agenda partagé avec moi, on ajoute son propriétaire (null pour mes agendas)
router.get("/agendas", function (request, response) {
    const rows = agendasAccessibles(getIdUtilisateur(response));
    const checkPartage = database.prepare("SELECT 1 FROM partage WHERE id_agenda = ? AND etat != 'refuse' LIMIT 1");
    response.json(rows.map(function (row) {
        const agenda = toJson(row, row.droit);
        agenda.proprietaire = row.droit === "proprietaire"
            ? null
            : { idUtilisateur: row.id_utilisateur, nom: row.nom_proprietaire, email: row.email_proprietaire };
        agenda.estPartage = Boolean(checkPartage.get(row.id_agenda));
        return agenda;
    }));
});

// Créer un agenda pour l'utilisateur connecté
router.post("/agendas", function (request, response) {
    const { nom, couleur, description } = request.body ?? {};
    if (typeof nom !== "string" || nom.trim() === "") {
        return response.status(400).json({ erreur: "Le nom est obligatoire" });
    }
    if (typeof couleur !== "string" || !COULEUR_VALIDE.test(couleur)) {
        return response.status(400).json({ erreur: "Couleur invalide (format #RRGGBB)" });
    }
    const result = database.prepare(
        "INSERT INTO agenda (nom, couleur, description, id_utilisateur) VALUES (?, ?, ?, ?)"
    ).run(nom.trim(), couleur, description ?? null, getIdUtilisateur(response));
    const row = database.prepare("SELECT * FROM agenda WHERE id_agenda = ?").get(result.lastInsertRowid);
    // L'utilisateur vient de créer l'agenda : il en est le propriétaire
    response.status(201).json(toJson(row, "proprietaire"));
});

// Modifier un agenda de l'utilisateur connecté (nom, couleur, description)
router.put("/agendas/:idAgenda", function (request, response) {
    const { nom, couleur, description } = request.body ?? {};
    if (typeof nom !== "string" || nom.trim() === "") {
        return response.status(400).json({ erreur: "Le nom est obligatoire" });
    }
    if (typeof couleur !== "string" || !COULEUR_VALIDE.test(couleur)) {
        return response.status(400).json({ erreur: "Couleur invalide (format #RRGGBB)" });
    }
    // On ne modifie que si l'agenda appartient à l'utilisateur connecté
    const result = database.prepare(
        "UPDATE agenda SET nom = ?, couleur = ?, description = ? WHERE id_agenda = ? AND id_utilisateur = ?"
    ).run(nom.trim(), couleur, description ?? null, request.params.idAgenda, getIdUtilisateur(response));
    if (result.changes === 0) {
        return response.status(404).json({ erreur: "Agenda introuvable" });
    }
    const row = database.prepare("SELECT * FROM agenda WHERE id_agenda = ?").get(request.params.idAgenda);
    notifierMembresAgenda(request.params.idAgenda, "modifyAgenda");
    // Seul le propriétaire peut modifier l'agenda (WHERE ... id_utilisateur ci-dessus)
    response.json(toJson(row, "proprietaire"));
});

// Supprimer un agenda de l'utilisateur connecté, avec ses activités et ses partages (ON DELETE CASCADE).
// L'agenda par défaut (« Mon agenda ») ne peut pas être supprimé.
router.delete("/agendas/:idAgenda", function (request, response) {
    // Seul le propriétaire peut supprimer, pour les autres, l'agenda est « introuvable »
    const agenda = database.prepare(
        "SELECT par_defaut FROM agenda WHERE id_agenda = ? AND id_utilisateur = ?"
    ).get(request.params.idAgenda, getIdUtilisateur(response));
    if (agenda === undefined) {
        return response.status(404).json({ erreur: "Agenda introuvable" });
    }
    if (agenda.par_defaut === 1) {
        return response.status(403).json({ erreur: "L'agenda par défaut ne peut pas être supprimé" });
    }
    // Before the DELETE, otherwise the shares are already gone and nobody is notified
    notifierMembresAgenda(request.params.idAgenda, "removeAgenda");
    database.prepare("DELETE FROM agenda WHERE id_agenda = ?").run(request.params.idAgenda);
    response.status(204).end();
});

export default router;