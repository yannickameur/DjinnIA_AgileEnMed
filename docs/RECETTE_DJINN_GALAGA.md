# Recette Djinn Galaga, équipe Lions

Essais du 6 décembre 2026 avec Ollama 0.40.19 et `qwen3.5:4b` (digest installé `d8b0f5e9760c`). La V4 a été extraite en lecture seule et importée dans un serveur temporaire avec une base distincte. Le modèle annonce 262 144 tokens. Le serveur de recette impose 32 768 tokens. Aucun appel de génération OpenAI payant.

| Essai | Entrée | Sortie | HTML | Contexte demandé | Appels de génération | Durée | Résultat |
|---|---:|---:|---:|---:|---:|---:|---|
| V5, ancienne admission | 24 918 octets de JSON comptés comme tokens, plus 6 000 de marge | 12 000 réservés | 24 125 octets en entrée | Aucun | 0 | Refus à l’admission | 42 918 exigés pour 32 768 |
| Sonde de l’ancien prompt, limitée à un token de sortie | 10 478 tokens Ollama | 1 | 24 125 octets en entrée | 32 768 | 1 | 27,0 s | Entrée mesurée |
| V5 avec rappel de réapparition des perles | 11 004 tokens Ollama | 2 901 | V4 conservée | 32 768 | 1 | 227,6 s | Modifications rejetées à la première étape |
| V5, libellé original et repères de lignes | 11 707 tokens Ollama | 848 | V4 conservée | 32 768 | 1 | 75,0 s | Modifications rejetées à la première étape, plage hors bloc |
| Vœu court sur la même V4, renommer « Jouer » en « Décoller » | 11 646 tokens Ollama | 58 | 24 129 octets | 32 768 | 1 | 30,0 s | Une version activée, seul le libellé a changé |
| V5 de secours assemblée à partir de la V4 | — | — | 25 382 octets | — | 0 | 4,5 s de recette | Docker et recette fonctionnelle réussis |

Ollama a déclaré 4,23 Go alloués pour le modèle chargé et son contexte à 32 768. Les deux essais V5 ont reçu une réponse complète sans erreur mémoire. Réussite fonctionnelle de la génération V5 observée sur ces essais, 0/2. Le dernier échec est reproductible au niveau du patch, avec des lignes citées hors du bloc demandé et des repères recopiés dans le texte de remplacement. Le contexte est passé. La capacité du modèle à produire des modifications cohérentes pour ce vœu reste à établir.

| Test Docker synthétique | Taille | Pic mémoire du conteneur | Durée |
|---|---:|---:|---:|
| Jeu à la limite d’import | 150 000 octets | 125,4 Mio | 2,47 s |
| Jeu au nouveau plafond des révisions | 262 144 octets | 127,1 Mio | 2,56 s |
| Succession de 20 jeux au nouveau plafond | 7 007 119 octets | 267,5 Mio | 2,73 s |

La recette de secours vérifie que le tir ne collecte pas la perle, qu’une perle manquée réapparaît, que les trois collectes attribuent chacune un seul pouvoir, que le missile touche une cible vivante proche, que la bulle absorbe trois tirs avant d’exploser et que le quatrième tir enlève une vie. Elle vérifie aussi la queue et les dix points de vie du lion, le score, le redémarrage et la commande tactile dans un navigateur mobile émulé hors ligne.

Pour vérifier une copie HTML locale, exécuter `DJINNIA_LIONS_HTML=/chemin/vers/le-jeu.html node --test tests/galaga-acceptance.test.js`. Pour rejouer la génération, importer la V4 dans un atelier temporaire utilisant une base SQLite distincte, sélectionner Local, fixer `OLLAMA_CONTEXT_TOKENS=32768` et soumettre le vœu de l’équipe Lions. Comparer les événements `ollama_generation_result`, `generation_validation_failed` et `game_edits_applied`. Tester en priorité le fichier autonome de secours pour la démonstration. La base et le service de l’atelier sont restés en place durant la recette.
