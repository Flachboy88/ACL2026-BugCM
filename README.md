# Projet Agenda — Master Ingénierie Logicielle

Application Web de gestion d'agendas, basée sur une architecture client-serveur. Projet réalisé en équipe selon la méthode Scrum (sprints de 2 semaines).

## Équipe

Nom de l'équipe : **BugCM**

| Membre |
|---|
| MINAROLI Corentin |
| BURNEL Mathias |
| VERGNAUD Ryan |
| SCHMITT Martin |
| HENRY Romaric |
| SIGNORINO-GELO Matteo |

---

## Lancement

Prérequis : [Node.js](https://nodejs.org/) **22 ou plus**, en version LTS (avec npm). Rien d'autre à installer.

```bash
npm install && npm start
```

Au démarrage, `npm start` :

1. crée le fichier `.env` avec une clé secrète `SECRET` (utilisée pour signer les jetons de connexion) s'il n'existe pas encore (script `server/setup_env.js`) ;
2. crée un certificat HTTPS auto-signé dans `certs/` (`cert.pem` et `key.pem`) s'il n'existe pas encore (script `server/setup_certs.js`) ;
3. crée ou met à jour la base de données (un fichier SQLite) ;
4. lance le serveur sur le port **3000** :
   - en local : https://localhost:3000
   - depuis une autre machine du réseau local : `https://<IP-de-la-machine-hôte>:3000`

Une adresse en `http://` est redirigée automatiquement vers `https://` (même port).

Plusieurs clients peuvent utiliser l'application simultanément.

Le fichier `.env` et `certs/` ne sont pas dans Git : chacun a les siens sur sa machine.

Base de données, création des tables et dépannage : voir [docs/base-de-donnees.md](docs/base-de-donnees.md).

### Certificat HTTPS

Le certificat généré au démarrage est **auto-signé** : le navigateur affiche un avertissement à la première visite. Il suffit de cliquer sur « Avancé » puis « Continuer vers le site » (une fois par appareil).

Il couvre `localhost`, le nom de la machine et ses adresses IP du moment. Si l'IP de la machine change, supprimer le dossier `certs/` et relancer le serveur.

Pour utiliser un autre certificat, remplacer `certs/cert.pem` et `certs/key.pem` (le serveur ne régénère rien si les deux fichiers existent) :

- avec **openssl** :

  ```bash
  mkdir -p certs
  openssl req -x509 -newkey rsa:2048 -nodes -sha256 -days 365 \
    -keyout certs/key.pem -out certs/cert.pem -subj "/CN=localhost" \
    -addext "subjectAltName=DNS:localhost,IP:127.0.0.1,IP:<IP-de-la-machine-hôte>"
  ```

- avec **mkcert** (certificat reconnu par le navigateur, sans avertissement sur la machine où il est installé) :

  ```bash
  mkcert -install
  mkcert -cert-file certs/cert.pem -key-file certs/key.pem localhost 127.0.0.1 <IP-de-la-machine-hôte>
  ```

### Lancement en mode développement

```bash
npm install && npm run dev
```

Le serveur redémarre tout seul quand on modifie un fichier du serveur (option `--watch` intégrée à Node.js 22, rien à installer).
Pour les fichiers du client (`client/`), il suffit de recharger la page dans le navigateur.

Pour surveiller aussi un autre dossier, on peut ajouter des `--watch-path` dans le script `dev` du `package.json`, par exemple :

```bash
"dev": "node --watch --watch-path=server --watch-path=DOSSIER_A_SURVEILLER server/server.js"
```

### Tests

```bash
npm test
```

Les tests utilisent `node:test` (intégré à Node.js, rien à installer) et une base en mémoire : la base locale `data/agenda.db` n'est pas touchée.
Pour écrire un test : voir [docs/ecrire-un-test.md](docs/ecrire-un-test.md).

---

## Architecture

Un **serveur unique** (Express) assure deux rôles, sur des routes distinctes :

| Rôle | Préfixe de route | Description |
|---|---|---|
| API | `/api/...` | Fournit les données et opérations de l'application |
| Pages Web | `/` | Pages générées avec EJS depuis `client/views/`, plus les fichiers CSS et JS de `client/` |

```
.
├── client/
│   ├── css/                # Feuille de style
│   ├── js/                 # Scripts du navigateur (calendrier, fenêtres, connexion...)
│   └── views/              # Pages EJS (index, login, register)
│       └── partials/       # Morceaux de page réutilisés (ex : header)
├── server/
│   ├── server.js           # Point d'entrée : prépare la base puis démarre le serveur HTTPS (port 3000)
│   ├── app.js              # Application Express : assemble les middlewares et les routes, sans la démarrer
│   ├── middlewares/        # Middlewares partagés : auth.js (lecture du jeton, protection des routes)
│   ├── routes/             # Routes : auth.js (connexion, reset mdp), pages.js (pages EJS), agendas.js, activites.js, partages.js, profil.js
│   ├── database.js         # Connexion à la base SQLite
│   ├── migrations.js       # Application des migrations au démarrage
│   ├── resetDatabase.js    # Effacement de la base locale (npm run db:reset)
│   ├── setup_env.js        # Création du fichier .env avec la clé secrète
│   └── setup_certs.js      # Création du certificat HTTPS auto-signé (certs/)
├── database/
│   └── migrations/         # Fichiers SQL numérotés qui créent / modifient les tables
├── certs/                  # Certificat HTTPS (cert.pem, key.pem), créé au démarrage, pas dans Git
├── data/                   # Fichier de la base (agenda.db), créé au démarrage, pas dans Git
├── test/                   # Tests automatisés (npm test), un fichier *.test.js par groupe de routes
├── docs/                   # Documentation de l'équipe
├── sprints/                # Documents Scrum, un dossier par sprint
└── package.json
```

### Technologies

| Partie | Choix |
|---|---|
| Serveur | Node.js + Express 5 |
| Client | HTML, CSS, JavaScript, EJS, sans framework |
| Affichage du calendrier | FullCalendar |
| Base de données | SQLite (bibliothèque `better-sqlite3`) |

### Persistance des données

Les données sont stockées dans une base SQLite, c'est-à-dire un fichier : `data/agenda.db`. Un redémarrage du serveur ou de la machine n'entraîne aucune perte d'information.

Les tables sont créées et modifiées par des **migrations** (fichiers SQL numérotés dans `database/migrations/`), appliquées automatiquement au démarrage du serveur. Fonctionnement détaillé : [docs/base-de-donnees.md](docs/base-de-donnees.md).

---

## Fonctionnalités

### Socle minimal

- [x] Créer un compte, s'identifier / fermer sa session
- [x] Créer un agenda
- [x] Ajouter / supprimer / modifier un rendez-vous
- [x] Visualiser un nombre quelconque d'agendas simultanément (vues jour, semaine, mois et liste)

### Fonctionnalités avancées

- [ ] Rendez-vous récurrents *(backend fait)*
- [ ] Recherche de rendez-vous par différents critères *(backend fait, front en cours)*
- [x] Partage d'agendas entre utilisateurs (acceptation, refus et annulation du partage)
- [ ] Import / export d'un agenda (format à définir)

### Fonctionnalités supplémentaires

- *À définir*

---

## API

Les données sont échangées en JSON. En cas d'erreur, la réponse contient `{ "erreur": "message" }`.

### Connexion

À la connexion ou à l'inscription, le serveur dépose un cookie `accessToken` (jeton JWT valable 30 minutes) qui identifie l'utilisateur.

| Méthode | Route | Description |
|---|---|---|
| `POST` | `/register` | Crée un compte (`userName`, `email`, `password`, `confirmPassword`) avec son agenda par défaut « Mon agenda », et connecte l'utilisateur |
| `POST` | `/login` | Connecte l'utilisateur (`email`, `password`) |
| `POST` | `/logout` | Ferme la session (efface le cookie) et redirige vers `/login` |
| `POST` | `/forget` | Envoie un mail de réinitialisation de mot de passe (`email`) |
| `POST` | `/reset` | Choisit un nouveau mot de passe depuis le lien reçu (`token`, `password`, `confirmPassword`) |
| `PUT` | `/api/mot-de-passe` | Change le mot de passe de l'utilisateur connecté (`oldPwd`, `password`, `confirmPassword`) |

### Agendas et activités

Toutes les routes `/api/...` demandent d'être connecté : sinon elles répondent `401`. Chaque utilisateur voit ses propres agendas et ceux qu'on lui a partagés ; il ne peut écrire que là où il a le droit `ecriture` (ou `proprietaire`).

| Méthode | Route | Description |
|---|---|---|
| `GET` | `/api/agendas` | Liste les agendas de l'utilisateur (les siens + ceux partagés avec lui), avec son `droit` sur chacun et `parDefaut` (`true` pour « Mon agenda ») et `proprietaire` (`nom`, `email`) pour un agenda partagé avec lui (`null` pour les siens) |
| `POST` | `/api/agendas` | Crée un agenda (`nom`, `couleur` au format `#RRGGBB`, `description` facultative) |
| `PUT` | `/api/agendas/:idAgenda` | Modifie un de ses agendas (mêmes champs) |
| `DELETE` | `/api/agendas/:idAgenda` | Supprime un de ses agendas avec ses activités et ses partages (`403` pour l'agenda par défaut) |
| `GET` | `/api/agendas/:idAgenda/activites?start=...&end=...` | Liste les activités de l'agenda qui chevauchent la période donnée ; les séries ont un champ `exceptions` (dates des occurrences à ne pas afficher) |
| `POST` | `/api/agendas/:idAgenda/activites` | Crée une activité (`titre`, `debut`, `fin`, `lieu` et `description` facultatifs). Avec `journeeEntiere: true`, `debut` et `fin` sont des dates sans heure (`YYYY-MM-DD`, fin exclue) |
| `PUT` | `/api/activites/:idActivite` | Modifie une activité (mêmes champs, sans changer d'agenda) |
| `DELETE` | `/api/activites/:idActivite` | Supprime une activité |
| `POST` | `/api/activites/:idActivite/occurrences` | Modifie une seule occurrence d'une série (`date` de l'occurrence + mêmes champs) : elle devient une activité simple |
| `DELETE` | `/api/activites/:idActivite/occurrences/:date` | Supprime une seule occurrence d'une série (`date` au format `YYYY-MM-DD`) |
| `GET` | `/api/activites/recherche?q=...&start=...&end=...&idAgenda=...` | Cherche dans les activités accessibles ; tous les paramètres sont facultatifs, `idAgenda` peut être répété pour plusieurs agendas |

### Partage d'agendas

Seul le propriétaire gère les partages de son agenda. Un nouveau partage est créé « en attente » : l'agenda n'apparaît chez le destinataire qu'une fois accepté. Il peut aussi la refuser : le partage reste, sans accès, et le propriétaire peut le relancer en repartageant.

| Méthode | Route | Description |
|---|---|---|
| `POST` | `/api/agendas/:idAgenda/partages` | Partage l'agenda avec un utilisateur (`email`, `droit` : `lecture` ou `ecriture`), ou met à jour son droit (relance un partage refusé) |
| `GET` | `/api/agendas/:idAgenda/partages` | Liste les partages de l'agenda avec l'`email`, le `droit` et l'`etat` de chacun (propriétaire uniquement) |
| `GET` | `/api/partages/en-attente` | Liste les partages en attente pour l'utilisateur connecté (agenda, propriétaire, droit) |
| `PATCH` | `/api/agendas/:idAgenda/partages/moi` | Répond au partage reçu sur cet agenda (`etat` : `accepte` ou `refuse`) ; `404` sans partage, `409` si accepté → refusé ou refusé → accepté |
| `DELETE` | `/api/agendas/:idAgenda/partages/:idUtilisateur` | Retire un partage (le propriétaire, ou l'utilisateur lui-même) |

### Pages Web

| Route | Page |
|---|---|
| `/` | Le calendrier (redirige vers `/login` si on n'est pas connecté) |
| `/login` | Connexion (redirige vers `/` si on est déjà connecté) |
| `/register` | Inscription (redirige vers `/` si on est déjà connecté) |

> Les routes sont ajoutées à ces tableaux au fur et à mesure de leur développement.

---

## Méthodologie (Scrum)

Le projet est organisé en sprints de 2 semaines. Pour chaque sprint, un dossier `sprints/sprintN/` contient :

- `backlog-sprint.md` — backlog du sprint ;
- `conception.md` — conception envisagée pour le sprint ;
- `sprint-review.md` — revue du sprint (fonctionnalités réalisées et validées, ou non) et rétrospective (ce qui a bien ou mal fonctionné, décisions pour le sprint suivant).

Le suivi des tâches se fait dans le [GitHub Project](https://github.com/users/Flachboy88/projects/2) de l'équipe : Backlog → In progress → Testing → In review → Done.

### Travail avec Git

- On ne pousse jamais directement sur `main` : chaque tâche est faite sur une branche, puis fusionnée par une **pull request**.
- Une tâche est terminée quand elle a été testée par son développeur, relue et testée par un collègue, puis fusionnée.
- Dans la description de la PR, `Closes #N` ferme automatiquement l'issue correspondante à la fusion.

### Versions

À la fin de chaque sprint, la branche principale est à jour et porte un tag correspondant au sprint :

| Tag | Contenu | Semaines |
|---|---|---|
| `v1` | Sprint 0 | s40 -> s42 |
| `v2` | Sprint 1 | s42 -> s45 |
| `v3` | Sprint 2 | s45 -> s47 |
| `v4` | Sprint 3 | s47 -> s50 |
| `release` | Version finale | s50 |
