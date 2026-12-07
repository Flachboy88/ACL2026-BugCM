// Window asking whether a change applies to one occurrence of a recurring activity or to the whole series
const dialog = document.getElementById('choix_recurrence');
const messageText = document.getElementById('choix_recurrence_message');
const occurrenceButton = document.getElementById('choix_recurrence_occurrence');
const serieButton = document.getElementById('choix_recurrence_serie');
const cancelButton = document.getElementById('choix_recurrence_annuler');

// Answer given when the window closes ('occurrence', 'serie' or null)
let reponse = null;
let resoudre = null;

/**
 * Opens the window and resolves to 'occurrence', 'serie' or null (Annuler / Escape).
 * occurrencePossible: false hides « Cette occurrence » (e.g. when the repetition itself was changed).
 */
export function demanderPortee(message, { occurrencePossible = true } = {}) {
    messageText.textContent = message;
    occurrenceButton.hidden = !occurrencePossible;
    reponse = null;
    dialog.showModal();
    return new Promise(resolve => {
        resoudre = resolve;
    });
}

function choisir(valeur) {
    reponse = valeur;
    dialog.close();
}

occurrenceButton.addEventListener('click', () => choisir('occurrence'));
serieButton.addEventListener('click', () => choisir('serie'));
cancelButton.addEventListener('click', () => choisir(null));

// Fires for every way of closing, the Escape key included
dialog.addEventListener('close', () => {
    if (resoudre !== null) {
        const resolve = resoudre;
        resoudre = null;
        resolve(reponse);
    }
});
