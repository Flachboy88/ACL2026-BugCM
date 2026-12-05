import { openCreateModal, openEditModal, addDays, toAllDay } from './activityModal.js';
import { openAgendaModal } from './agendaModal.js';


export function getScrollTime() {
  const h = Math.max(new Date().getHours() - 1, 0);
  return `${String(h).padStart(2, '0')}:00:00`;
}

//init agenda button
export function initAgendaPanel(calendar, panelId, agendas){
    //HTML div to display agenda
    const panel = document.getElementById(panelId);
    //rebuild 'view' foreach agenda
    agendas.forEach(r => addAgendaToPanel(calendar, panel, r));
}

//RRULE match frequence
const RRULE_FREQ = { quotidien: 'daily', hebdomadaire: 'weekly', mensuel: 'monthly' };

//Transform a date into the current ISO
function toLocalIso(date) {
  const p = n => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}`
    + `T${p(date.getHours())}:${p(date.getMinutes())}:${p(date.getSeconds())}`;
}

/**
 * Parser for fullcalendar API
 */
function transformEvent(activite) {
  const event = {
    id: String(activite.idActivite),
    title: activite.titre,
    start: activite.debut,
    end: activite.fin,
    allDay: activite.journeeEntiere === true,
    extendedProps: {
      lieu: activite.lieu,
      description: activite.description,
      frequence: activite.frequence,
      finRecurrence: activite.finRecurrence,
      debut: activite.debut,
      fin: activite.fin
    }
  };
  if ( !activite.frequence ){
    event.start = activite.debut;
    event.end = activite.fin;
    return event;
  }
  if (event.allDay) {
    event.rrule = { freq: RRULE_FREQ[activite.frequence], dtstart: activite.debut };
    event.duration = { days: Math.round((new Date(activite.fin) - new Date(activite.debut)) / 86400000) };
  }
  else {
    const debut = new Date(activite.debut);
    event.rrule = { freq: RRULE_FREQ[activite.frequence], dtstart: toLocalIso(debut) };
    event.duration = { milliseconds: new Date(activite.fin) - debut };
  }
  if (activite.finRecurrence) {
    event.rrule.until = `${activite.finRecurrence}T23:59:59`;
  }
  event.editable = false;
  return event;
}

/**
 * Agendas checked on agenda_panel ({ id, nom })
 */
function getCheckedAgendas() {
  const agendas = [];
  document.querySelectorAll('#agenda_list .agenda').forEach(div => {
    if (div.querySelector('input').checked) {
      agendas.push({ id: div.id, nom: div.querySelector('label').textContent });
    }
  });
  return agendas;
}

/**
 * Selection of a time slot : open modal window of activity creation
 */
function handleSelect(info) {
  const calendar = info.view.calendar;
  console.log('select', info.start, info.end, info.allDay, toAllDay(info.start, info.end));
  calendar.unselect();

  const agendas = getCheckedAgendas();
  if (agendas.length === 0) {
    alert("Créez ou cochez d'abord un agenda");
    return;
  }
  const allDay = info.allDay || toAllDay(info.start, info.end);
  openCreateModal(calendar, info.start, info.end, agendas, allDay);
}

/**
 * Click on a activity : open modal window for the modification and supression
 */
function handleEventClick(info) {
  openEditModal(info.view.calendar, info.event, getCheckedAgendas());
}

/**
 * Saves an activity moved or resized at the mouse (no modal window).
 * Sends the whole activity to the PUT route; on failure it is put back in place.
 */
async function saveMovedActivity(info) {
  const event = info.event;

  const allDay = event.allDay || toAllDay(event.start, event.end);
  let deb, fin;
  if (allDay) {
    deb = event.startStr.slice(0, 10);
    fin = event.end ? event.endStr.slice(0, 10) : addDays(deb, 1);
  }
  else{
    deb = event.start.toISOString();
    fin = (event.end ?? new Date(event.start.getTime() + 3600000)).toISOString(); // default 1 h
  }

  const body = {
    titre: event.title,
    journeeEntiere: allDay,
    debut: deb,
    fin: fin,
    lieu: event.extendedProps.lieu,
    description: event.extendedProps.description
  };

  const reponse = await fetch(`/api/activites/${event.id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });

  if (!reponse.ok) {
    info.revert();
    alert("Déplacement impossible");
  }
  if (allDay && !event.allDay) {
    info.view.calendar.refetchEvents();
  }
}


/**
 * Initialize and configurate FullCalendar.
 */
export const mobile = window.matchMedia('(max-width: 768px)');

const DAY_FORMAT = isMobile => ({ weekday: isMobile ? 'short' : 'long', day: 'numeric' });


function renderEventContext(eventInfo){
  const { title, extendedProps} = eventInfo.event;
  const { lieu, description} = extendedProps;

  // Renvoie le HTML avec Titre + Lieu + Description
  return {
    html: `
      <div class="fc-event-main-frame">
        <!-- Titre d'origine de l'événement -->
        <div class="fc-event-title font-semibold">${title}</div>
        ${lieu ? `<div class="fc-event-lieu text-xs">Lieu : ${lieu}</div>` : ''}
        ${description ? `<div class="fc-event-desc text-xs italic opacity-90">Tâche : ${description}</div>` : ''}
      </div>
    `
  };
}

export function createCalendar(elementId) {
  const calendarEl = document.getElementById(elementId);

  const calendar = new FullCalendar.Calendar(calendarEl, {
    schedulerLicenseKey: 'CC-Attribution-NonCommercial-NoDerivatives',

    // View and calendar config
    initialView: mobile.matches ? 'timeGridDay' : 'timeGridWeek',
    locale: 'fr',
    firstDay: 1,
    height: '100%',
    dayHeaderFormat: DAY_FORMAT(mobile.matches),
    titleFormat: { month: 'long', year: 'numeric' },
    headerToolbar: false,
    views: {
        timeGridDay: { dayHeaderFormat: { weekday: 'long', day: 'numeric' } },
        dayGridMonth: { dayHeaderFormat: { weekday: 'short' } },
        timeGrid4Day: {
            type: 'timeGrid',
            duration: { days: 4 },
            buttonText: '4 jours',
            dayHeaderFormat: { weekday: 'short', day: 'numeric' }
        }
    },

    allDayText: 'Journée entière',

    // Navigation & temps
    nowIndicator: true,
    scrollTime: getScrollTime(),

    // Glisser-déposer et redimensionnement activés : le changement est enregistré via la route PUT
    editable: true,
    selectable: true,

    // Handlers des activitées (création, modification, suppression)
    // Les événements viennent des sources ajoutées par addAgendaToPanel (une par agenda)
    select: handleSelect,
    eventClick: handleEventClick,
    eventDrop: saveMovedActivity,
    eventResize: saveMovedActivity,
    eventContent: renderEventContext, // Titre + Lieu + Description
    
    datesSet() {
      this.scrollToTime(getScrollTime());
    }
  });

    //rotation & resizing => adpat the display without recreate it
    mobile.addEventListener('change', e => {
        calendar.changeView(e.matches ? 'timeGridDay' : 'timeGridWeek');
        calendar.setOption('dayHeaderFormat', DAY_FORMAT(e.matches));
    });

    return calendar;
}

// Event source of one agenda: FullCalendar fetches its activities for the displayed period
const displayRessource = r => ({
    id: r.id,
    url: `/api/agendas/${r.id}/activites`,
    color: r.eventColor || undefined,
    eventDataTransform: transformEvent
});

// Reloads the agenda's activities with its new color (only if it is currently shown)
function refreshEventSource(calendar, cb, r) {
    if (!cb.checked) return;
    calendar.getEventSourceById(r.id)?.remove();
    calendar.addEventSource(displayRessource(r));
}

export function addAgendaToPanel(calendar, panel, r) {
    calendar.addEventSource(displayRessource(r));

    const div = document.createElement('div');
    const label = document.createElement('label');
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = true;
    cb.addEventListener('change', () => {
        if (cb.checked) calendar.addEventSource(displayRessource(r));
        else calendar.getEventSourceById(r.id)?.remove();
    });
    label.append(r.title);

    // Pencil: opens the edit window; its click must not toggle the checkbox
    const edit = document.createElement('button');
    edit.type = 'button';
    edit.className = 'agenda_edit';
    edit.setAttribute('aria-label', "Modifier l'agenda");
    edit.textContent = '✎';
    edit.addEventListener('click', e => {
        e.stopPropagation();
        openAgendaModal(r, modifie => {
            // Mise à jour du panneau et du calendrier sans recharger
            r.title = modifie.nom;
            r.eventColor = modifie.couleur;
            r.description = modifie.description;
            label.textContent = r.title;
            div.style.setProperty('--agenda-color', r.eventColor || '#94a3b8');
            cb.style.accentColor = r.eventColor;
            refreshEventSource(calendar, cb, r);
        }, () => {
            // Agenda supprimé : on le retire du panneau et du calendrier
            calendar.getEventSourceById(r.id)?.remove();
            div.remove();
        });
    });

    div.append(cb, label, edit);
    panel.append(div);

    div.classList.add('agenda');
    div.id = r.id;
    div.style.setProperty('--agenda-color', r.eventColor || '#94a3b8');
    div.addEventListener('click', e => {
        if (e.target !== cb && e.target !== edit) cb.click();
    });
    cb.style.accentColor = r.eventColor;

}
