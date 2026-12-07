// Real time updates: the server sends a message on /api/agendas/stream when something changes
// in an agenda the user can see, so the page updates without F5.

const TYPES_ACTIVITES = ["addActivity", "modifyActivity", "removeActivity"];
const TYPES_AGENDAS = ["modifyAgenda", "removeAgenda"];
const TYPES_PARTAGES = ["shareAgenda", "updateShare", "replyShare", "removeShare"];

const DELAI_RECONNEXION_MS = 5000;

// Opens the connection and calls the right function for each message.
// actions = { activitesChangees(idAgenda), agendasChanges(), partagesChanges() }
export function initTempsReel(actions) {
    const flux = new EventSource("/api/agendas/stream");

    flux.onmessage = (event) => {
        const message = JSON.parse(event.data);

        if (TYPES_ACTIVITES.includes(message.type)) {
            actions.activitesChangees(message.idAgenda);
        } else if (TYPES_AGENDAS.includes(message.type)) {
            actions.agendasChanges();
        } else if (TYPES_PARTAGES.includes(message.type)) {
            actions.agendasChanges();
            actions.partagesChanges();
        }
    };

    // EventSource reconnects by itself when the server restarts.
    // It gives up only if the server refuses the connection (for example an expired session).
    flux.onerror = async () => {
        if (flux.readyState !== EventSource.CLOSED) {
            return;
        }
        try {
            const reponse = await fetch("/api/agendas");
            if (reponse.status === 401) {
                window.location.href = "/login";
                return;
            }
        } catch {
            // Server not reachable: we just try again later
        }
        // Still logged in (or server down): try again a bit later
        setTimeout(() => initTempsReel(actions), DELAI_RECONNEXION_MS);
    };
}
