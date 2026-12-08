// Tests de l'import et de l'export d'agendas (.calendar)
import { describe, test, before, after } from "node:test";
import assert from "node:assert/strict";
import {
    demarrerServeur,
    requete,
    creerUtilisateur,
    creerAgenda,
    lireCookie,
    accepterPartage
} from "./helpers.js";

const { url, arreter } = await demarrerServeur();

after(function () {
    arreter();
});

let numero = 0;
async function creerCompteAvecEmail(nom) {
    numero++;
    const email = `importexport${numero}@test.fr`;
    const response = await requete(url, "/register", {
        method: "POST",
        body: {
            userName: nom,
            email,
            password: "motdepasse1",
            confirmPassword: "motdepasse1"
        }
    });
    if (response.status !== 200) {
        throw new Error(`Inscription impossible : ${response.status}`);
    }
    return { cookie: lireCookie(response), email };
}

async function listerAgendas(cookie) {
    const response = await requete(url, "/api/agendas", { cookie });
    return response.json();
}

describe("Import / Export d'agenda", function () {
    test("1 & 2. Aller-retour avec activité récurrente et absence d'id_activite / id_agenda à l'export", async function () {
        const cookie = await creerUtilisateur(url);
        const agendaSource = await creerAgenda(url, cookie, "Projet");

        const activiteRecurrente = {
            titre: "Réunion hebdo",
            debut: "2026-10-15T08:00:00Z",
            fin: "2026-10-15T09:00:00Z",
            frequence: "hebdomadaire",
            finRecurrence: "2027-01-31"
        };

        const resCreation = await requete(url, `/api/agendas/${agendaSource.idAgenda}/activites`, {
            method: "POST",
            cookie,
            body: activiteRecurrente
        });
        assert.equal(resCreation.status, 201);

        // Export
        const resExport = await requete(url, `/api/agendas/${agendaSource.idAgenda}/export`, { cookie });
        assert.equal(resExport.status, 200);

        const payloadExporte = await resExport.json();
        assert.equal(payloadExporte.agenda.nom, "Projet");
        assert.equal(payloadExporte.activites.length, 1);

        // Vérification 2 : pas de id_activite ni id_agenda dans le JSON exporté
        for (const act of payloadExporte.activites) {
            assert.equal(Object.hasOwn(act, "id_activite"), false);
            assert.equal(Object.hasOwn(act, "id_agenda"), false);
        }

        // Réimport
        const resImport = await requete(url, "/api/agendas/import", {
            method: "POST",
            cookie,
            body: payloadExporte
        });
        assert.equal(resImport.status, 201);
        const importe = await resImport.json();
        assert.notEqual(importe.idAgenda, agendaSource.idAgenda);

        // Vérification 1 : nouvel agenda contient la même activité récurrente
        const resActivites = await requete(
            url,
            `/api/agendas/${importe.idAgenda}/activites?start=2026-10-01T00:00:00Z&end=2026-11-01T00:00:00Z`,
            { cookie }
        );
        assert.equal(resActivites.status, 200);
        const activitesImportees = await resActivites.json();
        assert.equal(activitesImportees.length, 1);

        const act = activitesImportees[0];
        assert.equal(act.titre, activiteRecurrente.titre);
        assert.equal(act.debut, "2026-10-15T08:00:00.000Z");
        assert.equal(act.fin, "2026-10-15T09:00:00.000Z");
        assert.equal(act.frequence, activiteRecurrente.frequence);
        assert.equal(act.finRecurrence, activiteRecurrente.finRecurrence);
    });

    test("3. Un utilisateur avec partage accepté peut exporter l'agenda (200)", async function () {
        const alice = await creerCompteAvecEmail("Alice");
        const bob = await creerCompteAvecEmail("Bob");
        const agenda = await creerAgenda(url, alice.cookie, "Partagé");

        const resPartage = await requete(url, `/api/agendas/${agenda.idAgenda}/partages`, {
            method: "POST",
            cookie: alice.cookie,
            body: { email: bob.email, droit: "lecture" }
        });
        assert.equal(resPartage.status, 201);

        await accepterPartage(url, bob.cookie, agenda.idAgenda);

        const resExportBob = await requete(url, `/api/agendas/${agenda.idAgenda}/export`, {
            cookie: bob.cookie
        });
        assert.equal(resExportBob.status, 200);
        const donnees = await resExportBob.json();
        assert.equal(donnees.agenda.nom, "Partagé");
    });

    test("4. Un utilisateur sans accès reçoit 404 à l'export", async function () {
        const cookieAlice = await creerUtilisateur(url);
        const cookieBob = await creerUtilisateur(url);
        const agendaAlice = await creerAgenda(url, cookieAlice, "Privé");

        const resExportBob = await requete(url, `/api/agendas/${agendaAlice.idAgenda}/export`, {
            cookie: cookieBob
        });
        assert.equal(resExportBob.status, 404);
    });

    test("5. Un fichier invalide renvoie 400 et ne crée aucun agenda", async function () {
        const cookie = await creerUtilisateur(url);
        const agendasAvant = await listerAgendas(cookie);

        const payloadsInvalides = [
            // Titre manquant
            {
                agenda: { nom: "Invalide 1", couleur: "#3788d8" },
                activites: [{ debut: "2026-10-15T08:00:00Z", fin: "2026-10-15T09:00:00Z" }]
            },
            // Fin avant début
            {
                agenda: { nom: "Invalide 2", couleur: "#3788d8" },
                activites: [{ titre: "Cours", debut: "2026-10-15T10:00:00Z", fin: "2026-10-15T08:00:00Z" }]
            },
            // Mauvaise fréquence
            {
                agenda: { nom: "Invalide 3", couleur: "#3788d8" },
                activites: [{
                    titre: "Cours",
                    debut: "2026-10-15T08:00:00Z",
                    fin: "2026-10-15T09:00:00Z",
                    frequence: "annuel"
                }]
            }
        ];

        for (const payload of payloadsInvalides) {
            const res = await requete(url, "/api/agendas/import", {
                method: "POST",
                cookie,
                body: payload
            });
            assert.equal(res.status, 400);
        }

        const agendasApres = await listerAgendas(cookie);
        assert.equal(agendasApres.length, agendasAvant.length);
    });
    test("6. Import avec une date +02:00 enregistre la date en UTC", async function () {
        const cookie = await creerUtilisateur(url);

        const resImport = await requete(url, "/api/agendas/import", {
            method: "POST",
            cookie,
            body: {
                agenda: { nom: "Agenda Fuseau", couleur: "#3788d8" },
                activites: [
                    {
                        titre: "Réunion matin",
                        debut: "2026-10-15T10:00:00+02:00",
                        fin: "2026-10-15T11:30:00+02:00"
                    }
                ]
            }
        });
        assert.equal(resImport.status, 201);
        const importe = await resImport.json();

        const resActivites = await requete(
            url,
            `/api/agendas/${importe.idAgenda}/activites?start=2026-10-01T00:00:00Z&end=2026-11-01T00:00:00Z`,
            { cookie }
        );
        assert.equal(resActivites.status, 200);
        const activites = await resActivites.json();
        assert.equal(activites.length, 1);
        assert.equal(activites[0].debut, "2026-10-15T08:00:00.000Z");
        assert.equal(activites[0].fin, "2026-10-15T09:30:00.000Z");
    });

    test("7. Aller-retour export puis import conserve une occurrence supprimée", async function () {
        const cookie = await creerUtilisateur(url);
        const agendaSource = await creerAgenda(url, cookie, "Cours récurrents");

        const resCreation = await requete(url, `/api/agendas/${agendaSource.idAgenda}/activites`, {
            method: "POST",
            cookie,
            body: {
                titre: "Cours de maths",
                debut: "2026-10-03T08:00:00Z",
                fin: "2026-10-03T09:00:00Z",
                frequence: "hebdomadaire"
            }
        });
        assert.equal(resCreation.status, 201);
        const creee = await resCreation.json();

        // Supprimer l'occurrence du 2026-10-03
        const resDeleteOcc = await requete(
            url,
            `/api/activites/${creee.idActivite}/occurrences/2026-10-03`,
            { method: "DELETE", cookie }
        );
        assert.equal(resDeleteOcc.status, 204);

        // Exporter l'agenda et vérifier la présence de l'exception
        const resExport = await requete(url, `/api/agendas/${agendaSource.idAgenda}/export`, { cookie });
        assert.equal(resExport.status, 200);
        const payloadExporte = await resExport.json();
        assert.deepEqual(payloadExporte.activites[0].exceptions, ["2026-10-03"]);

        // Réimporter le payload
        const resImport = await requete(url, "/api/agendas/import", {
            method: "POST",
            cookie,
            body: payloadExporte
        });
        assert.equal(resImport.status, 201);
        const importe = await resImport.json();

        // Vérifier que l'activité importée a bien conservé l'exception
        const resActivites = await requete(
            url,
            `/api/agendas/${importe.idAgenda}/activites?start=2026-10-01T00:00:00Z&end=2026-11-01T00:00:00Z`,
            { cookie }
        );
        assert.equal(resActivites.status, 200);
        const activitesImportees = await resActivites.json();
        assert.equal(activitesImportees.length, 1);
        assert.deepEqual(activitesImportees[0].exceptions, ["2026-10-03"]);
    });

    test("8. Un import avec fin égale à début renvoie 400 avec un message clair", async function () {
        const cookie = await creerUtilisateur(url);
        const agendasAvant = await listerAgendas(cookie);

        const res = await requete(url, "/api/agendas/import", {
            method: "POST",
            cookie,
            body: {
                agenda: { nom: "Agenda Fin Egale Debut", couleur: "#3788d8" },
                activites: [
                    {
                        titre: "Créneau nul",
                        debut: "2026-10-15T10:00:00Z",
                        fin: "2026-10-15T10:00:00Z"
                    }
                ]
            }
        });

        assert.equal(res.status, 400);
        const corps = await res.json();
        assert.equal(typeof corps.erreur, "string");
        assert.ok(corps.erreur.trim().length > 0);

        const agendasApres = await listerAgendas(cookie);
        assert.equal(agendasApres.length, agendasAvant.length);
    });
    
    
});
