# Vibe Browser - Extension Chrome/Edge avec assistant Mistral

> **Statut** : V2.0 avec additifs « navigation et permissions », « cookies, pop-ups et recherches multi-sources » et « indicateurs visuels » implémentés, ainsi que les additifs « questions utilisateur (ask_user) », « groupes d'onglets colorés par conversation » et « dictée vocale continue » — 424 tests automatisés verts ; recette manuelle Chrome/Edge à effectuer

**Vibe Browser** est une extension de navigateur (Manifest V3) inspirée des fonctionnalités publiques de *Claude for Chrome*, connectée à l'**API Mistral**. Elle permet de discuter avec un modèle Mistral en streaming, de lire la page active, de faire agir l'assistant sur la page sous contrôle utilisateur, de mémoriser un profil chiffré pour pré-remplir des formulaires, et de générer des documents à partir de modèles personnels.

---

## ✨ Fonctionnalités

| ID | Fonctionnalité | Statut |
|----|----------------|--------|
| F1 | Panneau latéral de chat avec streaming SSE | ✅ Implémenté |
| F2 | Contexte de page automatique (titre, URL, texte, sélection, joint à chaque message) | ✅ Implémenté |
| F3 | Actions sur la page, nouvel onglet et recherche web | ✅ Implémenté |
| F4 | Accès par site : sites ordinaires autorisés, catégories sensibles avec panneau | ✅ Implémenté |
| F5 | Popup avec état de connexion et onglet actif | ✅ Implémenté |
| F6 | Options (clé API, modèle, max tokens, etc.) | ✅ Implémenté |
| F7 | Compatibilité Chrome 116+ & Edge | ✅ Implémenté |
| F8 | Mémoire profil chiffrée (AES-GCM) | ✅ Implémenté |
| F9 | Modèles & publipostage | ✅ Implémenté |
| F10 | Multi-onglets (5 max par tâche) | ✅ Implémenté (V2) |
| F11 | Workflows enregistrés / rejouables + raccourcis `/nom` | ✅ Implémenté (V2) |
| F12 | Tâches planifiées locales (quotidien/hebdo/mensuel) | ✅ Implémenté (V2) |
| F13 | Stratégies administrateur (chrome.storage.managed) | ✅ Implémenté (V2) |
| F14 | Consentement cookies et fermeture des pop-ups automatiques, y compris dans les iframes | Implémenté |
| F15 | Recherches multi-sources séquentielles avec tableau comparatif | Implémenté |
| F16 | Curseur orange et bordure de travail | Implémenté |

---

## 📋 Prérequis

- **Compte Mistral La Plateforme** : [console.mistral.ai](https://console.mistral.ai)
- **Clé API** : Gratuite ou payante (les deux fonctionnent)
- **Navigateur** : Chrome 116+ ou Edge (Chromium)

---

## 🚀 Installation

### Depuis une release (ZIP)

1. **Télécharger le ZIP** de la dernière release : [GitHub Releases](https://github.com/Yoann-CRAMATTE/Mistral_dans_navigateur/releases)
2. **Décompresser** le ZIP dans un dossier
3. **Ouvrir Chrome/Edge** : `chrome://extensions/` ou `edge://extensions/`, puis activer le **mode développeur**
4. **Charger l'extension non empaquetée** et sélectionner le dossier décompressé
5. **Moteur local (compte Vibe)** : exécuter `native-host/install-native-host.sh` une fois, puis redémarrer le navigateur

Pour reconstruire le ZIP soi-même : `npm run package` (génère `dist/vibe-browser-<version>.zip`).

### Mode Développeur

1. **Cloner le dépôt** :
   ```bash
   git clone https://github.com/Yoann-CRAMATTE/Mistral_dans_navigateur.git
   ```

2. **Ouvrir Chrome/Edge** et aller sur :
   - Chrome : `chrome://extensions/`
   - Edge : `edge://extensions/`

3. **Activer le mode développeur** (interrupteur en haut à droite)

4. **Charger l'extension non empaquetée** :
   - Cliquer sur "Charger l'extension non empaquetée"
   - Sélectionner le dossier `Mistral_dans_navigateur`

5. **Configurer votre clé API** :
   - Cliquer sur l'icône de l'extension (🎨 V)
   - Aller dans "Options"
   - Entrer votre clé API Mistral
   - Cliquer sur "Tester la connexion"

---

## 🔧 Configuration

### Obtenir une clé API Mistral

1. Rendez-vous sur [console.mistral.ai](https://console.mistral.ai)
2. Connectez-vous ou créez un compte
3. Allez dans "API Keys" ou "Clés API"
4. Créez une nouvelle clé
5. Copiez la clé générée

> ⚠️ **Important** : La clé API est **secrète**. Ne la partagez jamais. Elle est stockée localement dans votre navigateur.

**Indicateur de connexion** : l'en-tête du panneau affiche l'état réel de la connexion, validé auprès de Mistral (`GET /v1/models`) : « Connecté · N modèles », « Clé invalide », « Non configuré » ou « Vérification impossible », avec infobulle (clé masquée `•••• 1234`). La page Options propose un bouton « Tester la connexion » et un lien direct vers [console.mistral.ai/api-keys](https://console.mistral.ai/api-keys/).

> ℹ️ **Veille OAuth** : Mistral n'offre pas encore d'OAuth public pour les applications tierces (« se connecter avec son compte Mistral ») — la clé API reste le seul moyen d'authentification (déc. 2026). La feature request [mistralai/mistral-vibe#1806](https://github.com/mistralai/mistral-vibe/issues/1806) suit le sujet ; le jour où Mistral ouvre l'OAuth, l'extension pourra basculer de la clé vers une connexion par compte.

### Plans disponibles

| Plan | Description | Limites |
|------|-------------|---------|
| **Gratuit** | Accès aux modèles basiques | Rate limits restrictifs, données peuvent servir à l'entraînement (opt-out manuel) |
| **Pro** | Modèles plus puissants, crédits API mensuels | Sans limite de requêtes (selon forfait) |

> ℹ️ L'extension fonctionne avec tous les plans. Les données API du plan gratuit peuvent être utilisées pour l'entraînement des modèles Mistral. Consultez la [console Mistral](https://console.mistral.ai) pour gérer vos préférences de confidentialité.

---

## 🎯 Utilisation

### Panneau de Chat

1. **Ouvrir le panneau latéral** :
   - Cliquer sur l'icône de l'extension → "Ouvrir le chat"
   - Ou utiliser le raccourci du navigateur pour les side panels

2. **Envoyer un message** :
   - Tapez votre message dans la zone de texte
   - Appuyez sur Entrée ou cliquez sur le bouton d'envoi

3. **Contexte de page automatique** :
   - La fenêtre active (titre, URL, texte, sélection) est jointe à chaque message, dans les deux modes
   - Le modèle l'utilise quand c'est pertinent et l'ignore pour les questions sur l'application

4. **Actions proposées** :
   - Navigation, lecture et recherche : autorisées sur les sites ordinaires, sans panneau.
   - Ajout au panier : autorisé sur demande, sans confirmation finale supplémentaire.
   - Commande, paiement, envoi ou suppression : **une confirmation séparée est demandée au moment de l'action**, même si tu l'avais déjà mentionnée.
   - Site sensible : une carte permet d'autoriser une fois, toujours, ou de refuser.

5. **Questions de l'assistant (ask_user)** :
   - Quand un choix dépend de tes préférences (couleur, modèle, taille…), l'assistant affiche une **carte question** dans le panneau : choix à sélectionner, option « Autre… » avec champ libre, bouton « Répondre ».
   - Ta réponse lui revient comme résultat d'outil : il agit ensuite selon elle, sans jamais la deviner.
   - En mode **Question**, la lecture de la page est libre, mais toute interaction (clic, saisie, navigation, ouverture d'onglet) exige d'abord une question via cette carte ; il agit ensuite selon ta réponse. Limite assumée : ce verrou est inscrit dans le prompt, pas bloqué techniquement.
   - La carte attend ta réponse 5 minutes (contre 60 s pour une permission) ; sans réponse, l'assistant le signale et ne suppose rien.

6. **Dictée vocale (micro)** :
   - Sans clé API, la dictée utilise la reconnaissance vocale du navigateur en **mode continu** : les pauses ne coupent plus, et le texte s'affiche **au fur et à mesure** dans la zone de saisie. Si le navigateur termine la session (silence long), elle est relancée automatiquement ; un second clic sur le micro arrête et valide le texte.
   - Avec clé API, l'audio est enregistré puis transcrit par Voxtral au moment de l'arrêt.

À la réouverture d'une conversation, le fil revient automatiquement tout en bas, sur le dernier message. Si vous remontez pendant la lecture, un petit bouton rond avec une flèche vers le bas apparaît dans la discussion ; un clic ramène tout le fil en bas. Tant que vous lisez plus haut, les nouveaux messages ne forcent pas le scroll automatique.

Pendant une demande, la bulle Vibe affiche « Vibe écrit… », le bouton Stop, l'heure d'envoi et un chronomètre discret : `En cours : 1,3 s`, actualisé cinq fois par seconde sans forcer le scroll. À la réponse finale, le chronomètre s'arrête et disparaît : seul « En cours » s'affiche pendant la génération, le total persistant a été supprimé. Il s'arrête également sur erreur, arrêt manuel, changement de conversation ou déconnexion. Un chat pixel anime la case de saisie : au repos il dort dans le coin droit avec des Z animés ; pendant la frappe il lève la tête et regarde (il se rendort quelques secondes après la dernière touche si le champ est vide, ou dès que le champ perd le focus) ; à l'envoi il se met à quatre pattes (vue de profil) et patrouille depuis le coin droit, avec une activité tirée au sort à chaque mission (marche, course, saut, creusage, chasse à la souris ou au papillon, balle, marche fière, rampe, somnambule — liste extensible) et un décor pixel art qui défile derrière lui (oiseau, sapins ou fleurs) ; à la fin il revient en douceur se coucher dans le coin droit. Le mode « réduire les animations » fige ces mouvements et masque le décor. Le bouton Stop reste visible et cliquable pendant tout le streaming : il abandonne la requête Mistral ou annule la session de l'hôte local, y compris pendant une confirmation ou le chargement des réglages. La bulle et l'historique reçoivent le même texte final `Arrêté.`, avec ou sans fragment. Chaque tour porte un identifiant `turnId` propagé de la sidebar à l'hôte natif : les chunks, fins et résultats d'outils d'un tour ancien sont ignorés. Stop répond immédiatement `Arrêté.` à l'hôte, mais un outil déjà en vol termine sa promise ; un outil en transit pendant l'annulation est acquitté `Arrêté.` sans être exécuté, pour débloquer l'appel MCP côté hôte ; tout nouvel envoi est refusé (« Réessayez ») tant qu'il peut encore utiliser le contexte partagé, même après une déconnexion qui réinitialise l'état local. Limite assumée : un clic ou une navigation déjà commencé peut finir ses effets, il n'est pas annulé rétroactivement. Une nouvelle conversation envoie `END`, réactive la saisie et invalide l'ancienne tâche, comme une déconnexion. Sous chaque bulle, l'heure et les boutons d'action (Copier, Recommencer) sont alignés sur une seule ligne, avec le chronomètre « En cours » pendant la génération uniquement. La barre de saisie utilise des boutons icônes : un éclair pour le mode (Automatique / Question) et une pilule avec l'icône officielle du modèle et son nom (Mistral Medium / Small / Large) ; chaque bouton ouvre un menu large avec noms complets, descriptions et coche sur le choix actif, refermable par Échap ou clic extérieur. Les choix sont mémorisés et appliqués à l'envoi suivant. Un petit son délicat signale la fin de chaque réponse (désactivable dans les Options, débloqué au premier envoi). Les réponses rendent le markdown courant — gras, italique, code en ligne et tableaux — et le message est re-rendu en entier à la fin du streaming pour que la mise en forme ne dépende pas du découpage des fragments. Le panneau s'adapte à la largeur du volet latéral, sans bande latérale.

### Remplissage de Formulaires (F8)

1. **Configurer votre profil** :
   - Allez dans Options → Profil
   - Remplissez vos informations (nom, prénom, email, etc.)
   - Sauvegardez

2. **Pré-remplir un formulaire** :
   - Sur une page avec un formulaire
   - L'extension détectera automatiquement les champs
   - **Confirmation requise par défaut** avant remplissage
   - Option "Ne plus demander sur ce site" disponible

### Modèles & Publipostage (F9)

1. **Importer un modèle** :
   - Allez dans Options → Modèles
   - Cliquez sur "Sélectionner un fichier"
   - Choisissez un fichier texte (.txt, .md, .html)
   - Donnez un nom à votre modèle

2. **Utiliser des variables** :
   - Dans votre modèle, utilisez la syntaxe `{{nom_variable}}`
   - Exemple : `Bonjour {{prénom}} {{nom}}`
   - Les variables seront remplacées par votre profil ou le chat

3. **Générer un document** :
   - Dans le chat, demandez à appliquer un modèle
   - Le résultat peut être copié dans le presse-papiers ou téléchargé

### Workflows & planification (F11/F12, V2)

1. **Enregistrer** : dans le panneau de chat, cliquez sur ● puis faites agir l'assistant (navigation, clics par texte, saisies, touches, défilements). Recliquez sur ● pour terminer. Les clics par coordonnées ne sont pas enregistrables (non rejouables de façon fiable).
2. **Approuver** : Options → Workflows → ✓. Toute modification du workflow invalide l'approbation (empreinte de version).
3. **Exécuter** : tapez `/nom_du_workflow` dans le chat, ou Options → Workflows → ▶. Les actions ordinaires sont rejouées sans confirmation étape par étape, avec validation S6 rejouée et sites autorisés vérifiés. Chaque action engageante redemande une confirmation séparée au moment de son exécution.
4. **Planifier** : Options → Planification (quotidien, hebdo, mensuel). Navigateur ouvert requis ; journal borné (100 entrées) et notification après chaque exécution.

Les workflows à haut risque (commande, paiement, suppression, envoi) demandent une **confirmation séparée pour chaque action concernée et à chaque exécution** ; ils ne sont **pas planifiables** (S7/S14). Le risque constaté à l'enregistrement est conservé dans l'étape, y compris pour une touche « Enter ». Un workflow « lecture seule » rejette les étapes de modification.

### Multi-onglets et recherches multi-sources (F10/F15, V2)

L'assistant peut travailler sur **5 onglets maximum par tâche** : il liste les onglets avec `list_tabs` puis cible chacun avec le paramètre `tabId`. Il peut aussi utiliser `open_tab` pour ouvrir une adresse dans un nouvel onglet et `search_web` pour lancer une recherche Bing, Google ou DuckDuckGo, **sans lire l'onglet source**. Pour `navigate`, c'est l'URL de destination qui est évaluée : on peut donc quitter GitHub ou une banque pour aller sur Bing sans lire la page d'origine. Si la demande impose **un nouvel onglet pour chaque site**, même un appel `navigate` du modèle est converti en ouverture de nouvel onglet ; une interdiction explicite de nouvel onglet reste respectée.

L'outil `research_sources` accepte une requête `{{query}}` et **1 à 5 URLs HTTP(S)**. Il ouvre les sources séquentiellement, traite leurs cookies et leurs pop-ups avant chaque lecture, laisse les onglets ouverts et retourne leurs textes au modèle pour produire un tableau comparatif. Chaque source reste soumise aux règles d'accès et au screening S13.

**Ouverture automatique et organisation** : si une demande implique de consulter ou comparer plusieurs sources, l'assistant ouvre lui-même les onglets nécessaires (`research_sources` / `open_tab`), sans confirmation préalable — ouvrir des onglets pour lire est une action passive. Les onglets de la discussion sont **regroupés dans un groupe d'onglets coloré** « Vibe : … » (permission `tabGroups`) : chaque conversation reçoit sa couleur (orange, jaune, rouge, vert, bleu…), l'onglet de départ y est inclus, chaque onglet ouvert par l'assistant rejoint le groupe **dès sa création** (pendant la tâche) et le groupe est réutilisé d'un message à l'autre.

**Boucle de contrôle** : après chaque ouverture ou navigation, l'assistant vérifie que la page a réellement chargé : une page 404, « Introuvable », « Mauvaise route » ou « Accès refusé » est détectée et signalée au modèle comme inexploitable, qui doit réessayer via `search_web` plutôt que d'inventer une adresse. Avant sa réponse finale, il vérifie que la demande est réellement satisfaite et s'appuie d'abord sur la page active. Ces règles valent pour les deux moteurs (prompt système de l'API, contexte et descriptions d'outils de l'hôte local).

**Plan numéroté et actions séquentielles** : pour toute tâche multi-étapes, le modèle annonce un **plan numéroté** affiché en checklist dans la bulle, qui se coche étape par étape (une étape = un appel d'outil). Les actions modifiant le navigateur sont **toujours exécutées une par une, dans l'ordre, en attendant le résultat de chacune** — jamais en parallèle, même entre onglets ; seule la lecture de plusieurs pages peut être parallélisée. Cette séquentialité est verrouillée par un test.

Le moteur local expose également `open_tab` et `list_tabs` via son serveur MCP. Au premier message d'une session ou lors d'un changement de conversation, les 10 derniers échanges et les documents sont transmis comme contexte, avec un étiquetage qui les distingue de la nouvelle instruction. Les messages suivants utilisent la session Vibe existante sans dupliquer l'historique.

Exemples : « depuis cet onglet GitHub, cherche “chapeau melon” sur Bing » ou « compare les pneus 205 55 R16 sur trois fournisseurs et mets les meilleurs rapports qualité-prix dans un tableau ».

### Cookies, pop-ups et indicateurs visuels (F14/F16)

Avant une lecture, une action, une navigation ou l'ouverture d'une source, l'assistant recherche les bannières de consentement dans la page et ses iframes. Il clique sur **Tout refuser** ; à défaut, il ouvre les paramètres, désactive les options non essentielles déjà actives et enregistre uniquement le minimum essentiel. Si seul **Tout accepter** est proposé, il s'arrête et demande un arbitrage explicite dans le panneau, sans mémoriser une autorisation permanente. Une bannière apparue après le premier scan est revérifiée.

Après un choix, la disparition de la bannière est vérifiée avant de mémoriser le traitement. L'assistant privilégie **Valider** puis **Fermer**, sans répéter une action déjà tentée. Si la bannière reste visible ou si son libellé initial est ambigu (« OK », par exemple), la lecture est bloquée et le panneau demande de confirmer le libellé réel, sans le présenter comme une acceptation globale.

Après le consentement, l'assistant détecte les dialogues, modales et pop-ups positionnées visibles, y compris dans les iframes, tout en excluant le contenu statique ordinaire. Il clique uniquement sur une fermeture ou un refus explicite : « Fermer », « Non merci », « Plus tard », « Refuser », « Bloquer » ou une icône de fermeture. « OK », « Got it », « S’abonner », « Autoriser », une acceptation des conditions ou de l’âge et les libellés combinés comme « Fermer et tout accepter » demandent ton arbitrage. Une suppression ou une désinscription n'est jamais cliquée automatiquement. Après chaque essai, la disparition est revérifiée ; au bout de 8 contrôles, une pop-up encore visible bloque la lecture ou l'action au lieu d'être déclarée fermée.

Pendant les clics, un curseur orange `#FA500F` de **48 px** rend le déplacement visible. Une bordure orange de **4 px** entoure l'onglet traité pendant toute la tâche, le suit lors d'un changement d'onglet et est réinstallée après une navigation. Elle est retirée à la fin, en cas d'erreur, d'arrêt ou de déconnexion.

---

## 🛡️ Sécurité & Confidentialité

### 🔒 Stockage des données

| Donnée | Emplacement | Chiffrement | Transmission |
|--------|-------------|--------------|--------------|
| Clé API | chrome.storage.local | ❌ Non | ✅ api.mistral.ai uniquement |
| Profil | chrome.storage.local | ✅ AES-GCM | ❌ Jamais |
| Modèles | IndexedDB | ❌ Non | ❌ Jamais |
| Consentements | chrome.storage.local | ❌ Non | ❌ Jamais |
| Règles d’accès « always » | chrome.storage.local (`sitePermissions`) | ❌ Non | ❌ Jamais |
| Règles d’accès « once » | chrome.storage.session (`siteSessionPermissions`) | ❌ Non | ❌ Jamais |
| Historique chat | Mémoire session | ❌ Non | ❌ Jamais |

### Accès aux sites (F4, S5)

La navigation, la lecture et la recherche sont **autorisées par défaut** sur les sites ordinaires : GitHub, Amazon, Bing, e-commerce, comparatifs fournisseurs et sites HTTP(S) inconnus mais valides.

Les catégories suivantes demandent une **autorisation dans le panneau latéral** au lieu d'être bloquées de façon opaque :

- **Banques** : BNP Paribas, Société Générale, Crédit Agricole, LCL, etc.
- **Webmails** : Gmail, Outlook, Yahoo, ProtonMail, etc.
- **Paiements** : PayPal, Stripe, Square, etc.
- **Administration et hébergement sensible** : GitLab, Bitbucket, AWS, Azure, Heroku, etc. GitHub est exclu de cette liste.
- **Gouvernement, santé et réseaux sociaux** : selon les catégories de `sensitive-sites.js`.

Dans **Options → Accès sites**, chaque règle porte sur un **hostname exact** et peut être :

- `allow`, `ask` ou `block` ;
- `once` : conservée dans `chrome.storage.session` ;
- `always` : conservée dans `chrome.storage.local` et révocable dans le panneau.

Les stratégies administrateur restent prioritaires. Une URL malformée ou un schéma non HTTP(S) reste bloqué en fail-closed ; une URL inconnue valide n'est plus bloquée par défaut.

### ⚙️ Validations de sécurité (S6)

Toutes les actions sont validées avant exécution :
- Type connu (navigate, click, fill, scroll)
- Sélecteur ≤ 500 caractères
- Valeur ≤ 5 000 caractères
- Lot ≤ 10 actions
- **Politique S7** : panier distingué de la commande ; confirmation séparée au moment de chaque action engageante

### Screening anti prompt-injection (S13, V2)

Le contenu des pages est traité comme une **donnée, jamais comme une instruction** :
- **Règles déterministes locales** : détection des injections classiques (FR/EN) ; chaque action doit correspondre à votre demande originale.
- **Classification via l'API Mistral** (endpoint de modération) avant que le texte d'une page n'atteigne le modèle.
- **Fail-closed** : en cas de doute, d'erreur ou de dépassement de délai (2,5 s), le contenu ou l'action est bloqué.

Les actions engageantes (commande finale, paiement, suppression, envoi) exigent **toujours une confirmation séparée au moment de l'action**, même si la demande initiale les mentionnait et y compris dans les workflows. Le libellé réel du bouton est revérifié avant le clic ; les actions à haut risque ne sont **pas planifiables** (S7/S14).

### 🔐 Chiffrement (S8)

- Le profil est chiffré localement avec **AES-GCM** via WebCrypto
- La clé de chiffrement est générée et stockée dans chrome.storage.local
- Impossible de déchiffrer sans la clé originale

### 🚫 Champs interdits (S9)

Les champs suivants ne seront **jamais** remplis automatiquement :
- Mots de passe (`type="password"`, `password`, `passwd`, `pwd`)
- Cartes bancaires (`credit`, `card`, `cvv`, `cvc`)
- Codes de sécurité (`security`, `code`, `pin`, `secret`, `token`)

---

## 📁 Structure du Projet

```
vibe-browser/
├── manifest.json                    # Configuration MV3
├── package.json                     # Scripts de développement
├── README.md                        # Documentation
├── CAHIER_DES_CHARGES.md            # Spécifications complètes
├── icons/                           # Icônes de l'extension
│   ├── icon16.png
│   ├── icon32.png
│   ├── icon48.png
│   └── icon128.png
└── src/
    ├── background/
    │   ├── service-worker.js        # Service Worker (routage, workflows, planification)
    │   ├── browser-agent.js         # Agent et outils CDP (S13, multi-onglets F10)
    │   ├── cookie-consent.js        # Consentement et fermetures de pop-ups, iframes comprises
    │   ├── work-indicator.js        # Curseur orange et bordure de travail
    │   └── local-engine.js          # Moteur local Vibe (hôte natif)
    ├── sidebar/
    │   ├── sidebar.html             # Panneau latéral de chat
    │   ├── sidebar.css
    │   ├── permission.css           # Carte d'autorisation et de confirmation
    │   └── sidebar.js
    ├── popup/
    │   ├── popup.html               # Popup de l'extension
    │   ├── popup.css
    │   └── popup.js
    ├── options/
    │   ├── options.html             # Page des options
    │   ├── options.css
    │   ├── options.js
    │   ├── site-access-panel.js     # Gestion des règles par hostname
    │   └── site-access-panel.css
    └── shared/
        ├── messages.js              # Contrats de messages
        ├── navigation.js            # URL HTTP(S) et moteurs de recherche
        ├── site-access.js           # Accès par site et règles once/always
        ├── action-policy.js         # Panier, commande et actions engageantes (S7)
        ├── cookie-policy.js         # Refus, essentiel, fermetures sûres et arbitrages
        ├── permission-broker.js     # Arbitrage utilisateur avec timeout/disconnect
        ├── sensitive-sites.js       # Catégories nécessitant une autorisation
        ├── mistral-client.js        # Client API Mistral
        ├── prompt-guard.js          # Screening anti-injection (S13)
        ├── workflows.js             # Workflows, approbation et risque par étape (F11, S7)
        ├── scheduler.js             # Tâches planifiées (F12, S14)
        ├── admin-policies.js        # Stratégies admin (F13)
        ├── admin-schema.json        # Schéma des politiques managées (F13)
        └── tabs.js                  # Multi-onglets (F10)
```

---

## 🧪 Tests

### Exécuter les tests unitaires

```bash
# Tous les tests
npm run test:all

# Test spécifique
npm run test:manifest
npm run test:messages
npm run test:sensitive
npm run test:encryption
npm run test:actions
```

### Tests implémentés

État vérifié : **424 tests sur 424 passent** avec `npm run test:all`. La syntaxe des 53 fichiers JS/MJS, les JSON, les identifiants HTML, les références locales, le CSS et `git diff --check` sont également validés. Il s'agit de tests unitaires, d'intégration simulée et d'une recette Chrome headless sur une fixture DOM, pas d'une mesure de couverture ni de la recette complète sur les sites réels dans Chrome/Edge.

| Module | Tests | Couverture |
|--------|-------|------------|
| manifest.json | ✅ Validation JSON, permissions, CSP | 100% |
| messages.js | ✅ Factory functions, action creators | 100% |
| sensitive-sites.js | ✅ Détection sites, catégories, performance | 100% |
| encryption | ✅ AES-GCM, chiffrement/déchiffrement | 100% |
| actions | ✅ Validation S6, S7 | 100% |
| prompt-guard | ✅ Injection FR/EN, haut risque, fail-closed (S13) | 100% |
| workflows | ✅ Empreinte, approbation S7, lecture seule, raccourcis (F11) | 100% |
| scheduler | ✅ Intervalles, alarmes, journal borné (F12, NF7) | 100% |
| tabs | ✅ Limite de 5 onglets (F10) | 100% |
| admin-policies | ✅ Allowlist/blocklist, priorité admin, fail-closed (F13) | 100% |
| navigation / action-policy | URL et recherches, panier/commande, libellés ambigus, risque conservé | Tests dédiés |
| site-access / permission-broker | Hostname exact, once/always, admin, timeout/disconnect | Tests dédiés |
| browser-agent | Nouvel onglet par site et interdiction explicite, recherche, destination, panier, libellé réel, moteur local, cookies, `research_sources`, curseur et bordure | Tests avec Chrome simulé |
| cookie-policy / cookie-consent | Refus, essentiel, paramètres, toggles, arbitrage, validation puis fermeture, bannière persistante ou ambiguë, bannière tardive et iframes | Tests unitaires et avec Chrome simulé |
| Politique et fermeture des pop-ups | Fermetures/refus sûrs, icônes, actions ambiguës ou dangereuses, iframes, persistance et exclusion du contenu statique | Tests unitaires, avec Chrome simulé et Chrome headless réel |
| work-indicator | Curseur 48 px, bordure, changement d'onglet et nettoyage | Tests avec Chrome simulé |
| service-worker | Workflows, lots d'actions et restauration du contexte local sans duplication ni mélange de conversations | Tests d'intégration |
| stop | Abandon Mistral par `AbortController`, `cancel` local par tour (`turnId`), arrêt pendant les réglages ou une permission, outils en vol sérialisés, reset à la déconnexion, fin `Arrêté.` et ignorance des messages tardifs | Tests d'intégration et clic Chrome réel après streaming |
| local-engine | Sérialisation pendant `cancelPending`, blocage temporaire d'un nouvel envoi puis reprise sur `done`/`error`, outils en vol invalidés par génération et réinitialisation sur déconnexion | Tests de courses sur le vrai moteur avec port natif simulé |
| native-host-cancel | `cancel` avant ou pendant `newSession`, y compris dans le même paquet que `prompt`, sans envoi du prompt annulé et avec réinitialisation du drapeau | Tests du processus hôte avec faux serveur ACP |
| browser-mcp | Catalogue `open_tab`/`list_tabs` et relais réel de `open_tab` par socket local | Test du processus MCP |
| sidebar-scroll | Réouverture en bas, scroll, chronomètre, chat pixel et Stop ; texte `Arrêté.` affiché et persisté avec ou sans fragment, permission fermée, saisie réactivée, `END`, couleurs des thèmes et spinner en mouvement réduit | Tests avec DOM simulé et captures Chrome réelles, y compris arrêt et nouvelle conversation |

### Recette manuelle Chrome/Edge restant à effectuer

- Charger l'extension réelle dans Chrome et Edge, puis vérifier une bannière cookies simple et une bannière dans une iframe : refus, minimum essentiel, enchaînement « Valider » puis « Fermer », bannière persistante et arbitrage avant « Tout accepter » ou un libellé ambigu.
- Sur des sites réels, vérifier une newsletter, une demande de notifications et une modale avec « OK » : fermeture sûre, arbitrage sans clic automatique, iframe et blocage si la pop-up persiste. La fixture Chrome headless automatise ces cas, mais ne remplace pas cette recette sur les consentements et pop-ups réels.
- Comparer trois fournisseurs réels avec `research_sources`, vérifier l'ouverture séquentielle des onglets, leur conservation et le tableau final. Demander aussi explicitement « un nouvel onglet pour chaque nouveau site » et vérifier qu'aucune destination ne réutilise l'onglet courant.
- Observer le curseur orange de 48 px et la bordure pendant le travail, après une navigation, lors d'un changement d'onglet, puis leur disparition à la fin, sur erreur et sur arrêt.
- Rouvrir une longue conversation, remonter dans le fil, vérifier l'apparition du bouton rond puis son retour au dernier message au clic, y compris pendant l'arrivée de nouveaux messages.
- Envoyer une demande réelle et vérifier la bulle Vibe : heure d’envoi, temps écoulé pendant le streaming, total figé à la réponse finale, chat perché qui tapote de la patte et remue la queue puis ferme les yeux avec ses Z pixel, et déplacement du chat vers la bulle suivante. Vérifier la ligne méta (heure + boutons, chronomètre « En cours » pendant la génération seulement), le chat blanc de la zone de saisie perché à droite de l’encadré (animé au focus, immobile avec ses Z sinon), les menus mode et modèle à icônes officielles (coche sur le choix actif, fermeture par Échap), le son de fin de réponse (option dans les Options) et l’élargissement du volet sans bande grise. Cliquer Stop après le premier fragment dans les moteurs Mistral et local, vérifier la fin `Arrêté.`, l’absence de scroll forcé et le mode « réduire les animations ».
- Avec le moteur local et l'hôte natif relancés, vérifier `list_tabs`, l'ouverture de plusieurs onglets avec `open_tab`, la restauration de l'historique après réouverture et l'absence de mélange entre deux conversations.

---

## 📄 Documentation Technique

### Architecture

```
Popup/Sidebar
    ↓ chrome.runtime.sendMessage
Service Worker (background)
    ├─ Gestion du chat (streaming SSE)
    ├─ Extraction du contexte page
    ├─ Validation des actions
    ├─ Gestion du profil chiffré
    └─ Client Mistral API
    ↓ chrome.scripting.executeScript
Content Script (injection)
    ├─ Lecture de la page
    └─ Exécution des actions
```

### Flux de données

1. **Chat** :
   ```
   Sidebar → Service Worker → Mistral API (SSE)
   Response → Sidebar (streaming)
   ```

2. **Contexte Page** :
   ```
   Sidebar → Service Worker → Content Script (extraction)
   Context → Service Worker → Sidebar
   ```

3. **Actions** :
   ```
   Sidebar → Service Worker (site + politique S7)
   Service Worker → User (uniquement si autorisation ou confirmation requise)
   User ✓ → Service Worker → Content Script (exécution)
   ```

### Contraintes techniques

- **Zéro dépendance runtime** (NF1) : Aucune bibliothèque externe
- **Manifest V3** : Service Worker module, pas de background page
- **CSP strict** (S3) : Pas de `eval`, pas de code distant
- **Permissions minimales** (S2) : `storage`, `scripting`, `tabs`, `activeTab`, `sidePanel` (+ `alarms` et `notifications` pour la planification F12, `nativeMessaging`/`debugger` pour le moteur local et les outils agent)

---

## 🎓 Exemples

### Exemple 1 : Chat simple

```
Utilisateur: "Quel est la capital de la France ?"
Vibe: "La capitale de la France est Paris."
```

### Exemple 2 : Utilisation du contexte page

1. Sur une page Wikipedia sur le chat
2. Demandez : "Résume-moi cette page en 3 points"
3. Vibe vous donne un résumé basé sur le contenu de la page, jointe automatiquement au message

### Exemple 3 : Remplissage de formulaire

1. Configurez votre profil dans Options → Profil
2. Sur un formulaire de contact
3. Cliquez sur "Pré-remplir le formulaire"
4. Confirmez
5. Les champs sont remplis automatiquement

### Exemple 4 : Publipostage

1. Importez un modèle de lettre dans Options → Modèles
2. Dans le chat : "Applique le modèle 'Lettre de motivation' avec mes infos"
3. Le modèle est rempli avec votre profil
4. Copiez le résultat dans votre document

---

## 🐛 Dépannage

### L'extension ne se charge pas

- Vérifiez que le mode développeur est activé
- Vérifiez que vous avez bien sélectionné le dossier racine (`Mistral_dans_navigateur`)
- Consultez les erreurs dans la console du navigateur (F12)

### La connexion échoue

- Vérifiez que votre clé API est valide sur [console.mistral.ai](https://console.mistral.ai)
- Vérifiez que vous avez copié toute la clé (sans espaces)
- Testez la connexion dans Options → "Tester la connexion"

### Les actions ne s'exécutent pas

- Vérifiez que le site est ordinaire ou que vous avez autorisé son hostname dans la carte ou dans Options → Accès sites
- Pour une commande, un paiement, un envoi ou une suppression, confirmez l'action concernée dans la carte au moment où elle apparaît
- Vérifiez que le sélecteur est valide (utilisez les outils de développement pour tester)

### Le chat ne répond pas

- Vérifiez votre connexion internet
- Vérifiez que votre clé API a suffisamment de crédits
- Essayez de rafraîchir la page du chat

---

## 🤝 Contribution

Les contributions sont les bienvenues !

1. Forker le projet
2. Créer une branche (`git checkout -b feature/nouvelle-fonctionnalité`)
3. Commiter vos changements (`git commit -m 'Ajout de la fonctionnalité'`)
4. Pousser vers la branche (`git push origin feature/nouvelle-fonctionnalité`)
5. Ouvrir une Pull Request

---

## 📜 Licence

MIT © [Yoann Cramatte](https://github.com/Yoann-CRAMATTE)

---

## 🔗 Liens utiles

- [Mistral AI](https://mistral.ai)
- [Console Mistral](https://console.mistral.ai)
- [Documentation Mistral API](https://docs.mistral.ai)
- [Chrome Extension Docs](https://developer.chrome.com/docs/extensions/mv3/)
- [Edge Extension Docs](https://docs.microsoft.com/en-us/microsoft-edge/extensions-chromium/)

---

## 📞 Support

Pour toute question ou problème, veuillez ouvrir une [Issue](https://github.com/Yoann-CRAMATTE/Mistral_dans_navigateur/issues).

---

*Généré avec ❤️ par Vibe Browser*
