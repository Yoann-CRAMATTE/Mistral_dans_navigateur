# Guide de déploiement des stratégies administrateur (F13)

Vibe Browser peut être piloté par un administrateur via les **politiques d'entreprise
Chrome / Edge**, lues en lecture seule dans `chrome.storage.managed`.
**Les stratégies admin priment toujours sur les réglages utilisateur**, et les
valeurs par défaut sont fail-closed.

## 1. Prérequis côté extension

Le manifeste déclare le schéma des politiques :

```json
"storage": {
  "managed_schema": "src/shared/admin-schema.json"
}
```

Le fichier `src/shared/admin-schema.json` définit les clés reconnues. Sans cette
déclaration, `chrome.storage.managed` reste vide et l'extension applique ses
valeurs par défaut (aucune restriction admin).

## 2. Clés de politique disponibles

| Clé | Type | Effet |
|-----|------|-------|
| `blockedSites` | `string[]` | Domaines bloqués **en plus** de la liste sensible (F4). |
| `allowedSites` | `string[]` | Si non vide, **seul** ce périmètre est autorisé (allowlist). Fail-closed : tout le reste est bloqué. |
| `lockWorkflowAuto` | `boolean` | Interdit l'exécution automatique des workflows (chat, `/nom`, planification). |
| `lockSettings` | `boolean` | Verrouille la page d'options (bouton Enregistrer désactivé). |

Les patterns sont des sous-chaînes de nom d'hôte, en minuscules (ex. `bank.example`,
`intranet.`). La correspondance se fait sur le hostname de l'URL.

## 3. Exemple de politique

```json
{
  "blockedSites": ["competitor.example", "webmail."],
  "allowedSites": [],
  "lockWorkflowAuto": false,
  "lockSettings": false
}
```

Exemple « périmètre fermé » (allowlist) :

```json
{
  "allowedSites": ["intranet.example", "tools.example"],
  "lockWorkflowAuto": true,
  "lockSettings": true
}
```

## 4. Déploiement

### Chrome (entreprise)

1. Déployer l'extension via la politique `ExtensionSettings` (Google Admin
   console ou strate GPO), avec l'ID d'extension obtenu après publication ou
   via `ExtensionInstallForcelist`.
2. Déposer les valeurs de `chrome.storage.managed` via le mécanisme de politique
   « 3rd party » de Chrome pour l'ID de l'extension :
   - Windows : `Software\Policies\Google\Chrome\3rdparty\extensions\<ID>\policy`
   - macOS / Linux : fichier de politique dans `/etc/opt/chrome/policies/managed/`
   - Google Admin console : « User & browser settings » puis politique de l'extension.
3. Redémarrer le navigateur. La page Options affiche « Des stratégies
   administrateur sont actives » quand des politiques sont détectées.

### Edge (entreprise)

Même principe avec les stratégies Edge :
`Software\Policies\Microsoft\Edge\3rdparty\extensions\<ID>\policy`
ou le centre d'administration Microsoft 365.

## 5. Comportement et limites

- **Lecture seule** : l'utilisateur ne peut pas modifier les politiques ;
  l'extension ne fait que les lire.
- **Priorité admin** : `blockedSites` s'ajoute aux sites bloqués par l'utilisateur ;
  `allowedSites` non vide restreint tout le reste, y compris les réglages utilisateur.
- **Fail-closed** : URL invalide refusée ; erreur de lecture des politiques =
  valeurs par défaut (aucune restriction supplémentaire, mais la liste sensible
  F4 reste active).
- **Workflows** : `lockWorkflowAuto` bloque l'exécution automatique ; les
  workflows à haut risque restent de toute façon non planifiables (S7/S14).
- **Vérification** : Options → message d'état ; le comportement de blocage se
  teste sur un site de la blocklist/allowlist.

## 6. Tests unitaires

La logique de fusion et de décision est testée sous Node, sans navigateur :

```bash
npm run test:admin
```
