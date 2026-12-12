# Recette terrain — DjinnIA, atelier du 12 décembre 2026

**Statut : À exécuter sur le Mac et les appareils réels.** Ce protocole ne constitue pas un résultat de recette. Ne pas confondre les 30 tests automatisés ni la charge Mock (20 équipes/44,3 s) avec la latence des fournisseurs réels.

## 1. Préparer sans perdre les ateliers

- [ ] Enregistrer la référence Git déployée : `git rev-parse --short HEAD` ; conserver le commit validé `c9818449754ea12ca886b8121703bd9e954a811b` comme repère.
- [ ] Vérifier `git status --short` et les modifications locales ; **ne pas lancer de git reset, git clean ni recréer .env**.
- [ ] Avant tout changement de version, arrêter proprement DjinnIA et sauvegarder SQLite de manière cohérente, selon `docs/GESTION_RESEAU_QUOTAS.md`. Éviter les migrations pendant l'atelier.
- [ ] Démarrer Docker Desktop ; lancer `cd ~/projects/djinnia && npm start`. Laisser le serveur actif, ne pas lancer deux processus sur la même base.
- [ ] Sur le Mac : ouvrir `http://localhost:3000` et se connecter en administrateur. Vérifier la connexion et les données déjà créées.
- [ ] Vérifier que les téléphones et le Mac sont sur le même Wi-Fi, sans isolation des clients. Désactiver VPN/proxy pouvant interférer pour les tests uniquement.
- [ ] Relever l'IPv4 du Wi-Fi : `ipconfig getifaddr en0` (si `en0` est l'interface active) ; URL attendue `http://IP_LAN:3000` et origine jeux `http://IP_LAN:3001`.
- [ ] Contrôler `PUBLIC_APP_URL` et la détection réseau : **une ancienne IP dans .env peut figer les QR**. Ne pas divulguer le contenu complet de .env.
- [ ] Tester sur téléphone **les liens générés par l'application**, pas uniquement la page d'accueil ; les ports 3000 et 3001 doivent être joignables. Ne jamais ouvrir directement ces ports sur Internet.
- [ ] Si l'IP change : redémarrer DjinnIA, recharger l'administration et redistribuer les QR, puis rescanner sur au moins deux appareils.

## 2. Scénario de recette réel (45 minutes)

| Temps indicatif | Exécution | Résultat / preuve |
| --- | --- | --- |
| 0–5 min | Ouvrir QR atelier depuis un iPhone Safari et un Android Chrome ; rejoindre ou créer deux équipes | Les deux appareils voient le même atelier et la bonne équipe |
| 5–10 min | Lancer une partie sur chaque appareil (portrait puis paysage, toucher, score, victoire/défaite, rejouer) | Aucun écran noir ni contrôle inaccessible |
| 10–20 min | Envoyer deux vœux concurrents depuis deux équipes avec **fournisseur réel** (API ou Ollama) | Une seule demande active par équipe, file visible, durée relevée, dernier jeu conservé jusqu'à validation |
| 20–25 min | Pendant l'attente, ouvrir/replier « Jouer à la version actuelle », puis consulter le résultat et jouer à V2 | Pas de confusion sur la version ; partie existante préservée pendant le repli |
| 25–30 min | Tester les caractères : `L'aventure du Djinn : "c'est gagné !" \ et <fort>` ; sauvegarder un brouillon proche de 2 000 unités UTF‑16 ; restaurer une version | Pas de HTML/JS brisé ; compteur et quota cohérents ; erreurs explicites |
| 30–38 min | Grand final : sélectionner les deux jeux, comparer **Fusion unifiée** et **Succession**, lancer une succession de préférence | Choix compréhensible, ordre correct, prévisualisation et navigation possibles |
| 38–42 min | Télécharger le Grand final HTML et l'ouvrir hors connexion ; tester navigation et fin | Jeux autonomes et jouables ; pas de requête à une ressource externe |
| 42–45 min | Simuler indisponibilité du fournisseur **sans couper les données locales** ; vérifier reprise et jeu de secours | Atelier poursuivable sans nouvel appel IA |

Pour les tests concurrents, mesurer **temps en file**, **temps de génération**, **validation Docker**, **latence totale** et **erreurs**. Ces valeurs doivent être relevées en **API/Ollama réel**, elles ne se déduisent pas du benchmark Mock.

## 3. Critères bloquants / décision GO–NO GO

**GO** si :
- QR atelier et équipe utilisables sur iOS Safari et Android Chrome, via le Wi-Fi prévu ;
- les deux origines 3000/3001 fonctionnent sur smartphones ;
- au moins deux équipes peuvent jouer, demander un vœu, patienter, puis reprendre un jeu valide ;
- un échec IA ne remplace jamais la dernière version fonctionnelle ;
- les jeux sélectionnés pour la démonstration sont jouables de bout en bout ;
- un Grand final de secours fonctionne en autonomie.

**NO GO pour les vœux IA live** si réseau/accès aux fournisseurs instable, latence incompatible avec les 45 minutes, erreurs récurrentes de validation ou épuisement du budget. Dans ce cas, garder le jeu et le Grand final préparés ; basculer le déroulé sur ces contenus **sans promettre une génération live**.

## 4. Secours avant le départ

- [ ] Un atelier publié, avec jeu de départ testé sur téléphone.
- [ ] Deux équipes et leurs QR déjà préparés si l'organisation le permet.
- [ ] Au moins une version V2 testée et un Grand final de type succession prévisualisé et téléchargé en HTML.
- [ ] Copie locale hors ligne de l'HTML final et adresse LAN courante notée.
- [ ] Alimentations, câble/chargeur et partage de connexion de secours **testé au préalable** (un hotspot peut changer l'IP et casser les QR).
- [ ] Plafonds de quota et budget API vérifiés dans l'administration ; attention : **BUDGET_EUR est un plafond interne, pas le solde de crédit OpenAI**.
- [ ] Session animateur active et vérification de son expiration/renouvellement (une heure par session d'après `docs/SESSIONS_ET_CANDIDATES.md`).

## 5. Journal de recette (à compléter sur place)

| Vérification | OK / KO | Durée | Appareil / navigateur | Observation / preuve |
| --- | --- | --- | --- | --- |
| QR atelier sur iPhone | | | | |
| QR atelier sur Android | | | | |
| Accès jeu origine 3001 | | | | |
| Jouabilité V1 iOS / Android | | | | |
| Vœu équipe A en IA réelle | | | | |
| Vœu équipe B en IA réelle | | | | |
| Gestion d'échec / reprise | | | | |
| Caractères spéciaux / taille vœu | | | | |
| Fusion unifiée (prévisualisation) | | | | |
| Succession (hors ligne) | | | | |
| Plan de secours | | | | |

**Règle de gel :** après GO, ne réaliser que des correctifs P0 indispensables, avec tests et sauvegarde ; pas de nouvelle fonctionnalité avant le 12 décembre.
