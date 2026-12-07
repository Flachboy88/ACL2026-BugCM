document.addEventListener("DOMContentLoaded", () => {
    const ouvrirBtn = document.getElementById("bouton_import_export_ouvrir");
    const fermerBtn = document.getElementById("bouton_import_export_fermer");
    const module = document.getElementById("import_export_module");
    const choisirFichierBtn = document.getElementById("bouton_choisir_fichier");
    const erreurEl = document.getElementById("ie_erreur");
    const menuProfil = document.getElementById("menu_profil");
    const selectAgenda = document.getElementById('bouton_choisir_agenda');
    const exportBtn = document.getElementById('bouton_exporter_agenda');
    const importBtn = document.getElementById("bouton_importer_agenda");

    // On cherche la liste des agendats déja charger dans #agenda_list .agenda
    async function getAgendas() {
        const reponse = await fetch("/api/agendas");
        if (!reponse.ok) {
            return [];
        }
        const agendas = await reponse.json();

        return agendas
            .map(agenda => ({
                id: String(agenda.idAgenda),
                title: agenda.nom
            }));
    }


    async function remplirAgendas() {
        const agendas = await getAgendas();
        selectAgenda.innerHTML = '';

        //On remplie le select avec les différants agendas 
        agendas.forEach(element => {
            const option = document.createElement('option');
            option.value = String(element.id);
            option.textContent = element.title;
            selectAgenda.appendChild(option);
        });

        //On remplie un premier agenda
        const premierCoche = document.querySelector('#agenda_list .agenda input:checked');
        if (premierCoche) {
            const agendaDiv = premierCoche.closest('.agenda');
            if (agendaDiv && selectAgenda.querySelector(`option[value="${agendaDiv.id}"]`)) {
                selectAgenda.value = agendaDiv.id;
            }
        }
    }

    function exporterAgenda(idAgenda) {
        if (!idAgenda) {
            afficherErreur("Choisis un agenda à exporter.");
            return;
        }
        effacerErreur();
        window.location.href = `/api/agendas/${encodeURIComponent(idAgenda)}/export`;
    }

    async function importerAgenda(fichier){
        const contenu = await fichier.text();

        let donnees;
        try {
            donnees = JSON.parse(contenu);
        } catch (err) {
            afficherErreur("Ce fichier n'est pas un fichier d'agenda valide.");
            return;
        }

        const reponse = await fetch("/api/agendas/import", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(donnees)
        });

        if (!reponse.ok) {
            const erreur = await reponse.json();
            afficherErreur(erreur.erreur);
            return;
        }
        choisirFichierBtn.value = "";
        window.location.reload();

    }

    function afficherErreur(message) {
        if (!erreurEl) return;
        erreurEl.textContent = message;
    }

    function effacerErreur() {
        if (!erreurEl) return;
        erreurEl.textContent = "";  
    }

    ouvrirBtn.addEventListener("click", async () => {
        if (menuProfil) menuProfil.hidden = true;
        effacerErreur();
        if (choisirFichierBtn) choisirFichierBtn.value = "";
        module.showModal();
        await remplirAgendas()
    });
    
    fermerBtn.addEventListener("click", () => {
        effacerErreur();
        module.close();
    });

    exportBtn.addEventListener("click", () => {
        effacerErreur();
        exporterAgenda(selectAgenda.value);
    });

    choisirFichierBtn.addEventListener("click",() => {
        effacerErreur()
    });

    importBtn.addEventListener("click",async()=>{
        effacerErreur();
        const fichier = choisirFichierBtn.files?.[0];
        if (!fichier){
            afficherErreur("Aucun fichier selectionné")
            return;
        }
        if (!fichier.name.endsWith(".calendar")) {
            afficherErreur("Choisis un fichier .calendar.");
            choisirFichierBtn.value = "";
            return;
        }
        await importerAgenda(fichier)
    });


});