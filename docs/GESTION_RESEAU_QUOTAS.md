# Exploitation, réseau et archives

## Déploiement

Conserver un volume persistant pour `DB_PATH`. Un seul processus DjinnIA doit écrire dans une base. Avant mise à jour, faire une sauvegarde SQLite cohérente via la commande `.backup`, ou arrêter l’application avant de copier la base. Arrêter l’ancien processus avant de démarrer le nouveau. Les migrations s’appliquent au démarrage.

En HTTPS, configurer `APP_ORIGIN` et `PUBLIC_APP_URL` pour l’application et `GAME_ORIGIN` sur un **hôte distinct et sans cookies applicatifs**. Le proxy TLS dirige les deux origines vers les ports Node de l’application et des jeux, respectivement 3000 et 3001 par défaut. Les ports seuls n’isolent pas les cookies. Ne jamais servir les jeux sous l’origine applicative.

## Réseau et QR

Le serveur détecte une IPv4 LAN admissible au démarrage et privilégie sous Linux une adresse unique sur la route par défaut de métrique minimale. Si le choix est ambigu, un avertissement explique l’absence de QR. Une `PUBLIC_APP_URL` valide est prioritaire. Elle accepte une origine HTTPS ou HTTP LAN sans identifiants, chemin, paramètres ni fragment. Les adresses locales de boucle ne sont jamais distribuées dans le QR.

Le **QR atelier** ouvre `/session/:id`. Le **QR équipe** ouvre `/session/:id/equipe/:équipe`, une fiche publique qui présente le jeu courant et propose de rejoindre l’équipe. Le QR reste identique quand le jeu change de version. **Partager le jeu** ouvre une version précise. Quand `GAME_ORIGIN` pointe sur localhost ou 127.0.0.1, l’hôte est adapté pour un `Origin` ou `Referer` LAN reconnu, en conservant le port de cette origine de jeux. Après un changement réseau, redémarrer et distribuer les QR actualisés. Vérifier les deux ports et le scan depuis un téléphone sur le Wi-Fi de la salle.

## Ateliers et archives

L’animateur crée un jeu depuis une description, sélectionne la démo ou importe un HTML autonome de 150 Ko maximum. La publication exige une prévisualisation validée de la révision sélectionnée. Les copies des équipes déjà créées restent indépendantes du jeu initial.

Le bouton **Archiver cet atelier** effectue l’archivage après confirmation. Les ateliers sont restaurables depuis **Archives**. Une équipe archivée disparaît de la galerie et ne peut plus être rejointe. L’archivage d’un atelier suspend également ses pages et ses jeux partagés. Les demandes actives sont annulées et les versions, compteurs et frais sont conservés. Restaurer une équipe exige un atelier actif et une place parmi les 20 équipes actives.

**Supprimer définitivement**, dans Archives, exige une confirmation et attend la fin d’un éventuel traitement. Les jeux, équipes, vœux et versions sont supprimés dans une transaction. Le registre **Anciens ateliers** conserve uniquement les agrégats de consommation, dont les réservations API qui continuent à compter dans le budget. Les historiques antérieurs sans fournisseur connu sont identifiés comme historiques.

## Recette MOCK

Créer un atelier à deux vœux. Dans **Préparer le jeu**, choisir **Créer avec DjinnIA**, décrire un jeu, cliquer sur **Exaucer mon vœu**, attendre la validation, puis prévisualiser et jouer. En MOCK, le résultat est une variante déterministe de la démo. Publier et ouvrir le QR dans deux navigateurs. Créer deux équipes, générer V2/V3 dans l’une puis restaurer V1/V3 à quota épuisé. Vérifier l’indépendance de l’autre équipe, le retour à la galerie et le plein écran. Tester **Quitter**, le bouton de déconnexion animateur et la suspension puis la reprise d’accès après archivage et restauration. Vérifier aussi le bandeau et le pied de page sur smartphone.
