// Tests des routes des activités (rendez-vous) : lister, créer, modifier, supprimer
import { describe, test, before, after } from "node:test";
import assert from "node:assert/strict";
import { demarrerServeur, requete, creerUtilisateur, creerAgenda } from "./helpers.js";

// Serveur de test pour ce fichier, sur un port libre
const { url, arreter } = await demarrerServeur();
// Alice a un agenda ; Bob sert à vérifier qu'on ne touche pas aux données des autres
let cookieAlice;
let cookieBob;
let agendaAlice;

before(async function () {
    cookieAlice = await creerUtilisateur(url);
    cookieBob = await creerUtilisateur(url);
    agendaAlice = await creerAgenda(url, cookieAlice);
});

after(function () {
    arreter();
});

// Crée une activité dans l'agenda d'Alice et renvoie l'activité créée
async function creerActivite(champs) {
    const response = await requete(url, "/api/agendas/" + agendaAlice.idAgenda + "/activites", {
        method: "POST",
        cookie: cookieAlice,
        body: { titre: "Cours de maths", debut: "2026-10-15T08:00:00Z", fin: "2026-10-15T10:00:00Z", ...champs }
    });
    return response.json();
}

describe("POST /api/agendas/:idAgenda/activites", function () {
    test("crée l'activité et la renvoie (201)", async function () {
        const response = await requete(url, "/api/agendas/" + agendaAlice.idAgenda + "/activites", {
            method: "POST",
            cookie: cookieAlice,
            body: { titre: "Réunion", debut: "2026-10-15T14:00:00+02:00", fin: "2026-10-15T15:00:00+02:00", lieu: "Salle 1" }
        });
        const activite = await response.json();

        assert.equal(response.status, 201);
        assert.equal(typeof activite.idActivite, "number");
        assert.equal(activite.idAgenda, agendaAlice.idAgenda);
        assert.equal(activite.titre, "Réunion");
        // Les dates sont enregistrées en UTC : 14h à Paris (+02:00) = 12h UTC
        assert.equal(activite.debut, "2026-10-15T12:00:00.000Z");
        assert.equal(activite.fin, "2026-10-15T13:00:00.000Z");
        assert.equal(activite.lieu, "Salle 1");
        assert.equal(activite.description, null);
    });

    test("refuse s'il manque le titre (400)", async function () {
        const response = await requete(url, "/api/agendas/" + agendaAlice.idAgenda + "/activites", {
            method: "POST",
            cookie: cookieAlice,
            body: { debut: "2026-10-15T08:00:00Z", fin: "2026-10-15T10:00:00Z" }
        });

        assert.equal(response.status, 400);
        assert.deepEqual(await response.json(), { erreur: "Champs manquants" });
    });

    test("refuse une date invalide (400)", async function () {
        const response = await requete(url, "/api/agendas/" + agendaAlice.idAgenda + "/activites", {
            method: "POST",
            cookie: cookieAlice,
            body: { titre: "Cours", debut: "pas une date", fin: "2026-10-15T10:00:00Z" }
        });

        assert.equal(response.status, 400);
        assert.deepEqual(await response.json(), { erreur: "Champs manquants" });
    });

    test("refuse une fin avant le début (400)", async function () {
        const response = await requete(url, "/api/agendas/" + agendaAlice.idAgenda + "/activites", {
            method: "POST",
            cookie: cookieAlice,
            body: { titre: "Cours", debut: "2026-10-15T10:00:00Z", fin: "2026-10-15T08:00:00Z" }
        });

        assert.equal(response.status, 400);
        assert.deepEqual(await response.json(), { erreur: "La fin doit être après le début" });
    });

    test("répond 404 dans l'agenda d'un autre utilisateur", async function () {
        const response = await requete(url, "/api/agendas/" + agendaAlice.idAgenda + "/activites", {
            method: "POST",
            cookie: cookieBob,
            body: { titre: "Intrus", debut: "2026-10-15T08:00:00Z", fin: "2026-10-15T10:00:00Z" }
        });

        assert.equal(response.status, 404);
        assert.deepEqual(await response.json(), { erreur: "Agenda introuvable" });
    });

    test("répond 401 sans être connecté", async function () {
        const response = await requete(url, "/api/agendas/" + agendaAlice.idAgenda + "/activites", {
            method: "POST",
            body: { titre: "Cours", debut: "2026-10-15T08:00:00Z", fin: "2026-10-15T10:00:00Z" }
        });

        assert.equal(response.status, 401);
    });
});

describe("GET /api/agendas/:idAgenda/activites", function () {
    let agenda;

    // Un agenda à part, pour savoir exactement quelles activités il contient
    before(async function () {
        agenda = await creerAgenda(url, cookieAlice, "Semaine");
        for (const [titre, debut, fin] of [
            ["Lundi", "2026-11-02T08:00:00Z", "2026-11-02T09:00:00Z"],
            ["Mercredi", "2026-11-04T08:00:00Z", "2026-11-04T09:00:00Z"],
            ["Semaine suivante", "2026-11-10T08:00:00Z", "2026-11-10T09:00:00Z"]
        ]) {
            await requete(url, "/api/agendas/" + agenda.idAgenda + "/activites", {
                method: "POST",
                cookie: cookieAlice,
                body: { titre: titre, debut: debut, fin: fin }
            });
        }
    });

    test("renvoie seulement les activités de la période demandée", async function () {
        const response = await requete(url,
            "/api/agendas/" + agenda.idAgenda + "/activites?start=2026-11-02T00:00:00Z&end=2026-11-09T00:00:00Z",
            { cookie: cookieAlice });
        const activites = await response.json();

        assert.equal(response.status, 200);
        assert.deepEqual(activites.map(function (activite) { return activite.titre; }).sort(), ["Lundi", "Mercredi"]);
    });

    test("renvoie une activité qui déborde sur le début de la période", async function () {
        // Lundi 8h-9h : la période commence à 8h30, l'activité est en partie dedans
        const response = await requete(url,
            "/api/agendas/" + agenda.idAgenda + "/activites?start=2026-11-02T08:30:00Z&end=2026-11-02T12:00:00Z",
            { cookie: cookieAlice });

        assert.deepEqual((await response.json()).map(function (activite) { return activite.titre; }), ["Lundi"]);
    });

    test("refuse une période absente ou invalide (400)", async function () {
        const response = await requete(url, "/api/agendas/" + agenda.idAgenda + "/activites", { cookie: cookieAlice });

        assert.equal(response.status, 400);
        assert.deepEqual(await response.json(), { erreur: "Période invalide" });
    });

    test("répond 404 pour l'agenda d'un autre utilisateur", async function () {
        const response = await requete(url,
            "/api/agendas/" + agenda.idAgenda + "/activites?start=2026-11-02T00:00:00Z&end=2026-11-09T00:00:00Z",
            { cookie: cookieBob });

        assert.equal(response.status, 404);
        assert.deepEqual(await response.json(), { erreur: "Agenda introuvable" });
    });
});

describe("PUT /api/activites/:idActivite", function () {
    test("modifie l'activité et la renvoie", async function () {
        const activite = await creerActivite();

        const response = await requete(url, "/api/activites/" + activite.idActivite, {
            method: "PUT",
            cookie: cookieAlice,
            body: { titre: "Cours déplacé", debut: "2026-10-16T08:00:00Z", fin: "2026-10-16T11:00:00Z", description: "Salle B" }
        });
        const modifiee = await response.json();

        assert.equal(response.status, 200);
        assert.equal(modifiee.idActivite, activite.idActivite);
        assert.equal(modifiee.titre, "Cours déplacé");
        assert.equal(modifiee.debut, "2026-10-16T08:00:00.000Z");
        assert.equal(modifiee.fin, "2026-10-16T11:00:00.000Z");
        assert.equal(modifiee.description, "Salle B");
    });

    test("refuse une fin avant le début (400)", async function () {
        const activite = await creerActivite();

        const response = await requete(url, "/api/activites/" + activite.idActivite, {
            method: "PUT",
            cookie: cookieAlice,
            body: { titre: "Cours", debut: "2026-10-16T11:00:00Z", fin: "2026-10-16T08:00:00Z" }
        });

        assert.equal(response.status, 400);
        assert.deepEqual(await response.json(), { erreur: "La fin doit être après le début" });
    });

    test("répond 404 pour l'activité d'un autre utilisateur, sans la modifier", async function () {
        const activite = await creerActivite({ titre: "Pas touche" });

        const response = await requete(url, "/api/activites/" + activite.idActivite, {
            method: "PUT",
            cookie: cookieBob,
            body: { titre: "Modifié par Bob", debut: "2026-10-16T08:00:00Z", fin: "2026-10-16T09:00:00Z" }
        });

        assert.equal(response.status, 404);
        assert.deepEqual(await response.json(), { erreur: "Activité introuvable" });
        // Alice retrouve son activité telle quelle
        const liste = await requete(url,
            "/api/agendas/" + agendaAlice.idAgenda + "/activites?start=2026-10-15T00:00:00Z&end=2026-10-16T00:00:00Z",
            { cookie: cookieAlice });
        const titres = (await liste.json()).map(function (a) { return a.titre; });
        assert.ok(titres.includes("Pas touche"));
        assert.ok(!titres.includes("Modifié par Bob"));
    });

    test("répond 404 pour une activité qui n'existe pas", async function () {
        const response = await requete(url, "/api/activites/999999", {
            method: "PUT",
            cookie: cookieAlice,
            body: { titre: "Cours", debut: "2026-10-16T08:00:00Z", fin: "2026-10-16T09:00:00Z" }
        });

        assert.equal(response.status, 404);
    });

    test("refuse s'il manque le titre (400)", async function () {
        const activite = await creerActivite();

        const response = await requete(url, "/api/activites/" + activite.idActivite, {
            method: "PUT",
            cookie: cookieAlice,
            body: { debut: "2026-10-16T08:00:00Z", fin: "2026-10-16T09:00:00Z" }
        });

        assert.equal(response.status, 400);
        assert.deepEqual(await response.json(), { erreur: "Champs manquants" });
    });

    test("répond 401 sans être connecté", async function () {
        const activite = await creerActivite();

        const response = await requete(url, "/api/activites/" + activite.idActivite, {
            method: "PUT",
            body: { titre: "Cours", debut: "2026-10-16T08:00:00Z", fin: "2026-10-16T09:00:00Z" }
        });

        assert.equal(response.status, 401);
    });
});

describe("DELETE /api/activites/:idActivite", function () {
    test("supprime l'activité (204), une deuxième suppression répond 404", async function () {
        const activite = await creerActivite();

        const response = await requete(url, "/api/activites/" + activite.idActivite, {
            method: "DELETE",
            cookie: cookieAlice
        });
        assert.equal(response.status, 204);

        const encore = await requete(url, "/api/activites/" + activite.idActivite, {
            method: "DELETE",
            cookie: cookieAlice
        });
        assert.equal(encore.status, 404);
    });

    test("répond 404 pour l'activité d'un autre utilisateur", async function () {
        const activite = await creerActivite();

        const response = await requete(url, "/api/activites/" + activite.idActivite, {
            method: "DELETE",
            cookie: cookieBob
        });

        assert.equal(response.status, 404);
        assert.deepEqual(await response.json(), { erreur: "Activité introuvable" });
    });

    test("répond 401 sans être connecté", async function () {
        const activite = await creerActivite();

        const response = await requete(url, "/api/activites/" + activite.idActivite, { method: "DELETE" });

        assert.equal(response.status, 401);
    });
});

describe("Répétition d'une activité (POST / PUT)", function () {
    test("crée une série et renvoie frequence + finRecurrence", async function () {
        const activite = await creerActivite({ frequence: "hebdomadaire", finRecurrence: "2026-12-31" });

        assert.equal(activite.frequence, "hebdomadaire");
        assert.equal(activite.finRecurrence, "2026-12-31");
    });

    test("crée une série sans date de fin (finRecurrence null)", async function () {
        const activite = await creerActivite({ frequence: "quotidien" });

        assert.equal(activite.frequence, "quotidien");
        assert.equal(activite.finRecurrence, null);
    });

    test("une activité sans répétition a frequence et finRecurrence à null", async function () {
        const activite = await creerActivite();

        assert.equal(activite.frequence, null);
        assert.equal(activite.finRecurrence, null);
    });

    test("refuse une fréquence inconnue (400)", async function () {
        const response = await requete(url, "/api/agendas/" + agendaAlice.idAgenda + "/activites", {
            method: "POST",
            cookie: cookieAlice,
            body: { titre: "Cours", debut: "2026-10-15T08:00:00Z", fin: "2026-10-15T10:00:00Z", frequence: "annuel" }
        });

        assert.equal(response.status, 400);
        assert.deepEqual(await response.json(), { erreur: "Répétition invalide" });
    });

    test("refuse une date de fin de répétition mal formée (400)", async function () {
        const response = await requete(url, "/api/agendas/" + agendaAlice.idAgenda + "/activites", {
            method: "POST",
            cookie: cookieAlice,
            body: { titre: "Cours", debut: "2026-10-15T08:00:00Z", fin: "2026-10-15T10:00:00Z", frequence: "hebdomadaire", finRecurrence: "31-12-2026" }
        });

        assert.equal(response.status, 400);
        assert.deepEqual(await response.json(), { erreur: "Date de fin de répétition invalide" });
    });

    test("refuse une date de fin avant le début (400)", async function () {
        const response = await requete(url, "/api/agendas/" + agendaAlice.idAgenda + "/activites", {
            method: "POST",
            cookie: cookieAlice,
            body: { titre: "Cours", debut: "2026-10-15T08:00:00Z", fin: "2026-10-15T10:00:00Z", frequence: "hebdomadaire", finRecurrence: "2026-10-14" }
        });

        assert.equal(response.status, 400);
        assert.deepEqual(await response.json(), { erreur: "La répétition doit finir après le début" });
    });

    test("un PUT ajoute une répétition à une activité existante", async function () {
        const activite = await creerActivite();

        const response = await requete(url, "/api/activites/" + activite.idActivite, {
            method: "PUT",
            cookie: cookieAlice,
            body: { titre: "Cours", debut: "2026-10-15T08:00:00Z", fin: "2026-10-15T10:00:00Z", frequence: "mensuel", finRecurrence: "2027-06-30" }
        });
        const modifiee = await response.json();

        assert.equal(response.status, 200);
        assert.equal(modifiee.frequence, "mensuel");
        assert.equal(modifiee.finRecurrence, "2027-06-30");
    });

    test("un PUT sans frequence retire la répétition", async function () {
        const activite = await creerActivite({ frequence: "hebdomadaire", finRecurrence: "2026-12-31" });

        const response = await requete(url, "/api/activites/" + activite.idActivite, {
            method: "PUT",
            cookie: cookieAlice,
            body: { titre: "Cours", debut: "2026-10-15T08:00:00Z", fin: "2026-10-15T10:00:00Z" }
        });
        const modifiee = await response.json();

        assert.equal(response.status, 200);
        assert.equal(modifiee.frequence, null);
        assert.equal(modifiee.finRecurrence, null);
    });
});

describe("GET : séries récurrentes qui touchent la période", function () {
    let agenda;

    // Un agenda à part : une activité simple et deux séries hebdomadaires, l'une finie, l'autre sans fin
    before(async function () {
        agenda = await creerAgenda(url, cookieAlice, "Récurrences");
        // Activité simple le lundi 2 novembre
        await requete(url, "/api/agendas/" + agenda.idAgenda + "/activites", {
            method: "POST",
            cookie: cookieAlice,
            body: { titre: "Simple", debut: "2026-11-02T08:00:00Z", fin: "2026-11-02T09:00:00Z" }
        });
        // Série sans fin commençant le lundi 2 novembre
        await requete(url, "/api/agendas/" + agenda.idAgenda + "/activites", {
            method: "POST",
            cookie: cookieAlice,
            body: { titre: "Série sans fin", debut: "2026-11-02T08:00:00Z", fin: "2026-11-02T09:00:00Z", frequence: "hebdomadaire" }
        });
        // Série qui s'arrête le 5 novembre
        await requete(url, "/api/agendas/" + agenda.idAgenda + "/activites", {
            method: "POST",
            cookie: cookieAlice,
            body: { titre: "Série finie", debut: "2026-11-02T08:00:00Z", fin: "2026-11-02T09:00:00Z", frequence: "hebdomadaire", finRecurrence: "2026-11-05" }
        });
    });

    test("renvoie une série dont la première occurrence précède la période mais qui se répète dedans", async function () {
        // Période trois semaines après le début : la série sans fin doit remonter, pas l'activité simple
        const response = await requete(url,
            "/api/agendas/" + agenda.idAgenda + "/activites?start=2026-11-23T00:00:00Z&end=2026-11-30T00:00:00Z",
            { cookie: cookieAlice });
        const titres = (await response.json()).map(function (activite) { return activite.titre; });

        assert.ok(titres.includes("Série sans fin"));
        assert.ok(!titres.includes("Simple"));
    });

    test("ne renvoie pas une série dont la date de fin est déjà passée", async function () {
        const response = await requete(url,
            "/api/agendas/" + agenda.idAgenda + "/activites?start=2026-11-23T00:00:00Z&end=2026-11-30T00:00:00Z",
            { cookie: cookieAlice });
        const titres = (await response.json()).map(function (activite) { return activite.titre; });

        assert.ok(!titres.includes("Série finie"));
    });
});

describe("GET /api/activites/recherche", function () {
    let cookieRecherche;
    let agendaTravail;
    let agendaPerso;
    let agendaBob;

    before(async function () {
        cookieRecherche = await creerUtilisateur(url);
        agendaTravail = await creerAgenda(url, cookieRecherche, "Travail");
        agendaPerso = await creerAgenda(url, cookieRecherche, "Perso");
        agendaBob = await creerAgenda(url, cookieBob, "Agenda Bob");

        // Activités de l'utilisateur de test sur deux agendas différents
        await requete(url, "/api/agendas/" + agendaTravail.idAgenda + "/activites", {
            method: "POST",
            cookie: cookieRecherche,
            body: {
                titre: "Réunion équipe",
                debut: "2026-11-10T09:00:00Z",
                fin: "2026-11-10T10:00:00Z",
                lieu: "Salle A",
                description: "Point hebdomadaire"
            }
        });
        await requete(url, "/api/agendas/" + agendaTravail.idAgenda + "/activites", {
            method: "POST",
            cookie: cookieRecherche,
            body: {
                titre: "Déjeuner client",
                debut: "2026-11-12T12:00:00Z",
                fin: "2026-11-12T13:30:00Z",
                lieu: "Bistrot",
                description: "Préparation Réunion"
            }
        });
        await requete(url, "/api/agendas/" + agendaPerso.idAgenda + "/activites", {
            method: "POST",
            cookie: cookieRecherche,
            body: {
                titre: "Dentiste",
                debut: "2026-11-11T14:00:00Z",
                fin: "2026-11-11T15:00:00Z",
                lieu: "Cabinet Lyon",
                description: "Contrôle annuel"
            }
        });

        // Activité de Bob (ne doit jamais remonter)
        await requete(url, "/api/agendas/" + agendaBob.idAgenda + "/activites", {
            method: "POST",
            cookie: cookieBob,
            body: {
                titre: "Réunion secrète",
                debut: "2026-11-10T09:00:00Z",
                fin: "2026-11-10T10:00:00Z"
            }
        });
    });

    test("renvoie toutes les activités accessibles triées par début sans filtre", async function () {
        const response = await requete(url, "/api/activites/recherche", { cookie: cookieRecherche });
        const activites = await response.json();

        assert.equal(response.status, 200);
        assert.deepEqual(
            activites.map(function (a) { return a.titre; }),
            ["Réunion équipe", "Dentiste", "Déjeuner client"]
        );
    });

    test("filtre par mot-clé q dans le titre, le lieu ou la description", async function () {
        const repMot = await requete(url, "/api/activites/recherche?q=Réunion", { cookie: cookieRecherche });
        assert.deepEqual(
            (await repMot.json()).map(function (a) { return a.titre; }),
            ["Réunion équipe", "Déjeuner client"]
        );

        const repLieu = await requete(url, "/api/activites/recherche?q=lyon", { cookie: cookieRecherche });
        assert.deepEqual(
            (await repLieu.json()).map(function (a) { return a.titre; }),
            ["Dentiste"]
        );
    });

    test("filtre sur un ou plusieurs idAgenda", async function () {
        const repUn = await requete(
            url,
            `/api/activites/recherche?idAgenda=${agendaPerso.idAgenda}`,
            { cookie: cookieRecherche }
        );
        assert.deepEqual(
            (await repUn.json()).map(function (a) { return a.titre; }),
            ["Dentiste"]
        );

        const repPlusieurs = await requete(
            url,
            `/api/activites/recherche?idAgenda=${agendaTravail.idAgenda}&idAgenda=${agendaPerso.idAgenda}`,
            { cookie: cookieRecherche }
        );
        assert.equal((await repPlusieurs.json()).length, 3);
    });

    test("filtre par période [start, end[ en gardant les activités qui chevauchent", async function () {
        const response = await requete(
            url,
            "/api/activites/recherche?start=2026-11-10T09:30:00Z&end=2026-11-11T14:30:00Z",
            { cookie: cookieRecherche }
        );

        assert.deepEqual(
            (await response.json()).map(function (a) { return a.titre; }),
            ["Réunion équipe", "Dentiste"]
        );
    });

    test("renvoie [] si l'utilisateur n'a aucun agenda accessible", async function () {
        const cookieSansAgenda = await creerUtilisateur(url);
        const response = await requete(url, "/api/activites/recherche", { cookie: cookieSansAgenda });

        assert.equal(response.status, 200);
        assert.deepEqual(await response.json(), []);
    });

    test("répond 404 si un idAgenda demandé appartient à un autre utilisateur", async function () {
        const response = await requete(
            url,
            `/api/activites/recherche?idAgenda=${agendaBob.idAgenda}`,
            { cookie: cookieRecherche }
        );

        assert.equal(response.status, 404);
        assert.deepEqual(await response.json(), { erreur: "Agenda introuvable" });
    });

    test("refuse une période invalide (400)", async function () {
        const response = await requete(url, "/api/activites/recherche?start=invalide", { cookie: cookieRecherche });

        assert.equal(response.status, 400);
        assert.deepEqual(await response.json(), { erreur: "Période invalide" });
    });

    test("répond 401 sans être connecté", async function () {
        const response = await requete(url, "/api/activites/recherche");

        assert.equal(response.status, 401);
    });
});

describe("GET /api/activites/recherche : filtre de dates", function () {
    let cookieDates;

    // Renvoie les titres trouvés par la recherche pour la période donnée
    async function titresTrouves(periode) {
        const response = await requete(url, "/api/activites/recherche?" + periode, { cookie: cookieDates });
        const activites = await response.json();
        return activites.map(function (a) { return a.titre; });
    }

    before(async function () {
        cookieDates = await creerUtilisateur(url);
        const agenda = await creerAgenda(url, cookieDates, "Dates");
        const routeActivites = "/api/agendas/" + agenda.idAgenda + "/activites";

        // Sport chaque lundi depuis le 07/09/2026
        await requete(url, routeActivites, {
            method: "POST",
            cookie: cookieDates,
            body: {
                titre: "Sport",
                debut: "2026-09-07T16:00:00Z",
                fin: "2026-09-07T17:00:00Z",
                frequence: "hebdomadaire"
            }
        });
        // Série terminée fin octobre : ne doit plus sortir en décembre
        await requete(url, routeActivites, {
            method: "POST",
            cookie: cookieDates,
            body: {
                titre: "Piscine",
                debut: "2026-09-08T18:00:00Z",
                fin: "2026-09-08T19:00:00Z",
                frequence: "hebdomadaire",
                finRecurrence: "2026-10-31"
            }
        });
        await requete(url, routeActivites, {
            method: "POST",
            cookie: cookieDates,
            body: { titre: "Concert", debut: "2026-12-20T15:00:00Z", fin: "2026-12-20T16:00:00Z" }
        });
        await requete(url, routeActivites, {
            method: "POST",
            cookie: cookieDates,
            body: { titre: "Anniversaire", debut: "2026-12-20", fin: "2026-12-21", journeeEntiere: true }
        });
    });

    test("trouve une activité récurrente commencée avant la période", async function () {
        const titres = await titresTrouves("start=2026-12-01&end=2026-12-31");

        assert.ok(titres.includes("Sport"));
        assert.ok(!titres.includes("Piscine"));
    });

    test("inclut le dernier jour de la période", async function () {
        const titres = await titresTrouves("start=2026-12-15&end=2026-12-20");

        assert.ok(titres.includes("Concert"));
        assert.ok(titres.includes("Anniversaire"));
    });

    test("gère une période d'un seul jour", async function () {
        assert.deepEqual(await titresTrouves("start=2026-12-20&end=2026-12-20"), ["Anniversaire", "Concert"]);
        // Le 21/12 est un lundi : seule l'occurrence du Sport tombe ce jour-là
        assert.deepEqual(await titresTrouves("start=2026-12-21&end=2026-12-21"), ["Sport"]);
        assert.deepEqual(await titresTrouves("start=2026-12-22&end=2026-12-22"), []);
    });
});
describe("Activité sur la journée entière", function () {
    test("crée une activité journée entière avec des dates sans heure", async function () {
        const activite = await creerActivite({ debut: "2026-10-15", fin: "2026-10-16", journeeEntiere: true });

        assert.equal(activite.journeeEntiere, true);
        assert.equal(activite.debut, "2026-10-15");
        assert.equal(activite.fin, "2026-10-16");
    });

    test("une activité normale a journeeEntiere à false", async function () {
        const activite = await creerActivite();

        assert.equal(activite.journeeEntiere, false);
    });

    test("refuse une date avec heure en journée entière (400)", async function () {
        const response = await requete(url, "/api/agendas/" + agendaAlice.idAgenda + "/activites", {
            method: "POST",
            cookie: cookieAlice,
            body: { titre: "Congé", debut: "2026-10-15T08:00:00Z", fin: "2026-10-16", journeeEntiere: true }
        });

        assert.equal(response.status, 400);
        assert.deepEqual(await response.json(), { erreur: "Champs manquants" });
    });

    test("refuse une date qui n'existe pas (400)", async function () {
        const response = await requete(url, "/api/agendas/" + agendaAlice.idAgenda + "/activites", {
            method: "POST",
            cookie: cookieAlice,
            body: { titre: "Congé", debut: "2026-02-30", fin: "2026-03-01", journeeEntiere: true }
        });

        assert.equal(response.status, 400);
    });

    test("refuse une fin égale au début (la fin est exclue) (400)", async function () {
        const response = await requete(url, "/api/agendas/" + agendaAlice.idAgenda + "/activites", {
            method: "POST",
            cookie: cookieAlice,
            body: { titre: "Congé", debut: "2026-10-15", fin: "2026-10-15", journeeEntiere: true }
        });

        assert.equal(response.status, 400);
        assert.deepEqual(await response.json(), { erreur: "La fin doit être après le début" });
    });

    test("un PUT passe une activité en journée entière, puis la remet avec des heures", async function () {
        const activite = await creerActivite();

        let response = await requete(url, "/api/activites/" + activite.idActivite, {
            method: "PUT",
            cookie: cookieAlice,
            body: { titre: "Cours", debut: "2026-10-15", fin: "2026-10-16", journeeEntiere: true }
        });
        let modifiee = await response.json();
        assert.equal(response.status, 200);
        assert.equal(modifiee.journeeEntiere, true);
        assert.equal(modifiee.debut, "2026-10-15");

        response = await requete(url, "/api/activites/" + activite.idActivite, {
            method: "PUT",
            cookie: cookieAlice,
            body: { titre: "Cours", debut: "2026-10-15T08:00:00Z", fin: "2026-10-15T10:00:00Z" }
        });
        modifiee = await response.json();
        assert.equal(modifiee.journeeEntiere, false);
        assert.equal(modifiee.debut, "2026-10-15T08:00:00.000Z");
    });

    test("marche avec la répétition", async function () {
        const activite = await creerActivite({
            debut: "2026-10-15", fin: "2026-10-16", journeeEntiere: true,
            frequence: "hebdomadaire", finRecurrence: "2026-12-31"
        });

        assert.equal(activite.journeeEntiere, true);
        assert.equal(activite.frequence, "hebdomadaire");
    });

    test("GET et recherche renvoient journeeEntiere", async function () {
        const agenda = await creerAgenda(url, cookieAlice, "Journées");
        await requete(url, "/api/agendas/" + agenda.idAgenda + "/activites", {
            method: "POST",
            cookie: cookieAlice,
            body: { titre: "Séminaire annuel", debut: "2026-11-24", fin: "2026-11-26", journeeEntiere: true }
        });

        let response = await requete(url,
            "/api/agendas/" + agenda.idAgenda + "/activites?start=2026-11-23T00:00:00Z&end=2026-11-30T00:00:00Z",
            { cookie: cookieAlice });
        let activites = await response.json();
        assert.equal(activites.length, 1);
        assert.equal(activites[0].journeeEntiere, true);

        response = await requete(url, "/api/activites/recherche?q=Séminaire&idAgenda=" + agenda.idAgenda, { cookie: cookieAlice });
        activites = await response.json();
        assert.equal(activites.length, 1);
        assert.equal(activites[0].journeeEntiere, true);
    });
});
