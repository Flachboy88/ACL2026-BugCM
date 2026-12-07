import express from "express";
import database from "../database.js";
import { droitSurAgenda } from "../acces.js";
import { notifierUtilisateur } from "./sse.js";

const router = express.Router();

// Id of the logged in user, read from the token by the auth middleware
function getIdUtilisateur(response) {
    return response.locals.user.id;
}

// A share row (joined with its user) -> the JSON sent to the client (never the password)
function toJson(row) {
    return {
        idAgenda: row.id_agenda,
        idUtilisateur: row.id_utilisateur,
        nom: row.nom,
        email: row.email,
        droit: row.droit,
        etat: row.etat
    };
}

const DROITS = ["lecture", "ecriture"];

// Share an agenda with another user (by email), or update their right if already shared
// Only the owner can do this
router.post("/agendas/:idAgenda/partages", function (request, response) {
    const idAgenda = request.params.idAgenda;
    const { email, droit } = request.body ?? {};

    // Only the owner manages shares: no access at all -> 404 (we do not reveal the agenda)
    // access but not the owner -> 403
    const monDroit = droitSurAgenda(getIdUtilisateur(response), idAgenda);
    if (monDroit === null) {
        return response.status(404).json({ erreur: "Agenda introuvable" });
    }
    if (monDroit !== "proprietaire") {
        return response.status(403).json({ erreur: "Droit insuffisant" });
    }
    if (!DROITS.includes(droit)) {
        return response.status(400).json({ erreur: "Droit invalide (lecture ou ecriture)" });
    }
    if (typeof email !== "string" || email.trim() === "") {
        return response.status(400).json({ erreur: "Email manquant" });
    }

    const destinataire = database.prepare(
        "SELECT id_utilisateur FROM utilisateur WHERE email = ?"
    ).get(email.trim());
    if (destinataire === undefined) {
        return response.status(404).json({ erreur: "Utilisateur introuvable" });
    }
    if (destinataire.id_utilisateur === getIdUtilisateur(response)) {
        return response.status(400).json({ erreur: "On ne peut pas partager un agenda avec soi-même" });
    }

    // Already shared with this user: update the right instead of making a duplicate
    //a refused share is sent again ('en_attente'), otherwise the state does not change
    const dejaPartage = database.prepare(
        "SELECT droit FROM partage WHERE id_agenda = ? AND id_utilisateur = ?"
    ).get(idAgenda, destinataire.id_utilisateur);
    const agenda = database.prepare("SELECT nom FROM agenda WHERE id_agenda = ?").get(idAgenda);
    if (dejaPartage !== undefined) {
        database.prepare(
            "UPDATE partage SET droit = ?, etat = CASE WHEN etat = 'refuse' THEN 'en_attente' ELSE etat END WHERE id_agenda = ? AND id_utilisateur = ?"
        ).run(droit, idAgenda, destinataire.id_utilisateur);
        const typeNotif = dejaPartage.etat === "refuse" ? "shareAgenda" : "updateAgenda";
        notifierUtilisateur(destinataire.id_utilisateur, { type: typeNotif, nomAgenda: agenda.nom, nomProprio: response.locals.user.username, droit: droit, idAgenda: Number(idAgenda), idUtilisateur: destinataire.id_utilisateur });
        return response.status(200).json(lirePartage(idAgenda, destinataire.id_utilisateur));
    }
    database.prepare(
        "INSERT INTO partage (id_agenda, id_utilisateur, droit, etat) VALUES (?, ?, ?, 'en_attente')"
    ).run(idAgenda, destinataire.id_utilisateur, droit);
    notifierUtilisateur(destinataire.id_utilisateur, {type: "shareAgenda", nomAgenda: agenda.nom, nomProprio: response.locals.user.username, droit: droit, idAgenda: Number(idAgenda), idUtilisateur: destinataire.id_utilisateur});
    response.status(201).json(lirePartage(idAgenda, destinataire.id_utilisateur));
});

// List the shares of an agenda. Only the owner can see them
router.get("/agendas/:idAgenda/partages", function (request, response) {
    const idAgenda = request.params.idAgenda;
    const monDroit = droitSurAgenda(getIdUtilisateur(response), idAgenda);
    if (monDroit === null) {
        return response.status(404).json({ erreur: "Agenda introuvable" });
    }
    if (monDroit !== "proprietaire") {
        return response.status(403).json({ erreur: "Droit insuffisant" });
    }
    const rows = database.prepare(
        "SELECT p.id_agenda, u.id_utilisateur, u.nom, u.email, p.droit, p.etat " +
        "FROM partage p JOIN utilisateur u ON u.id_utilisateur = p.id_utilisateur " +
        "WHERE p.id_agenda = ? ORDER BY u.nom"
    ).all(idAgenda);
    response.json(rows.map(toJson));
});

//Shares waiting to the user to accept or refuse them
router.get("/partages/en-attente", function (request, response) {
    const rows = database.prepare(
        "SELECT a.id_agenda, a.nom AS nom_agenda, a.couleur, p.droit, " +
        "u.id_utilisateur AS id_proprietaire, u.nom AS nom_proprietaire, u.email as email_proprietaire " +
        "FROM partage p " +
        "JOIN agenda a ON a.id_agenda = p.id_agenda " +
        "JOIN utilisateur u ON u.id_utilisateur = a.id_utilisateur " +
        "WHERE p.id_utilisateur = ? AND p.etat = 'en_attente' " +
        "ORDER BY a.nom "
    ).all(getIdUtilisateur(response));
    response.json(rows.map(function (row)  {
        return {
            idAgenda: row.id_agenda,
            nomAgenda: row.nom_agenda,
            couleur: row.couleur,
            droit: row.droit,
            proprietaire: {
                idUtilisateur: row.id_proprietaire,
                nom: row.nom_proprietaire,
                email: row.email_proprietaire
            }
        };
    }));
});


// The logged in user answers a share made to them: accept it or refuse it
// A refused share stays in the table
const ETATS_REPONSE = ["accepte", "refuse"];
router.patch("/agendas/:idAgenda/partages/moi", function (request, response) {
    const idAgenda = request.params.idAgenda;
    const moi = getIdUtilisateur(response);
    const { etat } = request.body ?? {};

    if (!ETATS_REPONSE.includes(etat)) {
        return response.status(400).json({ erreur: "État invalide (accepte ou refuse)" });
    }
    const partage = database.prepare(
        "SELECT etat FROM partage WHERE id_agenda = ? AND id_utilisateur = ?"
    ).get(idAgenda, moi);
    if (partage === undefined) {
        return response.status(404).json({ erreur: "Partage introuvable" });
    }
    if (partage.etat === "accepte" && etat === "refuse") {
        return response.status(409).json({ erreur: "Ce partage a déjà été accepté" });
    }
    if (partage.etat === "refuse" && etat === "accepte") {
        return response.status(409).json({ erreur: "Ce partage a été refusé" });
    }
    database.prepare(
        "UPDATE partage SET etat = ? WHERE id_agenda = ? AND id_utilisateur = ?"
    ).run(etat, idAgenda, moi);
    if(partage.etat !== etat){
        const agenda = database.prepare("SELECT nom, id_utilisateur FROM agenda WHERE id_agenda = ?").get(idAgenda);
        if(agenda){
            notifierUtilisateur(agenda.id_utilisateur, { type: "replyShare", etat: etat, idAgenda: Number(idAgenda), nomAgenda: agenda.nom, nomInvite: response.locals.user.username });
        }
    }
    response.json(lirePartage(idAgenda, moi));
});

// Remove a share. The owner can remove anyone; a user can remove their own access
router.delete("/agendas/:idAgenda/partages/:idUtilisateur", function (request, response) {
    const idAgenda = request.params.idAgenda;
    const idCible = Number(request.params.idUtilisateur);
    const moi = getIdUtilisateur(response);
    const agenda = database.prepare("SELECT nom, id_utilisateur FROM agenda WHERE id_agenda = ?").get(idAgenda);

    const monDroit = droitSurAgenda(moi, idAgenda);
    const estProprietaire = monDroit === "proprietaire";
    // Allowed only if I own the agenda, or if I am removing my own share
    if (!estProprietaire && idCible !== moi) {
        if (monDroit === null) {
            return response.status(404).json({ erreur: "Agenda introuvable" });
        }
        return response.status(403).json({ erreur: "Droit insuffisant" });
    }
    const result = database.prepare(
        "DELETE FROM partage WHERE id_agenda = ? AND id_utilisateur = ?"
    ).run(idAgenda, idCible);
    if (result.changes === 0) {
        return response.status(404).json({ erreur: "Partage introuvable" });
    }
    if(estProprietaire){
        notifierUtilisateur(idCible, {type: "removeShare", idAgenda: Number(idAgenda), nomProprio: response.locals.user.username, nomAgenda: agenda?.nom});
    } else {
        notifierUtilisateur(agenda.id_utilisateur, {type: "removeShare", idAgenda: Number(idAgenda), nomInvite: response.locals.user.username, nomAgenda: agenda?.nom});
    }
    response.status(204).end();
});

// Reads back a share with the user's name and email, to send it to the client
function lirePartage(idAgenda, idUtilisateur) {
    const row = database.prepare(
        "SELECT p.id_agenda, u.id_utilisateur, u.nom, u.email, p.droit, p.etat " +
        "FROM partage p JOIN utilisateur u ON u.id_utilisateur = p.id_utilisateur " +
        "WHERE p.id_agenda = ? AND p.id_utilisateur = ?"
    ).get(idAgenda, idUtilisateur);
    return toJson(row);
}

export default router;
