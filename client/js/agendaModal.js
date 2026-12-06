// Window to edit an agenda (name, color, description), then save the change with the API

const modal = document.getElementById('agenda_modal');
const form = document.getElementById('agenda_modal_form');
const nomInput = document.getElementById('agenda_modal_nom');
const couleurInput = document.getElementById('agenda_modal_couleur');
const descriptionInput = document.getElementById('agenda_modal_description');
const erreurText = document.getElementById('agenda_modal_erreur');
const cancelButton = document.getElementById('agenda_modal_annuler');
const deleteButton = document.getElementById('agenda_modal_supprimer');
const email = document.getElementById('agenda_modal_share_agenda');
const droitSelect = document.getElementById('agenda_modal_rights');
const partageSection = document.getElementById('agenda_modal_partage');
const partagesListe = document.getElementById('agenda_modal_partages');
const partagesVide = document.getElementById('agenda_modal_partages_vide');

const DROITS = [
    { valeur: 'lecture', libelle: 'Lecture seule' },
    { valeur: 'ecriture', libelle: 'Lecture et Écriture' }
];

// Text shown for the state of a share
const LIBELLES_ETAT = {
    en_attente: 'En attente',
    accepte: 'Accepté',
    refuse: 'Refusé'
};

// Agenda being edited and callbacks to run once the server accepted the change / the deletion
let editedId = null;
let onSaved = null;
let onDeleted = null;

// Opens the window filled with the current values of the given agenda
// ({ id, title, eventColor, description, droit, parDefaut })
export function openAgendaModal(agenda, onSavedCallback, onDeletedCallback) {
    form.reset();
    erreurText.textContent = '';
    editedId = agenda.id;
    onSaved = onSavedCallback;
    onDeleted = onDeletedCallback;
    // Only the owner can delete an agenda, and never the default one (« Mon agenda »)
    deleteButton.hidden = agenda.parDefaut || agenda.droit !== 'proprietaire';
    nomInput.value = agenda.title;
    couleurInput.value = agenda.eventColor;
    descriptionInput.value = agenda.description ?? '';
    // Only the owner can see and manage the sharing settings
    const estProprietaire = agenda.droit === 'proprietaire';
    partageSection.hidden = !estProprietaire;
    partagesListe.replaceChildren();
    partagesVide.hidden = true;
    if (estProprietaire) {
        chargerPartages();
    }
    modal.showModal();
}

// Fills the list of people the edited agenda is shared with
async function chargerPartages() {
    const idAgenda = editedId;
    const reponse = await fetch(`/api/agendas/${idAgenda}/partages`);
    const donnees = await reponse.json();
    if (idAgenda !== editedId) {
        return; // another agenda was opened meanwhile
    }
    if (!reponse.ok) {
        erreurText.textContent = donnees.erreur;
        return;
    }
    partagesListe.replaceChildren(...donnees.map(creerLignePartage));
    majPartagesVide();
}

function majPartagesVide() {
    partagesVide.hidden = partagesListe.children.length > 0;
}

// One line: name, state of the share, select with the right, bin button to revoke the access
function creerLignePartage(partage) {
    const ligne = document.createElement('li');

    const nom = document.createElement('span');
    nom.className = 'partage_nom';
    nom.textContent = partage.nom;
    nom.title = partage.email;

    const select = document.createElement('select');
    select.setAttribute('aria-label', `Droit de ${partage.nom}`);
    for (const droit of DROITS) {
        select.add(new Option(droit.libelle, droit.valeur));
    }
    select.value = partage.droit;
    let droitActuel = partage.droit;
    select.addEventListener('change', async function () {
        erreurText.textContent = '';
        const reponse = await fetch(`/api/agendas/${editedId}/partages`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email: partage.email, droit: select.value })
        });
        if (!reponse.ok) {
            const donnees = await reponse.json();
            erreurText.textContent = donnees.erreur;
            select.value = droitActuel; // back to the right the server still has
            return;
        }
        droitActuel = select.value;
    });

    const bouton = document.createElement('button');
    bouton.type = 'button';
    bouton.className = 'bouton_retirer_partage';
    bouton.setAttribute('aria-label', `Retirer ${partage.nom}`);
    bouton.title = 'Retirer l\'accès';
    bouton.innerHTML = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">' +
        '<path fill="currentColor" d="M9 3h6l1 2h4v2H4V5h4l1-2zm-3 6h12l-1 12H7L6 9zm4 2v8h2v-8h-2zm4 0v8h2v-8h-2z"/></svg>';
    bouton.addEventListener('click', async function () {
        if (!confirm(`Retirer l'accès de ${partage.nom} à cet agenda ?`)) {
            return;
        }
        erreurText.textContent = '';
        const reponse = await fetch(`/api/agendas/${editedId}/partages/${partage.idUtilisateur}`, { method: 'DELETE' });
        if (!reponse.ok) {
            const donnees = await reponse.json();
            erreurText.textContent = donnees.erreur;
            return;
        }
        ligne.remove();
        majPartagesVide();
    });

    const etat = document.createElement('span');
    etat.className = 'partage_etat';
    etat.textContent = LIBELLES_ETAT[partage.etat] ?? partage.etat;

    ligne.append(nom, etat, select, bouton);
    return ligne;
}

// Save with PUT; on success the window closes and the caller refreshes the panel and the calendar
form.addEventListener('submit', async function (event) {
    event.preventDefault(); // otherwise the browser reloads the page

    const body = {
        nom: nomInput.value,
        couleur: couleurInput.value,
        description: descriptionInput.value.trim() === '' ? null : descriptionInput.value.trim()
    };

    const reponse = await fetch(`/api/agendas/${editedId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
    });
    const donnees = await reponse.json();

    // On error the window stays open with the server message
    if (!reponse.ok) {
        erreurText.textContent = donnees.erreur;
        return;
    }

    // Hidden for non-owners, so this is only sent by the owner
    if (!partageSection.hidden && email.value.trim()) {
        const responseShare = await fetch(`/api/agendas/${editedId}/partages`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                email: email.value.trim(),
                droit: droitSelect.value
            })
        });
        if (!responseShare.ok) {
            const donneesShare = await responseShare.json();
            erreurText.textContent = donneesShare.erreur + ". Veuillez réessayer";
            return; //keep modal open to see error
        }
    }
    modal.close();
    onSaved(donnees); // { idAgenda, nom, couleur, description }
});

// Delete after confirmation; its activities and shares are deleted too by the server
deleteButton.addEventListener('click', async function () {
    if (!confirm('Supprimer cet agenda et tous ses rendez-vous ?')) {
        return;
    }
    const reponse = await fetch(`/api/agendas/${editedId}`, { method: 'DELETE' });
    if (!reponse.ok) {
        const donnees = await reponse.json();
        erreurText.textContent = donnees.erreur;
        return;
    }
    modal.close();
    onDeleted();
});

// Cancel closes without saving (the Escape key does the same)
cancelButton.addEventListener('click', function () {
    modal.close();
});
