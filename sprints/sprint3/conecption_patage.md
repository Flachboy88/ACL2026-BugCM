# Conception — Accepter ou refuser un partage d'agenda (#123)

Jusqu'ici, quand Alice partageait un agenda avec Bob, l'agenda apparaissait directement chez Bob, sans son accord. Le but de cette issue : le partage devient une invitation. Bob la retrouve dans une boîte de réception et décide de l'accepter ou de la refuser. Tant qu'il n'a pas accepté, il n'a aucun accès à l'agenda.

Cette conception ne couvre que le back. La boîte de réception côté client est dans une autre PR et s'appuiera sur les routes décrites ici.

## La colonne `etat`

Un partage est **en attente** (`'en_attente'`), **accepté** (`'accepte'`) ou **refusé** (`'refuse'`). Un refus ne supprime pas la ligne : le propriétaire voit que la personne a refusé, et peut relancer l'invitation.

```plantuml
@startuml modele-donnees
' Table partage après la migration 010 : ajout de la colonne etat
hide circle
skinparam linetype ortho

entity "utilisateur" as utilisateur {
    * id_utilisateur : INTEGER <<PK>>
    --
    * nom : TEXT
    * email : TEXT <<UNIQUE>>
}

entity "agenda" as agenda {
    * id_agenda : INTEGER <<PK>>
    --
    * nom : TEXT
    * couleur : TEXT
    * id_utilisateur : INTEGER <<FK>> (propriétaire)
}

entity "partage" as partage {
    * id_agenda : INTEGER <<PK>> <<FK>>
    * id_utilisateur : INTEGER <<PK>> <<FK>> (destinataire)
    --
    * droit : TEXT  ('lecture' | 'ecriture')
    * etat : TEXT  ('en_attente' | 'accepte' | 'refuse')  <<nouveau>>
}

utilisateur ||--o{ agenda : possède
agenda ||--o{ partage : est partagé
utilisateur ||--o{ partage : reçoit

note right of partage
  Migration 010 :
  etat NOT NULL DEFAULT 'accepte'
  CHECK (etat IN ('en_attente', 'accepte', 'refuse'))
  → les partages existants passent à 'accepte'.
  Un nouveau partage est inséré en 'en_attente'.
end note
@enduml
```

Migration `database/migrations/010_ajouter_etat_a_partage.sql` :

```sql
ALTER TABLE partage ADD COLUMN etat TEXT NOT NULL DEFAULT 'accepte' CHECK (etat IN ('en_attente', 'accepte', 'refuse'));
```

`DEFAULT 'accepte'` pour ne pas casser les précedents partage d'agenda. Les nouveaux partages passent par le POST

Le `CHECK` empêche toute autre valeur, comme pour `droit`.

## Cycle de vie d'un partage

```plantuml
@startuml etats-partage
' Cycle de vie d'une ligne de la table partage
hide empty description

state "en_attente" as EnAttente
EnAttente : aucun accès à l'agenda
EnAttente : visible dans GET /api/partages/en-attente

state "accepte" as Accepte
Accepte : accès selon le droit (lecture / ecriture)
Accepte : visible dans GET /api/agendas

state "refuse" as Refuse
Refuse : aucun accès à l'agenda
Refuse : visible par le propriétaire (etat = refuse)

[*] --> EnAttente : POST .../partages\n(propriétaire, 1er partage) → 201

EnAttente --> Accepte : PATCH .../partages/moi { etat: accepte }\n(destinataire) → 200
EnAttente --> Refuse : PATCH .../partages/moi { etat: refuse }\n(destinataire) → 200
Refuse --> EnAttente : POST .../partages (propriétaire)\nrelance → 200

EnAttente --> EnAttente : POST .../partages : change le droit → 200
Accepte --> Accepte : POST .../partages : change le droit → 200\nPATCH accepte → 200 (idempotent)
Refuse --> Refuse : PATCH refuse → 200 (idempotent)

Accepte -[dashed]-> Accepte : PATCH refuse → 409
Refuse -[dashed]-> Refuse : PATCH accepte → 409

EnAttente --> [*] : DELETE .../partages/:idUtilisateur → 204
Accepte --> [*] : DELETE .../partages/:idUtilisateur → 204
Refuse --> [*] : DELETE .../partages/:idUtilisateur → 204

note bottom
  DELETE : le propriétaire annule / coupe, ou le destinataire se retire.
  Supprimer l'agenda ou le compte supprime aussi le partage (ON DELETE CASCADE).
end note
@enduml
```

| Action | Qui | Avant | Après |
|---|---|---|---|
| Partager (`POST .../partages`) | propriétaire | — | `en_attente` (`201`) |
| Changer le droit (`POST .../partages` à nouveau) | propriétaire | `en_attente` / `accepte` | **inchangé**, seul le droit change |
| Relancer (`POST .../partages` à nouveau) | propriétaire | `refuse` | `en_attente`, avec le nouveau droit |
| Accepter (`PATCH .../partages/moi`, `etat: "accepte"`) | destinataire | `en_attente` / `accepte` | `accepte` |
| Refuser (`PATCH .../partages/moi`, `etat: "refuse"`) | destinataire | `en_attente` / `refuse` | `refuse` |
| Accepter un partage refusé / refuser un partage accepté | destinataire | `refuse` / `accepte` | **interdit** (`409`) |
| Se retirer (`DELETE .../partages/:idUtilisateur`) | destinataire | n'importe lequel | ligne supprimée |
| Annuler / couper (`DELETE .../partages/:idUtilisateur`) | propriétaire | n'importe lequel | ligne supprimée |

Changer le droit ne touche pas l'état d'un partage en attente ou accepté : un partage accepté ne redevient pas une invitation parce que le propriétaire passe la personne de lecture à écriture.

La **relance** passe par la même action « partager » : si la ligne existe déjà avec l'état `refuse`, l'`UPDATE` du droit la remet en `en_attente`, et l'invitation réapparaît dans la boîte de réception du destinataire. Il n'y a pas de limite au nombre de relances (comportement volontairement simple).

```sql
UPDATE partage SET droit = ?,
       etat = CASE WHEN etat = 'refuse' THEN 'en_attente' ELSE etat END
WHERE id_agenda = ? AND id_utilisateur = ?;
```

## Règle d'accès : seuls les partages acceptés comptent

Toute la logique d'accès passe déjà par `server/acces.js` (#92). C'est donc le seul endroit à changer pour que `GET /api/agendas`, les routes des activités et la recherche ignorent les invitations :

- `agendasAccessibles(idUtilisateur)` : la partie « agendas partagés » de l'union ajoute `AND p.etat = 'accepte'` ;
- `droitSurAgenda(idUtilisateur, idAgenda)` : la lecture du partage ajoute `AND etat = 'accepte'`. Un partage en attente ou refusé renvoie donc `null`, comme si aucun partage n'existait.

```sql
SELECT a.*, 'proprietaire' AS droit FROM agenda a WHERE a.id_utilisateur = ?
UNION ALL
SELECT a.*, p.droit AS droit
FROM agenda a
JOIN partage p ON p.id_agenda = a.id_agenda
WHERE p.id_utilisateur = ? AND p.etat = 'accepte'
ORDER BY nom;
```

Conséquence pour un destinataire qui n'a pas accepté (en attente ou refusé) :

| Route | Réponse |
|---|---|
| `GET /api/agendas` | l'agenda n'est pas dans la liste |
| `GET /api/agendas/:idAgenda/activites` | `404` |
| `POST /api/agendas/:idAgenda/activites`, `PUT` / `DELETE /api/activites/:id` | `404` |
| Recherche | les activités de l'agenda ne remontent pas |

Le côté propriétaire ne change pas : il reste `'proprietaire'` sur son agenda, qu'il ait des invitations en attente ou non.

## Les routes

Toutes sous `/api`, réservées aux utilisateurs connectés (`401` sinon).

| Méthode | Route | Rôle | Réponses |
|---|---|---|---|
| `GET` | `/api/partages/en-attente` | **nouveau** — boîte de réception de l'utilisateur connecté | `200` + liste (vide si rien) |
| `PATCH` | `/api/agendas/:idAgenda/partages/moi` | **nouveau** — accepter ou refuser l'invitation reçue sur cet agenda | `200` + le partage ; `400` / `404` / `409` |
| `POST` | `/api/agendas/:idAgenda/partages` | **modifié** — un nouveau partage est créé en attente ; un partage refusé est relancé | inchangées (`201` / `200` / `400` / `403` / `404`) |
| `GET` | `/api/agendas/:idAgenda/partages` | **modifié** — chaque partage porte son `etat` (le propriétaire voit les refus) | inchangées |
| `DELETE` | `/api/agendas/:idAgenda/partages/:idUtilisateur` | inchangé — propriétaire : annuler / couper ; destinataire : se retirer | `204` / `404` |

### Boîte de réception : `GET /api/partages/en-attente`

Liste les partages en attente dont l'utilisateur connecté est le destinataire, triés par nom d'agenda. Chaque élément contient de quoi afficher l'invitation sans autre appel : l'agenda, son propriétaire et le droit proposé.

```json
[
    {
        "idAgenda": 3,
        "nomAgenda": "Cours M1",
        "couleur": "#3366ff",
        "droit": "lecture",
        "proprietaire": {
            "idUtilisateur": 7,
            "nom": "Alice",
            "email": "alice@example.com"
        }
    }
]
```

La requête part de `partage` (filtré sur `id_utilisateur = moi` et `etat = 'en_attente'`), joint `agenda`, puis `utilisateur` sur le **propriétaire de l'agenda** (`agenda.id_utilisateur`), pas sur le destinataire. Le mot de passe n'est jamais renvoyé.

On ne voit que ses propres invitations : un autre utilisateur obtient une liste vide.

### Répondre : `PATCH /api/agendas/:idAgenda/partages/moi`

Le destinataire accepte ou refuse l'invitation reçue sur un agenda. `moi` est un segment fixe : l'utilisateur est celui du cookie, le client n'a donc **pas besoin de connaître son propre id** (aucune route ne le lui donne). Il ne peut répondre qu'à ses propres invitations.

Corps : `{ "etat": "accepte" }` ou `{ "etat": "refuse" }`. `"en_attente"` est refusé : remettre un partage en attente, c'est relancer, et seul le propriétaire le fait.

On utilise `PATCH` plutôt que deux routes `POST .../accepter` et `.../refuser` : accepter et refuser font la même chose (modifier le champ `etat` d'un partage), et les règles de transition restent ainsi à un seul endroit.

Déroulement :

1. `etat` absent ou différent de `accepte` / `refuse` → `400 { "erreur": "État invalide (accepte ou refuse)" }`. On valide avant de toucher la base.
2. On lit l'état actuel : `SELECT etat FROM partage WHERE id_agenda = ? AND id_utilisateur = ?` (moi). Pas de ligne → `404 { "erreur": "Partage introuvable" }`, sans distinguer « jamais invité » et « agenda inexistant », pour ne rien révéler.
3. On vérifie la transition :

   | État actuel ↓ / demandé → | `accepte` | `refuse` |
   |---|---|---|
   | `en_attente` | `200` | `200` |
   | `accepte` | `200` (rien ne change) | `409` « Ce partage a déjà été accepté » |
   | `refuse` | `409` « Ce partage a été refusé » | `200` (rien ne change) |

   `409 Conflict` plutôt que `400` : la requête est bien formée, c'est l'état actuel du partage qui l'empêche. Pour quitter un agenda accepté, le destinataire utilise le `DELETE` ; pour revenir sur un refus, il faut une relance du propriétaire. Les cas « rien ne change » répondent `200` (idempotence : un double clic ne produit pas d'erreur).
4. `UPDATE partage SET etat = ? WHERE id_agenda = ? AND id_utilisateur = ?`, puis `200` avec le partage (format ci-dessous).

On lit puis on écrit (deux requêtes) au lieu d'un seul `UPDATE` conditionnel, parce qu'un `UPDATE` seul ne permet pas de distinguer le `404` (pas de partage) du `409` (mauvaise transition).

Après une acceptation, l'agenda apparaît dans `GET /api/agendas` (le client le recharge). Après un refus, l'invitation sort de la boîte de réception et le propriétaire voit `etat: "refuse"` dans la liste des partages de son agenda.


### Supprimer : `DELETE /api/agendas/:idAgenda/partages/:idUtilisateur` (inchangé)

Reste la vraie suppression de la ligne : le propriétaire annule une invitation ou coupe un partage, ou le destinataire quitte un agenda (quel que soit l'état).

### Format d'un partage

Le JSON renvoyé par `POST .../partages`, `GET .../partages` et `PATCH .../partages/moi` gagne le champ `etat` :

```json
{
    "idAgenda": 3,
    "idUtilisateur": 12,
    "nom": "Bob",
    "email": "bob@example.com",
    "droit": "lecture",
    "etat": "en_attente"
}
```

Le propriétaire peut ainsi afficher « en attente » ou « refusé » à côté de chaque personne.

