// Tests des routes de partage et de leur effet sur les agendas et les activités
import { describe, test, before, after } from "node:test";
import assert from "node:assert/strict";
import { demarrerServeur, requete, creerAgenda, lireCookie, accepterPartage } from "./helpers.js";

const { url, arreter } = await demarrerServeur();

after(function () {
    arreter();
});

// Inscrit un utilisateur avec un email connu (on en a besoin pour partager) et renvoie son cookie + email
let numero = 0;
async function creerUtilisateur(nom) {
    numero++;
    const email = "partage" + numero + "@test.fr";
    const response = await requete(url, "/register", {
        method: "POST",
        body: { userName: nom, email: email, password: "motdepasse1", confirmPassword: "motdepasse1" }
    });
    if (response.status !== 200) {
        throw new Error("Inscription impossible : " + response.status);
    }
    return { cookie: lireCookie(response), email: email };
}

// Partage l'agenda avec l'email donné et renvoie la réponse
function partager(cookie, idAgenda, email, droit) {
    return requete(url, "/api/agendas/" + idAgenda + "/partages", {
        method: "POST",
        cookie: cookie,
        body: { email: email, droit: droit }
    });
}

// Liste des agendas de l'utilisateur de ce cookie
async function agendasDe(cookie) {
    const response = await requete(url, "/api/agendas", { cookie: cookie });
    return response.json();
}

describe("POST /api/agendas/:idAgenda/partages", function () {
    test("partage l'agenda avec un autre utilisateur (201), en attente", async function () {
        const alice = await creerUtilisateur("Alice");
        const bob = await creerUtilisateur("Bob");
        const agenda = await creerAgenda(url, alice.cookie, "Cours");

        const response = await partager(alice.cookie, agenda.idAgenda, bob.email, "lecture");
        const partage = await response.json();

        assert.equal(response.status, 201);
        assert.equal(partage.idAgenda, agenda.idAgenda);
        assert.equal(partage.email, bob.email);
        assert.equal(partage.droit, "lecture");
        assert.equal(partage.etat, "en_attente");
    });

    test("un partage en attente n'apparaît pas chez le destinataire", async function () {
        const alice = await creerUtilisateur("Alice");
        const bob = await creerUtilisateur("Bob");
        const agenda = await creerAgenda(url, alice.cookie, "Pas encore accepté");

        await partager(alice.cookie, agenda.idAgenda, bob.email, "ecriture");

        const agendasBob = await agendasDe(bob.cookie);
        assert.ok(!agendasBob.some(function (a) { return a.idAgenda === agenda.idAgenda; }));
    });

    test("l'agenda partagéet accepté apparaît chez le destinataire avec son droit", async function () {
        const alice = await creerUtilisateur("Alice");
        const bob = await creerUtilisateur("Bob");
        const agenda = await creerAgenda(url, alice.cookie, "Partagé");

        await partager(alice.cookie, agenda.idAgenda, bob.email, "ecriture");
        await accepterPartage(url, bob.cookie, agenda.idAgenda);

        const agendasBob = await agendasDe(bob.cookie);
        const recu = agendasBob.find(function (a) { return a.idAgenda === agenda.idAgenda; });
        assert.ok(recu !== undefined, "l'agenda partagé devrait être dans la liste de Bob");
        assert.equal(recu.droit, "ecriture");
    });

    test("l'agenda partagé indique son propriétaire chez le destinataire", async function () {
        const alice = await creerUtilisateur("Alice");
        const bob = await creerUtilisateur("Bob");
        const agenda = await creerAgenda(url, alice.cookie, "Partagé par Alice");

        await partager(alice.cookie, agenda.idAgenda, bob.email, "lecture");
        await accepterPartage(url, bob.cookie, agenda.idAgenda);

        const agendasBob = await agendasDe(bob.cookie);
        const recu = agendasBob.find(function (a) { return a.idAgenda === agenda.idAgenda; });
        assert.equal(recu.proprietaire.nom, "Alice");
        assert.equal(recu.proprietaire.email, alice.email);
    });

    test("le propriétaire voit ses propres agendas avec le droit 'proprietaire'", async function () {
        const alice = await creerUtilisateur("Alice");
        const agenda = await creerAgenda(url, alice.cookie, "À moi");

        const agendas = await agendasDe(alice.cookie);
        const recu = agendas.find(function (a) { return a.idAgenda === agenda.idAgenda; });
        assert.equal(recu.droit, "proprietaire");
        assert.equal(recu.proprietaire, null);
    });

    test("repartager avec un droit différent met à jour (200), sans doublon", async function () {
        const alice = await creerUtilisateur("Alice");
        const bob = await creerUtilisateur("Bob");
        const agenda = await creerAgenda(url, alice.cookie, "Cours");

        await partager(alice.cookie, agenda.idAgenda, bob.email, "lecture");
        const response = await partager(alice.cookie, agenda.idAgenda, bob.email, "ecriture");
        const partage = await response.json();

        assert.equal(response.status, 200);
        assert.equal(partage.droit, "ecriture");

        // Un seul partage dans la liste
        const liste = await requete(url, "/api/agendas/" + agenda.idAgenda + "/partages", { cookie: alice.cookie });
        assert.equal((await liste.json()).length, 1);
    });

    test("changer le droit ne change pas l'état du partage", async function () {
        const alice = await creerUtilisateur("Alice");
        const bob = await creerUtilisateur("Bob");
        const agendaEnAttente = await creerAgenda(url, alice.cookie, "En attente");
        const agendaAccepte = await creerAgenda(url, alice.cookie, "Accepté");
        await partager(alice.cookie, agendaEnAttente.idAgenda, bob.email, "lecture");
        await partager(alice.cookie, agendaAccepte.idAgenda, bob.email, "lecture");
        await accepterPartage(url, bob.cookie, agendaAccepte.idAgenda);

        const enAttente = await (await partager(alice.cookie, agendaEnAttente.idAgenda, bob.email, "ecriture")).json();
        const accepte = await (await partager(alice.cookie, agendaAccepte.idAgenda, bob.email, "ecriture")).json();

        assert.equal(enAttente.etat, "en_attente");
        assert.equal(accepte.etat, "accepte");
    });

    test("refuse un email inconnu (404)", async function () {
        const alice = await creerUtilisateur("Alice");
        const agenda = await creerAgenda(url, alice.cookie, "Cours");

        const response = await partager(alice.cookie, agenda.idAgenda, "personne@test.fr", "lecture");

        assert.equal(response.status, 404);
        assert.deepEqual(await response.json(), { erreur: "Utilisateur introuvable" });
    });

    test("refuse de partager avec soi-même (400)", async function () {
        const alice = await creerUtilisateur("Alice");
        const agenda = await creerAgenda(url, alice.cookie, "Cours");

        const response = await partager(alice.cookie, agenda.idAgenda, alice.email, "lecture");

        assert.equal(response.status, 400);
    });

    test("refuse un droit invalide (400)", async function () {
        const alice = await creerUtilisateur("Alice");
        const bob = await creerUtilisateur("Bob");
        const agenda = await creerAgenda(url, alice.cookie, "Cours");

        const response = await partager(alice.cookie, agenda.idAgenda, bob.email, "admin");

        assert.equal(response.status, 400);
    });

    test("répond 404 si ce n'est pas le propriétaire", async function () {
        const alice = await creerUtilisateur("Alice");
        const bob = await creerUtilisateur("Bob");
        const carol = await creerUtilisateur("Carol");
        const agenda = await creerAgenda(url, alice.cookie, "Cours");

        // Bob n'est pas propriétaire : il ne peut pas partager l'agenda d'Alice
        const response = await partager(bob.cookie, agenda.idAgenda, carol.email, "lecture");

        assert.equal(response.status, 404);
    });

    test("répond 403 pour un destinataire (qui a accès mais n'est pas propriétaire)", async function () {
        const alice = await creerUtilisateur("Alice");
        const bob = await creerUtilisateur("Bob");
        const carol = await creerUtilisateur("Carol");
        const agenda = await creerAgenda(url, alice.cookie, "Cours");
        await partager(alice.cookie, agenda.idAgenda, bob.email, "ecriture");
        await accepterPartage(url, bob.cookie, agenda.idAgenda);
        // Bob a un accès en écriture mais n'est pas propriétaire : il ne gère pas les partages
        const response = await partager(bob.cookie, agenda.idAgenda, carol.email, "lecture");

        assert.equal(response.status, 403);
        assert.deepEqual(await response.json(), { erreur: "Droit insuffisant" });
    });

    test("répond 401 sans être connecté", async function () {
        const response = await requete(url, "/api/agendas/1/partages", {
            method: "POST",
            body: { email: "x@test.fr", droit: "lecture" }
        });

        assert.equal(response.status, 401);
    });
});

describe("GET /api/agendas/:idAgenda/partages", function () {
    test("le propriétaire liste les partages de son agenda", async function () {
        const alice = await creerUtilisateur("Alice");
        const bob = await creerUtilisateur("Bob");
        const agenda = await creerAgenda(url, alice.cookie, "Cours");
        await partager(alice.cookie, agenda.idAgenda, bob.email, "lecture");

        const response = await requete(url, "/api/agendas/" + agenda.idAgenda + "/partages", { cookie: alice.cookie });
        const partages = await response.json();

        assert.equal(response.status, 200);
        assert.equal(partages.length, 1);
        assert.equal(partages[0].email, bob.email);
        assert.equal(partages[0].droit, "lecture");
        assert.equal(partages[0].etat, "en_attente");
    });

    test("répond 404 pour quelqu'un qui n'est pas le propriétaire", async function () {
        const alice = await creerUtilisateur("Alice");
        const bob = await creerUtilisateur("Bob");
        const agenda = await creerAgenda(url, alice.cookie, "Cours");

        const response = await requete(url, "/api/agendas/" + agenda.idAgenda + "/partages", { cookie: bob.cookie });

        assert.equal(response.status, 404);
    });
});

describe("DELETE /api/agendas/:idAgenda/partages/:idUtilisateur", function () {
    test("le propriétaire annule un partage (204)", async function () {
        const alice = await creerUtilisateur("Alice");
        const bob = await creerUtilisateur("Bob");
        const agenda = await creerAgenda(url, alice.cookie, "Cours");
        const partage = await (await partager(alice.cookie, agenda.idAgenda, bob.email, "lecture")).json();

        const response = await requete(url,
            "/api/agendas/" + agenda.idAgenda + "/partages/" + partage.idUtilisateur,
            { method: "DELETE", cookie: alice.cookie });

        assert.equal(response.status, 204);
        // L'agenda ne remonte plus chez Bob
        const agendasBob = await agendasDe(bob.cookie);
        assert.ok(!agendasBob.some(function (a) { return a.idAgenda === agenda.idAgenda; }));
    });

    test("un destinataire peut se retirer lui-même (204)", async function () {
        const alice = await creerUtilisateur("Alice");
        const bob = await creerUtilisateur("Bob");
        const agenda = await creerAgenda(url, alice.cookie, "Cours");
        const partage = await (await partager(alice.cookie, agenda.idAgenda, bob.email, "lecture")).json();

        const response = await requete(url,
            "/api/agendas/" + agenda.idAgenda + "/partages/" + partage.idUtilisateur,
            { method: "DELETE", cookie: bob.cookie });

        assert.equal(response.status, 204);
    });

    test("un tiers ne peut pas retirer le partage de quelqu'un d'autre (404)", async function () {
        const alice = await creerUtilisateur("Alice");
        const bob = await creerUtilisateur("Bob");
        const carol = await creerUtilisateur("Carol");
        const agenda = await creerAgenda(url, alice.cookie, "Cours");
        const partage = await (await partager(alice.cookie, agenda.idAgenda, bob.email, "lecture")).json();

        // Carol n'est ni propriétaire ni le destinataire visé
        const response = await requete(url,
            "/api/agendas/" + agenda.idAgenda + "/partages/" + partage.idUtilisateur,
            { method: "DELETE", cookie: carol.cookie });

        assert.equal(response.status, 404);
    });
});

describe("Droits sur les activités d'un agenda partagé", function () {
    const PERIODE = "?start=2026-10-15T00:00:00Z&end=2026-10-16T00:00:00Z";
    const ACTIVITE = { titre: "Cours", debut: "2026-10-15T08:00:00Z", fin: "2026-10-15T10:00:00Z" };

    let alice;
    let bob;
    let agenda;

    before(async function () {
        alice = await creerUtilisateur("Alice");
        bob = await creerUtilisateur("Bob");
        agenda = await creerAgenda(url, alice.cookie, "Cours");
    });

    test("en attente : Bob n'a pas accès aux activités (404)", async function () {
        await partager(alice.cookie, agenda.idAgenda, bob.email, "ecriture");

        const lecture = await requete(url, "/api/agendas/" + agenda.idAgenda + "/activites" + PERIODE, { cookie: bob.cookie });
        assert.equal(lecture.status, 404);
        const creation = await requete(url, "/api/agendas/" + agenda.idAgenda + "/activites", {
            method: "POST", cookie: bob.cookie, body: ACTIVITE
        });
        assert.equal(creation.status, 404);
    });

    test("en lecture : Bob voit les activités mais ne peut pas en créer (403)", async function () {
        await partager(alice.cookie, agenda.idAgenda, bob.email, "lecture");
        await accepterPartage(url, bob.cookie, agenda.idAgenda);
        const lecture = await requete(url, "/api/agendas/" + agenda.idAgenda + "/activites" + PERIODE, { cookie: bob.cookie });
        assert.equal(lecture.status, 200);

        const creation = await requete(url, "/api/agendas/" + agenda.idAgenda + "/activites", {
            method: "POST", cookie: bob.cookie, body: ACTIVITE
        });
        assert.equal(creation.status, 403);
        assert.deepEqual(await creation.json(), { erreur: "Droit insuffisant" });
    });

    test("en écriture : Bob peut créer une activité (201)", async function () {
        await partager(alice.cookie, agenda.idAgenda, bob.email, "ecriture");

        const creation = await requete(url, "/api/agendas/" + agenda.idAgenda + "/activites", {
            method: "POST", cookie: bob.cookie, body: ACTIVITE
        });
        assert.equal(creation.status, 201);
    });
});



describe("GET /api/partages/en-attente", function () {
    test("liste les partages en attente pour moi, avec l'agenda, le propriétaire et le droit", async function () {
        const alice = await creerUtilisateur("Alice");
        const bob = await creerUtilisateur("Bob");
        const agenda = await creerAgenda(url, alice.cookie, "Invitation");
        await partager(alice.cookie, agenda.idAgenda, bob.email, "ecriture");

        const response = await requete(url, "/api/partages/en-attente", { cookie: bob.cookie });
        const partages = await response.json();

        assert.equal(response.status, 200);
        assert.equal(partages.length, 1);
        assert.equal(partages[0].idAgenda, agenda.idAgenda);
        assert.equal(partages[0].nomAgenda, "Invitation");
        assert.equal(partages[0].droit, "ecriture");
        assert.equal(partages[0].proprietaire.nom, "Alice");
        assert.equal(partages[0].proprietaire.email, alice.email);
    });

    test("ne contient plus le partage une fois accepté", async function () {
        const alice = await creerUtilisateur("Alice");
        const bob = await creerUtilisateur("Bob");
        const agenda = await creerAgenda(url, alice.cookie, "Invitation");
        await partager(alice.cookie, agenda.idAgenda, bob.email, "lecture");
        await accepterPartage(url, bob.cookie, agenda.idAgenda);

        const response = await requete(url, "/api/partages/en-attente", { cookie: bob.cookie });

        assert.deepEqual(await response.json(), []);
    });

    test("ne montre pas les partages en attente des autres utilisateurs", async function () {
        const alice = await creerUtilisateur("Alice");
        const bob = await creerUtilisateur("Bob");
        const carol = await creerUtilisateur("Carol");
        const agenda = await creerAgenda(url, alice.cookie, "Invitation");
        await partager(alice.cookie, agenda.idAgenda, bob.email, "lecture");

        const response = await requete(url, "/api/partages/en-attente", { cookie: carol.cookie });

        assert.deepEqual(await response.json(), []);
    });

    test("répond 401 sans être connecté", async function () {
        const response = await requete(url, "/api/partages/en-attente");

        assert.equal(response.status, 401);
    });
});

describe("PATCH /api/agendas/:idAgenda/partages/moi", function () {
    // Le destinataire (cookie) répond à l'invitation reçue sur l'agenda
    function repondre(cookie, idAgenda, etat) {
        return requete(url, "/api/agendas/" + idAgenda + "/partages/moi", {
            method: "PATCH", cookie: cookie, body: { etat: etat }
        });
    }

    // Alice partage un nouvel agenda avec Bob (en attente)
    async function invitation() {
        const alice = await creerUtilisateur("Alice");
        const bob = await creerUtilisateur("Bob");
        const agenda = await creerAgenda(url, alice.cookie, "Invitation");
        await partager(alice.cookie, agenda.idAgenda, bob.email, "lecture");
        return { alice, bob, agenda };
    }

    test("accepter (200) : l'agenda apparaît chez le destinataire", async function () {
        const { bob, agenda } = await invitation();

        const response = await repondre(bob.cookie, agenda.idAgenda, "accepte");
        const partage = await response.json();

        assert.equal(response.status, 200);
        assert.equal(partage.etat, "accepte");
        assert.equal(partage.droit, "lecture");
        assert.ok((await agendasDe(bob.cookie)).some(function (a) { return a.idAgenda === agenda.idAgenda; }));
    });

    test("refuser (200) : le partage reste en base, sans accès, et sort de la boîte de réception", async function () {
        const { alice, bob, agenda } = await invitation();

        const response = await repondre(bob.cookie, agenda.idAgenda, "refuse");

        assert.equal(response.status, 200);
        assert.equal((await response.json()).etat, "refuse");
        assert.ok(!(await agendasDe(bob.cookie)).some(function (a) { return a.idAgenda === agenda.idAgenda; }));
        const enAttente = await requete(url, "/api/partages/en-attente", { cookie: bob.cookie });
        assert.deepEqual(await enAttente.json(), []);
        const activites = await requete(url, "/api/agendas/" + agenda.idAgenda + "/activites" +
            "?start=2026-10-15T00:00:00Z&end=2026-10-16T00:00:00Z", { cookie: bob.cookie });
        assert.equal(activites.status, 404);
        // Le propriétaire voit le refus
        const liste = await (await requete(url, "/api/agendas/" + agenda.idAgenda + "/partages", { cookie: alice.cookie })).json();
        assert.equal(liste[0].etat, "refuse");
    });

    test("accepter un partage déjà accepté ne change rien (200)", async function () {
        const { bob, agenda } = await invitation();
        await repondre(bob.cookie, agenda.idAgenda, "accepte");

        const response = await repondre(bob.cookie, agenda.idAgenda, "accepte");

        assert.equal(response.status, 200);
        assert.equal((await response.json()).etat, "accepte");
    });

    test("refuser un partage déjà refusé ne change rien (200)", async function () {
        const { bob, agenda } = await invitation();
        await repondre(bob.cookie, agenda.idAgenda, "refuse");

        const response = await repondre(bob.cookie, agenda.idAgenda, "refuse");

        assert.equal(response.status, 200);
        assert.equal((await response.json()).etat, "refuse");
    });

    test("refuser un partage accepté répond 409 (l'accès reste)", async function () {
        const { bob, agenda } = await invitation();
        await repondre(bob.cookie, agenda.idAgenda, "accepte");

        const response = await repondre(bob.cookie, agenda.idAgenda, "refuse");

        assert.equal(response.status, 409);
        assert.deepEqual(await response.json(), { erreur: "Ce partage a déjà été accepté" });
        assert.ok((await agendasDe(bob.cookie)).some(function (a) { return a.idAgenda === agenda.idAgenda; }));
    });

    test("accepter un partage refusé répond 409 (toujours pas d'accès)", async function () {
        const { bob, agenda } = await invitation();
        await repondre(bob.cookie, agenda.idAgenda, "refuse");

        const response = await repondre(bob.cookie, agenda.idAgenda, "accepte");

        assert.equal(response.status, 409);
        assert.deepEqual(await response.json(), { erreur: "Ce partage a été refusé" });
        assert.ok(!(await agendasDe(bob.cookie)).some(function (a) { return a.idAgenda === agenda.idAgenda; }));
    });

    test("répond 400 pour un état invalide, absent ou 'en_attente'", async function () {
        const { bob, agenda } = await invitation();

        for (const etat of ["accepté", undefined, "en_attente", true]) {
            const response = await repondre(bob.cookie, agenda.idAgenda, etat);
            assert.equal(response.status, 400, "état : " + etat);
        }
    });

    test("répond 404 sans partage pour moi sur cet agenda (un tiers ne répond pas à ma place)", async function () {
        const { bob, agenda } = await invitation();
        const carol = await creerUtilisateur("Carol");

        const response = await repondre(carol.cookie, agenda.idAgenda, "refuse");

        assert.equal(response.status, 404);
        assert.deepEqual(await response.json(), { erreur: "Partage introuvable" });
        const enAttente = await requete(url, "/api/partages/en-attente", { cookie: bob.cookie });
        assert.equal((await enAttente.json()).length, 1);
    });

    test("répond 401 sans être connecté", async function () {
        const response = await requete(url, "/api/agendas/1/partages/moi", {
            method: "PATCH", body: { etat: "accepte" }
        });

        assert.equal(response.status, 401);
    });
});

describe("Relancer un partage refusé (POST .../partages du propriétaire)", function () {
    test("le partage refusé repasse en attente avec le nouveau droit et revient dans la boîte de réception", async function () {
        const alice = await creerUtilisateur("Alice");
        const bob = await creerUtilisateur("Bob");
        const agenda = await creerAgenda(url, alice.cookie, "Invitation");
        await partager(alice.cookie, agenda.idAgenda, bob.email, "lecture");
        await requete(url, "/api/agendas/" + agenda.idAgenda + "/partages/moi", {
            method: "PATCH", cookie: bob.cookie, body: { etat: "refuse" }
        });

        const response = await partager(alice.cookie, agenda.idAgenda, bob.email, "ecriture");
        const partage = await response.json();

        assert.equal(response.status, 200);
        assert.equal(partage.etat, "en_attente");
        assert.equal(partage.droit, "ecriture");
        const enAttente = await (await requete(url, "/api/partages/en-attente", { cookie: bob.cookie })).json();
        assert.equal(enAttente.length, 1);
        assert.equal(enAttente[0].droit, "ecriture");
    });
});

describe("Se retirer d'un partage en attente (DELETE de son propre partage)", function () {
    test("le destinataire supprime son partage en attente (204) : il disparaît partout", async function () {
        const alice = await creerUtilisateur("Alice");
        const bob = await creerUtilisateur("Bob");
        const agenda = await creerAgenda(url, alice.cookie, "Invitation");
        const partage = await (await partager(alice.cookie, agenda.idAgenda, bob.email, "lecture")).json();

        const response = await requete(url,
            "/api/agendas/" + agenda.idAgenda + "/partages/" + partage.idUtilisateur,
            { method: "DELETE", cookie: bob.cookie });

        assert.equal(response.status, 204);
        const enAttente = await requete(url, "/api/partages/en-attente", { cookie: bob.cookie });
        assert.deepEqual(await enAttente.json(), []);
        const liste = await requete(url, "/api/agendas/" + agenda.idAgenda + "/partages", { cookie: alice.cookie });
        assert.deepEqual(await liste.json(), []);
    });
});
