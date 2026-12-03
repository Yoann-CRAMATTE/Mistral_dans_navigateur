# CAHIER DES CHARGES

## « Vibe Browser » — Extension Chrome/Edge avec assistant Mistral

| | |
|---|---|
| **Version** | 1.0 |
| **Statut** | Validé pour développement |
| **Cible navigateurs** | Chrome 116+, Edge (chromium) |
| **Modèle d'authentification** | Clé API Mistral (La Plateforme) |

---

## 1. Contexte et objectif

Développer une extension de navigateur (Manifest V3) inspirée des fonctionnalités publiques de Claude for Chrome, connectée à l'**API Mistral** : un panneau latéral permet de discuter avec un modèle Mistral en streaming, de lire la page active, de faire agir l'assistant sur la page sous contrôle utilisateur, de mémoriser un profil pour pré-remplir des formulaires, et de générer des documents à partir de modèles personnels.

## 2. Utilisateurs cibles

Toute personne disposant d'un compte Mistral La Plateforme et d'une clé API (gratuite ou payante). Interface pensée pour être utilisable par un non-développeur.

## 3. Fonctionnalités (périmètre V1)

| ID | Fonctionnalité | Description |
|----|----------------|-------------|
| F1 | Panneau latéral de chat | Conversation avec un modèle Mistral, réponses en streaming SSE, historique en mémoire de session. |
| F2 | Contexte de page | « Utiliser cette page » : titre, URL, sélection et texte de l'onglet actif envoyés au modèle. |
| F3 | Actions sur la page | Actions proposées par l'assistant (`navigate`, `click`, `fill`, `scroll`), exécutées **uniquement après approbation explicite**. |
| F4 | Sites sensibles | Liste de blocage (banque, webmail, paiement, hébergeurs de code) : lecture et actions désactivées, fail-closed, extensible. |
| F5 | Popup | État de connexion, onglet actif, accès au panneau et aux options. |
| F6 | Options | Clé API, modèle, max tokens, sites bloqués additionnels, test de connexion. |
| F7 | Compatibilité | Un seul codebase MV3 pour Chrome et Edge. |
| F8 | Mémoire (profil) | Nom, prénom, adresse, e-mail, téléphone stockés **localement et chiffrés** ; pré-remplissage de formulaires avec confirmation par défaut et option « ne plus demander sur ce site ». |
| F9 | Modèles & publipostage | Bibliothèque de lettres types importées **par sélecteur de fichier** (jamais d'accès disque libre), champs `{{…}}` remplis depuis la mémoire ou le chat ; sortie : presse-papiers, téléchargement, ou injection best-effort dans la page (ex. Word Online). |

## 4. Hors périmètre V1

- Pas de compte utilisateur ni de backend propre (l'extension appelle directement `https://api.mistral.ai`).
- Pas de « sign-in navigateur » OAuth (flux réservé aux outils officiels Mistral ; clé API retenue).
- Pas de synchronisation cloud, pas d'actions multi-onglets, pas de publication sur les stores.
- Pas d'édition native de documents Office 365 via Microsoft Graph (hors scope d'une extension pure).

## 5. Exigences de sécurité et confidentialité

- **S1** — Clé API stockée localement, jamais journalisée, envoyée uniquement à `api.mistral.ai`.
- **S2** — Permissions minimales : `storage`, `scripting`, `tabs`, `activeTab`, `sidePanel`.
- **S3** — CSP MV3 par défaut : aucun code distant, aucun `eval`.
- **S4** — `navigate` limité à `http:`/`https:`.
- **S5** — Toute URL malformée/inconnue est traitée comme sensible (fail-closed).
- **S6** — Validation stricte des actions : type connu, sélecteur ≤ 500 caractères, valeur ≤ 5 000 caractères, lot ≤ 10 actions.
- **S7** — Confirmation humaine obligatoire avant chaque lot d'actions.
- **S8** — Profil F8 chiffré au repos (AES-GCM via WebCrypto), jamais transmis à l'API ni à un tiers.
- **S9** — Champs interdits au remplissage automatique : mot de passe, carte bancaire, CVV, codes de sécurité.
- **S10** — Consentement « ne plus demander » stocké par domaine, réversible.
- **S11** — Bouton « Effacer toute la mémoire » (profil + consentements), suppression définitive.
- **S12** — Les modèles F9 ne sont jamais envoyés à l'API Mistral tels quels.

## 6. Exigences non fonctionnelles

- **NF1** — Zéro dépendance runtime ; tests via `node:test`.
- **NF2** — Panneau ouvert < 1 s ; streaming fluide.
- **NF3** — Contexte page plafonné (~8 000 caractères de texte, 2 000 de sélection).
- **NF4** — Textes d'interface explicites pour non-développeurs.
- **NF5** — Détection des champs de formulaire 100 % locale.
- **NF6** — Le remplissage F8 réutilise le pipeline d'actions F3 (validation + approbation).

## 7. Architecture

```
extension/
├── manifest.json                    # MV3, service worker module, side panel
├── src/background/service-worker.js # routage messages, actions page, port de chat, mémoire, modèles
├── src/sidebar/                     # panneau de chat
├── src/popup/                       # popup
├── src/options/                     # réglages (clé API, mémoire, modèles, blocages)
└── src/shared/                      # contrats de messages, sites sensibles, contexte page,
                                     # client Mistral (SSE), prompts, chiffrement, publipostage
```

Flux : popup/sidebar → `chrome.runtime` → service worker → `chrome.scripting` (lecture/actions) ; chat en streaming via port dédié vers l'API Mistral.

## 8. Authentification et coûts

- Clé API obtenue sur console.mistral.ai. **Plan gratuit disponible** (sans carte bancaire, vérification e-mail + téléphone, rate limits restrictifs) — suffisant pour tester. **Attention** : sur le plan gratuit, les données API peuvent servir à l'entraînement des modèles Mistral (opt-out manuel dans la console). Les forfaits payants incluent des crédits API mensuels.
- L'extension ne distingue pas le forfait : elle valide la clé par un appel de test.

## 9. Données et stockage

- Clé API, réglages, consentements par site : `chrome.storage.local`.
- Profil F8 chiffré : `chrome.storage.local` (AES-GCM).
- Modèles F9 : IndexedDB (fichiers importés par l'utilisateur).
- Historique de chat : mémoire de session uniquement.

## 10. Qualité, tests et recette

- Tests unitaires : manifest, contrats de messages et validation d'actions, sites sensibles, extraction de contexte, client Mistral (SSE + erreurs HTTP), prompts/publipostage, chiffrement.
- Check : syntaxe de tous les fichiers JS + validation JSON des manifests.
- Recette manuelle : chargement non empaqueté sur Chrome **et** Edge, chat réel, action approuvée/refusée, site sensible bloqué, remplissage F8 avec/sans consentement, génération F9 depuis un modèle.

## 11. Livrables

1. Code source complet de l'extension (dossier autonome, zéro dépendance).
2. README : installation mode développeur, obtention de la clé API (gratuite/payante), modèle de sécurité.
3. Suite de tests verte + rapport d'exécution.
4. Icônes 16/32/48/128.

## 12. Risques

| Risque | Mitigation |
|--------|------------|
| Évolution des offres/limites Mistral | Client API isolé dans un module ; doc à jour dans le README. |
| Faux positifs/négatifs des sites sensibles | Liste extensible + fail-closed. |
| Injection fragile dans Word Online | Best-effort documenté ; sorties fiables (presse-papiers/téléchargement) proposées par défaut. |
| Fuites de données personnelles (F8/F9) | Chiffrement local, champs interdits, consentement par site, droit à l'oubli. |
| Livraison sans repo désigné | En attente d'un repo GitHub avec droits d'écriture. |

---

Le CDC est figé. Prochaine étape : donne-moi le **repo GitHub de livraison** et j'implémente l'application complète conformément à ce document, tests à l'appui, puis j'ouvre la PR.
