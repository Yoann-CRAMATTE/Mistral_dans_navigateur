# Politique de confidentialité — Vibe Browser

**Éditeur :** EuropaSoft — Yoann Cramatte
**Contact :** https://europasoft.eu · https://github.com/Yoann-CRAMATTE/Mistral_dans_navigateur/issues
**Date d'effet :** 23 décembre 2026
**Version concernée :** 2.0.0 (build store, moteur clé API Mistral)

Vibe Browser est une extension Chrome/Edge qui ajoute un assistant Mistral dans un panneau latéral. Cette politique décrit précisément quelles données sont traitées, où elles vont, et où elles ne vont pas.

## Principe général

**Vibe Browser n'envoie aucune donnée à l'éditeur.** L'extension n'a pas de serveur : tout fonctionne localement dans votre navigateur, et les seuls échanges réseau se font entre votre navigateur et l'API Mistral, avec **votre propre clé API**.

## Données traitées

| Donnée | Quand | Où elle va | Durée de conservation |
|---|---|---|---|
| Contenu de la page (titre, URL, texte, sélection) | Uniquement quand vous demandez une lecture ou une action sur la page | Envoyé à `api.mistral.ai` avec votre clé API, pour obtenir la réponse du modèle | Non conservée par l'extension ; soumise aux conditions de Mistral |
| Historique de conversation | À chaque échange | Stocké **localement** (`chrome.storage.local`), 50 conversations maximum | Jusqu'à suppression par vous (bouton de suppression ou effacement des données du site) |
| Clé API Mistral | Quand vous la saisissez dans les Options | Stockée **localement** ; envoyée uniquement à `api.mistral.ai` lors des requêtes | Jusqu'à suppression par vous |
| Profil de pré-remplissage (formulaires) | Quand vous l'enregistrez | **Chiffré localement** (AES-GCM) dans `chrome.storage.local` | Jusqu'à suppression par vous |
| Préférences (thème, moteur, sites autorisés) | Quand vous les modifiez | Stockées **localement** | Jusqu'à suppression par vous |
| Journaux de workflows planifiés | Lors d'exécutions planifiées | Stockés **localement**, volume borné | Jusqu'à suppression par vous |

## Ce que l'extension ne fait pas

- Aucun compte à créer auprès de l'éditeur, aucune télémétrie, aucun traceur, aucune publicité.
- Aucune donnée n'est vendue, louée ou partagée avec des tiers par l'éditeur.
- Aucune lecture de page en arrière-plan : le contenu n'est lu que lorsque vous le demandez explicitement (ou via un workflow que vous avez Approved vous-même).
- Les actions engageantes (ajout au panier, commande, envoi de formulaire) demandent toujours une confirmation explicite, site par site.

## Permissions demandées et leur usage

| Permission | Usage |
|---|---|
| `sidePanel` | Afficher l'assistant dans le panneau latéral du navigateur |
| `storage` | Préférences, historique et profil chiffré, stockés localement |
| `tabs`, `activeTab` | Identifier l'onglet courant pour lire la page à votre demande |
| `scripting` | Injecter les indicateurs visuels (curseur, bordure) et exécuter les actions que vous approuvez sur la page |
| `host_permissions` (`http://*/*`, `https://*/*`) | Lire le contenu des pages **uniquement à votre demande** ; requis pour un assistant qui agit sur n'importe quel site |
| `debugger` | Session de contrôle de la page pour les actions live (clics, saisie) que vous déclenchez ; le navigateur affiche un bandeau d'information visible pendant la session, qui se termine à la fin de l'action |
| `alarms` | Exécuter les workflows que vous avez planifiés |
| `notifications` | Vous notifier à la fin d'une tâche planifiée |

La version store n'inclut **pas** le moteur local « compte Vibe » ni la permission `nativeMessaging` : aucune communication avec un programme natif n'a lieu.

## Vos droits

Vous pouvez à tout moment : supprimer votre historique et votre profil depuis les Options, révoquer les autorisations par site, désinstaller l'extension (ce qui supprime ses données locales), et exercer vos droits auprès de Mistral pour les données envoyées à leur API (consultez la politique de confidentialité de Mistral AI).

## Évolution de cette politique

Toute modification significative sera publiée sur cette page et indiquée dans les notes de version de l'extension.
