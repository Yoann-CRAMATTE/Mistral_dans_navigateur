# Vibe Browser - Extension Chrome/Edge avec assistant Mistral

> ⚠️ **Statut** : Développement en cours - Version 1.0.0

**Vibe Browser** est une extension de navigateur (Manifest V3) inspirée des fonctionnalités publiques de *Claude for Chrome*, connectée à l'**API Mistral**. Elle permet de discuter avec un modèle Mistral en streaming, de lire la page active, de faire agir l'assistant sur la page sous contrôle utilisateur, de mémoriser un profil chiffré pour pré-remplir des formulaires, et de générer des documents à partir de modèles personnels.

---

## ✨ Fonctionnalités

| ID | Fonctionnalité | Statut |
|----|----------------|--------|
| F1 | Panneau latéral de chat avec streaming SSE | ✅ Implémenté |
| F2 | Contexte de page (titre, URL, texte, sélection) | ✅ Implémenté |
| F3 | Actions sur la page (navigate, click, fill, scroll) | ✅ Implémenté |
| F4 | Sites sensibles (blocage automatique) | ✅ Implémenté |
| F5 | Popup avec état de connexion et onglet actif | ✅ Implémenté |
| F6 | Options (clé API, modèle, max tokens, etc.) | ✅ Implémenté |
| F7 | Compatibilité Chrome 116+ & Edge | ✅ Implémenté |
| F8 | Mémoire profil chiffrée (AES-GCM) | ✅ Implémenté |
| F9 | Modèles & publipostage | ✅ Implémenté |

---

## 📋 Prérequis

- **Compte Mistral La Plateforme** : [console.mistral.ai](https://console.mistral.ai)
- **Clé API** : Gratuite ou payante (les deux fonctionnent)
- **Navigateur** : Chrome 116+ ou Edge (Chromium)

---

## 🚀 Installation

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

3. **Utiliser la page comme contexte** :
   - Cliquez sur le bouton 📄 "Utiliser cette page"
   - Le titre, l'URL, le texte et la sélection seront envoyés au modèle

4. **Actions proposées** :
   - Si l'assistant propose des actions (cliquer, remplir, etc.)
   - **Vous devez explicitement les approuver** avant exécution (S7)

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

---

## 🛡️ Sécurité & Confidentialité

### 🔒 Stockage des données

| Donnée | Emplacement | Chiffrement | Transmission |
|--------|-------------|--------------|--------------|
| Clé API | chrome.storage.local | ❌ Non | ✅ api.mistral.ai uniquement |
| Profil | chrome.storage.local | ✅ AES-GCM | ❌ Jamais |
| Modèles | IndexedDB | ❌ Non | ❌ Jamais |
| Consentements | chrome.storage.local | ❌ Non | ❌ Jamais |
| Historique chat | Mémoire session | ❌ Non | ❌ Jamais |

### 🚫 Sites Sensibles (F4, S5)

L'extension bloque automatiquement la lecture et les actions sur les sites suivants :

- **Banques** : BNP Paribas, Société Générale, Crédit Agricole, LCL, etc.
- **Webmails** : Gmail, Outlook, Yahoo, ProtonMail, etc.
- **Paiements** : PayPal, Stripe, Square, etc.
- **Hébergement** : GitHub, GitLab, Bitbucket, AWS, Azure, Heroku, etc.
- **Gouvernement** : Impots.gouv, Ameli, Service-Public, etc.
- **Santé** : Doctolib, Qare, etc.
- **Réseaux sociaux** : Facebook, Twitter/X, LinkedIn, etc.

> 🔒 **Fail-closed** : Toute URL malformée ou inconnue est traitée comme sensible (S5)

### ⚙️ Validations de sécurité (S6)

Toutes les actions sont validées avant exécution :
- Type connu (navigate, click, fill, scroll)
- Sélecteur ≤ 500 caractères
- Valeur ≤ 5 000 caractères
- Lot ≤ 10 actions
- **Confirmation humaine obligatoire** avant chaque lot (S7)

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
    │   └── service-worker.js        # Service Worker (coeur de l'extension)
    ├── sidebar/
    │   ├── sidebar.html             # Panneau latéral de chat
    │   ├── sidebar.css
    │   └── sidebar.js
    ├── popup/
    │   ├── popup.html               # Popup de l'extension
    │   ├── popup.css
    │   └── popup.js
    ├── options/
    │   ├── options.html             # Page des options
    │   ├── options.css
    │   └── options.js
    └── shared/
        ├── messages.js              # Contrats de messages
        ├── sensitive-sites.js       # Liste des sites sensibles
        └── mistral-client.js        # Client API Mistral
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

| Module | Tests | Couverture |
|--------|-------|------------|
| manifest.json | ✅ Validation JSON, permissions, CSP | 100% |
| messages.js | ✅ Factory functions, action creators | 100% |
| sensitive-sites.js | ✅ Détection sites, catégories, performance | 100% |
| encryption | ✅ AES-GCM, chiffrement/déchiffrement | 100% |
| actions | ✅ Validation S6, S7 | 100% |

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
   Sidebar → Service Worker (validation)
   Service Worker → User (confirmation S7)
   User ✓ → Service Worker → Content Script (exécution)
   ```

### Contraintes techniques

- **Zéro dépendance runtime** (NF1) : Aucune bibliothèque externe
- **Manifest V3** : Service Worker module, pas de background page
- **CSP strict** (S3) : Pas de `eval`, pas de code distant
- **Permissions minimales** (S2) : `storage`, `scripting`, `tabs`, `activeTab`, `sidePanel`

---

## 🎓 Exemples

### Exemple 1 : Chat simple

```
Utilisateur: "Quel est la capital de la France ?"
Vibe: "La capitale de la France est Paris."
```

### Exemple 2 : Utilisation du contexte page

1. Sur une page Wikipedia sur le chat
2. Cliquez sur "Utiliser cette page"
3. Demandez : "Résumé-moi cette page en 3 points"
4. Vibe vous donnera un résumé basé sur le contenu de la page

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

- Vérifiez que vous êtes sur un site non sensible
- Vérifiez que vous avez bien confirmé l'action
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
