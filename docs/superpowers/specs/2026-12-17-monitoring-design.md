# Surveillance du site et suivi des erreurs

Date : 2026-12-17 · Branches : `feat/monitoring`, puis `feat/error-tracking`

Statut : validée le 2026-12-17, y compris Sentry chargé sans consentement.

## Intention

Poser la base de surveillance d'un projet sérieux à faible trafic : être
prévenu par e-mail quand quelque chose casse, et avoir de quoi comprendre
pourquoi, sans devoir se connecter au VPS pour s'en apercevoir.

Aujourd'hui, les alertes de prix, les envois programmés, les snapshots de
simulation et les sauvegardes échouent en silence : la seule trace est dans les
logs Docker.

## Objectifs

- Recevoir un e-mail quand le site ne répond plus, ou quand une tâche de fond
  ou la sauvegarde ne réussit plus.
- Voir les erreurs de l'API et du navigateur, regroupées, avec la ligne de code
  en cause.
- Empêcher les logs Docker de remplir le disque.

## Hors périmètre

- Les courbes de performance, le traçage des requêtes, l'enregistrement de
  session.
- La centralisation et la recherche dans les logs.
- Le redémarrage automatique d'un conteneur bloqué.
- L'avertissement avant l'expiration du certificat TLS : un certificat expiré
  est vu le jour où il expire, pas avant.

## À éviter absolument

- **Une surveillance qui casse le site.** Si Sentry ou Healthchecks.io est en
  panne, le site, les boucles et les sauvegardes continuent normalement.
- **Des données personnelles chez Sentry** : adresses e-mail, mots de passe,
  jetons. Les liens de désabonnement portent un jeton valable un an.
- **Des fausses alertes** au moindre hoquet de CoinGecko : on finit par ne plus
  les lire.
- **Une surveillance éteinte qu'on croit active**, par exemple après l'oubli
  d'une variable.

## Contraintes

- VPS de 2 vCPU et 8 Go : aucun nouveau conteneur.
- Offres gratuites. Sentry : 1 utilisateur, 5 000 erreurs par mois, 1 moniteur
  de disponibilité. Healthchecks.io : 20 tâches, offre réservée aux projets
  personnels, open source ou associatifs (à revoir si le site génère des
  revenus).
- Toutes les variables sont facultatives : sans elles, rien n'est envoyé, en
  développement, dans les tests et en CI.
- Couverture du nouveau code au-dessus de 80 % (SonarCloud).

## Approches envisagées

1. **Surveillance externe seule** (UptimeRobot et Healthchecks.io). Très peu de
   code, mais on sait que ça casse sans savoir pourquoi.
2. **Surveillance et suivi d'erreurs** (Sentry et Healthchecks.io) — retenue.
   Couvre les deux besoins avec deux services. Coût : un SDK dans l'API et le
   front, la CSP et la politique de confidentialité à mettre à jour.
3. **Tout héberger sur le VPS** (Uptime Kuma et GlitchTip). Les données restent
   chez nous, mais la surveillance tombe avec le serveur, et il y a deux
   services de plus à maintenir.

Écartés aussi : Prometheus et Grafana (des courbes que personne ne
regarderait) et Graylog (trop lourd pour ce VPS, et fait pour fouiller les logs
de plusieurs serveurs).

Choix de l'utilisateur : l'approche 2, le 2026-12-17.

## Branche 1 : `feat/monitoring`

### Le site répond-il ?

- **API : `GET /health`.** Exécute `SELECT 1` avec un délai maximal de
  3 secondes. Rend 200 `{"status": "ok"}`, ou 503 si la base ne répond pas. Pas
  d'appel à CoinGecko, aucun détail technique dans la réponse.
- **Front : `GET /health`** (route Next). Appelle le `/health` de l'API par
  `API_INTERNAL_URL`, avec un délai maximal de 5 secondes et sans cache. Rend
  200 ou 503.
- **Sentry surveille `https://crypto-explorer.fr/health`** chaque minute et
  considère le site en panne après 3 échecs de suite. Une seule adresse teste
  ainsi le DNS, le certificat, nginx, Next, l'API et la base.
- **`healthcheck` Docker sur `backend`**, avec le `wget` de l'image Alpine.
  L'état apparaît dans `docker compose ps`. Docker ne redémarre pas un conteneur
  `unhealthy` : c'est l'e-mail qui prévient.

Angle mort accepté : une panne limitée au relais `/api` de nginx, alors que
tout le reste fonctionne, n'est pas vue, car l'offre gratuite n'a qu'un moniteur.

### Les tâches tournent-elles ?

Chaque tâche envoie un signal à Healthchecks.io **quand elle réussit**. Sans
signal dans le délai prévu, Healthchecks.io envoie un e-mail. Une boucle
bloquée, plantée ou jamais démarrée est donc vue de la même façon, à condition
que la tâche ait déjà reçu un premier signal : avant, Healthchecks.io la
considère comme neuve et n'envoie rien.

| Tâche | Variable (`.env`) | Période | Tolérance |
|---|---|---|---|
| Alertes de prix | `HEALTHCHECK_PRICE_ALERTS_URL` | 10 min | 25 min |
| Envois programmés | `HEALTHCHECK_PRICE_SCHEDULES_URL` | 1 min | 15 min |
| Snapshots de simulation | `HEALTHCHECK_SNAPSHOTS_URL` | 1 h | 2 h |
| Sauvegarde | `HEALTHCHECK_BACKUP_URL` | 24 h | 2 h |

Corrigé après relecture : pour les boucles, la tolérance dépasse la période, car elles attendent
leur intervalle **après** chaque passage. Avec 1 h et 1 h, un seul signal manqué
suffisait à déclencher une fausse alerte.

Les périodes suivent les intervalles par défaut : changer
`PRICE_ALERT_INTERVAL`, par exemple, oblige à changer celle de Healthchecks.io.

**Quand un passage est-il réussi ?** Les boucles attrapent aujourd'hui leurs
erreurs et continuent : arriver au bout du passage ne prouve rien.

- Rien à faire : réussi.
- Exception, ou CoinGecko injoignable pour les alertes et les envois : raté.
- Des e-mails devaient partir et aucun n'est parti : raté. Si au moins un est
  parti, le SMTP fonctionne : réussi.
- Des portefeuilles existent et aucun snapshot n'a été enregistré : raté.

Un passage raté n'envoie rien : la tolérance absorbe une erreur passagère. Les
valeurs de retour actuelles des services (`check_all`, `send_due`,
`snapshot_all`) ne changent pas.

Le signal est une requête HTTP avec un délai maximal de 10 secondes. Son échec
est écrit en avertissement dans les logs et n'a aucun autre effet.

Pour la sauvegarde, `backup.sh` envoie le signal à la toute fin, avec `wget`, en
trois essais (la prochaine occasion est un jour plus tard),
sans que son échec fasse échouer la sauvegarde. Un disque plein se voit aussi
par là : la sauvegarde échoue, le signal manque.

Limite acceptée : une panne SMTP n'est vue qu'au moment où un e-mail doit
partir.

### Logs Docker

Rotation sur tous les services de `docker-compose-prod.yml` : 3 fichiers de
10 Mo au plus par service.

### Surveillance éteinte

Au démarrage en production, un avertissement liste les variables de
surveillance absentes.

## Branche 2 : `feat/error-tracking`

### API

- `sentry-sdk` 3.x, activé si `SENTRY_DSN` est défini, avec
  `environment=ENV`. Pas de traçage.
- **Les `logger.exception` existants doivent créer des erreurs dans Sentry.** Ce
  n'est plus le cas par défaut depuis la version 3 : il faut
  `LoggingIntegration(event_level=logging.ERROR)`. Sans ce réglage, les échecs
  des boucles resteraient invisibles.
- **Limite d'envoi :** une même erreur part au plus une fois par heure. Sinon,
  une alerte dont l'adresse est refusée, réessayée toutes les 10 minutes,
  consommerait à elle seule environ 4 300 des 5 000 erreurs du mois.

### Front

- `@sentry/nextjs` 11.x (compatible Next 16), activé si
  `NEXT_PUBLIC_SENTRY_DSN` est défini, côté navigateur et côté serveur Next.
- `error.tsx` envoie l'erreur en plus de l'écrire en console. Un
  `global-error.tsx` est ajouté pour les erreurs du layout racine, avec le même
  message.
- **CSP :** l'origine du DSN est ajoutée à `connect-src`, seulement si le DSN
  est défini.
- **Source maps :** envoyées à Sentry pendant le build si `SENTRY_AUTH_TOKEN`
  est défini, puis retirées du site. Sans ce jeton, le build doit réussir quand
  même : à vérifier, la documentation ne le dit pas.

Limite acceptée : les bloqueurs de publicité empêchent souvent l'envoi depuis
le navigateur. Faire transiter les erreurs par notre serveur l'éviterait, mais
ouvrirait une route publique de plus à protéger.

### Données personnelles

Les SDK collectent beaucoup par défaut. On coupe à la source, puis on filtre.

- **Coupé des deux côtés :** corps des requêtes, cookies, en-têtes, paramètres
  d'URL, informations utilisateur et adresse IP. Dans l'API, on coupe aussi les
  variables locales, qui contiennent des mots de passe à l'inscription.
- **Filtré avant l'envoi, des deux côtés :** tout ce qui suit `?` ou `#` dans
  les URL (jetons des liens reçus par e-mail, recherche d'un compte par
  l'admin), et toute adresse e-mail présente dans un message. Une erreur SMTP
  cite souvent l'adresse du destinataire. Les fils d'Ariane (« breadcrumbs »)
  passent par le même filtre.
- **Base de données :** `hide_parameters=True` sur le moteur SQLAlchemy, dont
  les erreurs citent sinon les valeurs de la requête, hash du mot de passe
  compris.
- **Ce qui part quand même :** le numéro interne du compte, présent dans
  certains messages des logs.

**Sans bandeau de consentement.** Le SDK est chargé sans attendre l'accord du
visiteur, au titre de l'intérêt légitime : faire fonctionner et sécuriser le
site. Il n'y a ni suivi ni enregistrement de session. L'alternative, attendre
l'accord comme pour Plausible, ferait perdre les erreurs de tous ceux qui
refusent. À vérifier pendant le développement : sans enregistrement de session,
le SDK ne doit déposer ni cookie ni donnée dans le navigateur. S'il le fait, ce
choix est à revoir avant la fusion.

La politique de confidentialité est mise à jour : type de données, base légale,
Sentry comme destinataire (données stockées dans l'UE) et durée de
conservation.

## Mise en place, à la main

Le README explique ces étapes dans une section « Surveillance », et les
nouvelles variables rejoignent le tableau existant.

1. **Sentry :** créer l'organisation en choisissant la **région UE** (ce choix
   est définitif), puis un projet pour l'API et un pour le front. Créer le
   moniteur de disponibilité **et sa règle d'alerte par e-mail** : sans règle,
   Sentry n'envoie rien.
2. **Healthchecks.io :** créer les quatre tâches du tableau.
3. **Sur le VPS :** remplir `.env` et `frontend/.env`, puis redéployer. Les
   variables `NEXT_PUBLIC_*` sont lues au build.

La branche 1 demande déjà un compte Sentry pour le moniteur, mais pas le SDK.

## Tests

- **API :** `/health` avec une base qui répond, en panne et trop lente ; chaque
  cas de réussite et d'échec des trois boucles ; signal absent sans variable ;
  échec du signal sans effet sur la boucle ; filtre (e-mails, URL) ; limite
  d'une heure ; un `logger.exception` crée bien une erreur Sentry.
- **Front :** route `/health` (API en marche, en panne, trop lente), CSP avec et
  sans DSN, filtre des URL et des e-mails, pages d'erreur.
- **Sauvegarde :** `backup.sh` réussit avec une adresse de signal injoignable.
  Le `wget` de `postgres:15-alpine` doit savoir joindre une adresse HTTPS : à
  vérifier, Docker était arrêté au moment de cette conception.
- **Après le déploiement, chaque canal est déclenché une fois pour de vrai :**
  le moniteur est d'abord créé sur une adresse qui n'existe pas, une tâche
  Healthchecks.io sur une période très courte, et une erreur de test est
  envoyée depuis chaque projet. Une alerte jamais reçue ne compte pas.

## Laissé au développeur

- Les noms des fichiers, classes et fonctions, en suivant ceux du projet.
- La façon dont un service indique à sa boucle que le passage est raté.
- Le découpage des fichiers de configuration de Sentry dans Next.
