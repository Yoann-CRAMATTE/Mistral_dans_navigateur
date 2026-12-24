# Vibe Browser — Dossier de soumission store (Chrome Web Store / Edge Add-ons)

Préparé le 23 décembre 2026, pour la version 2.0.0 (build store « clé API seule »).

## 1. Paquet à soumettre

```bash
npm run package:store   # génère dist/vibe-browser-store-2.0.0.zip
```

Contenu : manifest MV3 sans `nativeMessaging`, `src/`, `icons/`, README, AppInfo.
Le moteur local « compte Vibe » est retiré du build store (drapeau `STORE_BUILD`,
option masquée dans les Options, service worker forcé sur le moteur API).
Le paquet GitHub classique (`npm run package`) conserve le moteur local.

## 2. Comptes nécessaires (à créer par l'éditeur)

- [ ] **Chrome Web Store** : compte développeur sur https://chrome.google.com/webstore/devconsole — frais unique de 5 USD, validation en 2 étapes obligatoire.
- [ ] **Edge Add-ons** : compte sur https://partner.microsoft.com/dashboard/microsoftedge/overview — gratuit. Le même ZIP peut être soumis après publication Chrome.
- [ ] **URL publique de la politique de confidentialité** : publier `docs/confidentialite.md` (par ex. sur europasoft.eu/confidentialite-vibe-browser ou via GitHub Pages) — obligatoire pour la soumission, et requis à chaque mise à jour à partir de janvier 2027.

## 3. Fiche store — textes proposés

### Nom
Vibe Browser — Assistant Mistral

### Résumé (132 caractères max)
Assistant Mistral dans un panneau latéral : chat, lecture de page, actions confirmées, workflows. Clé API Mistral requise.

### Description (FR)
Vibe Browser ajoute un assistant Mistral dans le panneau latéral de Chrome ou Edge.

- Discutez avec les modèles Mistral en streaming, avec historique local.
- Lisez la page courante ou votre sélection, à la demande.
- Faites agir l'assistant sur la page : chaque action engageante (panier, commande, envoi) demande votre confirmation, site par site.
- Refusez les cookies automatiquement ou gardez le minimum essentiel ; les pop-ups sont fermés proprement.
- Comparez plusieurs sites en recherche multi-sources, un onglet par site.
- Créez des workflows rejouables avec approbation, planifiez-les, lancez-les par /nom.
- Stop fiable à tout moment, chronomètre de réponse, indicateurs visuels pendant le travail.

Fonctionne avec votre propre clé API Mistral (console.mistral.ai). Aucune donnée n'est envoyée à l'éditeur : tout reste local, sauf les requêtes vers api.mistral.ai avec votre clé. Politique de confidentialité : [URL à ajouter].

### Description (EN, courte)
Vibe Browser adds a Mistral assistant to Chrome/Edge's side panel: streaming chat, on-demand page reading, confirmed page actions, cookie consent handling, multi-source research and replayable workflows. Requires your own Mistral API key. No data is sent to the publisher. Privacy policy: [URL].

## 4. Justifications des permissions (dashboard développeur)

- **sidePanel** : l'assistant s'affiche dans le panneau latéral.
- **storage** : préférences, historique de chat et profil chiffré, uniquement en local.
- **tabs / activeTab** : identifier l'onglet courant pour lire la page à la demande de l'utilisateur.
- **scripting** : injecter les indicateurs visuels et exécuter les actions approuvées par l'utilisateur sur la page.
- **host_permissions http/https** : un assistant de page doit pouvoir lire n'importe quel site, uniquement à la demande explicite ; aucune lecture en arrière-plan.
- **debugger** : session de contrôle live pour les actions sur la page déclenchées par l'utilisateur (clics, saisie) ; le bandeau d'information du navigateur est visible pendant la session, qui se termine avec l'action. C'est le cœur de la fonctionnalité « agir sur la page ».
- **alarms / notifications** : workflows planifiés par l'utilisateur et notification de fin d'exécution.

## 5. Assets à fournir

- [x] Icône 128×128 : `icons/icon128.png` (aussi 16/32/48).
- [ ] Captures d'écran 1280×800 ou 640×440 : brouillons dans `docs/store-assets/` (à refaire dans le navigateur réel avant soumission).
- [ ] Petite image promotionnelle 440×280 (optionnel).
- [ ] Catégorie : « Productivité » ; langue : français (anglais en secondaire).

## 6. Points de vigilance review

- `debugger` et les host permissions larges routent vers une **review manuelle** (compter 1 à 3 semaines) : les justifications ci-dessus sont à coller dans le dashboard.
- Single purpose : « assistant IA en panneau latéral » — ne pas ajouter de fonctionnalités sans rapport.
- La review teste l'installation : vérifier que le ZIP store s'installe sans erreur et que le parcours clé API fonctionne de bout en bout.
