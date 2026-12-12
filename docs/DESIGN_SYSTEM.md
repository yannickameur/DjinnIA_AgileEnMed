# Design System et identité visuelle

Les [tokens CSS](../src/tokens.css) définissent le fond nuit, les accents violet, cyan et or, les espacements et rayons. Utiliser les composants de [l’interface](../src/ui.tsx) pour les champs, actions, notifications et modales. Les contrôles restent accessibles au clavier, le focus est visible et les animations respectent `prefers-reduced-motion`.

La [mascotte SVG originale](../public/assets/djinnia-mascot.svg) est servie sous `/assets/djinnia-mascot.svg`. Elle représente un Djinn robotique lumineux sortant d’un smartphone. Conserver le source vectoriel et utiliser un texte alternatif adapté au contexte.

Le bandeau commun annonce les actions propres à chaque espace. Le menu animateur regroupe **Mes ateliers** et **Archives**. Les jeux partagés offrent un retour à leur galerie ou à leur atelier. Le lecteur propose un affichage adaptatif ou une mise à l’échelle uniforme à dimensions fixes. Le plein écran natif dispose d’un repli immersif, avec commandes de sortie et de redémarrage hors de l’iframe. La vignette de galerie sert d’aperçu non interactif.
