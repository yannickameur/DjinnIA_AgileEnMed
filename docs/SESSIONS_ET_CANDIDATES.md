# Sessions, vœux et validation automatique

## Accès

L’animateur s’authentifie avec `ADMIN_SECRET`. La session dure une heure et une alerte s’affiche cinq minutes avant son échéance. La saisie ou un clic dans l’onglet actif peut alors prolonger la session, dans la limite de huit heures depuis la connexion. Les brouillons des consignes restent dans l’onglet pendant la reconnexion. Le cookie est HttpOnly, SameSite=Strict et Secure en HTTPS. Le serveur stocke le hachage du jeton et révoque la session à la déconnexion. Le renouvellement et les autres mutations administratives exigent la session, une origine autorisée et l’en-tête `X-Djinnia-Admin: 1`. Les tentatives de connexion sont limitées par adresse TCP. Derrière un proxy, prévoir une limitation par client.

Toute personne ayant accès à un atelier publié peut rejoindre une de ses équipes actives. Le jeton retourné à la jonction autorise uniquement les opérations de cette équipe. Le quitter côté navigateur n’efface aucune donnée. Les listes publiques ne contiennent pas de jetons.

## Quotas et versions

Le plafond est réglable de 1 à 30 vœux par équipe, avec 10 par défaut. Chaque équipe a un compteur indépendant. Toute demande inscrite en file compte, y compris après échec ou annulation. Un refus avant insertion ne compte pas. Restaurer une version change le jeu courant sans modifier le quota ni réécrire le HTML stocké.

Le champ et le serveur appliquent la même limite de 2 000 unités UTF‑16. Un emoji simple comme 🧞 occupe deux unités. Le compteur signale les 200 dernières unités. Le brouillon reste dans l’onglet après un refus. Pendant la file, la génération, la validation et la réparation, le jeu présenté sous **Jouer à la version actuelle** est la dernière version validée. Replier un jeu déjà ouvert conserve son iframe. Une nouvelle version validée se signale et s’ouvre sur demande.

Après génération, le serveur valide le document puis vérifie son démarrage dans Docker. Un succès enregistre une version immuable et l’active. Si une candidate exploitable échoue à la validation, le serveur peut lancer une unique réparation technique avec le vœu d’origine, sous réserve du contexte et du budget. Cette réparation peut être facturée et ne compte pas comme un vœu supplémentaire. Une réponse trop volumineuse, une donnée privée ou un validateur indisponible arrête le traitement avec un message. Un échec définitif conserve le jeu précédent. L’annulation d’un vœu en attente libère sa réservation. Elle interrompt la requête HTTP Ollama côté DjinnIA. Un appel OpenAI déjà lancé peut terminer et rester comptabilisé.

Dans **Paramétrage**, l’animateur peut modifier le plafond de dépenses par équipe, fixé à 1 € par défaut. Le plafond couvre les coûts et réservations des vœux et de leurs réparations automatiques. Une équipe dont les dépenses ont atteint le plafond, ou dont la prochaine réservation le dépasserait, reçoit un message l’invitant à contacter l’animateur. Le montant apparaît uniquement dans l’administration. Un vœu refusé avant son inscription en file ne consomme aucune place dans le quota.

Les migrations SQLite sont idempotentes. Elles conservent les versions, les coûts et les anciennes candidates. Les anciennes réparations sont identifiées séparément dans le calcul du quota. [Procédure de sauvegarde](GESTION_RESEAU_QUOTAS.md)

## Isolation Docker

Construire l’image avec `npm run validator:build`. Le validateur reçoit uniquement le HTML sur l’entrée standard dans un conteneur éphémère sans réseau, montage hôte ni secret. Le conteneur utilise un utilisateur non privilégié, une racine en lecture seule, des capacités retirées et des limites de temps, CPU, mémoire et processus.

Chromium vérifie le chargement, le contenu visible et les premières erreurs JavaScript sur un viewport desktop et un viewport mobile. La vérification s’arrête après le démarrage. Les interactions métier et les erreurs tardives relèvent de la recette du jeu. La présentation utilise une iframe sandboxée et une CSP qui bloque les connexions et les ressources externes couvertes par sa politique.
