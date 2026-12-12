# Évolutions à réaliser

Suivi de la recette et des évolutions fonctionnelles. Chaque rubrique décrit l’état des travaux.

## Revue de stabilisation pour Casablanca

| Priorité | Constat | Suite |
|---|---|---|
| P0 | Les consignes communes laissaient implicite l’encodage du texte. Une fin de balise `script` peut interrompre sa lecture par le navigateur. Les échecs de démarrage étaient regroupés. | Contrat HTML v4, contrôles applicatifs et Docker, diagnostics distincts et réparation unique des candidats individuels réparables. Le dernier jeu validé reste actif. |
| P0 | Le jeu précédent restait ouvert pendant la génération. Le serveur comptait le vœu après suppression des espaces alors que le navigateur limitait la saisie brute. | Section de jeu repliée, étapes visibles, iframe conservée au repli et compteur commun à 2 000 unités UTF‑16. Les refus gardent le brouillon. |
| P0 | Un import de taille conforme pouvait excéder la limite JSON. Le plafond configuré pouvait dépasser la capacité Ollama publiée par le modèle. | Enveloppe d’import dimensionnée pour l’encodage, contrôle du contexte à l’admission et nouvelles vérifications à l’exécution. Les limites HTML et IA restent identiques. |
| P0 | Création d’équipe en deux écritures, provision d’un job interrompu avant appel et annulation locale pendant une génération. | Création transactionnelle, libération des réservations identifiées sans appel après redémarrage, interruption de la requête HTTP Ollama et conservation de l’historique. |
| P1 | Le mode automatique du Grand final pouvait renvoyer une fusion ou une succession. Une succession pouvait porter le HTML de tous les jeux dans le prompt. | Deux choix explicites et persistants par assemblage. La succession utilise les sources intactes et une consigne de narration seule. |
| P1 | La file globale traite un job à la fois. Une génération Ollama lente ou un appel API en cours peut retarder plusieurs équipes. Les durées sur des modèles réels dépendent de la machine, du modèle et de la disponibilité du fournisseur. | Chronométrer sur la machine de l’atelier avant de choisir le fournisseur pour les 45 minutes. Le mode Mock permet de répéter le parcours sans coût API. |
| P1 | Le jeton d’équipe autorise les opérations de cette équipe, et chaque personne ayant le lien d’un atelier publié peut rejoindre une équipe active. L’animateur dispose d’une session opaque, de contrôles CSRF et d’une limitation par adresse TCP. | Vérifier le périmètre de diffusion des QR et les deux origines sur le Wi‑Fi de la salle. Étudier une invitation d’équipe si un futur atelier exige un accès privé. |
| P1 | Chromium observe le démarrage et le premier rendu sous CSP. Les règles propres au jeu, les erreurs retardées et les comportements spécifiques à Safari demandent des essais sur les appareils de l’atelier. | Recette manuelle des jeux retenus et essai QR en portrait. Ajouter des scénarios de jeu ciblés aux jeux présentés. |
| P2 | Les coûts historiques et réservations sont conservés dans SQLite. Le coût affiché reste une estimation locale d’après les tarifs et les compteurs disponibles. | Réconciliation fournisseur et indicateurs du budget restant décrits ci-dessous. |
| P2 | Les minuteurs et écouteurs d’écran principaux ont un nettoyage. L’actualisation périodique reste à surveiller avec beaucoup d’onglets ou une connexion intermittente. | Mesurer la charge de lecture SQLite et les reprises après coupure avant de modifier la fréquence de polling. |

Un essai avec 20 sources synthétiques de 150 000 octets produit une succession HTML d’environ 4,02 Mo. Le validateur Docker a vérifié son démarrage sur les deux formats en environ 2,4 secondes sur la machine de développement. Pour ces mêmes jeux, l’estimation d’admission dépasse 3,16 millions avec le HTML de la fusion et atteint environ 11 000 avec les données de narration et sa réserve. La succession réduit le contexte pour un besoin d’enchaînement. Pour une fusion, la réduction du nombre de sources ou une demande ciblée reste préférable à un relèvement du contexte Ollama sans mesure de mémoire et de latence.

Sur une instance isolée et en mode Mock, 20 équipes ont soumis un vœu simultanément. Les 20 versions ont été validées et activées en 44,3 secondes, avec un coût API de 0 €. Cette mesure porte sur des variantes Mock et la machine de développement.

La revue des accès a porté sur les origines, les sessions, les équipes, les plafonds, la file, les restaurations et les archives. Les documents exécutables restent sur une origine distincte et dans une iframe sandboxée. Les messages du validateur et les journaux fournisseur utilisent des codes bornés. Les sources et résultats sont examinés pour les valeurs exactes des secrets configurés. La validation ne constitue pas un contrôle exhaustif du comportement de tout code généré.

## Priorité haute — Consommation IA réelle et budget restant

**Constat :** l'interface affiche notamment un montant estimé du type « 0,XX € / 5 € », qui mélange intuitivement consommation et plafond local. Des compteurs par révision/modèle existent déjà dans « Consommation IA », alimentés par l'usage des réponses OpenAI ou Ollama quand disponible, avec tarification snapshot et cache. Le résultat n'est pas forcément le montant facturé par le fournisseur.

**Objectif :** rendre visible, fiable et compréhensible la consommation réellement rapportée par les fournisseurs, les coûts estimés, et le solde de budget utilisable par DjinnIA. Étudier séparément la possibilité de récupérer les montants réellement facturés et le crédit OpenAI restant, sans prétendre qu'un simple appel de génération fournit cette donnée.

### Périmètre

- Afficher les **tokens mesurés** : entrée, sortie, dont cache, et tokens de raisonnement si le fournisseur les renseigne ; distinguer explicitement « indisponible » de zéro.
- Afficher l'**usage par appel**, par opération (création, amélioration, correction, vœu, réparation, Grand final), modèle, équipe/atelier, avec totaux et historique persistants.
- Calculer **coût estimé** avec les tarifs historiques conservés au lancement de chaque job, taux EUR/USD et éventuelle marge documentés ; ne pas appeler « réel » un coût qui reste estimé.
- Afficher **budget local** : plafond défini, coût consommé estimé, réservations en cours, **montant restant mobilisable** et seuil de blocage à 95 % ; expliciter la différence entre le plafond local « 5 € » et le solde OpenAI.
- Examiner l'accès possible aux données **Usage/Costs/Billing** de l'organisation OpenAI : autorisations et clé d'administration distinctes, périmètre projet / organisation, fréquence, latence, devise, quotas et disponibilité effective d'un solde prépayé. Ne jamais supposer que le solde est disponible depuis `OPENAI_API_KEY`; ne pas exposer une clé administrative au navigateur.
- Si l'intégration fournisseur n'est pas possible, afficher « Solde fournisseur non disponible » et conserver le budget interne fiable, avec lien vers OpenAI Platform.
- Prévoir une **réconciliation** entre estimations DjinnIA et coût constaté OpenAI, sans doubles comptes et sans perdre l'historique déjà enregistré.
- Respecter le mode **Mock** (zéro appel facturé) et **Local Ollama** (tokens de génération éventuellement mesurés, coût API externe 0 €, sans prétendre au coût énergétique réel).
- Tester un cas de réponse API avec usage complet, usage partiel/absent, cache, réparation, requête échouée, concurrence entre équipes et migrations historiques.

**Critères d'acceptation :** à tout instant l'animateur distingue (1) tokens réellement rapportés, (2) coût estimé de DjinnIA, (3) plafond et reste du budget interne, et (4) crédit/coût facturé OpenAI lorsque l'API permet de les récupérer et que les droits sont disponibles. Aucun montant ne porte une étiquette « réel » sans source vérifiable.

**Statut :** à développer, non bloquant pour la recette en mode Mock.

## Installation des fournisseurs IA

La documentation d'installation [macOS / Ubuntu](INSTALLATION_MAC_UBUNTU.md) couvre maintenant la clé API OpenAI et Ollama local ; cette documentation est **livrée**, ce n'est pas une fonctionnalité à développer. La prise en charge d'un Ollama distant (par exemple Jarvis depuis le Mac) serait une évolution séparée, avec authentification, réseau et sécurité ; la configuration actuelle n'autorise que la boucle locale.

## Prévisualisation HTML — premier rendu partiellement noir (Mac)

**Signalement (2 décembre 2026) :** après import d’un jeu HTML autonome à canvas (« Le Djinn a les boules »), la première prévisualisation montre un fond noir et quelques éléments. Fermer puis rouvrir affiche le jeu correctement. La validation HTML/Docker peut donc avoir réussi ; ce problème ne prouve pas une incompatibilité du fichier.

**Correctif candidat** : [3b18053](https://github.com/yannickameur/djinnia/commit/3b18053cdbfdd36f9e5cc54765b38714f76c2df3) attend que la zone de prévisualisation ait une largeur et une hauteur positives avant d'insérer l'iframe `srcDoc`. Cela évite de démarrer un jeu qui initialise son canvas avant la mise en page effective.

**Statut : à recetter sur Mac**. Tester après `git pull --ff-only origin main`, `npm run build`, `npm test` et redémarrage du serveur ; puis ouvrir une première prévisualisation sans fermer/réouvrir. Vérifier également Recommencer, plein écran, redimensionnement et import d’un second fichier. Si le défaut persiste, conserver une capture et les erreurs Console de l'iframe pour distinguer initialisation du jeu, problème canvas/WebKit et positionnement de l'iframe.
