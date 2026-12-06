import { describe, test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import {
    chargerPartagesEnAttente,
    repondrePartage,
    mettreAJourBadge,
    creerCartePartage,
    afficherListePartages,
    initPartagesInbox
} from "../client/js/partagesInbox.js";

// Fabrique un élément DOM minimaliste pour exécuter le code front sous Node
function creerElementMock(tagName, id = null) {
    const listeners = {};
    const attributes = {};
    const children = [];
    const classes = new Set();

    const el = {
        tagName: tagName.toUpperCase(),
        id,
        hidden: false,
        disabled: false,
        textContent: "",
        style: {},
        children,
        focused: false,
        classList: {
            add: (...cls) => cls.forEach((c) => classes.add(c)),
            remove: (...cls) => cls.forEach((c) => classes.delete(c)),
            contains: (c) => classes.has(c)
        },
        set className(val) {
            classes.clear();
            String(val).split(/\s+/).filter(Boolean).forEach((c) => classes.add(c));
        },
        get className() {
            return [...classes].join(" ");
        },
        set innerHTML(val) {
            if (val === "") children.length = 0;
        },
        append(...nodes) {
            children.push(...nodes);
        },
        appendChild(node) {
            children.push(node);
            return node;
        },
        setAttribute(name, value) {
            attributes[name] = String(value);
        },
        getAttribute(name) {
            return attributes[name] ?? null;
        },
        addEventListener(type, fn) {
            listeners[type] = listeners[type] || [];
            listeners[type].push(fn);
        },
        async dispatchEvent(event) {
            event.target = el;
            event.stopPropagation = event.stopPropagation || (() => {});
            for (const fn of listeners[event.type] || []) {
                await fn(event);
            }
        },
        focus() {
            el.focused = true;
        }
    };
    return el;
}

describe("Front Inbox partages (client/js/partagesInbox.js)", function () {
    let ancienDocument;
    let ancienneLocation;
    let elementsById;
    let menuProfil;
    let docListeners;

    const exemplePartages = [
        {
            idAgenda: 10,
            nomAgenda: "Équipe Projet",
            couleur: "#2563eb",
            droit: "ecriture",
            proprietaire: { idUtilisateur: 2, nom: "Alice", email: "alice@exemple.fr" }
        },
        {
            idAgenda: 11,
            nomAgenda: "Congés",
            couleur: "#16a34a",
            droit: "lecture",
            proprietaire: { idUtilisateur: 3, nom: "Bob", email: "bob@exemple.fr" }
        }
    ];

    beforeEach(function () {
        ancienDocument = globalThis.document;
        ancienneLocation = globalThis.location;
        docListeners = {};

        const bouton = creerElementMock("button", "bouton_inbox");
        const menu = creerElementMock("div", "menu_inbox");
        menu.hidden = true;
        const badge = creerElementMock("span", "inbox_badge");
        badge.hidden = true;
        const liste = creerElementMock("div", "inbox_liste");
        const erreur = creerElementMock("p", "inbox_erreur");
        erreur.hidden = true;
        menuProfil = creerElementMock("div", "menu_profil");

        elementsById = {
            bouton_inbox: bouton,
            menu_inbox: menu,
            inbox_badge: badge,
            inbox_liste: liste,
            inbox_erreur: erreur
        };

        globalThis.location = { href: "https://localhost:3000/" };
        globalThis.document = {
            body: creerElementMock("body"),
            createElement: (tag) => creerElementMock(tag),
            getElementById: (id) => elementsById[id] ?? null,
            querySelector: (sel) => (sel === ".menu_profil" ? menuProfil : null),
            addEventListener(type, fn) {
                docListeners[type] = docListeners[type] || [];
                docListeners[type].push(fn);
            },
            async dispatchEvent(event) {
                for (const fn of docListeners[event.type] || []) {
                    await fn(event);
                }
            }
        };
    });

    afterEach(function () {
        globalThis.document = ancienDocument;
        globalThis.location = ancienneLocation;
    });

    // --- 1. Appels API ---

    test("chargerPartagesEnAttente renvoie les invitations sur 200", async function () {
        const fauxFetch = async (url, options) => {
            assert.equal(url, "/api/partages/en-attente");
            assert.equal(options.credentials, "include");
            return { ok: true, status: 200, json: async () => exemplePartages };
        };

        const resultat = await chargerPartagesEnAttente(fauxFetch);
        assert.deepEqual(resultat, exemplePartages);
    });

    test("chargerPartagesEnAttente redirige vers /login sur 401", async function () {
        const fauxFetch = async () => ({ ok: false, status: 401, json: async () => ({}) });

        const resultat = await chargerPartagesEnAttente(fauxFetch);
        assert.equal(resultat, null);
        assert.equal(globalThis.location.href, "/login");
    });

    test("repondrePartage envoie un PATCH avec 'accepte' ou 'refuse'", async function () {
        let dernierAppel = null;
        const fauxFetch = async (url, options) => {
            dernierAppel = { url, options };
            return { ok: true, status: 200, json: async () => ({ idAgenda: 10, etat: "refuse" }) };
        };

        const res = await repondrePartage(10, "refuse", fauxFetch);
        assert.equal(dernierAppel.url, "/api/agendas/10/partages/moi");
        assert.equal(dernierAppel.options.method, "PATCH");
        assert.equal(dernierAppel.options.body, JSON.stringify({ etat: "refuse" }));
        assert.equal(res.etat, "refuse");
    });

    test("repondrePartage lève une erreur avec le message serveur sur 409", async function () {
        const fauxFetch = async () => ({
            ok: false,
            status: 409,
            json: async () => ({ erreur: "Ce partage a déjà été accepté" })
        });

        await assert.rejects(
            () => repondrePartage(10, "refuse", fauxFetch),
            { message: "Ce partage a déjà été accepté" }
        );
    });

    // --- 2. Badge et rendu DOM ---

    test("mettreAJourBadge gère 0, un compteur normal et le plafond 9+", function () {
        const { inbox_badge: badge, bouton_inbox: bouton } = elementsById;

        mettreAJourBadge(badge, bouton, 0);
        assert.equal(badge.hidden, true);
        assert.equal(bouton.getAttribute("aria-label"), "Invitations d'agendas");

        mettreAJourBadge(badge, bouton, 2);
        assert.equal(badge.hidden, false);
        assert.equal(badge.textContent, "2");
        assert.equal(bouton.getAttribute("aria-label"), "Invitations d'agendas (2 en attente)");

        mettreAJourBadge(badge, bouton, 15);
        assert.equal(badge.textContent, "9+");
    });

    test("creerCartePartage affiche les infos et désactive les boutons au clic", async function () {
        let reponseRecue = null;
        const carte = creerCartePartage(exemplePartages[0], async (partage, etat) => {
            reponseRecue = { idAgenda: partage.idAgenda, etat };
        });

        const [titreLigne, details, actions] = carte.children;
        const [pastille, nom] = titreLigne.children;
        const [btnAccepter, btnRefuser] = actions.children;

        assert.equal(pastille.style.backgroundColor, "#2563eb");
        assert.equal(nom.textContent, "Équipe Projet");
        assert.match(details.textContent, /Alice.*alice@exemple\.fr.*Lecture et écriture/);

        await btnAccepter.dispatchEvent({ type: "click" });
        assert.equal(btnAccepter.disabled, true);
        assert.equal(btnRefuser.disabled, true);
        assert.deepEqual(reponseRecue, { idAgenda: 10, etat: "accepte" });
    });

    test("afficherListePartages affiche un message vide quand il n'y a aucune invitation", function () {
        const { inbox_liste: liste, inbox_badge: badge, bouton_inbox: bouton } = elementsById;

        afficherListePartages(liste, badge, bouton, [], () => {});
        assert.equal(badge.hidden, true);
        assert.equal(liste.children.length, 1);
        assert.equal(liste.children[0].textContent, "Aucune invitation en attente.");
    });

    // --- 3. Cycle complet initPartagesInbox ---

    test("initPartagesInbox ignore les pages login et register", async function () {
        let nbAppels = 0;
        document.body.classList.add("login");

        initPartagesInbox(null, async () => {
            nbAppels += 1;
            return { ok: true, status: 200, json: async () => [] };
        });

        await new Promise((r) => setImmediate(r));
        assert.equal(nbAppels, 0);
    });

    test("initPartagesInbox charge les invitations, gère ouverture/fermeture et acceptation", async function () {
        let invitationsServeur = structuredClone(exemplePartages);
        const acceptes = [];

        const fauxFetch = async (url, options = {}) => {
            if (url === "/api/partages/en-attente") {
                return { ok: true, status: 200, json: async () => invitationsServeur };
            }
            if (url === "/api/agendas/10/partages/moi" && options.method === "PATCH") {
                invitationsServeur = invitationsServeur.filter((p) => p.idAgenda !== 10);
                return { ok: true, status: 200, json: async () => ({ idAgenda: 10, etat: "accepte" }) };
            }
            throw new Error("URL inattendue : " + url);
        };

        initPartagesInbox(async (partage) => {
            acceptes.push(partage.idAgenda);
        }, fauxFetch);

        // Attend le chargement initial
        await new Promise((r) => setImmediate(r));
        assert.equal(elementsById.inbox_badge.textContent, "2");
        assert.equal(elementsById.inbox_badge.hidden, false);
        assert.equal(elementsById.inbox_liste.children.length, 2);

        // Ouverture du menu au clic sur la pastille (ferme le menu profil)
        menuProfil.hidden = false;
        await elementsById.bouton_inbox.dispatchEvent({ type: "click" });
        await new Promise((r) => setImmediate(r));
        assert.equal(elementsById.menu_inbox.hidden, false);
        assert.equal(menuProfil.hidden, true);

        // Clic sur "Accepter" sur la première carte
        const btnAccepter = elementsById.inbox_liste.children[0].children[2].children[0];
        await btnAccepter.dispatchEvent({ type: "click" });

        assert.deepEqual(acceptes, [10]);
        assert.equal(elementsById.inbox_badge.textContent, "1");
        assert.equal(elementsById.inbox_liste.children.length, 1);

        // Fermeture via la touche Échap
        await document.dispatchEvent({ type: "keydown", key: "Escape" });
        assert.equal(elementsById.menu_inbox.hidden, true);
        assert.equal(elementsById.bouton_inbox.focused, true);
    });
});