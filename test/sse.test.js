// Tests des notifications en temps réel via Server-Sent Events (GET /api/agendas/stream)
import { describe, test, before, after } from "node:test";
import assert from "node:assert/strict";
import { demarrerServeur, requete, creerAgenda, lireCookie } from "./helpers.js";

const { url, arreter } = await demarrerServeur();

after(function () {
    arreter();
});

// Inscrit un utilisateur avec nom et email connus, renvoie { cookie, email, nom }
let numero = 0;
async function creerUtilisateurAvecEmail(nom) {
    numero++;
    const email = "sse" + numero + "@test.fr";
    const response = await requete(url, "/register", {
        method: "POST",
        body: {
            userName: nom,
            email: email,
            password: "motdepasse1",
            confirmPassword: "motdepasse1"
        }
    });
    if (response.status !== 200) {
        throw new Error("Inscription impossible : " + response.status);
    }
    return { cookie: lireCookie(response), email: email, nom: nom };
}

// Partage un agenda et accepte immédiatement l'invitation côté destinataire
async function partagerEtAccepter(cookieProprio, cookieInvite, idAgenda, emailInvite, droit) {
    const resCreate = await requete(url, "/api/agendas/" + idAgenda + "/partages", {
        method: "POST",
        cookie: cookieProprio,
        body: { email: emailInvite, droit: droit }
    });
    assert.equal(resCreate.status, 201);

    const resAccept = await requete(url, "/api/agendas/" + idAgenda + "/partages/moi", {
        method: "PATCH",
        cookie: cookieInvite,
        body: { etat: "accepte" }
    });
    assert.equal(resAccept.status, 200);
    return resCreate.json();
}

// Ouvre une connexion SSE pour un utilisateur connecté et fournit des méthodes pour lire ou fermer le flux
async function ouvrirFluxSSE(cookie) {
    const controller = new AbortController();
    const response = await fetch(url + "/api/agendas/stream", {
        headers: { Cookie: cookie },
        signal: controller.signal
    });

    assert.equal(response.status, 200);
    assert.match(response.headers.get("content-type"), /text\/event-stream/);

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    const fileEvenements = [];

    // Boucle de lecture en arrière-plan qui découpe les messages SSE ("data: {...}\n\n")
    (async function lireEnContinu() {
        try {
            while (true) {
                const { value, done } = await reader.read();
                if (done) break;
                buffer += decoder.decode(value, { stream: true });

                let indexSep;
                while ((indexSep = buffer.indexOf("\n\n")) !== -1) {
                    const bloc = buffer.slice(0, indexSep).trim();
                    buffer = buffer.slice(indexSep + 2);
                    // Ignore les commentaires heartbeat (": ping")
                    if (bloc.startsWith("data:")) {
                        const jsonTexte = bloc.replace(/^data:\s*/, "");
                        fileEvenements.push(JSON.parse(jsonTexte));
                    }
                }
            }
        } catch (err) {
            // Ignorer l'erreur d'annulation lors de la fermeture volontaire du flux
            if (err.name !== "AbortError") throw err;
        }
    })();

    return {
        // Attend le prochain événement SSE reçu (avec un timeout pour éviter un blocage infini)
        attendreEvenement: async function (timeoutMs = 1500) {
            const debut = Date.now();
            while (fileEvenements.length === 0) {
                if (Date.now() - debut > timeoutMs) {
                    throw new Error("Timeout : aucun événement SSE reçu");
                }
                await new Promise((r) => setTimeout(r, 15));
            }
            return fileEvenements.shift();
        },
        // Vérifie qu'aucun événement n'est reçu pendant un court délai (utile pour tester l'exclusion)
        verifierAucunEvenement: async function (delaiMs = 150) {
            await new Promise((r) => setTimeout(r, delaiMs));
            assert.equal(fileEvenements.length, 0, "Aucun événement SSE n'aurait dû être reçu");
        },
        fermer: function () {
            controller.abort();
        }
    };
}

describe("Connexion au flux SSE (GET /api/agendas/stream)", function () {
    test("refuse un visiteur non connecté (401)", async function () {
        const response = await requete(url, "/api/agendas/stream");
        assert.equal(response.status, 401);
        assert.deepEqual(await response.json(), { erreur: "Non connecté" });
    });

    test("accepte un utilisateur connecté et renvoie les bons en-têtes SSE", async function () {
        const alice = await creerUtilisateurAvecEmail("Alice");
        const flux = await ouvrirFluxSSE(alice.cookie);
        flux.fermer();
    });

    test("supporte plusieurs connexions simultanées (plusieurs onglets) pour un même utilisateur", async function () {
        const alice = await creerUtilisateurAvecEmail("Alice");
        const bob = await creerUtilisateurAvecEmail("Bob");
        const agenda = await creerAgenda(url, alice.cookie, "Multi-onglets");

        const onglet1 = await ouvrirFluxSSE(bob.cookie);
        const onglet2 = await ouvrirFluxSSE(bob.cookie);

        try {
            await requete(url, "/api/agendas/" + agenda.idAgenda + "/partages", {
                method: "POST",
                cookie: alice.cookie,
                body: { email: bob.email, droit: "lecture" }
            });

            const evt1 = await onglet1.attendreEvenement();
            const evt2 = await onglet2.attendreEvenement();

            assert.equal(evt1.type, "shareAgenda");
            assert.equal(evt2.type, "shareAgenda");
        } finally {
            onglet1.fermer();
            onglet2.fermer();
        }
    });
});

describe("Notifications SSE sur les partages", function () {
    test("notifie le destinataire lors d'un partage (shareAgenda), puis lors d'une mise à jour (updateAgenda)", async function () {
        const alice = await creerUtilisateurAvecEmail("Alice");
        const bob = await creerUtilisateurAvecEmail("Bob");
        const agenda = await creerAgenda(url, alice.cookie, "Projet");

        const fluxAlice = await ouvrirFluxSSE(alice.cookie);
        const fluxBob = await ouvrirFluxSSE(bob.cookie);

        try {
            // 1. Création du partage
            const resCreate = await requete(url, "/api/agendas/" + agenda.idAgenda + "/partages", {
                method: "POST",
                cookie: alice.cookie,
                body: { email: bob.email, droit: "lecture" }
            });
            const partage = await resCreate.json();

            const evtPartage = await fluxBob.attendreEvenement();
            assert.deepEqual(evtPartage, {
                type: "shareAgenda",
                nomAgenda: "Projet",
                nomProprio: "Alice",
                droit: "lecture",
                idAgenda: agenda.idAgenda,
                idUtilisateur: partage.idUtilisateur
            });
            await fluxAlice.verifierAucunEvenement();

            // 2. Mise à jour du droit de partage
            await requete(url, "/api/agendas/" + agenda.idAgenda + "/partages", {
                method: "POST",
                cookie: alice.cookie,
                body: { email: bob.email, droit: "ecriture" }
            });

            const evtMaj = await fluxBob.attendreEvenement();
            assert.deepEqual(evtMaj, {
                type: "updateAgenda",
                nomAgenda: "Projet",
                nomProprio: "Alice",
                droit: "ecriture",
                idAgenda: agenda.idAgenda,
                idUtilisateur: partage.idUtilisateur
            });
            await fluxAlice.verifierAucunEvenement();
        } finally {
            fluxAlice.fermer();
            fluxBob.fermer();
        }
    });

    test("notifie l'invité quand le propriétaire révoque le partage (removeShare)", async function () {
        const alice = await creerUtilisateurAvecEmail("Alice");
        const bob = await creerUtilisateurAvecEmail("Bob");
        const agenda = await creerAgenda(url, alice.cookie, "Équipe");

        const resPartage = await requete(url, "/api/agendas/" + agenda.idAgenda + "/partages", {
            method: "POST",
            cookie: alice.cookie,
            body: { email: bob.email, droit: "lecture" }
        });
        const partage = await resPartage.json();

        const fluxBob = await ouvrirFluxSSE(bob.cookie);
        try {
            await requete(url, "/api/agendas/" + agenda.idAgenda + "/partages/" + partage.idUtilisateur, {
                method: "DELETE",
                cookie: alice.cookie
            });

            const evt = await fluxBob.attendreEvenement();
            assert.deepEqual(evt, {
                type: "removeShare",
                idAgenda: agenda.idAgenda,
                nomProprio: "Alice",
                nomAgenda: "Équipe"
            });
        } finally {
            fluxBob.fermer();
        }
    });

    test("notifie le propriétaire quand l'invité refuse ou quitte le partage (removeShare)", async function () {
        const alice = await creerUtilisateurAvecEmail("Alice");
        const bob = await creerUtilisateurAvecEmail("Bob");
        const agenda = await creerAgenda(url, alice.cookie, "Sorties");

        const resPartage = await requete(url, "/api/agendas/" + agenda.idAgenda + "/partages", {
            method: "POST",
            cookie: alice.cookie,
            body: { email: bob.email, droit: "lecture" }
        });
        const partage = await resPartage.json();

        const fluxAlice = await ouvrirFluxSSE(alice.cookie);
        try {
            await requete(url, "/api/agendas/" + agenda.idAgenda + "/partages/" + partage.idUtilisateur, {
                method: "DELETE",
                cookie: bob.cookie
            });

            const evt = await fluxAlice.attendreEvenement();
            assert.deepEqual(evt, {
                type: "removeShare",
                idAgenda: agenda.idAgenda,
                nomInvite: "Bob",
                nomAgenda: "Sorties"
            });
        } finally {
            fluxAlice.fermer();
        }
    });
});

describe("Notifications SSE sur les agendas", function () {
    test("notifie les membres acceptés (mais pas le propriétaire ni les partages en attente) lors de la modification et de la suppression", async function () {
        const alice = await creerUtilisateurAvecEmail("Alice");
        const bob = await creerUtilisateurAvecEmail("Bob");
        const carol = await creerUtilisateurAvecEmail("Carol"); // Utilisateur externe non concerné
        const dave = await creerUtilisateurAvecEmail("Dave");   // Invité encore en attente
        const agenda = await creerAgenda(url, alice.cookie, "Ancien Nom");

        // Bob accepte l'invitation
        await partagerEtAccepter(alice.cookie, bob.cookie, agenda.idAgenda, bob.email, "lecture");

        // Dave reçoit l'invitation mais ne l'accepte pas encore
        await requete(url, "/api/agendas/" + agenda.idAgenda + "/partages", {
            method: "POST",
            cookie: alice.cookie,
            body: { email: dave.email, droit: "lecture" }
        });

        const fluxAlice = await ouvrirFluxSSE(alice.cookie);
        const fluxBob = await ouvrirFluxSSE(bob.cookie);
        const fluxCarol = await ouvrirFluxSSE(carol.cookie);
        const fluxDave = await ouvrirFluxSSE(dave.cookie);

        try {
            // 1. Modification de l'agenda
            await requete(url, "/api/agendas/" + agenda.idAgenda, {
                method: "PUT",
                cookie: alice.cookie,
                body: { nom: "Nouveau Nom", couleur: "#ff0000" }
            });

            const evtModif = await fluxBob.attendreEvenement();
            assert.deepEqual(evtModif, {
                type: "modifyAgenda",
                idAgenda: agenda.idAgenda,
                nomAgenda: "Nouveau Nom"
            });
            await fluxAlice.verifierAucunEvenement();
            await fluxCarol.verifierAucunEvenement();
            await fluxDave.verifierAucunEvenement();

            // 2. Suppression de l'agenda
            await requete(url, "/api/agendas/" + agenda.idAgenda, {
                method: "DELETE",
                cookie: alice.cookie
            });

            const evtSuppr = await fluxBob.attendreEvenement();
            assert.deepEqual(evtSuppr, {
                type: "removeAgenda",
                idAgenda: agenda.idAgenda,
                nomAgenda: "Nouveau Nom"
            });
            await fluxAlice.verifierAucunEvenement();
            await fluxCarol.verifierAucunEvenement();
            await fluxDave.verifierAucunEvenement();
        } finally {
            fluxAlice.fermer();
            fluxBob.fermer();
            fluxCarol.fermer();
            fluxDave.fermer();
        }
    });
});

describe("Notifications SSE sur les activités et occurrences", function () {
    let alice;
    let bob;
    let agenda;

    before(async function () {
        alice = await creerUtilisateurAvecEmail("Alice");
        bob = await creerUtilisateurAvecEmail("Bob");
        agenda = await creerAgenda(url, alice.cookie, "Cours");

        // Bob accepte l'invitation en écriture pour pouvoir créer et recevoir les notifications
        await partagerEtAccepter(alice.cookie, bob.cookie, agenda.idAgenda, bob.email, "ecriture");
    });

    test("notifie lors de la création, modification et suppression d'une activité (sans notifier l'auteur)", async function () {
        const fluxAlice = await ouvrirFluxSSE(alice.cookie);
        const fluxBob = await ouvrirFluxSSE(bob.cookie);

        try {
            // 1. Bob crée une activité -> Alice est notifiée, Bob non
            const resCreate = await requete(url, "/api/agendas/" + agenda.idAgenda + "/activites", {
                method: "POST",
                cookie: bob.cookie,
                body: { titre: "Réunion", debut: "2026-10-15T08:00:00Z", fin: "2026-10-15T10:00:00Z" }
            });
            assert.equal(resCreate.status, 201);
            const activite = await resCreate.json();

            const evtAdd = await fluxAlice.attendreEvenement();
            assert.deepEqual(evtAdd, {
                type: "addActivity",
                nameAgenda: "Cours",
                titre: "Réunion",
                idAgenda: agenda.idAgenda
            });
            await fluxBob.verifierAucunEvenement();

            // 2. Alice modifie l'activité -> Bob est notifié, Alice non
            const resMod = await requete(url, "/api/activites/" + activite.idActivite, {
                method: "PUT",
                cookie: alice.cookie,
                body: { titre: "Réunion Déplacée", debut: "2026-10-15T09:00:00Z", fin: "2026-10-15T11:00:00Z" }
            });
            assert.equal(resMod.status, 200);

            const evtMod = await fluxBob.attendreEvenement();
            assert.deepEqual(evtMod, {
                type: "modifyActivity",
                nameAgenda: "Cours",
                titre: "Réunion Déplacée",
                idAgenda: agenda.idAgenda
            });
            await fluxAlice.verifierAucunEvenement();

            // 3. Bob supprime l'activité -> Alice est notifiée, Bob non
            const resDel = await requete(url, "/api/activites/" + activite.idActivite, {
                method: "DELETE",
                cookie: bob.cookie
            });
            assert.equal(resDel.status, 204);

            const evtDel = await fluxAlice.attendreEvenement();
            assert.deepEqual(evtDel, {
                type: "removeActivity",
                nameAgenda: "Cours",
                titre: "Réunion Déplacée",
                idAgenda: agenda.idAgenda
            });
            await fluxBob.verifierAucunEvenement();
        } finally {
            fluxAlice.fermer();
            fluxBob.fermer();
        }
    });

    test("notifie lors de la modification et de la suppression d'une seule occurrence", async function () {
        const resSerie = await requete(url, "/api/agendas/" + agenda.idAgenda + "/activites", {
            method: "POST",
            cookie: alice.cookie,
            body: {
                titre: "Maths",
                debut: "2026-11-02T08:00:00Z",
                fin: "2026-11-02T09:00:00Z",
                frequence: "hebdomadaire"
            }
        });
        assert.equal(resSerie.status, 201);
        const serie = await resSerie.json();

        const fluxAlice = await ouvrirFluxSSE(alice.cookie);
        const fluxBob = await ouvrirFluxSSE(bob.cookie);

        try {
            // 1. Modification d'une occurrence par Alice -> Bob reçoit modifyActivity
            const resModOcc = await requete(url, "/api/activites/" + serie.idActivite + "/occurrences", {
                method: "POST",
                cookie: alice.cookie,
                body: {
                    date: "2026-11-09",
                    titre: "Maths Exception",
                    debut: "2026-11-09T14:00:00Z",
                    fin: "2026-11-09T15:00:00Z"
                }
            });
            assert.equal(resModOcc.status, 201);

            const evtModOcc = await fluxBob.attendreEvenement();
            assert.deepEqual(evtModOcc, {
                type: "modifyActivity",
                nameAgenda: "Cours",
                titre: "Maths Exception",
                idAgenda: agenda.idAgenda
            });
            await fluxAlice.verifierAucunEvenement();

            // 2. Suppression d'une occurrence par Bob -> Alice reçoit removeActivity
            const resDelOcc = await requete(url, "/api/activites/" + serie.idActivite + "/occurrences/2026-11-16", {
                method: "DELETE",
                cookie: bob.cookie
            });
            assert.equal(resDelOcc.status, 204);

            const evtDelOcc = await fluxAlice.attendreEvenement();
            assert.deepEqual(evtDelOcc, {
                type: "removeActivity",
                nameAgenda: "Cours",
                titre: "Maths",
                idAgenda: agenda.idAgenda
            });
            await fluxBob.verifierAucunEvenement();
        } finally {
            fluxAlice.fermer();
            fluxBob.fermer();
        }
    });
});