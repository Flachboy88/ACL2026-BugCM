const API_URL = "/api/activites/recherche";
const DELAI_RECHERCHE_MS = 250;

const LIBELLES_FREQUENCE = {
    quotidien: "Tous les jours",
    hebdomadaire: "Toutes les semaines",
    mensuel: "Tous les mois"
};

let idActiviteSurlignee = null;

/**
 * Parse une date en évitant l'interprétation UTC par défaut des chaînes "YYYY-MM-DD"
 */
function parseDateLocale(valeur) {
    if (typeof valeur === "string" && /^\d{4}-\d{2}-\d{2}$/.test(valeur)) {
        return new Date(`${valeur}T00:00:00`);
    }
    return new Date(valeur);
}

/**
 * Formate le texte de récurrence d'une activité, ou renvoie "" si elle est ponctuelle
 */
function formaterRecurrence(act) {
    if (!act.frequence) return "";

    const libelle = LIBELLES_FREQUENCE[act.frequence] || act.frequence;
    if (!act.finRecurrence) {
        return `↻ ${libelle}`;
    }

    const dateFin = parseDateLocale(act.finRecurrence).toLocaleDateString("fr-FR");
    return `↻ ${libelle} (jusqu'au ${dateFin})`;
}

/**
 * Récupère les IDs des agendas sélectionnés dans le panneau latéral
 */
function getAgendasSelectionnes(agendaListEl) {
    if (!agendaListEl) return [];

    const ids = [];
    agendaListEl.querySelectorAll(".agenda").forEach((div) => {
        const cb = div.querySelector('input[type="checkbox"]');
        if (cb && cb.checked && /^\d+$/.test(div.id)) {
            ids.push(div.id);
        }
    });
    return ids;
}

/**
 * Appelle le backend et gère les codes de retour (200, 400, 401, 404)
 */
async function rechercherActivites({ q, start, end, idAgendas = [], signal }) {
    const params = new URLSearchParams();

    if (q && q.trim() !== "") {
        params.set("q", q.trim());
    }
    if (start) {
        params.set("start", parseDateLocale(start).toISOString());
    }
    if (end) {
        const finJournee = /^\d{4}-\d{2}-\d{2}$/.test(end)
            ? new Date(`${end}T23:59:59.999`)
            : new Date(end);
        params.set("end", finJournee.toISOString());
    }
    for (const id of idAgendas) {
        params.append("idAgenda", String(id));
    }

    const queryString = params.toString();
    let url = API_URL;
    if (queryString !== "") {
        url = `${API_URL}?${queryString}`;
    }

    const response = await fetch(url, { credentials: "include", signal });

    if (response.status === 401) {
        window.location.href = "/login";
        return null;
    }

    const data = await response.json();

    if (!response.ok) {
        throw new Error(data.erreur || "Erreur lors de la recherche");
    }

    return data;
}

/**
 * Applique ou retire la classe de surbrillance sur les événements FullCalendar
 */
function appliquerSurlignage(calendar) {
    if (!calendar) return;

    for (const event of calendar.getEvents()) {
        const doitEtreSurligne = event.id === idActiviteSurlignee;
        const estDejaSurligne = event.classNames.includes("activite-surlignee");

        if (doitEtreSurligne && !estDejaSurligne) {
            event.setProp("classNames", [...event.classNames, "activite-surlignee"]);
        } else if (!doitEtreSurligne && estDejaSurligne) {
            event.setProp(
                "classNames",
                event.classNames.filter((cls) => cls !== "activite-surlignee")
            );
        }
    }
}

/**
 * Déplace la vue du calendrier sur l'activité et la met en évidence
 */
function naviguerVersActivite(calendar, act) {
    if (!calendar) return;

    idActiviteSurlignee = String(act.idActivite);
    const debut = parseDateLocale(act.debut);

    calendar.gotoDate(debut);
    appliquerSurlignage(calendar);

    const heures = String(debut.getHours()).padStart(2, "0");
    const minutes = String(debut.getMinutes()).padStart(2, "0");

    // Exécuté après datesSet() de calendar.js pour ne pas être écrasé par l'heure actuelle
    setTimeout(() => {
        calendar.scrollToTime(`${heures}:${minutes}:00`);
    }, 0);
}

/**
 * Affiche la liste des activités trouvées avec un <button> accessible au clavier dans chaque <li>
 */
function afficherResultats(activites, listEl, wrapperEl, calendar) {
    listEl.innerHTML = "";

    if (activites.length === 0) {
        const vide = document.createElement("li");
        vide.className = "search_empty";
        vide.textContent = "Aucune activité trouvée";
        listEl.appendChild(vide);
        wrapperEl.hidden = false;
        return;
    }

    for (const act of activites) {
        const item = document.createElement("li");
        const bouton = document.createElement("button");
        bouton.type = "button";
        bouton.className = "search_result_btn";

        if (String(act.idActivite) === idActiviteSurlignee) {
            bouton.classList.add("is-selected");
            bouton.setAttribute("aria-current", "true");
        }

        const debutDate = parseDateLocale(act.debut);
        const dateFormatee = debutDate.toLocaleString("fr-FR", {
            dateStyle: "short",
            timeStyle: "short"
        });

        const titre = document.createElement("strong");
        titre.textContent = act.titre;

        let texteDetails = ` — ${dateFormatee}`;
        if (act.lieu) {
            texteDetails += ` (${act.lieu})`;
        }

        bouton.append(titre, document.createTextNode(texteDetails));

        const texteRecurrence = formaterRecurrence(act);
        if (texteRecurrence !== "") {
            const badge = document.createElement("span");
            badge.className = "search_recurrence";
            badge.textContent = texteRecurrence;
            bouton.appendChild(badge);
        }

        bouton.addEventListener("click", () => {
            listEl.querySelectorAll(".search_result_btn.is-selected").forEach((btn) => {
                btn.classList.remove("is-selected");
                btn.removeAttribute("aria-current");
            });
            bouton.classList.add("is-selected");
            bouton.setAttribute("aria-current", "true");

            naviguerVersActivite(calendar, act);
        });

        item.appendChild(bouton);
        listEl.appendChild(item);
    }

    wrapperEl.hidden = false;
}

/**
 * Initialise les écouteurs sur le champ de recherche et les filtres
 */
export function initSearch(calendar = null, agendaListId = "agenda_list") {
    const searchInput = document.getElementById("Recherche");
    const startInput = document.getElementById("search_start");
    const endInput = document.getElementById("search_end");
    const resultsList = document.getElementById("search_results");
    const resultsWrapper = document.getElementById("search_results_wrapper");
    const errorContainer = document.getElementById("search_erreur");
    const agendaListEl = document.getElementById(agendaListId);

    if (!searchInput || !resultsList || !resultsWrapper) return;

    // Réapplique le surlignage quand FullCalendar charge les événements d'une nouvelle période
    if (calendar) {
        calendar.on("eventsSet", () => appliquerSurlignage(calendar));
    }

    let debounceTimer = null;
    let dernierIdRequete = 0;
    let abortController = null;

    const lancerRecherche = async () => {
        const q = searchInput.value;
        const start = startInput?.value || "";
        const end = endInput?.value || "";

        if (errorContainer) errorContainer.textContent = "";

        if (!q.trim() && !start && !end) {
            dernierIdRequete += 1;
            if (abortController) abortController.abort();
            resultsWrapper.hidden = true;
            resultsList.innerHTML = "";
            idActiviteSurlignee = null;
            appliquerSurlignage(calendar);
            return;
        }

        const totalAgendas = agendaListEl?.querySelectorAll(".agenda").length ?? 0;
        const idAgendas = getAgendasSelectionnes(agendaListEl);

        if (totalAgendas > 0 && idAgendas.length === 0) {
            dernierIdRequete += 1;
            if (abortController) abortController.abort();
            afficherResultats([], resultsList, resultsWrapper, calendar);
            return;
        }

        if (abortController) abortController.abort();
        abortController = new AbortController();
        const idRequete = ++dernierIdRequete;

        try {
            const activites = await rechercherActivites({
                q,
                start,
                end,
                idAgendas,
                signal: abortController.signal
            });

            if (idRequete !== dernierIdRequete || activites === null) return;

            afficherResultats(activites, resultsList, resultsWrapper, calendar);
        } catch (err) {
            if (err.name === "AbortError" || idRequete !== dernierIdRequete) return;
            resultsWrapper.hidden = true;
            if (errorContainer) errorContainer.textContent = err.message;
        }
    };

    const planifierRecherche = () => {
        clearTimeout(debounceTimer);
        debounceTimer = setTimeout(lancerRecherche, DELAI_RECHERCHE_MS);
    };

    searchInput.addEventListener("input", planifierRecherche);
    startInput?.addEventListener("change", () => {
        clearTimeout(debounceTimer);
        lancerRecherche();
    });
    endInput?.addEventListener("change", () => {
        clearTimeout(debounceTimer);
        lancerRecherche();
    });
    agendaListEl?.addEventListener("change", () => {
        clearTimeout(debounceTimer);
        lancerRecherche();
    });
}