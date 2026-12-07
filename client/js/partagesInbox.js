// Correspondance entre les droits enregistrés en base et leur libellé affiché à l'utilisateur
const LIBELLES_DROIT = {
    lecture: "Lecture seule",
    ecriture: "Lecture et écriture"
};

/**
 * Récupère la liste des partages en attente pour l'utilisateur connecté.
 * @param {Function} [fetchFn=globalThis.fetch] Fonction HTTP (injectable dans les tests unitaires)
 */
export async function chargerPartagesEnAttente(fetchFn = globalThis.fetch) {
    const response = await fetchFn("/api/partages/en-attente", {
        credentials: "include"
    });

    // Session expirée ou non authentifiée : redirection vers la page de connexion
    if (response.status === 401) {
        globalThis.location.href = "/login";
        return null;
    }

    const data = await response.json();
    if (!response.ok) {
        throw new Error(data.erreur || "Impossible de charger les invitations");
    }
    return data;
}

/**
 * Envoie la décision de l'utilisateur ('accepte' ou 'refuse') pour une invitation.
 */
export async function repondrePartage(idAgenda, etat, fetchFn = globalThis.fetch) {
    const response = await fetchFn(`/api/agendas/${idAgenda}/partages/moi`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ etat })
    });

    if (response.status === 401) {
        globalThis.location.href = "/login";
        return null;
    }

    const data = await response.json();
    if (!response.ok) {
        throw new Error(data.erreur || "Impossible de traiter l'invitation");
    }
    return data;
}

/**
 * Met à jour le compteur numérique de la pastille et le libellé d'accessibilité du bouton.
 */
export function mettreAJourBadge(badgeEl, boutonEl, nbPartages) {
    // Plafonne l'affichage à "9+" pour ne pas déformer la pastille ronde
    badgeEl.textContent = nbPartages > 9 ? "9+" : String(nbPartages);
    // Masque complètement le badge lorsqu'il n'y a aucune invitation
    badgeEl.hidden = nbPartages === 0;

    boutonEl.setAttribute(
        "aria-label",
        nbPartages > 0
            ? `Invitations d'agendas (${nbPartages} en attente)`
            : "Invitations d'agendas"
    );
}

/**
 * Construit la carte DOM d'une invitation avec ses boutons Accepter et Refuser.
 */
export function creerCartePartage(partage, onRepondre) {
    const carte = document.createElement("div");
    carte.className = "inbox_item";

    // Ligne supérieure : pastille de couleur de l'agenda + nom de l'agenda
    const titreLigne = document.createElement("div");
    titreLigne.className = "inbox_item_titre";

    const pastilleCouleur = document.createElement("span");
    pastilleCouleur.className = "inbox_couleur";
    pastilleCouleur.style.backgroundColor = partage.couleur || "var(--primary)";

    const nomAgenda = document.createElement("strong");
    nomAgenda.textContent = partage.nomAgenda;
    titreLigne.append(pastilleCouleur, nomAgenda);

    // Ligne secondaire : identité du propriétaire et niveau de droit accordé
    const details = document.createElement("p");
    details.className = "inbox_item_details";
    const libelleDroit = LIBELLES_DROIT[partage.droit] || partage.droit;
    details.textContent = `Par ${partage.proprietaire.nom} (${partage.proprietaire.email}) · ${libelleDroit}`;

    // Zone des boutons d'action
    const actions = document.createElement("div");
    actions.className = "inbox_item_actions";

    const btnAccepter = document.createElement("button");
    btnAccepter.type = "button";
    btnAccepter.className = "inbox_btn_accepter";
    btnAccepter.textContent = "Accepter";

    const btnRefuser = document.createElement("button");
    btnRefuser.type = "button";
    btnRefuser.className = "inbox_btn_refuser";
    btnRefuser.textContent = "Refuser";

    // Désactive les deux boutons dès le clic pour éviter un double envoi pendant la requête
    const gererClic = async (etat) => {
        btnAccepter.disabled = true;
        btnRefuser.disabled = true;
        await onRepondre(partage, etat);
    };

    btnAccepter.addEventListener("click", () => gererClic("accepte"));
    btnRefuser.addEventListener("click", () => gererClic("refuse"));

    actions.append(btnAccepter, btnRefuser);
    carte.append(titreLigne, details, actions);
    return carte;
}

/**
 * Affiche toutes les invitations dans le panneau déroulant et synchronise le badge.
 */
export function afficherListePartages(listeEl, badgeEl, boutonEl, partages, onRepondre) {
    listeEl.innerHTML = "";
    mettreAJourBadge(badgeEl, boutonEl, partages.length);

    if (partages.length === 0) {
        const vide = document.createElement("p");
        vide.className = "inbox_vide";
        vide.textContent = "Aucune invitation en attente.";
        listeEl.appendChild(vide);
        return;
    }

    for (const partage of partages) {
        listeEl.appendChild(creerCartePartage(partage, onRepondre));
    }
}

/**
 * Initialise l'indicateur et le menu déroulant des partages dans l'en-tête.
 */
export function initPartagesInbox(onPartageAccepte = null, fetchFn = globalThis.fetch) {
    // Aucune requête API sur les pages publiques de connexion et d'inscription
    if (document.body.classList.contains("login") || document.body.classList.contains("register")) {
        return;
    }

    const bouton = document.getElementById("bouton_inbox");
    const menu = document.getElementById("menu_inbox");
    const badge = document.getElementById("inbox_badge");
    const listeEl = document.getElementById("inbox_liste");
    const erreurEl = document.getElementById("inbox_erreur");

    // Interrompt proprement si le composant n'est pas présent dans la page
    if (!bouton || !menu || !badge || !listeEl) return;

    let partages = [];

    const afficherErreur = (message) => {
        if (!erreurEl) return;
        erreurEl.textContent = message || "";
        erreurEl.hidden = !message;
    };

    const fermerMenu = () => {
        menu.hidden = true;
        bouton.setAttribute("aria-expanded", "false");
    };

    const ouvrirMenu = () => {
        // Ferme le menu profil s'il est ouvert afin d'éviter deux panneaux superposés
        const menuProfil = document.querySelector(".menu_profil");
        if (menuProfil) menuProfil.hidden = true;

        menu.hidden = false;
        bouton.setAttribute("aria-expanded", "true");
    };

    // Recharge la liste depuis le serveur et met à jour l'interface
    const rafraichir = async () => {
        try {
            afficherErreur("");
            const donnees = await chargerPartagesEnAttente(fetchFn);
            if (donnees !== null) {
                partages = donnees;
                afficherListePartages(listeEl, badge, bouton, partages, traiterReponse);
            }
        } catch (err) {
            afficherErreur(err.message);
        }
    };

    // Traite l'acceptation ou le refus d'une invitation puis met à jour la vue
    const traiterReponse = async (partage, etat) => {
        afficherErreur("");
        try {
            const resultat = await repondrePartage(partage.idAgenda, etat, fetchFn);
            if (resultat === null) return;

            // Retire immédiatement l'invitation traitée de la liste locale
            partages = partages.filter((p) => p.idAgenda !== partage.idAgenda);
            afficherListePartages(listeEl, badge, bouton, partages, traiterReponse);

            // Si l'agenda est accepté, notifie le reste de l'application pour recharger la liste et le calendrier
            if (etat === "accepte") {
                if (typeof onPartageAccepte === "function") {
                    await onPartageAccepte(partage);
                }
                document.dispatchEvent(new CustomEvent("partages:accepte", { detail: partage }));
            }
        } catch (err) {
            // En cas d'erreur (ex. partage déjà traité ou supprimé), réaffiche l'erreur et resynchronise la liste
            afficherErreur(err.message);
            await rafraichir();
        }
    };

    // Ouverture / fermeture au clic sur la pastille (rafraîchit les données à l'ouverture)
    bouton.addEventListener("click", (event) => {
        event.stopPropagation();
        if (menu.hidden) {
            ouvrirMenu();
            rafraichir();
        } else {
            fermerMenu();
        }
    });

    // Empêche un clic à l'intérieur du panneau de déclencher la fermeture globale
    menu.addEventListener("click", (event) => event.stopPropagation());

    // Ferme le panneau lors d'un clic n'importe où ailleurs sur la page
    document.addEventListener("click", () => {
        if (!menu.hidden) fermerMenu();
    });

    // Accessibilité clavier : fermeture avec la touche Échap et retour du focus sur le bouton
    document.addEventListener("keydown", (event) => {
        if (event.key === "Escape" && !menu.hidden) {
            fermerMenu();
            bouton.focus();
        }
    });

    // Chargement initial au démarrage de la page pour afficher le compteur sur la pastille
    rafraichir();

    // Rendu pour que la page puisse recharger les invitations quand le serveur prévient d'un changement
    return rafraichir;
}