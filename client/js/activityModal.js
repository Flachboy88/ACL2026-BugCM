// Window to create, edit or delete an activity, then save the change with the API
import { demanderPortee } from './recurrenceChoice.js';

const modal = document.getElementById('activite_modal');
const form = document.getElementById('activite_form');
const modalTitle = document.getElementById('activite_modal_titre');
const titreInput = document.getElementById('activite_titre');
const debutInput = document.getElementById('activite_debut');
const finInput = document.getElementById('activite_fin');
const agendaSelect = document.getElementById('activite_agenda');
const lieuInput = document.getElementById('activite_lieu');
const descriptionInput = document.getElementById('activite_description');
const erreurText = document.getElementById('activite_erreur');
const deleteButton = document.getElementById('activite_supprimer');
const cancelButton = document.getElementById('activite_annuler');
const frequenceSelect = document.getElementById('activite_frequence');
const finRecurrenceField = document.getElementById('activite_fin_recurrence_field');
const finRecurrenceInput = document.getElementById('activite_fin_recurrence');
const allDayInput = document.getElementById('all_day');

// Calendar to refresh after a change, and activity being edited (null when creating)
let currentCalendar = null;
let editedEvent = null;
// For a recurring activity: original start of the clicked occurrence
let occurrenceDebut = null;

// Turns a Date into the "2026-10-12T10:00" text expected by <input type="datetime-local">
function toInputValue(date) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    const hours = String(date.getHours()).padStart(2, '0');
    const minutes = String(date.getMinutes()).padStart(2, '0');
    return `${year}-${month}-${day}T${hours}:${minutes}`;
}

// Fills the agenda list with the given agendas ({ id, nom }) and selects one of them
function fillAgendaSelect(agendas, selectedId) {
    agendaSelect.innerHTML = '';
    agendas.forEach(agenda => {
        const option = document.createElement('option');
        option.value = agenda.id;
        option.textContent = agenda.nom;
        agendaSelect.append(option);
    });
    agendaSelect.value = selectedId;
}

// Empties the form and remembers the calendar and the edited activity
function prepareModal(calendar, event) {
    form.reset();
    erreurText.textContent = '';
    currentCalendar = calendar;
    editedEvent = event;
}

// Opens the window to create an activity on the selected time slot, allDay default to false
export function openCreateModal(calendar, debut, fin, agendas, allDay = false) {
    prepareModal(calendar, null);
    modalTitle.textContent = 'Nouvelle activité';
    setAllDay(allDay);
    if (allDay) {
        debutInput.value = toDateValue(debut);
        finInput.value = addDays(toDateValue(fin), -1);
    }
    else{
        debutInput.value = toInputValue(debut);
        finInput.value = toInputValue(fin);
    }
    fillAgendaSelect(agendas, agendas[0].id);
    agendaSelect.disabled = false;
    deleteButton.hidden = true;
    modal.showModal();
}

// Opens the window to edit a clicked activity (its agenda cannot be changed for now)
export function openEditModal(calendar, event, agendas) {
    const props = event.extendedProps;
    prepareModal(calendar, event);
    modalTitle.textContent = props.frequence ? "Modifier l'activité récurrente" : "Modifier l'activité";
    titreInput.value = event.title;
    // The dates shown are those of the clicked occurrence (for a series too)
    occurrenceDebut = event.start;
    // Activity from 00:00 to 00:00 ==> allDay
    const allDay = event.allDay || (event.end !== null && toAllDay(event.start, event.end));
    setAllDay(allDay);
    if (allDay) {
        const debut = toDateValue(event.start);
        const fin = event.end ? toDateValue(event.end) : addDays(debut, 1);
        debutInput.value = debut;
        finInput.value = addDays(fin, -1);
    } else {
        debutInput.value = toInputValue(event.start);
        finInput.value = toInputValue(event.end ?? new Date(event.start.getTime() + 3600000));
    }
    frequenceSelect.value = props.frequence ?? '';
    finRecurrenceInput.value = props.finRecurrence ?? '';
    updateFinRecurrence();
    lieuInput.value = event.extendedProps.lieu ?? '';
    descriptionInput.value = event.extendedProps.description ?? '';
    fillAgendaSelect(agendas, event.source.id);
    agendaSelect.disabled = true;
    deleteButton.hidden = false;
    modal.showModal();
}

// Reads the form into the object sent to the API (empty optional fields become null)
function readForm() {
    let allDay = allDayInput.checked;
    let debut = debutInput.value;
    let fin = finInput.value;
    if (allDay) {
        // The field shows the last day included, the API wants the excluded day
        fin = addDays(fin, 1);
    } else if (toAllDay(new Date(debut), new Date(fin))) {
        // 00:00 -> 00:00 saved allDay
        allDay = true;
        debut = debut.slice(0, 10);
        fin = fin.slice(0, 10);
    } else {
        debut = new Date(debut).toISOString();
        fin = new Date(fin).toISOString();
    }
    return {
        titre: titreInput.value,
        journeeEntiere: allDay,
        debut: debut,
        fin: fin,
        lieu: lieuInput.value.trim() === '' ? null : lieuInput.value.trim(),
        description: descriptionInput.value.trim() === '' ? null : descriptionInput.value.trim(),
        frequence: frequenceSelect.value === '' ? null : frequenceSelect.value,
        finRecurrence: frequenceSelect.value === '' || finRecurrenceInput.value === '' ? null : finRecurrenceInput.value
    };
}

// Save: POST for a new activity, PUT for an edited one.
form.addEventListener('submit', async function (event) {
    event.preventDefault(); // otherwise the browser reloads the page
    let url = `/api/agendas/${agendaSelect.value}/activites`;
    let method = 'POST';
    let body = readForm();
    if (editedEvent !== null) {
        url = `/api/activites/${editedEvent.id}`;
        method = 'PUT';
    }

    const props = editedEvent?.extendedProps;
    if (props?.frequence) {
        const repetitionModifiee = body.frequence !== props.frequence
            || body.finRecurrence !== (props.finRecurrence ?? null);
        const portee = await demanderPortee(
            repetitionModifiee ? 'La répétition a changé : modifier toute la série ?'
                : 'Modifier cette occurrence ou toute la série ?',
            { occurrencePossible: !repetitionModifiee });
        if (portee === null) {
            return;
        }
        if (portee === 'occurrence') {
            url = `/api/activites/${editedEvent.id}/occurrences`;
            method = 'POST';
            body = { ...body, date: toDateValue(occurrenceDebut) };
        } else {
            body = { ...body, ...datesSerie(props.debut, occurrenceDebut, body.debut, body.fin, body.journeeEntiere) };
        }
    }

    const reponse = await fetch(url, {
        method: method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
    });

    // On error the window stays open with the server message
    if (!reponse.ok) {
        const { erreur } = await reponse.json();
        erreurText.textContent = erreur;
        return;
    }
    modal.close();
    currentCalendar.refetchEvents();
});

// Delete (only visible when editing): a confirmation, or for a recurring activity
// the choice between this occurrence and the whole series
deleteButton.addEventListener('click', async function () {
    let url = `/api/activites/${editedEvent.id}`;
    let occurrenceSeule = false;
    if (editedEvent.extendedProps.frequence) {
        const portee = await demanderPortee('Supprimer cette occurrence ou toute la série ?');
        if (portee === null) return;
        occurrenceSeule = portee === 'occurrence';
        if (occurrenceSeule) {
            url = `/api/activites/${editedEvent.id}/occurrences/${toDateValue(occurrenceDebut)}`;
        }
    } else if (!confirm('Supprimer cette activité ?')) {
        return;
    }

    const reponse = await fetch(url, { method: 'DELETE' });
    if (!reponse.ok) {
        erreurText.textContent = 'Suppression impossible';
        return;
    }
    modal.close();
    if (occurrenceSeule) {
        currentCalendar.refetchEvents(); // remove() would hide every occurrence of the series
    } else {
        editedEvent.remove();
    }
});

// Cancel closes without saving (the Escape key does the same)
cancelButton.addEventListener('click', function () {
    modal.close();
});

// display field 'FinRecurrence'
function updateFinRecurrence() {
    finRecurrenceField.hidden = frequenceSelect.value === '';
}
frequenceSelect.addEventListener('change', updateFinRecurrence);

// Turns a Date into the "2026-10-12" text expected by <input type="date"> (local day)
export function toDateValue(date) {
    return toInputValue(date).slice(0, 10);
}

// Local day "YYYY-MM-DD" of a Date, an ISO text or a day text
function jourLocal(value) {
    return typeof value === 'string' && value.length === 10 ? value : toDateValue(new Date(value));
}

// Number of days from day a to day b ("YYYY-MM-DD")
function ecartJours(a, b) {
    return Math.round((new Date(`${b}T00:00:00Z`) - new Date(`${a}T00:00:00Z`)) / 86400000);
}

/**
 * Dates of a whole series after one of its occurrences was changed: the series start moves
 * by as many days as the occurrence did, and takes the occurrence's new hours and duration.
 * serieDebut: start of the series, occurrenceDebut: original start of the occurrence,
 * debut / fin: its new values as sent to the API.
 */
export function datesSerie(serieDebut, occurrenceDebut, debut, fin, allDay) {
    const jour = addDays(jourLocal(serieDebut), ecartJours(jourLocal(occurrenceDebut), jourLocal(debut)));
    if (allDay) {
        return { debut: jour, fin: addDays(jour, ecartJours(debut, fin)) };
    }
    // Same local hours (setHours keeps them right across a daylight saving change)
    const d = new Date(debut);
    const f = new Date(fin);
    const nouveauDebut = new Date(`${jour}T00:00:00`);
    nouveauDebut.setHours(d.getHours(), d.getMinutes(), 0, 0);
    const nouvelleFin = new Date(`${addDays(jour, ecartJours(jourLocal(debut), jourLocal(fin)))}T00:00:00`);
    nouvelleFin.setHours(f.getHours(), f.getMinutes(), 0, 0);
    return { debut: nouveauDebut.toISOString(), fin: nouvelleFin.toISOString() };
}

/**
 * transform midnight to midnight slot to an allDay activity
 */
export function toAllDay(debut, fin) {
  const aMinuit = date => date.getHours() === 0 && date.getMinutes() === 0;
  return aMinuit(debut) && aMinuit(fin) && fin > debut;
}

// Adds n days to a "YYYY-MM-DD" text (local time)
export function addDays(jour, n) {
    const date = new Date(`${jour}T00:00:00`);
    date.setDate(date.getDate() + n);
    return toDateValue(date);
}

// set all day date time
function setAllDay(allDay) {
    allDayInput.checked = allDay;
    const type = allDay ? 'date' : 'datetime-local';
    debutInput.type = type;
    finInput.type = type;
}

// ckeck & unchecked the box
allDayInput.addEventListener('change', function () {
    const debut = debutInput.value;
    const fin = finInput.value;
    setAllDay(allDayInput.checked);
    if (allDayInput.checked) {
        // 10:00 -> 11:00 on the 15th becomes "the 15th"; a slot ending at midnight stays on the day before
        let finJour = fin.slice(0, 10);
        if (fin.endsWith('T00:00') && finJour > debut.slice(0, 10)) finJour = addDays(finJour, -1);
        debutInput.value = debut.slice(0, 10);
        finInput.value = finJour;
    } else {
        debutInput.value = debut ? `${debut}T09:00` : '';
        finInput.value = fin ? `${fin}T10:00` : '';
    }
});
