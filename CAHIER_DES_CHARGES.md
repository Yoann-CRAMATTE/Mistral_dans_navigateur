# CAHIER DES CHARGES — V2.0

## « Vibe Browser » — Extension Chrome/Edge avec assistant Mistral

| | |
|---|---|
| **Version** | 2.0 (validée) |
| **Base** | Acquis de la V1 + analyse comparative « Claude in Chrome » (Anthropic) — la V1 reste récupérable dans l'historique git |
| **Statut** | Validé pour développement |
| **Cible navigateurs** | Chrome 116+, Edge (chromium) — **inchangé** |
| **Modèle d'authentification** | Clé API Mistral (La Plateforme) ou compte Mistral via hôte natif Vibe — **inchangé** |

> **Principe directeur de la V2** : prendre le meilleur des deux mondes. On absorbe les points forts de Claude in Chrome (multi-onglets, workflows rejouables, tâches planifiées, screening anti prompt-injection, contrôles admin) **sans renoncer** aux avantages de la V1 (Chrome **et** Edge, fail-closed, profil chiffré AES-GCM, confirmation humaine par défaut, publipostage, dictée vocale, clé API gratuite, zéro dépendance runtime, zéro backend).

---

## 0. Delta par rapport à la V1

| # | Changement | Origine |
|---|-----------|---------|
| F10 | Multi-onglets (lecture + actions sur plusieurs onglets) | Claude in Chrome |
| F11 | Workflows enregistrés / rejouables + raccourcis | Claude in Chrome |
| F12 | Tâches planifiées locales (chrome.alarms) | Claude in Chrome |
| F13 | Contrôles admin équipe/entreprise (stratégies navigateur) | Claude in Chrome |
| S7 | **Modifiée** : confirmation humaine par défaut ; exception pour les workflows approuvés (exécution sans re-confirmation étape par étape, sous screening S13) | Décision utilisateur |
| S13 | **Nouvelle** : screening anti prompt-injection du contenu non fiable | Claude in Chrome |
| S14 | **Nouvelle** : les tâches planifiées n'exécutent que des workflows approuvés, avec toutes les validations | Décision utilisateur |
| NF7–NF8 | **Nouvelles** : contraintes MV3 des alarmes, budget de latence du screening | Technique |
| — | Inchangés : F1–F9, S1–S6, S8–S12, NF1–NF6, Chrome+Edge, zéro backend | V1 |

---

## 1. Contexte et objectif

Développer une extension de navigateur (Manifest V3) inspirée des fonctionnalités publiques de *Claude for Chrome*, connectée à l'**API Mistral** : un panneau latéral permet de discuter avec un modèle Mistral en streaming, de lire les pages actives, de faire agir l'assistant sur le navigateur sous contrôle utilisateur, de mémoriser un profil chiffré pour pré-remplir des formulaires, de générer des documents à partir de modèles personnels, **et — nouveau en V2 — d'automatiser des tâches récurrentes multi-onglets de façon sûre (workflows rejouables, planification, screening anti-injection)**.

## 2. Utilisateurs cibles

Toute personne disposant d'un compte Mistral La Plateforme et d'une clé API (gratuite ou payante), ou d'un compte Mistral connecté à Vibe (moteur local). Interface pensée pour être utilisable par un non-développeur. **Nouveau en V2** : déploiements en équipe/entreprise avec stratégies d'administration (F13).

## 3. Fonctionnalités

### 3.1 Fonctionnalités reprises de la V1 (inchangées)

| ID | Fonctionnalité | Description |
|----|----------------|-------------|
| F1 | Panneau latéral de chat | Conversation avec un modèle Mistral, réponses en streaming SSE, historique local. |
| F2 | Contexte de page | « Utiliser cette page » : titre, URL, sélection et texte de l'onglet actif envoyés au modèle. |
| F3 | Actions sur la page | Actions proposées par l'assistant (`navigate`, `click`, `fill`, `scroll`, saisie, touches), exécutées selon S7. |
| F4 | Sites sensibles | Liste de blocage (banque, webmail, paiement, hébergeurs de code…) : lecture et actions désactivées, fail-closed, extensible par l'utilisateur. |
| F5 | Popup | État de connexion, onglet actif, accès au panneau et aux options. |
| F6 | Options | Clé API, modèle, max tokens, sites bloqués additionnels, test de connexion. |
| F7 | Compatibilité | Un seul codebase MV3 pour **Chrome et Edge**. |
| F8 | Mémoire (profil) | Nom, prénom, adresse, e-mail, téléphone stockés **localement et chiffrés** (AES-GCM) ; pré-remplissage de formulaires avec confirmation par défaut et option « ne plus demander sur ce site ». |
| F9 | Modèles & publipostage | Bibliothèque de lettres types importées par sélecteur de fichier, champs `{{…}}` remplis depuis la mémoire ou le chat ; sortie : presse-papiers, téléchargement, ou injection best-effort dans la page. |

### 3.2 Nouvelles fonctionnalités V2

| ID | Fonctionnalité | Description |
|----|----------------|-------------|
| F10 | **Multi-onglets** | L'assistant peut lire et agir sur **plusieurs onglets** dans une même tâche (ex. comparer deux pages, reporter des données de l'onglet A vers le onglet B). Chaque onglet reste soumis à F4. En mode manuel, confirmation par onglet. Maximum 5 onglets impliquées simultanément dans une tâche. |
| F11 | **Workflows enregistrés / rejouables** | Enregistrer une séquence d'actions (par démonstration guidée ou à partir d'un échange approuvé), la stocker **localement**, la rejouer à la demande ou via un **raccourci** (commande `/` dans le chat). **Approbation à la création et à chaque modification** (S7) ; à l'exécution, pas de re-confirmation étape par étape, mais **screening S13 à chaque action** et bouton d'arrêt permanent. Validation S6 rejouée à chaque exécution (les pages changent). |
| F12 | **Tâches planifiées** | Exécuter un workflow F11 à intervalle (quotidien, hebdo, mensuel) via `chrome.alarms`, **100 % local, sans backend**. Activation explicite par workflow. Journal des exécutions local et purgeable, notification après chaque exécution. **Contrainte documentée** : ne s'exécute que lorsque le navigateur tourne (limite MV3). |
| F13 | **Contrôles admin (équipes/entreprises)** | Déploiement de **stratégies navigateur** (Chrome/Edge enterprise policies via `chrome.storage.managed`, lecture seule pour l'extension) : blocklist/allowlist de sites imposée, verrouillage de réglages (ex. interdire l'exécution automatique des workflows). **Les stratégies admin priment sur les réglages utilisateur**, valeurs par défaut fail-closed. |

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
- **S5** — Toute URL malformée/inconnue est traitée comme sensible (fail-closed).
- **S6** — Validation stricte des actions : type connu, sélecteur ≤ 500 caractères, valeur ≤ 5 000 caractères, lot ≤ 10 actions. **Rejouée à chaque exécution de workflow (F11) et de tâche planifiée (F12).**
- **S8** — Profil F8 chiffré au repos (AES-GCM via WebCrypto), jamais transmis à l'API ni à un tiers.
- **S9** — Champs interdits au remplissage automatique : mot de passe, carte bancaire, CVV, codes de sécurité.
- **S10** — Consentement « ne plus demander » stocké par domaine, réversible.
- **S11** — Bouton « Effacer toute la mémoire » (profil + consentements + **workflows + planifications + journaux**, nouveau en V2), suppression définitive.
- **S12** — Les modèles F9 ne sont jamais envoyés à l'API Mistral tels quels.

### 5.2 Exigences modifiées / nouvelles V2

- **S7 (modifiée)** — **Confirmation humaine obligatoire avant chaque lot d'actions en conversation libre** (inchangé). **Exception encadrée** : les workflows F11 **approuvés à la création** s'exécutent sans re-confirmation étape par étape, à condition que (a) chaque action passe le **screening S13**, (b) la validation S6 soit rejouée, (c) un **bouton d'arrêt** soit permanent et visible, (d) toute **modification** du workflow exige une **nouvelle approbation**. Les achats, paiements, envois et suppressions restent **toujours** soumis à une demande explicite de l'utilisateur, y compris dans les workflows.
- **S13 (nouvelle)** — **Screening anti prompt-injection**. Tout contenu non fiable (page web, email, document importé) est traité comme *donnée, jamais comme instruction*. Double approche :
  1. **Règles déterministes locales** : les instructions trouvées dans le contenu des pages ne sont jamais exécutées comme des ordres ; chaque action doit correspondre à la demande originale de l'utilisateur (rappelée dans le contexte de l'agent) ; toute action qui n'y correspond pas est bloquée.
  2. **Classification par l'API Mistral** (endpoint de modération ou appel dédié à un petit modèle) pour détecter les tentatives d'injection dans le contenu avant qu'il n'influence l'agent. Aucun classifieur local embarqué (respect de NF1).
  En cas de doute : **blocage + demande de confirmation (fail-closed)**. Le screening s'applique au chat libre, aux workflows F11 et aux tâches planifiées F12.
- **S14 (nouvelle)** — **Tâches planifiées sûres** : F12 ne peut exécuter que des workflows F11 approuvés ; elles héritent de toutes les validations (S4, S5, S6, S13) ; chaque exécution est journalisée localement et notifiée ; désactivation en un clic.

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
├── src/background/service-worker.js # routage messages, actions page, port de chat, mémoire, modèles
│                                     # + NOUVEAU : gestionnaire multi-onglets (F10), moteur de
│                                     #   workflows (F11), planificateur chrome.alarms (F12),
│                                     #   module de screening S13, lecture stratégies admin (F13)
├── src/sidebar/                     # panneau de chat (+ raccourcis /workflows, journal F12)
├── src/popup/                       # popup
├── src/options/                     # réglages (+ workflows, planifications, stratégies admin)
└── src/shared/                      # contrats de messages, sites sensibles, contexte page,
                                      # client Mistral (SSE + modération S13), prompts, chiffrement,
                                      # publipostage, validateur de workflows
```

Flux : popup/sidebar → `chrome.runtime` → service worker → `chrome.scripting`/`chrome.debugger` (lecture/actions multi-onglets) ; chat en streaming via port dédié vers l'API Mistral ; workflows et planifications exécutés par le service worker avec screening S13 à chaque étape ; stratégies admin lues via `chrome.storage.managed`.

## 8. Authentification et coûts

- Clé API obtenue sur console.mistral.ai. **Plan gratuit disponible** — suffisant pour tester. **Attention** : sur le plan gratuit, les données API peuvent servir à l'entraînement des modèles Mistral (opt-out manuel dans la console).
- **Nouveau en V2** : le screening S13 et la planification consomment des appels API supplémentaires (classification de contenu). Le coût est signalé dans les options ; le moteur local Vibe (hôte natif) reste une alternative sans clé API.
- L'extension ne distingue pas le forfait : elle valide la clé par un appel de test.

## 9. Données et stockage

- Clé API, réglages, consentements par site : `chrome.storage.local`.
- Profil F8 chiffré : `chrome.storage.local` (AES-GCM).
- Modèles F9 : IndexedDB.
- **Workflows F11** : IndexedDB ou `chrome.storage.local` (local uniquement, avec version et empreinte d'approbation — toute modification invalide l'approbation, S7).
- **Planifications F12 et journal d'exécutions** : `chrome.storage.local` + `chrome.alarms` (local uniquement, borné NF7).
- **Stratégies admin F13** : `chrome.storage.managed` (lecture seule, déployées par l'administrateur via les politiques Chrome/Edge).
- Historique de chat : `chrome.storage.local` (50 conversations max).

## 10. Qualité, tests et recette

- Tests unitaires V1 conservés : manifest, contrats de messages, validation d'actions, sites sensibles, extraction de contexte, client Mistral (SSE + erreurs HTTP), prompts/publipostage, chiffrement.
- **Nouveaux tests V2** : validation et versioning des workflows (S7/S6 rejoué), détection d'instructions injectées (S13, cas déterministes + mocks API), planification (S14, mocks `chrome.alarms`), primauté des stratégies admin (F13), multi-onglets (F10, isolation des onglets sensibles).
- Check : syntaxe de tous les fichiers JS + validation JSON des manifests.
- Recette manuelle : chargement non empaqueté sur Chrome **et** Edge, chat réel, action approuvée/refusée, site sensible bloqué, remplissage F8, génération F9, **\+ V2** : tâche multi-onglets, création/approbation/modification/rejeu d'un workflow, exécution planifiée (navigateur ouvert), blocage d'une page à contenu injecté, stratégie admin imposée.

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
| Faux positifs/négatifs des sites sensibles | Liste extensible + fail-closed + stratégies admin (F13). |
| **Prompt injection résiduel malgré S13** (risque documenté par Anthropic comme inhérent) | Défense en profondeur : règles déterministes + classifieur API + fail-closed + confirmation humaine par défaut (S7) ; red teaming avant toute activation du mode auto des workflows. |
| Dérive des sélecteurs dans les workflows rejoués (les pages changent) | Validation S6 rejouée à chaque exécution ; échec explicite et demande de ré-approbation en cas de modification. |
| Exécution planifiée en l'absence de l'utilisateur | Journal + notification après chaque exécution (S14), bouton d'arrêt, possibilité de limiter un workflow à la lecture seule. |
| Mauvaise configuration des stratégies admin | Valeurs par défaut fail-closed, guide de déploiement (livrable 5). |
| Injection fragile dans Word Online | Best-effort documenté ; sorties fiables (presse-papiers/téléchargement) proposées par défaut. |
| Fuites de données personnelles (F8/F9) | Chiffrement local, champs interdits, consentement par site, droit à l'oubli (S11 étendu). |
| Coût API du screening S13 sur plan gratuit | Budget de latence NF8, signalement dans les options, moteur local en alternative. |

---

**Statut** : V2.0 **validée** — référentiel unique du projet (la V1.0 reste récupérable dans l'historique git). Prochaine étape : planification de l'implémentation par lots (recommandé : lot 1 = S13 + S7 amendée, lot 2 = F11 workflows, lot 3 = F10 multi-onglets, lot 4 = F12 planification, lot 5 = F13 admin).
