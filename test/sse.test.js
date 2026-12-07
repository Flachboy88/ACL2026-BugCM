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
    test("prévient l'invité et le propriétaire lors d'un partage (shareAgenda), puis d'un changement de droit (updateShare)", async function () {
        const alice = await creerUtilisateurAvecEmail("Alice");
        const bob = await creerUtilisateurAvecEmail("Bob");
        const agenda = await creerAgenda(url, alice.cookie, "Projet");

        const fluxAlice = await ouvrirFluxSSE(alice.cookie);
        const fluxBob = await ouvrirFluxSSE(bob.cookie);

        try {
            await requete(url, "/api/agendas/" + agenda.idAgenda + "/partages", {
                method: "POST",
                cookie: alice.cookie,
                body: { email: bob.email, droit: "lecture" }
            });
            // Le message dit seulement ce qui a changé, sans nom ni titre
            assert.deepEqual(await fluxBob.attendreEvenement(), { type: "shareAgenda", idAgenda: agenda.idAgenda });
            assert.deepEqual(await fluxAlice.attendreEvenement(), { type: "shareAgenda", idAgenda: agenda.idAgenda });

            await requete(url, "/api/agendas/" + agenda.idAgenda + "/partages", {
                method: "POST",
                cookie: alice.cookie,
                body: { email: bob.email, droit: "ecriture" }
            });
            assert.deepEqual(await fluxBob.attendreEvenement(), { type: "updateShare", idAgenda: agenda.idAgenda });
            assert.deepEqual(await fluxAlice.attendreEvenement(), { type: "updateShare", idAgenda: agenda.idAgenda });
        } finally {
            fluxAlice.fermer();
            fluxBob.fermer();
        }
    });

    test("un partage refusé puis renvoyé est une nouvelle invitation (shareAgenda)", async function () {
        const alice = await creerUtilisateurAvecEmail("Alice");
        const bob = await creerUtilisateurAvecEmail("Bob");
        const agenda = await creerAgenda(url, alice.cookie, "Relance");

        await requete(url, "/api/agendas/" + agenda.idAgenda + "/partages", {
            method: "POST",
            cookie: alice.cookie,
            body: { email: bob.email, droit: "lecture" }
        });
        await requete(url, "/api/agendas/" + agenda.idAgenda + "/partages/moi", {
            method: "PATCH",
            cookie: bob.cookie,
            body: { etat: "refuse" }
        });

        const fluxBob = await ouvrirFluxSSE(bob.cookie);
        try {
            await requete(url, "/api/agendas/" + agenda.idAgenda + "/partages", {
                method: "POST",
                cookie: alice.cookie,
                body: { email: bob.email, droit: "lecture" }
            });
            assert.deepEqual(await fluxBob.attendreEvenement(), { type: "shareAgenda", idAgenda: agenda.idAgenda });
        } finally {
            fluxBob.fermer();
        }
    });

    test("prévient le propriétaire et l'invité quand l'invité répond (replyShare)", async function () {
        const alice = await creerUtilisateurAvecEmail("Alice");
        const bob = await creerUtilisateurAvecEmail("Bob");
        const agenda = await creerAgenda(url, alice.cookie, "Réponse");

        await requete(url, "/api/agendas/" + agenda.idAgenda + "/partages", {
            method: "POST",
            cookie: alice.cookie,
            body: { email: bob.email, droit: "lecture" }
        });

        const fluxAlice = await ouvrirFluxSSE(alice.cookie);
        const fluxBob = await ouvrirFluxSSE(bob.cookie);
        try {
            await requete(url, "/api/agendas/" + agenda.idAgenda + "/partages/moi", {
                method: "PATCH",
                cookie: bob.cookie,
                body: { etat: "accepte" }
            });
            assert.deepEqual(await fluxAlice.attendreEvenement(), { type: "replyShare", idAgenda: agenda.idAgenda });
            assert.deepEqual(await fluxBob.attendreEvenement(), { type: "replyShare", idAgenda: agenda.idAgenda });
        } finally {
            fluxAlice.fermer();
            fluxBob.fermer();
        }
    });

    test("prévient les deux côtés quand un partage est supprimé (removeShare)", async function () {
        const alice = await creerUtilisateurAvecEmail("Alice");
        const bob = await creerUtilisateurAvecEmail("Bob");
        const agenda = await creerAgenda(url, alice.cookie, "Équipe");

        const resPartage = await requete(url, "/api/agendas/" + agenda.idAgenda + "/partages", {
            method: "POST",
            cookie: alice.cookie,
            body: { email: bob.email, droit: "lecture" }
        });
        const partage = await resPartage.json();

        const fluxAlice = await ouvrirFluxSSE(alice.cookie);
        const fluxBob = await ouvrirFluxSSE(bob.cookie);
        try {
            // Bob quitte le partage lui-même
            await requete(url, "/api/agendas/" + agenda.idAgenda + "/partages/" + partage.idUtilisateur, {
                method: "DELETE",
                cookie: bob.cookie
            });
            assert.deepEqual(await fluxAlice.attendreEvenement(), { type: "removeShare", idAgenda: agenda.idAgenda });
            assert.deepEqual(await fluxBob.attendreEvenement(), { type: "removeShare", idAgenda: agenda.idAgenda });
        } finally {
            fluxAlice.fermer();
            fluxBob.fermer();
        }
    });
});

describe("Notifications SSE sur les agendas", function () {
    test("prévient le propriétaire et les membres acceptés, pas les invitations en attente ni les autres", async function () {
        const alice = await creerUtilisateurAvecEmail("Alice");
        const bob = await creerUtilisateurAvecEmail("Bob");
        const carol = await creerUtilisateurAvecEmail("Carol"); // Utilisateur externe non concerné
        const dave = await creerUtilisateurAvecEmail("Dave");   // Invité encore en attente
        const agenda = await creerAgenda(url, alice.cookie, "Ancien Nom");

        await partagerEtAccepter(alice.cookie, bob.cookie, agenda.idAgenda, bob.email, "lecture");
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
            await requete(url, "/api/agendas/" + agenda.idAgenda, {
                method: "PUT",
                cookie: alice.cookie,
                body: { nom: "Nouveau Nom", couleur: "#ff0000" }
            });
            assert.deepEqual(await fluxBob.attendreEvenement(), { type: "modifyAgenda", idAgenda: agenda.idAgenda });
            assert.deepEqual(await fluxAlice.attendreEvenement(), { type: "modifyAgenda", idAgenda: agenda.idAgenda });
            await fluxCarol.verifierAucunEvenement();
            await fluxDave.verifierAucunEvenement();

            await requete(url, "/api/agendas/" + agenda.idAgenda, {
                method: "DELETE",
                cookie: alice.cookie
            });
            assert.deepEqual(await fluxBob.attendreEvenement(), { type: "removeAgenda", idAgenda: agenda.idAgenda });
            assert.deepEqual(await fluxAlice.attendreEvenement(), { type: "removeAgenda", idAgenda: agenda.idAgenda });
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
        await partagerEtAccepter(alice.cookie, bob.cookie, agenda.idAgenda, bob.email, "ecriture");
    });

    test("prévient les membres (auteur compris, pour ses autres onglets) à la création, modification et suppression", async function () {
        const fluxAlice = await ouvrirFluxSSE(alice.cookie);
        const fluxBob = await ouvrirFluxSSE(bob.cookie);

        try {
            const resCreate = await requete(url, "/api/agendas/" + agenda.idAgenda + "/activites", {
                method: "POST",
                cookie: bob.cookie,
                body: { titre: "Réunion", debut: "2026-10-15T08:00:00Z", fin: "2026-10-15T10:00:00Z" }
            });
            assert.equal(resCreate.status, 201);
            const activite = await resCreate.json();
            assert.deepEqual(await fluxAlice.attendreEvenement(), { type: "addActivity", idAgenda: agenda.idAgenda });
            assert.deepEqual(await fluxBob.attendreEvenement(), { type: "addActivity", idAgenda: agenda.idAgenda });

            const resMod = await requete(url, "/api/activites/" + activite.idActivite, {
                method: "PUT",
                cookie: alice.cookie,
                body: { titre: "Réunion Déplacée", debut: "2026-10-15T09:00:00Z", fin: "2026-10-15T11:00:00Z" }
            });
            assert.equal(resMod.status, 200);
            assert.deepEqual(await fluxBob.attendreEvenement(), { type: "modifyActivity", idAgenda: agenda.idAgenda });
            assert.deepEqual(await fluxAlice.attendreEvenement(), { type: "modifyActivity", idAgenda: agenda.idAgenda });

            const resDel = await requete(url, "/api/activites/" + activite.idActivite, {
                method: "DELETE",
                cookie: bob.cookie
            });
            assert.equal(resDel.status, 204);
            assert.deepEqual(await fluxAlice.attendreEvenement(), { type: "removeActivity", idAgenda: agenda.idAgenda });
            assert.deepEqual(await fluxBob.attendreEvenement(), { type: "removeActivity", idAgenda: agenda.idAgenda });
        } finally {
            fluxAlice.fermer();
            fluxBob.fermer();
        }
    });

    test("prévient lors de la modification et de la suppression d'une seule occurrence", async function () {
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

        const fluxBob = await ouvrirFluxSSE(bob.cookie);
        try {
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
            assert.deepEqual(await fluxBob.attendreEvenement(), { type: "modifyActivity", idAgenda: agenda.idAgenda });

            const resDelOcc = await requete(url, "/api/activites/" + serie.idActivite + "/occurrences/2026-11-16", {
                method: "DELETE",
                cookie: alice.cookie
            });
            assert.equal(resDelOcc.status, 204);
            assert.deepEqual(await fluxBob.attendreEvenement(), { type: "removeActivity", idAgenda: agenda.idAgenda });
        } finally {
            fluxBob.fermer();
        }
    });
});
