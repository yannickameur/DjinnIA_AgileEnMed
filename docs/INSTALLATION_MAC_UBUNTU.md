# Installer DjinnIA sur macOS ou Ubuntu

Ce guide décrit l’installation de DjinnIA depuis son dépôt GitHub public sur une machine neuve. Pour une simple mise à jour, voir « Mettre à jour » plus bas.

## Prérequis communs

- Git
- **Node.js 22.22 ou ultérieur dans la branche 22** (SQLite natif), npm
- Docker **en fonctionnement**, nécessaire à la validation isolée des jeux
- Ports **3000** (application) et **3001** (origine séparée des jeux) libres
- Pour les tests navigateur : Chrome ou Chromium de Playwright

Vérifier les versions :

```sh
git --version
node --version
npm --version
docker info
```

## macOS (Mac Apple Silicon M1/M2/M3/M4)

### 1. Git, Homebrew, Node.js et GitHub CLI

Git est souvent déjà installé :

```sh
git --version
```

Si Git ou les outils de développement Apple manquent :

```sh
xcode-select --install
```

Si Homebrew est absent, l'installer depuis [brew.sh](https://brew.sh/) :

```sh
/bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"
```

Sur Mac Apple Silicon, activer Homebrew dans zsh :

```sh
echo 'eval "$(/opt/homebrew/bin/brew shellenv)"' >> ~/.zprofile
eval "$(/opt/homebrew/bin/brew shellenv)"
```

Installer les outils :

```sh
brew install node@22 gh
echo 'export PATH="$(brew --prefix node@22)/bin:$PATH"' >> ~/.zprofile
source ~/.zprofile
node --version
npm --version
gh --version
```

**Important :** confirmer une version Node >= 22.22 ; si la formule installée est plus ancienne, la mettre à jour avant de démarrer.

### 2. Cloner le dépôt

```sh
mkdir -p ~/projects
cd ~/projects
git clone https://github.com/yannickameur/DjinnIA_AgileEnMed.git djinnia
cd djinnia
git branch --show-current
git status
```

La branche de travail attendue est `main`.

Pour pouvoir créer des commits sur ce Mac, configurer au besoin l'identité Git :

```sh
git config --global user.name "Votre nom"
git config --global user.email "votre-email-github@example.com"
```

### 3. Docker Desktop

Installer **Docker Desktop pour Apple Silicon** selon la [documentation Docker officielle](https://docs.docker.com/desktop/setup/install/mac-install/), puis ouvrir l'application et attendre que le moteur démarre.

```sh
docker info
```

Le simple fait d'installer Docker sans démarrer Docker Desktop ne suffit pas pour le validateur.

### 4. Installer et lancer DjinnIA

Sur **macOS avec zsh**, coller les commandes **par petits blocs**, sans copier les commentaires de présentation. Vérifier le retour à l'invite habituelle (terminée par `%`) avant de poursuivre.

**Code et dépendances :**

```sh
cd ~/projects/djinnia
git pull --ff-only origin main
node --version
npm --version
npm ci
```

**Fichier de configuration, sans écraser un `.env` existant :**

```sh
cd ~/projects/djinnia
test -f .env || cp .env.example .env
chmod 600 .env
git check-ignore .env
```

Lors de la **première installation uniquement**, si `ADMIN_SECRET` contient encore la valeur d'exemple `replace-with-a-long-random-secret`, générer un secret. Ne pas renouveler un secret déjà configuré :

```sh
SECRET=$(openssl rand -hex 32)
sed -i '' "s/^ADMIN_SECRET=replace-with-a-long-random-secret$/ADMIN_SECRET=$SECRET/" .env
unset SECRET
```

**Validateur, navigateur de test et validation :**

```sh
npm run validator:build
npm run build
npx playwright install chromium
npm test
```

`npx playwright install chromium` installe le navigateur utilisé par les tests sur macOS.

```sh
git pull --ff-only origin main
npm test
```

Les avertissements `ExperimentalWarning: SQLite is an experimental feature` sous Node 22 ne constituent pas des échecs de tests.

**Lancement** (dans le terminal de DjinnIA) :

```sh
npm start
```

Ouvrir http://localhost:3000. `git check-ignore .env` doit afficher `.env`. Garder le terminal du serveur ouvert ; une installation clonée crée une **base SQLite locale neuve**, sans les ateliers ni équipes de Jarvis.

#### Dépannage macOS : le Terminal affiche `quote>`

Si l'invite devient `quote>` au lieu de `%`, zsh attend la fermeture d'un guillemet : cela peut provenir d'un copier-coller incomplet ou de caractères typographiques / espaces spéciaux introduits par le formatage.

1. Appuyer sur **Ctrl + C** pour annuler la commande incomplète ; ne pas continuer à coller dans `quote>`.
2. Revenir à l'invite normale `yannick@... %` (le nom d'utilisateur peut différer).
3. Reprendre les petits blocs ci-dessus **séparément**, sans recopier les lignes de commentaire.
4. Si nécessaire, saisir manuellement la commande problématique dans le Terminal pour éviter des caractères invisibles.

Un `quote>` ne signifie pas que Git, npm ou Docker sont en panne ; les commandes dans le bloc incomplet peuvent ne jamais avoir démarré.

## Ubuntu (machine Linux, dont Jarvis)

Les commandes suivantes ciblent une Ubuntu récente sur laquelle `sudo` est disponible. Les paquets système peuvent varier selon la version.

### 1. Git, outils système et GitHub CLI

```sh
sudo apt update
sudo apt install -y git curl ca-certificates build-essential
git --version
```

Pour GitHub CLI, suivre les [instructions officielles d'installation sur Linux](https://github.com/cli/cli/blob/trunk/docs/install_linux.md), puis vérifier `gh --version`.

### 2. Node.js 22 et npm

Installer Node 22 à partir du dépôt NodeSource (script officiel NodeSource pour la branche 22) :

```sh
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt install -y nodejs
node --version
npm --version
```

Vérifier impérativement **Node >= 22.22**. Si NodeSource n'offre pas encore une version suffisante sur cette Ubuntu, utiliser une distribution officielle de Node 22 plus récente au lieu de poursuivre avec une version incompatible.

### 3. Docker Engine

Installer Docker Engine et le plugin Buildx depuis le [dépôt apt officiel Docker pour Ubuntu](https://docs.docker.com/engine/install/ubuntu/), puis démarrer et vérifier le service :

```sh
sudo systemctl enable --now docker
sudo docker info
```

Pour utiliser `docker` sans `sudo`, suivre la [procédure Docker post-installation](https://docs.docker.com/engine/install/linux-postinstall/). **Attention :** l'appartenance au groupe `docker` accorde des privilèges équivalents à root. Se reconnecter pour que l'appartenance au groupe prenne effet. Sinon, garder une configuration Docker adaptée au compte exécutant DjinnIA.

### 4. Cloner le dépôt

```sh
mkdir -p ~/projects
cd ~/projects
git clone https://github.com/yannickameur/DjinnIA_AgileEnMed.git djinnia
cd djinnia
git branch --show-current
git status
```

### 5. Installer et lancer

```sh
cd ~/projects/djinnia
npm ci
test -f .env || cp .env.example .env
SECRET=$(openssl rand -hex 32)
sed -i "s/^ADMIN_SECRET=replace-with-a-long-random-secret$/ADMIN_SECRET=$SECRET/" .env
unset SECRET
chmod 600 .env
git check-ignore .env
npm run validator:build
npm run build
npx playwright install chromium
npm test
npm start
```

Ouvrir http://localhost:3000. Si l'installation du navigateur échoue sur Ubuntu faute de bibliothèques système, suivre les instructions affichées par Playwright ou installer ses dépendances Linux avec `npx playwright install-deps chromium`. Ne pas remplacer un `.env` déjà configuré ni renouveler son secret administrateur.

## Configuration locale, réseau et IA

Modifier `.env` sur **chaque machine** pour les origines, le réseau et les tarifs :

```sh
nano .env
```

- Le mode **Mock** permet les tests sans appel IA payant.
- Le mode **Local** requiert Ollama installé et accessible sur la **même machine**, par défaut à `http://127.0.0.1:11434`.
- Le mode **API** requiert `OPENAI_API_KEY`, les tarifs du modèle et un budget cohérent. Ne jamais committer ni afficher la clé API. La présence d'une clé sur Jarvis ne signifie pas qu'elle est disponible sur le Mac.
- Le processus charge `.env` au démarrage via le script `npm start` ; redémarrer après toute modification.

### Configurer une clé OpenAI (macOS et Ubuntu)

Créer ou récupérer une **clé API de projet** depuis [OpenAI Platform — API keys](https://platform.openai.com/api-keys). Une clé déjà présente sur Jarvis peut être réutilisée si elle appartient au projet prévu ; privilégier une clé dédiée et restreinte. L'abonnement ChatGPT n'est pas le crédit API.

Dans un terminal **sur la machine qui héberge DjinnIA** :

```sh
cd ~/projects/djinnia
nano .env
```

Ajouter **une seule** ligne `OPENAI_API_KEY=...`, avec la vraie clé, sans guillemets ni espaces supplémentaires. Ne pas coller la valeur dans la commande shell, dans un ticket, dans Git ou dans une capture. Si la ligne est déjà présente, **la remplacer**, pas la dupliquer. Conserver `ADMIN_SECRET` et les autres paramètres. Dans `nano`, enregistrer avec **Ctrl+O**, **Entrée**, puis quitter avec **Ctrl+X**.

```sh
chmod 600 .env
node --env-file=.env -e 'console.log(process.env.OPENAI_API_KEY ? "Clé OpenAI configurée" : "Clé OpenAI absente")'
npm run models
```

Le contrôle Node ne montre **pas** la clé. `npm run models` consulte les modèles accessibles, **sans génération facturée**. Il ne valide pas à lui seul le crédit de facturation. Si un modèle du catalogue est sélectionné dans **Paramétrage → Génis → API**, DjinnIA utilise son tarif enregistré ; sinon un modèle personnalisé exige `INPUT_EUR_PER_MILLION` et `OUTPUT_EUR_PER_MILLION` (euros par million de tokens). Le coefficient `OPENAI_EUR_PER_USD` sert de provision budgétaire au catalogue et n'est pas un taux de change officiel garanti. Conserver `BUDGET_EUR=5` pour commencer.

Arrêter le serveur avec **Ctrl+C** puis redémarrer :

```sh
cd ~/projects/djinnia
npm start
```

L'activation du fournisseur **API** se fait **dans l'administration**, elle n'est pas automatique du seul fait de renseigner la clé. Tester d'abord l'interface en **Mock** pour éviter les appels payants.

### Configurer une IA locale avec Ollama

**Sur macOS Apple Silicon** : installer l'application Ollama depuis [ollama.com/download/mac](https://ollama.com/download/mac) ou avec Homebrew, puis ouvrir l'application :

```sh
brew install --cask ollama
open -a Ollama
ollama --version
```

Dans un terminal séparé, installer un petit modèle de démarrage (à adapter aux capacités de la machine) :

```sh
ollama pull qwen3.5:4b
ollama list
curl -fsS http://127.0.0.1:11434/api/tags
```

**Sur Ubuntu** : installer Ollama selon [les instructions officielles Linux](https://docs.ollama.com/linux), qui proposent notamment :

```sh
curl -fsSL https://ollama.com/install.sh | sh
ollama --version
ollama pull qwen3.5:4b
ollama list
curl -fsS http://127.0.0.1:11434/api/tags
```

Vérifier le contenu du script d'installation et la politique de sécurité de l'hôte avant son exécution. Sur Ubuntu, Ollama est habituellement lancé via un service ; si le serveur n'est pas démarré, consulter son statut avec `systemctl status ollama`. Sur macOS, garder Ollama ouvert. `ollama serve` n'est utile que si aucun serveur Ollama ne fonctionne déjà.

Dans `.env`, conserver ou définir :

```dotenv
OLLAMA_URL=http://127.0.0.1:11434
OLLAMA_CONTEXT_TOKENS=32768
OLLAMA_TIMEOUT_SECONDS=1200
```

Le contexte indiqué est un plafond de configuration, pas une garantie du modèle : DjinnIA adapte la taille demandée selon Ollama. Redémarrer `npm start`, puis dans **Paramétrage → Génis**, choisir **Local**, sélectionner un modèle présent dans la liste et cliquer **Appliquer**. Vérifier la détection et la compatibilité dans l'interface. Local n'utilise pas de tokens API OpenAI, mais consomme les ressources du Mac et peut être lent selon le modèle ; la validation Docker reste nécessaire.

Pour servir Ollama sur une **autre machine** (par exemple Jarvis), ne pas supposer que `OLLAMA_URL` autorise une adresse réseau : la configuration actuelle de DjinnIA impose une **origine de boucle locale**. L'accès distant nécessite une évolution dédiée et une sécurisation explicite.

### Consommation, crédit et budget

Les tokens d'entrée, de sortie et de cache sont comptabilisés à partir de l'usage transmis par le fournisseur lorsque disponible ; le coût affiché par DjinnIA est un **calcul estimé**, basé sur ses tarifs et son coefficient de provision. Le plafond de DjinnIA (par exemple `5 €`) est **interne à l'atelier**, pas le solde de crédit du compte OpenAI. Le total de facturation / crédit réellement restant doit être consulté séparément sur [OpenAI Platform — Usage](https://platform.openai.com/usage) et [Billing](https://platform.openai.com/settings/organization/billing/overview) avec les droits nécessaires. Ne jamais présenter le plafond local comme un solde fournisseur. Une amélioration d'interface et de rapprochement est suivie dans [les évolutions](EVOLUTIONS.md).

Pour un accès par smartphone, connecter Mac/Ubuntu et téléphones au même réseau, puis vérifier l'adresse LAN utilisée par DjinnIA pour le QR code. Autoriser les ports TCP **3000 et 3001** dans le pare-feu local si nécessaire. **Ne pas exposer ces ports directement à Internet.** Voir [exploitation et réseau](GESTION_RESEAU_QUOTAS.md).

## Vérifier l'installation

```sh
cd ~/projects/djinnia
npm run build
npm test
git status
```

Dans l'interface : se connecter, préparer un jeu en mode Mock, prévisualiser, publier et tester le QR sur un second appareil. Les tests de démarrage Docker ne prouvent pas à eux seuls la jouabilité complète.

## Mettre à jour une installation existante

Ne pas remplacer un fichier `.env` existant et **ne pas écraser la base SQLite**.

```sh
cd ~/projects/djinnia
git status
git pull --ff-only origin main
npm ci
npm run validator:build
npm run build
```

Arrêter proprement l'ancien serveur avant de relancer `npm start`. Sauvegarder la base avant toute mise à jour ou migration selon [exploitation et réseau](GESTION_RESEAU_QUOTAS.md).

### Passer de Jarvis au Mac : code ≠ données

Le clone Git récupère le **code**, pas les fichiers locaux. Les ateliers, équipes, versions et consommations sont stockés en SQLite (`DB_PATH`, généralement `djinnia.sqlite`), et les secrets sont dans `.env` ou l'environnement du processus. Pour transférer l'état de Jarvis, arrêter les écritures et réaliser une **sauvegarde SQLite cohérente** (éviter la copie brute d'une base active en mode WAL), puis transférer cette sauvegarde et configurer séparément le Mac. Ne pas mettre `.env` ou SQLite dans Git.
