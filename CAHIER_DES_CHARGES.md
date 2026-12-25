# CAHIER DES CHARGES — V2.0

## « Vibe Browser » — Extension Chrome/Edge avec assistant Mistral

| | |
|---|---|
| **Version** | 2.0 (validée) |
| **Base** | Acquis de la V1 + analyse comparative « Claude in Chrome » (Anthropic) — la V1 reste récupérable dans l'historique git |
| **Statut** | Validé pour développement — additifs « navigation et permissions », « cookies, pop-ups et recherches multi-sources », « indicateurs visuels », « questions utilisateur (ask_user) », « groupes d'onglets colorés par conversation » et « dictée vocale continue » validés et implémentés |
| **Cible navigateurs** | Chrome 116+, Edge (chromium) — **inchangé** |
| **Modèle d'authentification** | Clé API Mistral (La Plateforme) ou compte Mistral via hôte natif Vibe — **inchangé** |

> **Principe directeur de la V2** : prendre le meilleur des deux mondes. On absorbe les points forts de Claude in Chrome (multi-onglets, workflows rejouables, tâches planifiées, screening anti prompt-injection, contrôles admin) **sans renoncer** aux avantages de la V1 (Chrome **et** Edge, fail-closed sur les actions engageantes et les contenus douteux, profil chiffré AES-GCM, confirmation humaine, publipostage, dictée vocale, clé API gratuite, zéro dépendance runtime, zéro backend). La navigation et la lecture sur les sites ordinaires sont autorisées par défaut ; la confirmation reste obligatoire au moment des actions engageantes.

---

## 0. Delta par rapport à la V1

| # | Changement | Origine |
|---|-----------|---------|
| F10 | Multi-onglets (lecture + actions sur plusieurs onglets) | Claude in Chrome |
| F11 | Workflows enregistrés / rejouables + raccourcis | Claude in Chrome |
| F12 | Tâches planifiées locales (chrome.alarms) | Claude in Chrome |
| F13 | Contrôles admin équipe/entreprise (stratégies navigateur) | Claude in Chrome |
| S7 | **Modifiée** : navigation/lecture/recherche ordinaires autorisées ; panier sur demande ; confirmation séparée au moment de chaque commande, paiement, envoi ou suppression, y compris dans les workflows | Décision utilisateur |
| S13 | **Nouvelle** : screening anti prompt-injection du contenu non fiable | Claude in Chrome |
| S14 | **Nouvelle** : les tâches planifiées n'exécutent que des workflows approuvés, avec toutes les validations | Décision utilisateur |
| NF7–NF8 | **Nouvelles** : contraintes MV3 des alarmes, budget de latence du screening | Technique |
| — | Inchangés : F1–F9, S1–S6, S8–S12, NF1–NF6, Chrome+Edge, zéro backend | V1 |

### 0.1 Additif validé — navigation et permissions

- **Sites ordinaires** : navigation, lecture, sélection et recherche autorisées par défaut (GitHub, Amazon, Bing, e-commerce et comparatifs fournisseurs, y compris les sites inconnus valides).
- **Catégories sensibles** : banques, webmails, paiements, administration, santé, etc. passent en `ask` avec un panneau utilisateur ; elles ne sont plus bloquées de façon opaque. GitHub n'appartient plus à cette liste.
- **Règles par site** : hostname exact, décision `allow`/`ask`/`block`, portée `once` en `chrome.storage.session` ou `always` en `chrome.storage.local`. Les stratégies administrateur restent prioritaires.
- **Nouvel onglet et recherche** : `open_tab` et `search_web` (Bing, Google ou DuckDuckGo) fonctionne sans lire l'onglet source. Pour `navigate`, c'est la destination qui est évaluée, ce qui permet de quitter une page sensible.
- **Panier et commande** : l'ajout au panier est autorisé sur demande. La commande finale, le paiement, l'envoi et la suppression exigent une approbation séparée au moment de l'action, même si la demande initiale les mentionnait. Cette approbation n'est jamais mémorisée.
- **Cible réelle** : le libellé trouvé dans la page est revérifié avant le clic. Un clic par coordonnées, une touche ou un libellé ambigu (« OK », « Continuer ») pendant une commande demande confirmation.
- **Données sensibles et contenu menaçant** : mots de passe et cartes bancaires jamais saisis automatiquement ; un contenu détecté comme menaçant reste fail-closed et demande un arbitrage.

### 0.2 Additif validé — cookies, pop-ups, recherches multi-sources et indicateurs visuels

- **Cookies** : avant toute lecture, action, navigation ou ouverture de source, rechercher la bannière dans la page et ses iframes. Choisir « Tout refuser » ; à défaut, ouvrir les paramètres, désactiver les options non essentielles déjà actives et enregistrer le minimum essentiel. Ne jamais cliquer sur « Tout accepter » sans approbation explicite dans le panneau, sans autorisation permanente. Revérifier les bannières apparues après le premier scan. Après un choix, vérifier la disparition avant de mémoriser le traitement ; privilégier « Valider » puis « Fermer » sans répéter une action. Une bannière persistante ou un libellé initial ambigu bloque la lecture et ouvre un arbitrage confirmant le libellé réel.
- **Pop-ups parasites** : après le consentement, détecter les dialogues, modales et pop-ups positionnées visibles dans la page et ses iframes, en excluant le contenu statique ordinaire. Cliquer seulement sur une fermeture ou un refus explicite (« Fermer », « Non merci », « Plus tard », « Refuser », « Bloquer », icône de fermeture). « OK », « Got it », « S’abonner », « Autoriser », les acceptations de conditions ou d’âge, les libellés combinés et les actions de suppression/désinscription demandent un arbitrage ; aucune action ambiguë n'est cliquée automatiquement. Revérifier la disparition après chaque essai, avec 8 contrôles maximum : une pop-up persistante bloque la lecture ou l'action au lieu d'être déclarée fermée.
- **Recherche multi-sources** : `research_sources` accepte une requête `{{query}}` et 1 à 5 URLs HTTP(S), ouvre les sources séquentiellement, traite leurs cookies et pop-ups, laisse les onglets ouverts et retourne leurs textes au modèle pour produire un tableau comparatif. F4, F10 et S13 restent applicables à chaque source.
- **Onglet par site** : lorsque la demande impose un nouvel onglet pour chaque site, tout appel `navigate` est converti en ouverture de nouvel onglet, avec la même autorisation de destination et le même traitement des cookies et pop-ups. Une interdiction explicite de nouvel onglet reste prioritaire.
- **Curseur** : pendant les clics, afficher un curseur orange `#FA500F` de 48 px minimum.
- **Bordure de travail** : afficher une bordure orange de 4 px sur l'onglet traité pendant toute la tâche, la déplacer lors d'un changement d'onglet et la réinstaller après une navigation. La retirer dans tous les cas à la fin, sur erreur, arrêt ou déconnexion.

### 0.3 Additif validé — connexion validée, plan numéroté, ouverture automatique et groupes d'onglets

- **Indicateur de connexion validé** : l'en-tête du panneau affiche l'état réel de la connexion, vérifié auprès de Mistral (`GET /v1/models`) : « Connecté · N modèles », « Clé invalide », « Non configuré », « Vérification impossible », avec infobulle (clé masquée `•••• 1234`). Options : bouton « Tester la connexion » et lien direct vers console.mistral.ai/api-keys. Rafraîchi à l'ouverture, après enregistrement d'une clé, à la fermeture des Options, au changement de clé et après chaque réponse.
- **Veille OAuth** : pas d'OAuth public Mistral pour apps tierces à ce jour (déc. 2026) ; la clé API reste le seul moyen d'authentification. Feature request upstream mistralai/mistral-vibe#1806 suivie pour basculer vers une connexion par compte le jour où elle aboutit.
- **Plan numéroté** : pour toute tâche multi-actions, le modèle annonce un plan numéroté (une étape par appel d'outil, dans l'ordre) ; le panneau l'affiche en checklist qui se coche après chaque action terminée (messages `PLAN` / `PLAN_STEP`).
- **Actions séquentielles** : toute action modifiant le navigateur est exécutée une par une, dans l'ordre, en attendant le résultat de chacune — jamais en parallèle, même entre onglets. Seule la lecture de pages peut être parallélisée. Règle inscrite dans le prompt système et verrouillée par un test d'ordre d'exécution.
- **Ouverture automatique multi-sources** : si la demande implique plusieurs sources à consulter ou comparer, l'agent ouvre lui-même les onglets (`research_sources` / `open_tab`) sans confirmation préalable (\1
- **Boucle de contrôle** : après chaque `open_tab`/`navigate`, la page lue est vérifiée (404, « Introuvable », « Not found », « Mauvaise route », « Accès refusé », page vide) ; une page en erreur est signalée au modèle comme inexploitable, qui doit réessayer via `search_web` au lieu de d'inventer une URL. Avant la réponse finale, le modèle vérifie que la demande est réellement satisfaite. Règles injectées dans le prompt système (moteur API) et dans le contexte de l'hôte local avec les descriptions des outils MCP (moteur local).
- **Groupe d'onglets** : les onglets ouverts par l'agent (≥ 2) sont regroupés dans un groupe nommé « Vibe : <tâche> » (permission `tabGroups`), pour les distinguer des onglets personnels.
- **Questions utilisateur (ask_user)** : outil `ask_user` (question + options courtes, 6 max) déclaré côté API Mistral et côté serveur MCP local (liste blanche) ; le service worker affiche une carte question dans le panneau via le broker de permissions étendu (champ `answer` transmis, délai propre à la demande : 5 min pour une question contre 60 s pour une permission, délai MCP aligné côté hôte local). Carte : choix à sélection unique, option « Autre… » avec champ libre, bouton « Répondre » (Entrée dans le champ libre répond aussi). La réponse revient au modèle comme résultat d'outil. Mode Question redéfini : lecture de la page libre, outils fournis, mais le prompt impose ask_user avant toute interaction (clic, saisie, navigation, ouverture d'onglet), puis l'action suit la réponse — verrou de prompt assumé, non technique. Mode Automatique : ask_user sert aux choix de préférences et complète les cartes de permission existantes (sites sensibles, actions engageantes).
- **Groupes d'onglets colorés par conversation** : chaque discussion reçoit une couleur (palette orange → jaune → rouge → vert → bleu → rose → violet → cyan → gris, première libre, mémorisée en `chrome.storage.session` par `conversationId`) ; le groupe « Vibe : <sujet> » réutilise l'id de groupe mémorisé d'un tour à l'autre, inclut l'onglet de départ (onglet actif à l'envoi) et les onglets touchés par l'agent, avec **groupement incrémental** : chaque onglet ouvert rejoint le groupe dès sa création (dans `openNewTab`), le groupement de fin de tour restant en filet de sécurité (fin, erreur, Stop), dans les deux moteurs (API via `runBrowserTask`, local via `groupLiveTabs`). Rendu natif navigateur : seule la barre d'onglets via `tabGroups` est pilotable par une extension — pas d'« aura » dessinée autour des onglets possible.
- **Dictée vocale continue (micro)** : sans clé API, la reconnaissance navigateur (`SpeechRecognition`) passe en `continuous` + `interimResults` : les pauses ne coupent plus la dictée, le texte s'affiche au fur et à mesure dans la zone de saisie (reconstruction idempotente des résultats, sans duplication, texte préexistant conservé), et toute fin de session inattendue est relancée tant que l'utilisateur n'a pas arrêté ; le provisoire restant est validé à l'arrêt. Erreurs `aborted`/`no-speech` ignorées. Avec clé API, l'enregistrement MediaRecorder est transcrit par Voxtral à l'arrêt (inchangé).

---

---

## 1. Contexte et objectif

Développer une extension de navigateur (Manifest V3) inspirée des fonctionnalités publiques de *Claude for Chrome*, connectée à l'**API Mistral** : un panneau latéral permet de discuter avec un modèle Mistral en streaming, de lire les pages actives, de faire agir l'assistant sur le navigateur sous contrôle utilisateur, de mémoriser un profil chiffré pour pré-remplir des formulaires, de générer des documents à partir de modèles personnels, **et — nouveau en V2 — d'automatiser des tâches récurrentes multi-onglets de façon sûre (workflows rejouables, planification, screening anti-injection)**.

## 2. Utilisateurs cibles

Toute personne disposant d'un compte Mistral La Plateforme et d'une clé API (gratuite ou payante), ou d'un compte Mistral connecté à Vibe (moteur local). Interface pensée pour être utilisable par un non-développeur. **Nouveau en V2** : déploiements en équipe/entreprise avec stratégies d'administration (F13).

## 3. Fonctionnalités

### 3.1 Fonctionnalités reprises de la V1 (inchangées)

| ID | Fonctionnalité | Description |
|----|----------------|-------------|
| F1 | Panneau latéral de chat | Conversation avec un modèle Mistral, réponses en streaming SSE, historique local. Réouverture systématiquement en bas du fil ; bouton rond de retour au dernier message lorsque l'utilisateur remonte, sans scroll automatique forcé pendant sa lecture. La bulle Vibe contient l'attente, Stop, l'heure d'envoi et le chronomètre ; celui-ci affiche le temps écoulé pendant la génération puis disparaît (total persistant supprimé), sans forcer le scroll. Un chat pixel anime la case de saisie : dormant au coin droit avec des Z au repos, tête levée pendant la frappe (rendormi quelques secondes après la frappe si le champ est vide, ou au blur), patrouille de profil à quatre pattes depuis le coin droit pendant le travail avec activité tirée au sort (marche, course, saute, creuse, souris, papillon, balle, fier, rampe, somnambule — liste extensible) et décor pixel art (oiseau, sapins, fleurs) qui défile en arrière-plan, retour en douceur au coin droit à la fin ; le mode « réduire les animations » fige ces mouvements et masque le décor. Sous chaque bulle, l'heure et les boutons d'action sont alignés sur une ligne, avec le chronomètre « En cours » pendant la génération uniquement ; la barre de saisie propose un bouton éclair pour le mode (Automatique / Question) et une pilule icône officielle + nom pour le modèle (Medium / Small / Large), chacun ouvrant un menu large avec noms complets, descriptions et coche sur le choix actif (fermeture par Échap ou clic extérieur, choix mémorisés) ; les bulles rendent le markdown courant (gras, italique, code en ligne, tableaux) avec re-rendu complet en fin de streaming ; un son délicat de fin de réponse (Web Audio, option désactivable) signale la completion, et le panneau s'adapte à la largeur du volet. Stop reste cliquable pendant le streaming et abandonne la requête Mistral ou annule la session locale, y compris pendant les réglages ou une confirmation. Chaque tour porte un identifiant `turnId` propagé de bout en bout ; un outil déjà en vol termine sa promise mais son résultat est ignoré et tout nouvel envoi est refusé jusqu'à sa fin. Limite assumée : un clic ou une navigation déjà commencé n'est pas annulé rétroactivement. La bulle et l'historique persistent le même texte `Arrêté.`, avec ou sans fragment ; `END` et la déconnexion invalident l'ancienne tâche et réactivent la saisie. |
| F2 | Contexte de page | Automatique : titre, URL, sélection et texte de la fenêtre active joints à chaque message (deux modes), consommés par les deux moteurs ; le modèle les utilise si pertinent et les ignore sinon. Page illisible (chrome://, site sensible) : envoi sans contexte. |
| F3 | Actions sur la page | Actions proposées par l'assistant (`navigate`, `click`, `fill`, `scroll`, saisie, touches), exécutées selon S7. |
| F4 | Accès aux sites | Sites ordinaires autorisés ; catégories sensibles soumises à un panneau d'autorisation par hostname exact, avec règles utilisateur réutilisables et stratégies admin prioritaires. |
| F5 | Popup | État de connexion, onglet actif, accès au panneau et aux options. |
| F6 | Options | Clé API, modèle, max tokens, panneau « Accès sites » (autoriser, demander ou bloquer par hostname), sites bloqués additionnels, test de connexion. |
| F7 | Compatibilité | Un seul codebase MV3 pour **Chrome et Edge**. |
| F8 | Mémoire (profil) | Nom, prénom, adresse, e-mail, téléphone stockés **localement et chiffrés** (AES-GCM) ; pré-remplissage de formulaires avec confirmation par défaut et option « ne plus demander sur ce site ». |
| F9 | Modèles & publipostage | Bibliothèque de lettres types importées par sélecteur de fichier, champs `{{…}}` remplis depuis la mémoire ou le chat ; sortie : presse-papiers, téléchargement, ou injection best-effort dans la page. |

### 3.2 Nouvelles fonctionnalités V2

| ID | Fonctionnalité | Description |
|----|----------------|-------------|
| F10 | **Multi-onglets** | L'assistant peut lire et agir sur **plusieurs onglets** dans une même tâche (5 maximum), ouvrir un **nouvel onglet** et lancer une **recherche web** sans lire l'onglet source. Chaque cible est soumise à F4 ; pour une navigation, seule la destination est évaluée. |
| F11 | **Workflows enregistrés / rejouables** | Enregistrer une séquence d'actions, la stocker **localement**, la rejouer à la demande ou via `/nom`. **Approbation à la création et à chaque modification** ; validation S6 rejouée et bouton d'arrêt permanent. Les actions ordinaires sont rejouées sans confirmation étape par étape, mais chaque commande, paiement, envoi ou suppression redemande une **confirmation séparée au moment de l'action**. Le risque constaté à l'enregistrement est conservé dans l'étape. |
| F12 | **Tâches planifiées** | Exécuter un workflow F11 à intervalle (quotidien, hebdo, mensuel) via `chrome.alarms`, **100 % local, sans backend**. Activation explicite par workflow. Journal des exécutions local et purgeable, notification après chaque exécution. **Contrainte documentée** : ne s'exécute que lorsque le navigateur tourne (limite MV3). |
| F13 | **Contrôles admin (équipes/entreprises)** | Déploiement de **stratégies navigateur** (Chrome/Edge enterprise policies via `chrome.storage.managed`, lecture seule pour l'extension) : blocklist/allowlist de sites imposée, verrouillage de réglages (ex. interdire l'exécution automatique des workflows). **Les stratégies admin priment sur les réglages utilisateur**, valeurs par défaut fail-closed. |
| F14 | **Consentement cookies et fermetures de pop-ups automatiques** | Refus global prioritaire, sinon minimum essentiel via les paramètres et toggles ; iframes et bannières tardives prises en charge. Les pop-ups ne sont fermées que par une action sûre et vérifiée ; toute action ambiguë exige un arbitrage explicite, jamais persistant, et une pop-up persistante bloque la suite. |
| F15 | **Recherches multi-sources** | `research_sources` ouvre séquentiellement 1 à 5 sources HTTP(S) pour une requête `{{query}}`, traite leurs cookies et pop-ups, laisse les onglets ouverts et fournit leurs textes pour un tableau comparatif. |
| F16 | **Indicateurs visuels de travail** | Curseur orange de 48 px pendant les clics ; bordure orange de 4 px sur l'onglet actif de la tâche, suivant les onglets et navigations, retirée à la fin, sur erreur, arrêt ou déconnexion. |

## 4. Hors périmètre V2

- Pas de compte utilisateur ni de backend propre (l'extension appelle directement `https://api.mistral.ai` ; planification et workflows 100 % locaux).
- Pas de « sign-in navigateur » OAuth (clé API retenue, moteur local Vibe en prototype).
- Pas de synchronisation cloud, pas de publication sur les stores.
- Pas d'édition native de documents Office 365 via Microsoft Graph.
- Pas d'exécution planifiée navigateur fermé (contrainte MV3, voir F12/NF7) — pas de contournement par service cloud.

## 5. Exigences de sécurité et confidentialité

### 5.1 Exigences reprises de la V1 (inchangées)

- **S1** — Clé API stockée localement, jamais journalisée, envoyée uniquement à `api.mistral.ai`.
- **S2** — Permissions minimales : `storage`, `scripting`, `tabs`, `activeTab`, `sidePanel` (+ `nativeMessaging`, `debugger` pour le moteur local/outils ; **`alarms` ajouté en V2 pour F12**, justifié et documenté).
- **S3** — CSP MV3 par défaut : aucun code distant, aucun `eval`.
- **S4** — `navigate` limité à `http:`/`https:`.
- **S6** — Validation stricte des actions : type connu, sélecteur ≤ 500 caractères, valeur ≤ 5 000 caractères, lot ≤ 10 actions. **Rejouée à chaque exécution de workflow (F11) et de tâche planifiée (F12).**
- **S8** — Profil F8 chiffré au repos (AES-GCM via WebCrypto), jamais transmis à l'API ni à un tiers.
- **S9** — Champs interdits au remplissage automatique : mot de passe, carte bancaire, CVV, codes de sécurité.
- **S10** — Consentement « ne plus demander » stocké par domaine, réversible.
- **S11** — Bouton « Effacer toute la mémoire » (profil + consentements + règles d'accès + **workflows + planifications + journaux**), suppression définitive des stockages local et de session concernés.
- **S12** — Les modèles F9 ne sont jamais envoyés à l'API Mistral tels quels.

### 5.2 Exigences modifiées / nouvelles V2

- **S5 (modifiée)** — URL malformée ou schéma non web bloquée (fail-closed). Une URL HTTP(S) inconnue mais valide est un site ordinaire autorisé ; les catégories sensibles passent en `ask` et les blocages admin/utilisateur restent fermés.
- **S7 (modifiée)** — **Navigation, lecture et recherche autorisées sur les sites ordinaires**. L'ajout au panier est autorisé lorsqu'il est demandé ; un panier non demandé demande confirmation. **Toute commande finale, tout paiement, envoi ou suppression exige une approbation humaine séparée au moment de l'action**, même si la demande initiale la mentionnait et même dans un workflow approuvé. Cette approbation vaut uniquement pour l'action présente et n'est jamais persistée. Les clics par coordonnées, touches et libellés ambigus pendant une commande sont soumis à la même confirmation. Les workflows conservent la validation S6, le screening S13 et le bouton d'arrêt ; les lots d'actions et le moteur local appliquent la même politique.
- **S13 (nouvelle)** — **Screening anti prompt-injection**. Tout contenu non fiable (page web, email, document importé) est traité comme *donnée, jamais comme instruction*. Double approche :
  1. **Règles déterministes locales** : les instructions trouvées dans le contenu des pages ne sont jamais exécutées comme des ordres ; la politique d'action distingue navigation, panier et finalisation, puis revérifie le libellé réel de la cible avant le clic ;
  2. **Classification par l'API Mistral** (endpoint de modération ou appel dédié à un petit modèle) pour détecter les tentatives d'injection dans le contenu avant qu'il n'influence l'agent. Aucun classifieur local embarqué (respect de NF1).
  En cas de doute : **blocage + demande de confirmation (fail-closed)**. Le screening s'applique au chat libre, aux workflows F11 et aux tâches planifiées F12.
- **S14 (nouvelle)** — **Tâches planifiées sûres** : F12 ne peut exécuter que des workflows F11 approuvés ; elles héritent de toutes les validations (S4, S5, S6, S13) ; chaque exécution est journalisée localement et notifiée ; désactivation en un clic. **Les workflows contenant une action engageante ne sont pas planifiables**, car personne ne peut confirmer au moment de l'alarme.

## 6. Exigences non fonctionnelles

- **NF1** — Zéro dépendance runtime ; tests via `node:test`. Le screening S13 passe par l'API Mistral, pas par une bibliothèque embarquée.
- **NF2** — Panneau ouvert < 1 s ; streaming fluide.
- **NF3** — Contexte page plafonné (~8 000 caractères de texte, 2 000 de sélection).
- **NF4** — Textes d'interface explicites pour non-développeurs.
- **NF5** — Détection des champs de formulaire 100 % locale.
- **NF6** — Le remplissage F8 réutilise le pipeline d'actions F3 (validation + approbation).
- **NF7 (nouvelle)** — Les tâches planifiées F12 ne s'exécutent que navigateur ouvert (contrainte MV3 documentée dans l'interface) ; fréquence minimale configurable, journal local borné (ex. 100 dernières exécutions).
- **NF8 (nouvelle)** — Le screening S13 ne dégrade pas NF2 : exécuté de façon asynchrone avec budget de latence ; en cas de dépassement ou d'indisponibilité de l'API, comportement **fail-closed** (action bloquée, confirmation demandée).

## 7. Architecture

```
extension/
├── manifest.json                    # MV3, service worker module, side panel (+ permission alarms)
├── src/background/
│   ├── service-worker.js            # routage, workflows, planification, broker de permissions
│   ├── browser-agent.js             # outils navigateur, open_tab/search_web/research_sources, politique des cibles
│   ├── cookie-consent.js            # consentement et pop-ups dans la page et les iframes
│   ├── work-indicator.js            # curseur orange et bordure de travail
│   └── local-engine.js              # moteur local Vibe, outils MCP et restauration du contexte par conversation
├── src/sidebar/                     # chat + permission.css (carte d'arbitrage utilisateur)
├── src/popup/                       # popup
├── src/options/                     # réglages + site-access-panel.js/css (« Accès sites »)
└── src/shared/
    ├── navigation.js                # URL HTTP(S) et recherches Bing/Google/DuckDuckGo
    ├── site-access.js               # décision par site, rules once/always, priorités admin
    ├── action-policy.js             # panier, checkout, actions engageantes, données sensibles
    ├── cookie-policy.js             # refus, essentiel, fermetures sûres et arbitrages
    ├── permission-broker.js         # demandes/réponses utilisateur avec timeout et disconnect
    ├── sensitive-sites.js           # catégories nécessitant une autorisation
    ├── prompt-guard.js              # screening anti-injection S13
    ├── workflows.js                 # validation, empreinte et risque conservé par étape
    ├── scheduler.js                 # planification F12
    ├── admin-policies.js            # stratégies admin F13
    ├── messages.js                  # contrats de messages
    └── tabs.js                      # limite multi-onglets F10
```

Flux : popup/sidebar → `chrome.runtime` → service worker → `chrome.scripting`/`chrome.debugger` (lecture/actions multi-onglets) ; chat en streaming via port dédié vers l'API Mistral ; `PERMISSION_REQUEST`/`PERMISSION_RESPONSE` sur le port de chat pour les accès et actions soumis à arbitrage ; workflows et planifications exécutés par le service worker avec screening S13 et politique S7 ; stratégies admin lues via `chrome.storage.managed`.

## 8. Authentification et coûts

- Clé API obtenue sur console.mistral.ai. **Plan gratuit disponible** — suffisant pour tester. **Attention** : sur le plan gratuit, les données API peuvent servir à l'entraînement des modèles Mistral (opt-out manuel dans la console).
- **Nouveau en V2** : le screening S13 et la planification consomment des appels API supplémentaires (classification de contenu). Le coût est signalé dans les options ; le moteur local Vibe (hôte natif) reste une alternative sans clé API.
- L'extension ne distingue pas le forfait : elle valide la clé par un appel de test.

## 9. Données et stockage

- Clé API, réglages, consentements par site : `chrome.storage.local`.
- Règles d'accès « always » : `chrome.storage.local` (`sitePermissions`) ; règles « once » : `chrome.storage.session` (`siteSessionPermissions`). Les approbations d'actions engageantes ne sont jamais stockées.
- Profil F8 chiffré : `chrome.storage.local` (AES-GCM).
- Modèles F9 : IndexedDB.
- **Workflows F11** : IndexedDB ou `chrome.storage.local` (local uniquement, avec version et empreinte d'approbation — toute modification invalide l'approbation, S7).
- **Planifications F12 et journal d'exécutions** : `chrome.storage.local` + `chrome.alarms` (local uniquement, borné NF7).
- **Stratégies admin F13** : `chrome.storage.managed` (lecture seule, déployées par l'administrateur via les politiques Chrome/Edge).
- Historique de chat : `chrome.storage.local` (50 conversations max).

## 10. Qualité, tests et recette

- Tests unitaires V1 conservés : manifest, contrats de messages, validation d'actions, sites sensibles, extraction de contexte, client Mistral (SSE + erreurs HTTP), prompts/publipostage, chiffrement.
- **Tests navigation et permissions** : URL/recherche, intention panier/commande, hostname exact, règles once/always, priorités admin, broker avec timeout/disconnect, GitHub/Amazon/Bing autorisés, nouvel onglet depuis une page sensible, nouvel onglet par site même si le modèle appelle `navigate`, interdiction explicite respectée, libellé réel revérifié, moteur local, workflows et lots d'actions avec faux port de chat.
- **Tests arrêt de la réponse** : signal `AbortController` transmis à la requête Mistral, abandon sur `STOP` y compris pendant le chargement des réglages ou une `PERMISSION_REQUEST`, fin `Arrêté.` au lieu d'une erreur, identifiant de tour `turnId` filtrant les chunks, fins et outils tardifs, filtrage des anciennes générations sur `END` et déconnexion ; clic réel sur Stop après un fragment de streaming.
- **Tests des courses locales et natives** : chaque tour porte un `turnId` propagé de la sidebar à l'hôte natif ; les chunks, `done`, erreurs et outils d'un tour ancien sont ignorés, un outil déjà en vol est suivi jusqu'à la fin réelle de sa promise (Stop répond `Arrêté.` immédiatement à l'hôte), un outil en transit pendant l'annulation est acquitté `Arrêté.` sans être exécuté pour débloquer l'appel MCP côté hôte, et tout nouvel envoi est refusé (« Réessayez ») tant qu'un outil peut encore utiliser le contexte partagé, même après une déconnexion qui réinitialise l'état local. Le processus hôte est testé avec un faux ACP pour un `cancel` avant ou pendant `newSession` et dans le même paquet que `prompt`, avec étiquetage des chunks/fins par tour et annulation précoce par `turnId`.
- **Tests cookies, recherches et indicateurs** : refus, essentiel, paramètres et toggles, arbitrage avant « Tout accepter » ou un libellé ambigu, validation prioritaire puis fermeture sans répétition, bannière persistante bloquante, iframes, bannière tardive, `research_sources` séquentiel et validé, cookies par source, curseur 48 px, cycle de la bordure et réinstallation après navigation dans un workflow ou un lot.
- **Tests pop-ups** : fermetures et refus explicites, icônes de fermeture, actions ambiguës ou dangereuses, libellés combinés, exclusion du contenu statique, clics DOM en iframe, disparition revérifiée et persistance bloquante. Une fixture servie en HTTP local est également exécutée dans Chrome headless réel pour valider la détection et les clics DOM sans cliquer sur « S’abonner » ou « Autoriser ». Ses imports statiques et son gestionnaire `load` attendent l'iframe avant de publier le résultat ; une garde refuse toute capture restant au titre `pending`.
- **Tests sidebar, scroll, chronomètre et chat pixel** : réouverture et scroll de la conversation ; chronomètre dans la bulle Vibe, format des durées, total à `COMPLETE`, arrêts sur `ERROR`, bouton Arrêter, changement de conversation et déconnexion ; chat noir à états (dodo au coin droit, tête levée pendant la frappe avec rendormissement temporisé, patrouille de profil depuis le coin droit avec retour en douceur) avec activité et décor aléatoires (10 activités : marche, course, saute, creuse, souris, papillon, balle, fier, rampe, somnambule ; décor oiseau, sapins, fleurs) créés puis rangés, sans duplication, couleurs `currentColor`, mouvement réduit y compris le spinner pending, rendu markdown (gras, italique, tableaux, code protégé) et re-rendu complet en fin de streaming ; visibilité de Stop et conservation de son écouteur après streaming. La fin `Arrêté.` est affichée et persistée avec ou sans fragment, Stop ferme la permission et la saisie est réactivée. Des captures Chrome réelles vérifient les états attente/streaming/fin, les deux arrêts, la nouvelle conversation avec `END`, le clic Stop, les thèmes clair et sombre, un viewport de 320 px et « réduire les animations ».
- **Tests moteur local** : catalogue MCP `open_tab`/`list_tabs`, relais de `open_tab` par socket réel, transmission des documents, restauration de l'historique au premier message et au changement de conversation, sans duplication ni mélange des contextes.
- **État vérifié** : 424 tests sur 424 avec `npm run test:all`, syntaxe des 53 fichiers JS/MJS, validation JSON, identifiants HTML et références locales, CSS, `git diff --check` et recette Chrome headless sur la fixture de pop-ups.
- Recette manuelle : chargement non empaqueté sur Chrome **et** Edge, chat réel, GitHub vers Bing « chapeau melon » sans lire GitHub, recherche dans un nouvel onglet, lecture/comparatif Amazon, autorisation banque une fois/toujours puis révocation dans Options, ajout au panier, refus puis approbation séparée de Commander, workflow avec action engageante, remplissage F8, génération F9, tâche multi-onglets, exécution planifiée d'un workflow sans risque, page à contenu injecté et stratégie admin imposée.
- **Recette ajoutée F14–F16** : bannières cookies réelles simples et en iframe, refus/essentiel/arbitrage, enchaînement « Valider » puis « Fermer », bannière persistante et libellé ambigu ; newsletters, notifications et modales réelles avec fermeture sûre, arbitrage sans clic automatique et blocage si la pop-up persiste ; comparatif d'au moins trois fournisseurs avec onglets conservés et tableau final, demande explicite d'un onglet par site, curseur visible, bordure pendant le travail et après navigation, changement d'onglet, disparition à la fin, sur erreur et sur arrêt. La fixture Chrome headless est automatisée, mais ne remplace pas la recette sur les sites réels dans Chrome et Edge.
- **Recette sidebar** : longue conversation rouverte tout en bas, remontée dans le fil, bouton rond visible puis clic de retour au dernier message, y compris pendant un streaming, dans Chrome et Edge. Vérifier la bulle Vibe, l'heure d'envoi, le chronomètre « En cours » pendant la génération (total persistant supprimé), le chat noir de la case de saisie : tête levée pendant la frappe puis rendormi, patrouille de profil à quatre pattes depuis le coin droit avec activité tirée au sort (marche, course, creuse, souris, papillon, balle, fier, rampe, somnambule…) et décor pixel art pendant le travail, retour en douceur au dodo dans le coin droit à la fin. Vérifier la ligne méta (heure + boutons), les menus mode et modèle à icônes officielles (coche sur le choix actif, \1le rendu markdown (gras, italique, tableaux) dans les bulles, le son de fin de réponse et l'élargissement du volet sans bande grise. Cliquer Stop après le premier fragment dans les moteurs Mistral et local, contrôler la fin `Arrêté.`, l'absence de scroll forcé, les thèmes clair/sombre, un viewport de 320 px et « réduire les animations ».
- **Recette moteur local** : hôte natif relancé, `list_tabs` et ouvertures `open_tab` réelles, historique restauré après réouverture, documents transmis et deux conversations successives sans mélange de contexte.

## 11. Livrables

1. Code source complet de l'extension (dossier autonome, zéro dépendance runtime).
2. README : installation mode développeur, obtention de la clé API, modèle de sécurité (mis à jour pour S7/S13/S14).
3. Suite de tests verte + rapport d'exécution (V1 + nouveaux tests V2).
4. Icônes 16/32/48/128.
5. **Nouveau** : guide de déploiement des stratégies admin (F13) pour les équipes.

## 12. Risques

| Risque | Mitigation |
|--------|------------|
| Évolution des offres/limites Mistral | Client API isolé dans un module ; doc à jour dans le README. |
| Faux positifs/négatifs des sites sensibles | Hostname exact pour les règles utilisateur, comparaison par labels pour les catégories, panneau d'arbitrage et stratégies admin (F13). |
| **Prompt injection résiduel malgré S13** (risque documenté par Anthropic comme inhérent) | Défense en profondeur : règles déterministes + classifieur API + fail-closed + confirmation humaine par défaut (S7) ; red teaming avant toute activation du mode auto des workflows. |
| Dérive des sélecteurs dans les workflows rejoués (les pages changent) | Validation S6 rejouée à chaque exécution ; échec explicite et demande de ré-approbation en cas de modification. |
| Exécution planifiée en l'absence de l'utilisateur | Journal + notification après chaque exécution (S14), bouton d'arrêt, possibilité de limiter un workflow à la lecture seule. |
| Mauvaise configuration des stratégies admin | Valeurs par défaut fail-closed, guide de déploiement (livrable 5). |
| Injection fragile dans Word Online | Best-effort documenté ; sorties fiables (presse-papiers/téléchargement) proposées par défaut. |
| Fuites de données personnelles (F8/F9) | Chiffrement local, champs interdits, consentement par site, droit à l'oubli (S11 étendu). |
| Coût API du screening S13 sur plan gratuit | Budget de latence NF8, signalement dans les options, moteur local en alternative. |
| Action déjà engagée non annulable | Stop n'annule pas rétroactivement un clic ou une navigation déjà commencé ; aucun nouveau tour ne démarre avant la fin de l'outil en vol et son résultat tardif est ignoré (`turnId`). |

---

**Statut** : V2.0 **validée**, avec les additifs « navigation et permissions », « cookies, pop-ups et recherches multi-sources », « indicateurs visuels », « questions utilisateur (ask_user) », « groupes d'onglets colorés par conversation » et « dictée vocale continue » validés et implémentés — référentiel unique du projet (la V1.0 reste récupérable dans l'historique git). Les 424 tests automatisés, la fixture Chrome headless et les contrôles statiques sont verts. Reste la recette manuelle dans Chrome et Edge installés, notamment les bannières cookies, newsletters, notifications et pop-ups réelles et en iframes, les comparatifs multi-sources, le curseur, la bordure et les gestes réellement déclenchés dans le panneau latéral.
