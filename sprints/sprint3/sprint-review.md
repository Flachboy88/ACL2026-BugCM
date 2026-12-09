# Sprint Review — Sprint 3

Sprint 3 : s47 → s50. Version livrée : tag `v4`. Réunion de revue le 8 décembre 2026.

Ce document compare ce qui a été livré au [backlog du sprint 3](backlog-sprint.md). Le bilan du fonctionnement de l'équipe est dans la [rétrospective](retrospective.md).

---

## 1. Bilan général

L'objectif du sprint était de livrer l'import / export d'agendas au format JSON, de donner à l'utilisateur la main sur ses partages (accepter, refuser, voir, couper) et de corriger les points relevés à la revue du sprint 2.

**Toutes les fonctionnalités prévues ont été réalisées.** Avec ce sprint, **l'ensemble du cahier des charges est couvert** :

- **Authentification et compte** : inscription, connexion, mot de passe haché, validation de l'email et du mot de passe, modification du profil, mot de passe oublié ;
- **Agendas** : création (avec un agenda par défaut à l'inscription), modification, suppression, partage en lecture ou en écriture avec acceptation par le destinataire, gestion des partages existants ;
- **Rendez-vous** : création, modification, glisser-déposer, rendez-vous récurrents (avec modification ou suppression d'une seule occurrence), journée entière, recherche avec filtres ;
- **Import / export** : export d'un agenda en JSON et import d'un fichier JSON en nouvel agenda ;
- **Interface** : responsive, thème clair / sombre, mise à jour en temps réel sans recharger la page, favicon.

Deux **fonctionnalités bonus** ont été ajoutées en plus : le **site servi en HTTPS** et le **lien d'invitation**.

---

## 2. Corrections demandées à la revue du sprint 2

| Correction | État | Remarque |
|---|---|---|
| Modifier ou supprimer une seule occurrence d'un rendez-vous récurrent | Fait | Choix « cette occurrence / toute la série », exceptions stockées en base (migration `009_creer_table_exception_activite`, #144, #158) |
| Rendez-vous sur la journée entière | Fait | Backend et interface (migration `008_ajouter_journee_entiere_a_activite`, #143, #150) |
| Recherche : filtre de dates, prise en compte des récurrences, clic sur un résultat → ouverture de l'activité | Fait | #149, #155 |
| Mise à jour en temps réel sans recharger la page | Fait | Événements envoyés par le serveur (SSE) (#161, #162) |
| Partager depuis le crayon d'un agenda, crayons alignés | Fait | #153, #157 |

---

## 3. Stories du backlog

Légende : « Fait » = fait et validé, « Écart » = fait, mais différemment de ce qui était écrit, « Non réalisé » = abandonné.

### Épic 2 — Gestion des agendas

| Story | État | Remarque |
|---|---|---|
| Recevoir les partages dans une boîte de réception, les accepter ou les refuser | Fait | Le partage devient une invitation : colonne `etat` sur `partage` (migration `010_ajouter_etat_a_partage`), indicateur dans l'en-tête, boîte de réception (#151). Conception dans [conecption_patage.md](conecption_patage.md) |
| Voir avec qui un agenda est partagé, changer le droit, couper un partage *(reste du sprint 2)* | Fait | Liste des partages dans la fenêtre de modification, état visible par le propriétaire (#152, #157, #159) |
| Gérer une liste d'amis (bonus) | Non réalisé | Story bonus non commencée |

### Épic 3 — Gestion des rendez-vous

| Story | État | Remarque |
|---|---|---|
| Créer un événement « réunion » et y inviter d'autres utilisateurs (bonus) | Non réalisé | Story bonus non commencée |

### Épic 5 — Import / export

| Story | État | Remarque |
|---|---|---|
| Exporter un agenda dans un fichier JSON | Fait | Agendas personnels et partagés, récurrences exportées sous forme de règle |
| Importer un agenda depuis un fichier JSON | Fait | Crée un nouvel agenda avec ses activités ; fichier invalide refusé |

### Épic 4 — Visualisation et interface

| Story | État | Remarque |
|---|---|---|
| Icône du site dans l'onglet | Fait | Favicon sur toutes les pages via l'en-tête commun (#147) |

### Tâches techniques

| Tâche | État | Remarque |
|---|---|---|
| Servir le site en HTTPS | Fait | Redirection de `http://` vers `https://`, certificat non versionné, génération expliquée dans le README (#154) |
| Écrire le format JSON d'import / export avant de coder | Fait | |

---

## 4. Écarts positifs (en plus du backlog)

| Ajout | Détail |
|---|---|
| Site en HTTPS | Connexion chiffrée et redirection automatique depuis `http://` (#154) |
| Lien d'invitation | |
| Mise à jour en temps réel | Les modifications faites par un autre utilisateur apparaissent sans F5 (SSE) |
| Correctifs de fin de sprint | En-tête sur mobile (#166), panneau des thèmes (#164), `npm start` (#165) |
| README à jour | Fonctionnalités documentées (#160) |
