# DjinnIA et Qwen 3.5 sur la collision de la perle

Analyse du 6 décembre 2026, sur `c3cd40a`. La V5 active de Djinn Galaga, équipe Lions, a été lue dans SQLite en lecture seule. La reproduction du vœu exact a utilisé un autre serveur et une base temporaire. Elle produit les deux mêmes candidats que l’incident, octet pour octet.

## Cause confirmée

La V5 est syntaxiquement valide dans Acorn et démarre dans Docker. La boule est dessinée dans un canvas à partir de ses coordonnées et d’un rayon visible de 16 px. Le vœu mentionne vraisemblablement ce dessin ou sa zone de collision. La V5 attribue le pouvoir par quatre chemins dans `update()`, dont un contact avec un projectile du Djinn et trois tests de proximité avec le personnage. Le marqueur `p.d` évite certaines doubles collectes, mais le nettoyage de la liste des boules et le rendu ignorent ce marqueur. La boule collectée reste donc visible. Le comportement attendu demande de conserver une seule collecte par contact du personnage et de retirer immédiatement la boule active, tout en préservant les autres collisions.

Le JSON de Qwen est valide. Ses quatre plages existent et ne se chevauchent pas. Le moteur retire exactement les lignes visées. La première suppression retire l’accolade fermant la boucle des projectiles ainsi que la collision des étoiles avec le Djinn. Les autres suppressions enlèvent les trois chemins de contact, le nettoyage des projectiles et un déclencheur du lion. Le chemin erroné de collecte par projectile subsiste.

```diff
   }  // fermeture du test contre la queue du lion
- }   // fermeture de la boucle des projectiles
- for (const s of stars) /* collision de l’étoile avec le Djinn */
```

Le JavaScript devient invalide dès l’application de ces suppressions. Acorn arrive en fin de script avec `update()` encore ouvert. L’accolade de fin de fonction, toujours présente, ferme désormais la boucle qui aurait dû se fermer plus tôt.

## Appels observés

| Appel initial et réparation | Modèle | Contexte demandé | Entrée | Sortie | Durée Ollama |
|---|---|---:|---:|---:|---:|
| Vœu | `qwen3.5:4b` | 32 768 | 12 478 | 146 | 36,9 s |
| Réparation | `qwen3.5:4b` | 32 768 | 11 830 | 82 | 29,7 s |

Les deux appels se terminent avec `done_reason: stop`. La reproduction prend 70,3 s avec deux validations Docker. Le fournisseur reçoit les blocs, la consigne et un schéma JSON. Les métriques proviennent des réponses Ollama. [API Ollama](https://docs.ollama.com/api/chat)

| Tentative | Extraits transmis | Opérations exactes | Résultat Acorn |
|---|---|---|---|
| Vœu | `b0` à `b8`, document complet découpé par déclarations. `b3` contient `update()` à partir de la ligne HTML 118. | Suppressions `b3:@56-57`, `@58`, `@61`, `@62-64`. Lignes HTML 173–175 et 178–181. | `Unexpected token` en fin de script, JS 205:1, HTML 258:1 |
| Réparation | `b0` à `b6`, candidat invalide complet. Le découpage JavaScript se replie sur des groupes de lignes sans noms de déclarations. | Suppressions `b2:@5-8` et `b3:@1-4`. Lignes HTML 89–92 et 126–129 du candidat. | `Unexpected token` en fin de script, JS 199:1, HTML 252:1 |

Les lignes et colonnes du tableau sont numérotées à partir de 1. Les deux candidats reçoivent `script_syntax` dans Docker. La V5 reste active.

## Pourquoi la réparation échoue

Le job de réparation reçoit effectivement le premier candidat invalide et le vœu original. Il utilise le même protocole JSON de remplacements. Sa consigne ajoute uniquement « Répare ce défaut. Le jeu contient une erreur de syntaxe JavaScript. » Le validateur Docker renvoie la catégorie sans ligne, colonne ni message Acorn. La syntaxe invalide fait aussi perdre les points de découpage par déclarations. Qwen applique deux suppressions supplémentaires à distance de la faute. Il retire le contrôle tactile, le traitement du déplacement et la mise à jour du temps, tout en laissant la structure invalide.

## Correctif et recette proposés

- Diagnostiquer avec Acorn le JavaScript des documents produits par modification. Conserver le numéro du script, sa position et la nature de l’erreur.
- Pour la réparation syntaxique, exposer un extrait modifiable du candidat et le passage valide correspondant quand il est disponible. En cas d’erreur signalée en fin de script, rapprocher la réparation de la zone réellement modifiée.
- Garder un seul appel de réparation et vérifier à nouveau Acorn, Docker et la référence active avant toute publication. La même réparation structurée peut servir aux modes Local et API. Les traces courantes conservent uniquement des catégories et positions. L’API se vérifie avec un fournisseur simulé.
- Vérifier les remplacements de fonctions, les insertions, les chaînes et les frontières de blocs. Rejouer la collecte avec un projectile, un ennemi, un contact manqué et un contact du Djinn. Une syntaxe valide permet de démarrer le jeu. La recette fonctionnelle établit que le vœu est satisfait.

Acorn peut signaler une conséquence en fin de script plutôt que la ligne effacée. Le rapprochement avec la copie de départ aide à localiser la faute. Un changement dispersé peut dépasser la fenêtre de réparation. La version active reste alors disponible.

## Vérification après correction

Sur le même vœu, le premier appel reproduit les quatre suppressions. Acorn bloque le candidat avant Docker et indique le script 1, ligne HTML 258, colonne 1, avec une accolade ouverte. Le second appel reçoit un seul fragment JavaScript de 2 988 caractères du candidat et son équivalent valide de 4 030 caractères. Ollama utilise 16 384 tokens de contexte, 4 098 tokens d’entrée et 223 de sortie. L’appel dure 20,7 s, contre 29,7 s pour la réparation initiale. La tentative complète prend 56,9 s.

Qwen propose une seule insertion dans le traitement du lion à l’intérieur de ce fragment. Elle utilise `orb` sans déclaration dans cette portée et laisse l’accolade manquante. Acorn rejette de nouveau le candidat à la ligne HTML 259, colonne 1. Le vœu exact reste en échec avec ce modèle. Un essai avec une reformulation du prompt général a aussi atteint le délai fixé à 120 s. Le prompt général d’origine a été conservé.

Le scénario simulé confirme qu’une réparation locale valide est publiée et qu’une réparation invalide s’arrête après un seul essai. Sur une copie de V5 corrigée manuellement, Docker et Chromium mobile hors ligne ont confirmé que le projectile et l’ennemi à côté de la boule ne la collectent pas, que le contact manqué n’attribue rien, que le contact du Djinn attribue le pouvoir une seule fois et retire la boule au même cycle, et que la collision avec une étoile peut encore coûter une vie. Ce résultat manuel sert de référence fonctionnelle. Il ne valide pas la génération Qwen. La base et le service de l’atelier sont restés en place durant les essais.
