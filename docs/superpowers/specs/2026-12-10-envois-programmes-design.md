# Envois programmés du cours d'une crypto

Date : 2026-12-10 · Branche : `feat/scheduled-price-emails`

## Intention

Un utilisateur connecté programme l'envoi du cours d'une crypto, par exemple
« le cours du BTC tous les jours à 10h » ou « chaque lundi à 10h ». À l'heure
dite, il reçoit un e-mail qui donne la valeur de la crypto, rien de plus.

L'heure est celle de l'utilisateur : 10h à Paris reste 10h à Paris, en hiver
comme en été.

Plus tard, ces envois pourront aussi partir en notification sur téléphone.
Ce n'est pas au programme, mais la conception ne doit pas l'empêcher.

## Objectifs

- Programmer l'envoi du cours d'une crypto, chaque jour ou chaque semaine (jour
  choisi), à l'heure et à la minute choisies, en euros ou en dollars.
- Respecter le fuseau horaire de l'utilisateur, changements d'heure compris.
- Voir ses envois, les mettre en pause, les réactiver, les supprimer.
- Arrêter tous ses envois en un clic depuis l'e-mail, sans se connecter.

## Hors périmètre

- Les notifications sur téléphone.
- L'évolution du prix (24 h, 7 jours), les graphiques ou toute autre donnée
  dans l'e-mail : l'e-mail donne la valeur, c'est tout.
- La modification d'un envoi : on le supprime et on en crée un autre, comme
  pour les alertes.
- Un réglage de fuseau horaire dans le profil.

## À éviter absolument

- **Un e-mail à la mauvaise heure** : décalé d'une heure au changement d'heure,
  ou envoyé à l'heure UTC.
- **Des e-mails en double**, par exemple après un redémarrage ou un échec
  d'envoi suivi d'une nouvelle tentative.
- **Un ancien envoi qui part très en retard** : un e-mail de 10h reçu à 18h
  après une panne.
- **Un désabonnement qui ne marche pas** : un e-mail qui revient tous les jours
  sans pouvoir l'arrêter finit en spam, et nuit à la réception des autres
  e-mails du site.
- **Casser les alertes de prix**, qui fonctionnent aujourd'hui.

## Contraintes

- Un seul processus uvicorn en production : pas de concurrence entre plusieurs
  workers. On garde quand même la « réservation avant envoi » des alertes, qui
  protège d'un envoi en double après un redémarrage.
- Le quota CoinGecko gratuit est partagé avec tout le site : au plus un appel
  par minute, et seulement quand un envoi est dû. Aucun appel sinon.
- Le paquet `tzdata` est ajouté à `requirements.txt`, pour que la base des
  fuseaux horaires ne dépende pas de la machine : Windows n'en a pas pour
  Python. L'image `python:3.11-alpine` de production en a déjà une (vérifié le
  2026-12-10).
- Seules les adresses confirmées reçoivent des e-mails, comme pour les alertes.
- Sans SMTP configuré, la fonctionnalité est indisponible, comme les alertes.
- La couverture du nouveau code doit rester au-dessus de 80 % (quality gate
  SonarCloud).

## Approches envisagées

1. **Une table et une vérification à part** (retenue). Les envois programmés
   ont leur propre table, leur service et leur boucle de fond, qui tourne
   toutes les minutes. Ils réutilisent l'envoi d'e-mails, la confirmation
   d'adresse, les prix CoinGecko et la page `/alertes`. Les alertes ne sont
   pas touchées, et l'heure locale de chaque envoi est stockée proprement.
   Coût : une table et une migration de plus.
2. **Un type « programmé » dans la table des alertes.** La liste, la limite et
   le désabonnement seraient partagés, mais la moitié des colonnes resterait
   vide pour chaque type. Surtout, une alerte se déclenche une fois alors
   qu'un envoi revient sans fin : mélanger les deux logiques risque de casser
   les alertes.
3. **APScheduler** (déjà listé dans `requirements.txt`, mais importé nulle
   part). Il gère les fuseaux et les répétitions, mais il faut recréer toutes
   les tâches depuis la base à chaque redémarrage. Le projet fait déjà son
   travail de fond avec de simples boucles `asyncio`, ce qui suffit ici.

Choix de l'utilisateur : l'approche 1. Conception validée le 2026-12-10, avec une limite de 3 envois par compte.

## Conception

### Données : table `price_schedule`

| Colonne | Type | Rôle |
|---|---|---|
| `id` | entier, clé primaire | |
| `user_id` | entier, clé étrangère vers `user`, indexé | propriétaire |
| `coin_id`, `coin_symbol`, `coin_name`, `coin_image` | texte | comme `price_alert` |
| `currency` | `"eur"` ou `"usd"` | |
| `frequency` | `"daily"` ou `"weekly"` | |
| `weekday` | entier 0 à 6 (lundi = 0), nul si quotidien | jour d'un envoi hebdomadaire |
| `hour`, `minute` | entiers 0–23 et 0–59 | heure locale de l'envoi |
| `timezone` | texte, 64 caractères max | nom IANA, par exemple `Europe/Paris` |
| `is_active` | booléen, indexé | |
| `next_send_at` | date et heure UTC, indexé | prochain envoi dû |
| `last_sent_at` | date et heure UTC, nul possible | dernier envoi réussi |
| `last_sent_price` | `Numeric(30, 12)`, nul possible | prix du dernier envoi |
| `created_at` | date et heure UTC | |

`next_send_at` est la seule chose que la boucle lit pour savoir quoi envoyer.
Il est calculé à partir de l'heure locale et du fuseau, jamais stocké comme
une heure UTC fixe : c'est ce qui fait que 10h reste 10h après un changement
d'heure.

Migration Alembic `0006_price_schedules` (après `0005_merge_alerts_and_blog`),
écrite comme `0003_price_alerts` : elle ne crée la table que si la base existe
déjà et ne l'a pas.

### Calcul du prochain envoi

Une fonction pure, `next_occurrence(after, hour, minute, weekday, tz)`, rend le
premier instant UTC strictement après `after` qui tombe à `hour:minute` dans le
fuseau `tz`, le bon jour de la semaine pour un envoi hebdomadaire.

- Le calcul se fait sur les dates locales, puis l'heure locale est convertie
  en UTC.
- Heure inexistante (passage à l'heure d'été, par exemple 2h30 à Paris le
  dernier dimanche de mars) : on accepte ce que donne `zoneinfo` avec
  `fold=0`, soit un envoi à 3h30 locales ce jour-là.
- Heure ambiguë (passage à l'heure d'hiver) : la première des deux.

Elle est appelée à la création, à la réactivation et après chaque envoi.

### Boucle d'envoi

`price_schedule_loop`, lancée au démarrage comme `price_alert_loop`, toutes les
`PRICE_SCHEDULE_INTERVAL` secondes (60 par défaut, 0 pour désactiver), et
seulement si le SMTP est configuré.

À chaque passage :

1. Lire les envois dus : actifs, `next_send_at` passé, propriétaire actif avec
   une adresse confirmée. S'il n'y en a aucun, s'arrêter là, sans appel à
   CoinGecko.
2. **Retard trop grand** : un envoi dû depuis plus d'une heure (serveur arrêté,
   par exemple) ne part pas. Son `next_send_at` passe à la prochaine
   occurrence, sans e-mail. La fenêtre d'une heure est une constante du code.
3. Récupérer les prix de tous les envois restants en un seul appel
   (`MarketService.get_live_prices`, sans cache). Si CoinGecko ne répond pas,
   ne rien changer : le passage suivant réessaie, tant que l'envoi reste dans
   la fenêtre d'une heure.
4. Regrouper **par utilisateur** les envois dus au même passage : une personne
   qui a programmé BTC et ETH à 10h reçoit un seul e-mail avec les deux cours,
   dans l'ordre de création des envois. Les devises peuvent différer d'une
   ligne à l'autre.
5. Pour chaque utilisateur : **réserver** ses envois avant d'envoyer, en
   avançant `next_send_at` à la prochaine occurrence après l'instant présent.
   La mise à jour est conditionnelle (`WHERE id = … AND is_active AND
   next_send_at <= <maintenant>`) : une fois réservé, l'envoi n'est plus dû,
   donc un second passage ne peut pas le reprendre. On évite volontairement une
   égalité sur la date, fragile avec SQLite (dates sans fuseau) dans les tests.
   Seuls les envois effectivement réservés partent. Puis envoyer l'e-mail, et
   enregistrer `last_sent_at` et `last_sent_price`.
6. Si l'e-mail échoue : remettre l'ancien `next_send_at` des envois réservés.
   Le passage suivant réessaie, dans la limite de la fenêtre d'une heure.
7. Une crypto sans prix dans la réponse (retirée de CoinGecko, par exemple) :
   elle est sortie de l'e-mail et son `next_send_at` avance quand même, avec
   un avertissement dans les logs. Si l'e-mail d'un utilisateur ne contient
   plus aucune crypto, il ne part pas.

### API

Préfixe `/price-schedules`, même structure que `/alerts` (contrôleur, service,
dépôt SQL, schémas Pydantic).

| Route | Rôle |
|---|---|
| `GET /price-schedules` | liste et état : envois, adresse, adresse confirmée, service disponible, limite |
| `POST /price-schedules` | créer un envoi |
| `PATCH /price-schedules/{id}` | pause ou réactivation (`is_active`) |
| `DELETE /price-schedules/{id}` | supprimer |
| `POST /price-schedules/unsubscribe` | public : met en pause tous les envois du titulaire du lien |

Corps de création :
`{coin_id, currency, frequency, weekday, hour, minute, timezone}`. Le front
découpe la valeur du champ d'heure (« 10:00 ») en `hour` et `minute`.

Le service est « disponible » quand le SMTP est configuré et que
`PRICE_SCHEDULE_INTERVAL` est supérieur à 0, sur le modèle de
`alerts_available`.

Règles de création :

- Adresse confirmée et service disponible, sinon les mêmes refus que les
  alertes (403 et 503).
- **3 envois au plus par compte**, en pause compris. Cette limite est propre aux envois : celle des alertes de prix (20) ne change pas.
- `timezone` doit être un nom connu de `zoneinfo.available_timezones()`, sinon
  422.
- `weekday` obligatoire pour un envoi hebdomadaire, interdit pour un envoi
  quotidien.
- La crypto doit exister chez CoinGecko au moment de la création (comme
  `_current_coin` pour les alertes), ce qui donne aussi son symbole, son nom et
  son image.
- Un envoi identique (même crypto, devise, fréquence, jour, heure et minute)
  est refusé (409). Le contrôle se fait dans le service : une contrainte
  d'unicité laisserait passer les doublons quotidiens, car `weekday` y est nul.

La réponse d'un envoi donne aussi `next_send_at`, `last_sent_at` et
`last_sent_price`.

Réactivation : mêmes refus que la création (adresse, service), et
`next_send_at` recalculé à partir de l'instant présent. Une pause ne touche pas
à `next_send_at` : la boucle ignore les envois en pause.

### E-mail

Ajouté dans `app/services/email/messages.py`, avec la mise en page et le format
de prix existants.

Pour un seul envoi :

- **Objet :** `BTC : 85 432,10 €`
- **Corps :** « Bitcoin (BTC) vaut **85 432,10 €**. »
- **Pied :** la mention CoinGecko des alertes (« Prix fourni par CoinGecko, à
  titre d'information : ceci n'est pas un conseil en investissement. »), puis
  « Tu reçois cet e-mail car tu as programmé cet envoi sur Crypto-Explorer. »,
  un lien « Gérer mes envois » vers `/alertes` et un lien « Arrêter tous mes
  envois ».

Pour plusieurs envois du même utilisateur à la même minute :

- **Objet :** `BTC, ETH : tes cours` (symboles dans l'ordre de création des envois)
- **Corps :** une ligne par crypto, sur le même modèle.

Les deux versions ont un texte brut et un en-tête `List-Unsubscribe`, comme
l'e-mail d'alerte. Noms et symboles sont échappés.

### Désabonnement

- Nouveau but de jeton `PURPOSE_STOP_SCHEDULES = "stop-price-schedules"`,
  valable un an comme celui des alertes.
- Le lien mène à une nouvelle page publique, `/desabonnement/envois`, construite
  avec `EmailLinkAction` comme `/desabonnement`. Elle met en pause tous les
  envois programmés du compte, sans toucher aux alertes.
- Le lien des alertes reste tel quel et ne touche pas aux envois.
- Le commentaire de `PriceAlertService.unsubscribe` (« alerts are the only
  emails sent ») n'est plus vrai : à corriger.

### Page `/alertes`

Une deuxième section sous les alertes, avec la même disposition : le formulaire
à gauche, la liste à droite. L'avis « Confirme ton adresse e-mail » reste
affiché une seule fois, en haut de la page.

```
┌ Nouvel envoi programmé ─────┐  ┌ Mes envois programmés ──────────── 2 / 3 ┐
│ [Rechercher une crypto   ]  │  │ (₿) Bitcoin BTC                          │
│ [ EUR | USD ]               │  │     Chaque jour à 10:00 · en euros       │
│ [ Chaque jour | Chaque sem.]│  │     Prochain envoi : ven. 11 déc., 10:00 │
│ [Lundi ▾]  (si chaque sem.) │  │     Europe/Paris   [Mettre en pause][Suppr.]│
│ Heure [10:00]               │  │ (Ξ) Ethereum ETH                         │
│ Heure de Europe/Paris       │  │     Chaque lundi à 08:30 · en dollars    │
│ [ Programmer l'envoi ]      │  │     En pause        [Réactiver][Suppr.]  │
└─────────────────────────────┘  └──────────────────────────────────────────┘
```

- La recherche de crypto réutilise `CoinSearchField` et `useCoinSearch`, comme
  `AlertForm`.
- L'heure est un champ `type="time"`, 10:00 par défaut. Le jour d'un envoi
  hebdomadaire est lundi par défaut.
- Le titre de la page (métadonnées) devient « Alertes et envois programmés ».
- Le fuseau vient du navigateur
  (`Intl.DateTimeFormat().resolvedOptions().timeZone`), est envoyé avec l'envoi
  et affiché sous le champ de l'heure et dans la liste.
- Les dates de la liste (prochain envoi) sont affichées dans le fuseau de
  l'envoi.
- Code dans `frontend/app/components/PriceSchedules/` et
  `frontend/app/lib/api/priceSchedules.ts`, sur le modèle des alertes.

### Plus tard : le téléphone

Ce qui est envoyé, et quand, est dans `price_schedule`. Le moyen d'envoi passe
par `AbstractEmailSender`. Le jour venu, on ajoutera un autre moyen d'envoi et
un choix sur chaque envoi, sans changer le calcul des heures ni la boucle.

### Documentation

Le README gagne une section « Envois programmés » sous « Alertes de prix », et
la variable `PRICE_SCHEDULE_INTERVAL` dans le tableau des variables.

### Tests

- **Backend, unitaires :**
  - `next_occurrence` : quotidien, hebdomadaire, même jour avant et après
    l'heure, passage à l'heure d'été et d'hiver à Paris et à New York, heure
    inexistante.
  - Le service : création (limite, doublon, fuseau invalide, `weekday`
    incohérent, adresse non confirmée), pause et réactivation (nouveau
    `next_send_at`), désabonnement.
  - La boucle : envoi groupé par utilisateur, aucun appel CoinGecko sans envoi
    dû, retard de plus d'une heure, CoinGecko indisponible, échec SMTP suivi
    d'une nouvelle tentative, crypto sans prix.
  - L'e-mail : un et plusieurs cours, échappement, liens.
- **Backend, intégration :** les routes, comme `test_alerts_routes.py`.
- **Frontend :** les fonctions d'aide (descriptions « Chaque lundi à 08:30 »,
  validation) et le panneau, comme `AlertsPanel.test.tsx`.

## Laissé au développeur

- Les noms exacts des fichiers, classes et fonctions, en suivant ceux des
  alertes.
- Le libellé exact des messages d'erreur, en français, sur le ton du site.
- Le découpage du composant de la page (section partagée ou deux panneaux).
