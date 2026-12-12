# Grand final de DjinnIA

L’animateur choisit les jeux courants dans **Grand final**, puis définit leur ordre avec **Monter** et **Descendre**. Les aperçus et les numéros de version permettent de vérifier la sélection. Les versions sont figées au lancement. Si une équipe est archivée ou si son jeu a changé depuis l’affichage de la sélection, l’animateur doit actualiser avant de relancer.

L’adresse de l’onglet se termine par `?onglet=grand-final`. Changer d’onglet conserve les saisies de la page. L’indication **En cours** reste visible pendant une génération, même depuis un autre onglet.

**Fusion unifiée** combine des mécaniques dans un jeu commun. Génis reçoit la consigne, le jeu de base et les jeux d’équipe complets. Une révision reçoit aussi le jeu fusionné précédent. Un résultat incompatible ou une réponse en succession conserve le brouillon et la publication précédents. Ce mode utilise Local ou API.

**Succession de jeux** conserve les jeux d’équipe indépendants dans l’ordre choisi. DjinnIA réalise l’assemblage hors ligne et demande uniquement la narration à Génis. Mock prépare les transitions sans appel fournisseur. Une révision conserve le mode du brouillon et sa sélection. Les anciens clients qui omettent le mode lors d’un nouvel assemblage gardent le comportement automatique existant.

DjinnIA livre un fichier autonome avec les crédits des équipes. L’exemple **Aventure à niveaux avec progression** préremplit la consigne et exige une fusion unifiée. Dans ce mode, le code du jeu généré gère le score cumulé, les cœurs, les pouvoirs et le générique. Vérifier ces mécaniques pendant la prévisualisation. En Succession, chaque jeu possède son propre état et les commandes **Niveau suivant** et **Rejouer ce niveau** pilotent l’enchaînement. **Réviser ce brouillon** part du résultat précédent. Pour choisir de nouvelles versions d’équipe, utiliser **Assembler les jeux** avec la nouvelle sélection.

DjinnIA estime le contexte sur le contenu complet pour la fusion, ou sur les données de narration pour la succession. En mode API, le modèle et ses tarifs sont enregistrés avec le job. Une demande trop volumineuse est refusée avant génération. Réduire la sélection ou choisir un modèle adapté pour une fusion volumineuse.

La validation de la prévisualisation reste liée à sa révision, y compris après restauration. La publication précédente reste accessible pendant la préparation de la suivante. L’archivage de l’atelier retire l’accès en ligne. Les fichiers déjà téléchargés restent jouables. L’import est limité à 150 000 octets et les révisions générées à 256 Kio par jeu. Une succession des 20 équipes peut atteindre environ 7 Mo après encodage et ajout de l’interface. Un jeu qui dépend d’une ressource externe doit être adapté en HTML autonome avant l’assemblage.

En cas d’échec, **Dernier assemblage** affiche la durée, la réservation et le coût estimé selon les données reçues. Un échec antérieur reste consultable dans l’historique. Le journal `djinnia.service` distingue les erreurs fournisseur, narration, incompatibilité, sources, sécurité, assemblage et validateur.

## Recette d’un jeu fusionné

1. Sur un atelier de recette séparé, vérifier le jeu de base, puis créer une variante Jaune avec l’animation cartoon et une variante Verte avec la règle de suppression. Noter les versions et quotas. Choisir un fournisseur Local ou API pour réaliser la fusion.
2. Sélectionner Jaune et Verte. Demander « Réunis ces deux versions en un seul jeu. Préserve les tours joueur et ordinateur, la gravité, les conditions de victoire, l’effet cartoon à la descente et la règle de suppression de Verte. »
3. Dans la prévisualisation, jouer un jeton rouge et observer sa descente. Vérifier le tour et la réponse jaune de l’ordinateur. Empiler deux jetons, appliquer la règle de suppression et contrôler la gravité et les effets sur le plateau. Vérifier une victoire de chaque couleur, puis le redémarrage.
4. Valider la prévisualisation, publier et télécharger le HTML. Refaire les interactions hors ligne. Demander ensuite une petite correction, vérifier les interactions à nouveau et confirmer que l’ancienne publication reste jouable jusqu’à la suivante. Comparer les versions et quotas des équipes aux valeurs notées.

## Recette d’un enchaînement en Mock

1. Sur une instance de recette en mode Mock, publier un jeu d’alignement à quatre. Créer **Équipe Rouge** et **Équipe Bleue** depuis deux navigateurs. Leur faire retenir des variantes distinctes, avec un compteur de victoires pour Rouge et un réglage de difficulté pour Bleue. Noter leur version courante et leur quota.
2. Dans l’administration, ouvrir **Grand final**. À une largeur de smartphone, ouvrir les deux aperçus. Sélectionner Bleue puis Rouge et utiliser **Monter** pour obtenir Rouge puis Bleue. Vérifier les numéros de version.
3. Saisir une consigne, lancer **Assembler les jeux**, puis vérifier le brouillon. **Publier le Grand final** doit être indisponible avant validation de la prévisualisation.
4. Dans la prévisualisation, lire l’introduction et les crédits, puis commencer. Jouer plusieurs coups chez Rouge et vérifier le compteur de victoires. Rejouer ce niveau et vérifier la remise à zéro. Passer au niveau suivant, lire la transition, changer la difficulté chez Bleue et jouer. Afficher la conclusion, puis recommencer l’aventure.
5. Valider la prévisualisation et publier. Depuis un smartphone sur le Wi-Fi de recette, ouvrir l’atelier sans rejoindre d’équipe. Vérifier l’annonce, le jeu en portrait et paysage, le plein écran et le retour à l’atelier.
6. Télécharger le fichier HTML depuis l’atelier. Ouvrir le fichier dans un navigateur moderne en mode avion. Refaire au moins une interaction par niveau. Certains gestionnaires de fichiers affichent seulement un aperçu. Ouvrir le fichier dans le navigateur pour exécuter le jeu.
7. Préparer une nouvelle révision avec une consigne différente. Vérifier que la publication précédente reste jouable. Restaurer la première version et la republier. Vérifier les versions et quotas notés à l’étape 1.
8. Refaire une sélection avec deux jeux de types différents, par exemple l’alignement à quatre et une chasse aux étoiles. Vérifier une interaction dans chacun. Tester une sélection vide, un seul jeu et une équipe archivée. Redémarrer l’instance de recette après la fin du job et vérifier l’historique, la publication et le téléchargement.
