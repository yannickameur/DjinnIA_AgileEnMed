# DjinnIA

DjinnIA est un atelier collaboratif de création de jeux web. « Le PO et son DjinnIA : vos idées sont ses ordres ! » a été présenté à Agile En Med Casablanca le 12 décembre 2026.

![Mascotte DjinnIA](public/assets/djinnia-mascot.svg)

## Fonctionnalités

- Créer un jeu initial depuis une description, choisir l’un des deux jeux de départ intégrés (**Djinn R Style** ou **Le DjinnIA et les mercenaires du désert**), ou importer un HTML autonome. Les nouveaux ateliers sont initialisés avec Djinn R Style. Les ateliers existants restent inchangés. Prévisualiser le jeu puis publier l’atelier et son QR code.
- Créer ou rejoindre une équipe active sans compte IA. Toute personne qui accède à un atelier publié peut rejoindre et modifier ses équipes actives.
- Rejoindre un atelier avec un code de quatre caractères ou un QR. Partager la galerie, les jeux d’équipe et le Grand final avec des liens courts.
- Assembler les créations dans un Grand final et télécharger le jeu en HTML pour y jouer hors ligne.
- Formuler des vœux dans un quota par équipe, activer les versions après validation Docker, restaurer un jeu et partager les créations dans la galerie.
- Archiver et restaurer les ateliers et les équipes en conservant leur historique et leurs coûts.

## Prérequis et démarrage

**Nouvelle installation sur Mac ou Ubuntu :** suivre le [guide complet d'installation macOS / Ubuntu](docs/INSTALLATION_MAC_UBUNTU.md) (Git, GitHub, Node.js, Docker, configuration et démarrage).

Node.js 22.22 ou version ultérieure avec SQLite natif, npm et Docker opérationnel.

Pour une première installation :

```sh
git clone https://github.com/yannickameur/DjinnIA_AgileEnMed.git
cd DjinnIA_AgileEnMed
npm ci
cp .env.example .env
# Renseigner un ADMIN_SECRET long et aléatoire dans .env
npm run validator:build
npm run build
npm start
```

Ouvrir **http://localhost:3000**, puis **Connexion**. Créer un atelier, prévisualiser le jeu et publier. Donner aux participants le code à saisir sur l’accueil ou leur faire scanner le QR réseau. Pour une mise à jour, conserver le fichier de configuration existant et [sauvegarder SQLite avant le redémarrage](docs/GESTION_RESEAU_QUOTAS.md).

## Configuration IA

Dans **Paramétrage**, choisir un fournisseur puis cliquer sur **Appliquer**. Le choix est conservé après redémarrage.

- **Mock**, le mode par défaut, produit des variantes déterministes sans appel IA.
- **Local** utilise un modèle Ollama installé, choisi dans la liste.
- **API** utilise OpenAI. Injecter `OPENAI_API_KEY` dans l’environnement serveur et configurer le modèle, les tarifs et le budget. [Configuration et coûts](docs/IA_REELLE.md).

## Tests

Après installation des dépendances npm et construction du validateur Docker, utiliser Google Chrome installé sous `/usr/bin/google-chrome`, comme dans la CI Ubuntu 26.04.

```sh
npm test
npm run build
```

Sur une machine sans Google Chrome, les tests navigateur utilisent le Chromium de Playwright s’il est installé. La suite couvre notamment les sessions, les équipes, les quotas, les restaurations, les archives et le bandeau global. Elle utilise des bases temporaires, le mode MOCK et un fournisseur local simulé. Aucun appel API payant.

## Architecture

React et TypeScript pour l’interface, Express et SQLite en mode WAL pour l’application, une origine distincte pour les jeux, et Chromium dans un conteneur Docker isolé pour la validation. Le pied de page affiche la release de `package.json` et le SHA Git capturé au build, ou « commit inconnu » si Git est indisponible à la compilation.

- [Exploitation, réseau et archives](docs/GESTION_RESEAU_QUOTAS.md)
- [Sessions, vœux et isolation Docker](docs/SESSIONS_ET_CANDIDATES.md)
- [Design System et identité visuelle](docs/DESIGN_SYSTEM.md)
- [Évolutions à réaliser : consommation IA et budget](docs/EVOLUTIONS.md)

## Limites et suite

La validation Docker contrôle le démarrage et les premières erreurs JavaScript. Vérifier la jouabilité, le scan du QR et le Wi-Fi sur les appareils de l’atelier. Le mode MOCK utilise le jeu de démonstration et n’interprète pas la description. En mode réel, la qualité dépend du modèle et du vœu.
