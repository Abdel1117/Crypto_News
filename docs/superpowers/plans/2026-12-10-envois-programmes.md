# Envois programmés — plan de développement

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** un utilisateur programme l'envoi du cours d'une crypto par e-mail, chaque jour ou chaque semaine, à une heure de son fuseau horaire.

**Architecture:** une table `price_schedule` à part, avec son dépôt SQL, son service et sa boucle de fond (toutes les 60 s), sur le modèle des alertes de prix. L'heure locale et le fuseau sont stockés ; une fonction pure calcule le prochain envoi en UTC (`next_send_at`), seule colonne que la boucle lit. Le front ajoute une section à `/alertes` et une page de désabonnement.

**Tech Stack:** FastAPI, SQLModel, Alembic, `zoneinfo` + `tzdata`, pytest (SQLite en mémoire) ; Next.js 16, React 19, Vitest + Testing Library.

**Spec:** `docs/superpowers/specs/2026-12-10-envois-programmes-design.md`

## Global Constraints

- Branche `feat/scheduled-price-emails`. **Ne pas committer** : l'utilisateur committe lui-même. Chaque tâche se termine changements non commités, tests verts.
- 3 envois au plus par compte, en pause compris (`MAX_SCHEDULES_PER_USER = 3`). La limite des alertes (20) ne change pas.
- Un envoi en retard de plus d'une heure ne part pas (`LATE_LIMIT = timedelta(hours=1)`, constante du code).
- `PRICE_SCHEDULE_INTERVAL` : 60 s par défaut, 0 désactive la boucle.
- But du jeton de désabonnement : `"stop-price-schedules"`, valable 365 jours. Page : `/desabonnement/envois`.
- Préfixe de l'API : `/price-schedules`.
- `tzdata` dans `backend/requirements.txt` (l'image `python:3.11-alpine` n'a pas de base de fuseaux).
- Textes visibles en français, sur le ton du site (tutoiement). Code, noms et commentaires en anglais, comme le reste du projet.
- Les alertes de prix ne changent pas de comportement : `tests/unit/test_price_alert_service.py` et `tests/integration/test_alerts_routes.py` restent verts.
- Couverture du nouveau code ≥ 80 % (quality gate SonarCloud).
- Commandes : backend depuis `backend/` avec `python -m pytest …` ; frontend depuis `frontend/` avec `npx vitest run …`.

## Review Focus

1. **Fuseau du navigateur rare** (`UTC`, ancien alias comme `Asia/Calcutta`) : accepté s'il est connu de `zoneinfo`, sinon refus clair « Fuseau horaire inconnu. ». Test : tâche 3.
2. **Champ d'heure en texte libre** (navigateur sans `type="time"`, saisie « 10h ») : refus « Choisis une heure. », pas d'envoi à minuit. Test : tâche 7 (`parseTime`).
3. **Deux passages de la boucle dans la même minute** (redémarrage) : un seul e-mail. Test : tâche 5.
4. **Crypto à très petit prix** (0,00001234 €) : toutes les décimales dans l'e-mail. Test : tâche 4.
5. **Compte désactivé ou adresse non confirmée** avec des envois actifs : rien ne part. Test : tâche 5.

---

### Task 1: Calcul du prochain envoi et base des fuseaux

**Files:**
- Create: `backend/app/services/price_schedules/__init__.py` (vide)
- Create: `backend/app/services/price_schedules/schedule_time.py`
- Modify: `backend/requirements.txt` (ajouter `tzdata`)
- Test: `backend/tests/unit/test_schedule_time.py`

**Interfaces:**
- Produces: `next_occurrence(after: datetime, hour: int, minute: int, weekday: int | None, tz: str) -> datetime` (UTC, strictement après `after`) ; `is_valid_timezone(name: str) -> bool`.

- [ ] **Step 1: Écrire les tests**

Tous en UTC aware ; `P = "Europe/Paris"`, `NY = "America/New_York"`. Valeurs vérifiées avec `zoneinfo` :

```python
def utc(*a): return datetime(*a, tzinfo=timezone.utc)

@pytest.mark.parametrize("after,hour,minute,weekday,tz,expected", [
    (utc(2026,12,10,8,0),  10,0,None,P,  utc(2026,12,10,9,0)),   # same day, winter
    (utc(2026,12,10,9,0),  10,0,None,P,  utc(2026,12,11,9,0)),   # strictly after
    (utc(2026,7,10,7,0),   10,0,None,P,  utc(2026,7,10,8,0)),    # summer
    (utc(2026,3,28,9,30),  10,0,None,P,  utc(2026,3,29,8,0)),    # across spring change
    (utc(2026,10,24,8,30), 10,0,None,P,  utc(2026,10,25,9,0)),   # across autumn change
    (utc(2026,12,10,12,0), 8,30,0,P,     utc(2026,12,14,7,30)),  # Thursday -> Monday
    (utc(2026,12,14,8,0),  8,30,0,P,     utc(2026,12,21,7,30)),  # Monday, hour passed
    (utc(2026,12,10,12,0), 10,0,None,NY, utc(2026,12,10,15,0)),
    (utc(2026,3,7,16,0),   10,0,None,NY, utc(2026,3,8,14,0)),    # US change, 8 March
    (utc(2026,3,29,0,0),   2,30,None,P,  utc(2026,3,29,1,30)),   # 02:30 doesn't exist: 03:30 local
    (utc(2026,3,29,1,30),  2,30,None,P,  utc(2026,3,30,0,30)),   # ...and not twice
    (utc(2026,10,25,0,0),  2,30,None,P,  utc(2026,10,25,0,30)),  # ambiguous: the first one
    (utc(2026,10,25,0,30), 2,30,None,P,  utc(2026,10,26,1,30)),  # ...only once
])
def test_next_occurrence(...): assert next_occurrence(after, hour, minute, weekday, tz) == expected
```

Plus : le résultat a `tzinfo == timezone.utc` ; `is_valid_timezone` vrai pour `"Europe/Paris"`, `"UTC"`, `"Asia/Calcutta"`, faux pour `""`, `"Mars/Olympus"`, `"../etc/passwd"` ; `"tzdata"` figure parmi les lignes de `requirements.txt` (lu depuis `Path(__file__).parents[2] / "requirements.txt"`), avec en commentaire du test la raison (image Alpine).

- [ ] **Step 2: Lancer, vérifier l'échec**

Run: `python -m pytest tests/unit/test_schedule_time.py -v` — Expected: FAIL (`ModuleNotFoundError`).

- [ ] **Step 3: Implémenter**

`next_occurrence` : convertir `after` dans le fuseau, puis pour chaque jour local de 0 à 7 jours plus tard (en sautant les jours dont `weekday()` ne correspond pas quand `weekday` n'est pas nul), construire `datetime.combine(jour, time(hour, minute), tzinfo=zone)` (fold=0), le convertir en UTC, et rendre le premier strictement après `after`. `is_valid_timezone` : appartenance à `zoneinfo.available_timezones()`, mise en cache (`functools.cache`). Ajouter `tzdata` à `requirements.txt`.

- [ ] **Step 4: Lancer, vérifier le succès**

Run: `python -m pytest tests/unit/test_schedule_time.py -v` — Expected: PASS.

- [ ] **Step 5: Vérifier l'image de production**

Run: `docker build -t crypto-back-tz backend && docker run --rm crypto-back-tz python -c "from zoneinfo import ZoneInfo; print(ZoneInfo('Europe/Paris'))"` (depuis la racine) — Expected: `Europe/Paris`. Si Docker n'est pas lancé, le signaler au lieu de sauter l'étape en silence.

---

### Task 2: Table, migration et dépôt SQL

**Files:**
- Create: `backend/app/models/price_schedule.py`
- Create: `backend/alembic/versions/0006_price_schedules.py`
- Modify: `backend/alembic/env.py` (importer le modèle, comme `app.models.price_alert`)
- Create: `backend/app/repositories/price_schedules/__init__.py` (vide), `backend/app/repositories/price_schedules/price_schedule_sql_repo.py`
- Test: `backend/tests/unit/test_price_schedule_repo.py`

**Interfaces:**
- Produces: modèle `PriceSchedule` (table `price_schedule`, colonnes exactement celles du tableau de la spec ; `last_sent_price` utilise `PRICE` importé de `app.models.price_alert` ; `weekday` nullable ; index sur `user_id`, `is_active`, `next_send_at`).
- Produces: `SQLPriceScheduleRepository(session)` :
  - `list_for_user(user_id) -> list[PriceSchedule]` (récents d'abord, comme les alertes)
  - `count_for_user(user_id) -> int`
  - `get_for_user(schedule_id, user_id) -> PriceSchedule | None`
  - `find_same(user_id, coin_id, currency, frequency, weekday, hour, minute) -> PriceSchedule | None` (`weekday` nul comparé avec `IS NULL`)
  - `add(schedule)`, `delete(schedule)`, `commit()`, `rollback()`
  - `list_due(now: datetime) -> list[tuple[PriceSchedule, str]]` : actifs, `next_send_at <= now`, propriétaire actif et confirmé ; triés par `user_id` puis `id` ; le `str` est l'e-mail
  - `claim(schedule_id, now, next_send_at) -> bool` : `UPDATE … SET next_send_at=:next WHERE id=:id AND is_active AND next_send_at <= :now`, commit, `rowcount == 1`
  - `release(schedule_id, previous: datetime) -> None` : remet `next_send_at`, commit
  - `mark_sent(schedule_id, at: datetime, price: Decimal) -> None` : `last_sent_at`, `last_sent_price`, commit
  - `deactivate_all(user_id) -> int` : comme les alertes

- [ ] **Step 1: Écrire les tests** (mêmes fixtures SQLite que `test_price_alert_service.py` : `engine`, `session`, `make_user`)

  - `test_list_due_returns_due_schedules_with_the_email` : un envoi dû est rendu avec `"user@example.com"`.
  - `test_list_due_skips_future_paused_unverified_and_inactive_owners` : 4 envois (futur, en pause, propriétaire non confirmé, propriétaire désactivé) → `[]`.
  - `test_list_due_orders_by_user_then_creation`.
  - `test_claim_moves_next_send_at_once` : premier `claim` → `True` et nouvelle valeur en base ; second avec le même `now` → `False`.
  - `test_claim_refuses_a_paused_schedule`.
  - `test_release_restores_the_previous_time` ; `test_mark_sent_records_time_and_price`.
  - `test_find_same_matches_daily_with_null_weekday` et ne trouve rien pour une autre minute.
  - `test_deactivate_all_only_touches_that_user`.

- [ ] **Step 2: Lancer, vérifier l'échec** — Run: `python -m pytest tests/unit/test_price_schedule_repo.py -v` — Expected: FAIL (import).

- [ ] **Step 3: Implémenter le modèle, le dépôt et la migration**

Migration `revision = "0006_price_schedules"`, `down_revision = "0005_merge_alerts_and_blog"`, sur le modèle de `0003_price_alerts.py` : si la table `user` n'existe pas, ne rien faire ; sinon créer `price_schedule` et ses trois index si elle manque. `downgrade` supprime index et table s'ils existent.

- [ ] **Step 4: Lancer, vérifier le succès** — Run: `python -m pytest tests/unit/test_price_schedule_repo.py -v` — Expected: PASS.

- [ ] **Step 5: Vérifier la migration sur Postgres**

Run (racine) : `docker compose -f docker-compose-dev.yml up -d db backend`, puis `docker compose -f docker-compose-dev.yml exec db sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "\d price_schedule"'`. Expected : la table et ses colonnes ; `docker compose … logs backend` sans erreur Alembic. Si Docker n'est pas lancé, le signaler.

---

### Task 3: Gestion des envois (schémas, jeton, service)

**Files:**
- Create: `backend/app/schemas/price_schedules.py`
- Modify: `backend/app/auth/email_tokens.py` (nouveau but, docstring : « confirm an address, turn alerts or scheduled emails off »)
- Create: `backend/app/services/coin_lookup.py` ; Modify: `backend/app/services/alerts/price_alert_service.py` (utilise `current_coin`, corrige la docstring de `unsubscribe` qui dit « alerts are the only emails sent »)
- Create: `backend/app/services/price_schedules/price_schedule_service.py`
- Create: `backend/tests/unit/schedule_helpers.py` (fixtures partagées avec la tâche 5)
- Test: `backend/tests/unit/test_price_schedule_service.py`, `backend/tests/unit/test_email_tokens.py` (ajouter le nouveau but aux paramétrages)

**Interfaces:**
- Consumes: tâches 1 et 2.
- Produces (schémas) : `ScheduleFrequency = Literal["daily", "weekly"]` ; `ScheduleCreate(coin_id: str [COIN_ID_PATTERN], currency: PortfolioCurrency, frequency, weekday: int | None [0..6] = None, hour: int [0..23], minute: int [0..59], timezone: str [1..64])` avec un `model_validator` ; `ScheduleUpdate(is_active: bool)` ; `ScheduleOut(id, coin_id, symbol, name, image, currency, frequency, weekday, hour, minute, timezone, is_active, created_at, next_send_at, last_sent_at: datetime | None, last_sent_price: float | None)` ; `SchedulesOverview(items, email, email_verified, schedules_available: bool, max_schedules: int)`. `EmailTokenIn` et `UnsubscribeOut` sont réutilisés depuis `app.schemas.alerts`.
- Produces : `PURPOSE_STOP_SCHEDULES = "stop-price-schedules"` (365 jours).
- Produces : `async def current_coin(market: MarketService, currency: str, coin_id: str) -> dict` : le corps actuel de `PriceAlertService._current_coin`, déplacé tel quel (mêmes 503/404/503 et mêmes messages).
- Produces : `MAX_SCHEDULES_PER_USER = 3` ; `PriceScheduleService(repo, market, sender: AbstractEmailSender | None, now: Callable[[], datetime] = utcnow)` avec `overview(user) -> SchedulesOverview`, `create(user, data) -> ScheduleOut`, `set_active(user, schedule_id, active) -> ScheduleOut`, `delete(user, schedule_id) -> None`, `unsubscribe(token) -> int`. Les dates rendues passent par `as_utc`.

Messages d'erreur :

| Cas | Code | Message |
|---|---|---|
| pas d'envoi d'e-mails | 503 | « Les envois programmés ne sont pas disponibles pour le moment. » |
| adresse non confirmée | 403 | « Confirme ton adresse e-mail pour programmer un envoi. » |
| limite | 409 | « Limite de 3 envois programmés atteinte. Supprimes-en un pour en créer un nouveau. » |
| doublon | 409 | « Tu as déjà programmé cet envoi. » |
| introuvable | 404 | « Envoi introuvable. » |
| lien | 400 | « Lien invalide ou expiré. » |
| fuseau (422) | — | « Fuseau horaire inconnu. » |
| hebdo sans jour (422) | — | « Choisis le jour de l'envoi. » |
| quotidien avec jour (422) | — | « Un envoi quotidien n'a pas de jour. » |

- [ ] **Step 1: Écrire les tests**

`schedule_helpers.py` : fixtures `engine`, `session`, `make_user`, `user`, `sender` (`FakeSender`), `market` (`FakeMarket`), une horloge réglable `Clock` (`clock.now = utc(2026,12,10,8,0)` ; appelable), `service` (avec `now=clock`), `request(**overrides) -> ScheduleCreate` (défaut : bitcoin, eur, daily, 10:00, Europe/Paris), `stored_schedule(session, user, **overrides)`. Le module de test importe les fixtures par leur nom (`from tests.unit.schedule_helpers import engine, session, user, …  # noqa: F401`) : pytest trouve les fixtures présentes dans le module.

`test_price_schedule_service.py` :
- `TestSchema` : `ScheduleCreate` refuse (ValidationError) hebdo sans `weekday`, quotidien avec `weekday`, `hour=24`, `minute=60`, `timezone="Mars/Olympus"` ; accepte `timezone="UTC"` et `"Asia/Calcutta"`.
- `TestCreate` : stocke symbole, nom, image venant du marché et `next_send_at == utc(2026,12,10,9,0)` ; 4ᵉ envoi → 409 limite, envois en pause compris ; même règle quotidienne → 409 doublon ; même crypto à 11:00 → accepté ; non confirmé → 403 ; `sender=None` → 503 ; crypto inconnue → 404 ; CoinGecko en panne → 503.
- `TestManage` : pause → `is_active False`, `next_send_at` inchangé ; réactivation après `clock.now = utc(2026,12,12,12,0)` → `next_send_at == utc(2026,12,13,9,0)` ; réactivation non confirmée → 403 ; envoi d'un autre utilisateur → 404 (pause et suppression) ; suppression → `count_for_user == 0`.
- `TestOverview` : `max_schedules == 3`, `schedules_available` faux sans `sender`.
- `TestUnsubscribe` : met en pause tous les envois du titulaire et pas ceux d'un autre ; une alerte du même compte reste active ; jeton `PURPOSE_STOP_ALERTS` → 400 ; jeton bidon → 400.

- [ ] **Step 2: Lancer, vérifier l'échec** — Run: `python -m pytest tests/unit/test_price_schedule_service.py tests/unit/test_email_tokens.py -v` — Expected: FAIL (import).

- [ ] **Step 3: Implémenter** schémas, jeton, `current_coin` (et son usage dans le service des alertes), `PriceScheduleService` (gestion seulement : `send_due` vient à la tâche 5).

- [ ] **Step 4: Lancer, vérifier le succès** — Run: `python -m pytest tests/unit/test_price_schedule_service.py tests/unit/test_email_tokens.py tests/unit/test_price_alert_service.py -v` — Expected: PASS (alertes comprises).

---

### Task 4: L'e-mail du cours

**Files:**
- Modify: `backend/app/services/email/messages.py`
- Test: `backend/tests/unit/test_email_messages.py`

**Interfaces:**
- Produces : `class PriceLine(NamedTuple): symbol: str; name: str; price: Decimal; currency: str` ; `price_schedule_email(to: str, user_id: int, lines: list[PriceLine]) -> EmailMessage`.
- Extraire la phrase CoinGecko dans une constante `MARKET_NOTICE`, utilisée aussi par `price_alert_email` (texte inchangé).

Texte fixé par la spec :
- Objet, une ligne : `f"{symbol}{NBSP}: {format_price(price, currency)}"` ; plusieurs : `f"{', '.join(symbols)}{NBSP}: tes cours"`, dans l'ordre de `lines`. Le titre `<h2>` reprend l'objet.
- Une ligne de corps par crypto : « {name} ({symbol}) vaut **{prix}**. »
- Pied : `MARKET_NOTICE`, puis « Tu reçois cet e-mail car tu as programmé cet envoi sur Crypto-Explorer. », lien « Gérer mes envois » (`/alertes`), lien « Arrêter tous mes envois » (`/desabonnement/envois?token=…`, but `PURPOSE_STOP_SCHEDULES`).
- Texte brut équivalent ; en-tête `List-Unsubscribe: <lien d'arrêt>`.

- [ ] **Step 1: Écrire les tests** (classe `TestPriceScheduleEmail`, fixture `public_url` existante)

  - une ligne : `subject == f"BTC{NBSP}: 85{NBSP}432,10{NBSP}€"` ; `"Bitcoin (BTC) vaut"` dans le HTML et le texte.
  - deux lignes (BTC en eur, ETH en usd) : `subject == f"BTC, ETH{NBSP}: tes cours"` ; les deux prix, chacun dans sa devise.
  - petit prix `Decimal("0.00001234")` → `f"0,00001234{NBSP}€"` dans le corps.
  - nom `"<script>x</script>"` échappé dans le HTML ; symbole avec `"\n"` → objet sur une ligne.
  - jeton du lien `/desabonnement/envois` (avec `token_after`) : `read_email_token(t, PURPOSE_STOP_SCHEDULES) == 7` et `read_email_token(t, PURPOSE_STOP_ALERTS) is None`.
  - `headers["List-Unsubscribe"] == f"<{lien}>"` ; `"https://site.test/alertes"` dans le HTML et le texte.

- [ ] **Step 2: Lancer, vérifier l'échec** — Run: `python -m pytest tests/unit/test_email_messages.py -v` — Expected: FAIL (import).
- [ ] **Step 3: Implémenter** `PriceLine`, `MARKET_NOTICE`, `price_schedule_email`.
- [ ] **Step 4: Lancer, vérifier le succès** — même commande, Expected: PASS (tests de l'e-mail d'alerte compris).

---

### Task 5: Les envois dus, la boucle et le démarrage

**Files:**
- Modify: `backend/app/services/price_schedules/price_schedule_service.py` (`send_due`, `price_schedule_loop`)
- Modify: `backend/app/core/config.py` (`PRICE_SCHEDULE_INTERVAL: int = 60`, commentaire : « How often (seconds) scheduled price emails are looked for; 0 turns them off. CoinGecko is called only when one is due. »)
- Modify: `backend/app/main.py`
- Test: `backend/tests/unit/test_price_schedule_service.py`, `backend/tests/unit/test_app_startup.py`

**Interfaces:**
- Consumes : `list_due`, `claim`, `release`, `mark_sent` (tâche 2), `next_occurrence` (tâche 1), `price_schedule_email`, `PriceLine` (tâche 4).
- Produces : `LATE_LIMIT = timedelta(hours=1)` ; `PriceScheduleService.send_due() -> int` (nombre d'e-mails envoyés) ; `price_schedule_loop(session_factory, market_factory, sender_factory, interval_seconds: int) -> None`, même forme que `price_alert_loop`.

`send_due`, dans l'ordre (spec, « Boucle d'envoi ») :
1. Sans `sender` → 0. `now = self.now()` ; `due = await repo.list_due(now)` ; vide → 0, sans appel CoinGecko.
2. Envois en retard (`now - as_utc(next_send_at) > LATE_LIMIT`) : `claim` vers `next_occurrence(now, …)`, sans e-mail. S'il ne reste rien → 0, sans appel CoinGecko.
3. Un seul `market.get_live_prices` pour les envois restants ; `httpx.HTTPError` → avertissement, 0, rien de modifié.
4. Par utilisateur (ordre de `list_due`) : noter l'ancien `next_send_at` de chaque envoi, `claim` vers `next_occurrence(now, …)`, garder les réservés. Ceux sans prix (> 0) restent avancés, avec un avertissement. Aucune ligne → pas d'e-mail. Sinon, envoyer ; en cas d'exception : `logger.exception`, `release` des envois de l'e-mail ; en cas de succès : `mark_sent(id, now, prix)` pour chacun.

Démarrage (`main.py`) : comme la boucle des alertes, `price_schedule_loop(async_session, lambda: MarketService(CoinGeckoClient()), build_email_sender, settings.PRICE_SCHEDULE_INTERVAL)` si l'intervalle est > 0 et `EMAIL_ENABLED`. Sans SMTP, **un seul** avertissement pour les deux boucles : « Price alerts and scheduled emails are off: SMTP_HOST and SMTP_USER are not set ».

- [ ] **Step 1: Écrire les tests**

`TestSendDue` (horloge de `schedule_helpers` ; envoi quotidien à 10:00 Paris stocké avec `next_send_at = utc(2026,12,10,9,0)`, `coin_symbol="BTC"` ; `market` donne 60000 € pour bitcoin) :
- rien de dû → 0 et `market.live_calls == 0`.
- `clock.now = utc(2026,12,10,9,0,30)` → 1 e-mail, objet `f"BTC{NBSP}: 60{NBSP}000,00{NBSP}€"`, `next_send_at == utc(2026,12,11,9,0)`, `last_sent_at == clock.now`, `last_sent_price == 60000`.
- second appel avec la même horloge → aucun nouvel e-mail.
- deux envois du même utilisateur → un e-mail avec les deux ; deux utilisateurs → deux e-mails.
- pas encore dû (`next_send_at` futur) → rien.
- retard : `clock.now = utc(2026,12,10,10,0,1)` → aucun e-mail, `live_calls == 0`, `next_send_at == utc(2026,12,11,9,0)` ; exactement une heure (`utc(2026,12,10,10,0)`) → envoyé.
- CoinGecko en panne → 0, `next_send_at` inchangé ; marché réparé, nouvel appel → envoyé.
- SMTP en panne (`sender.fail_all`) → `next_send_at` remis, `last_sent_at` nul ; SMTP réparé → envoyé.
- une crypto sans prix sur deux → e-mail avec l'autre seule, les deux avancées ; aucune avec prix → pas d'e-mail, avancées.
- en pause, propriétaire non confirmé, propriétaire désactivé → rien.
- `sender=None` → 0.

`TestScheduleLoop` (copie de `TestLoop` des alertes, avec `asyncio.sleep` patché dans le module du service) : attend 60 s après un passage ; survit à un passage en échec.

`test_app_startup.py` : la fixture `started` remplace aussi `main.price_schedule_loop` ; `configure` règle aussi `PRICE_SCHEDULE_INTERVAL` (60 par défaut). Tests : avec SMTP, deux tâches et la boucle des envois reçoit 60 ; `PRICE_SCHEDULE_INTERVAL=0` → seule la boucle des alertes ; sans SMTP → aucune tâche, un seul avertissement. Adapter les tests existants qui comptent une seule tâche.

- [ ] **Step 2: Lancer, vérifier l'échec** — Run: `python -m pytest tests/unit/test_price_schedule_service.py tests/unit/test_app_startup.py -v` — Expected: FAIL.
- [ ] **Step 3: Implémenter** `send_due`, la boucle, le réglage et le démarrage.
- [ ] **Step 4: Lancer toute la suite backend** — Run: `python -m pytest -q` — Expected: PASS.

---

### Task 6: Les routes

**Files:**
- Create: `backend/app/controllers/price_schedules_controller.py`
- Modify: `backend/app/controllers/__init__.py`
- Test: `backend/tests/integration/test_price_schedules_routes.py`

**Interfaces:**
- Consumes : `PriceScheduleService` et les schémas (tâche 3).
- Produces : `router = APIRouter(prefix="/price-schedules", tags=["price-schedules"])` ; `get_schedule_service(session) -> PriceScheduleService`, avec `sender = build_email_sender() if settings.PRICE_SCHEDULE_INTERVAL > 0 else None`. Routes : `GET ""` → `SchedulesOverview` ; `POST ""` → `ScheduleOut`, 201 ; `POST "/unsubscribe"` (public, `EmailTokenIn` → `UnsubscribeOut`), déclarée avant `/{schedule_id}` ; `PATCH "/{schedule_id}"` (`ScheduleUpdate`) → `ScheduleOut` ; `DELETE "/{schedule_id}"` → 204.

- [ ] **Step 1: Écrire les tests** (sur le modèle de `test_alerts_routes.py`, service remplacé par un `AsyncMock`)
  - les quatre routes privées → 401 sans connexion ; un jeton `PURPOSE_STOP_SCHEDULES` n'est pas une connexion.
  - liste : 200, `max_schedules` rendu, `overview` appelé avec l'utilisateur.
  - création : 201, utilisateur passé au service ; 422 pour : hebdo sans jour, quotidien avec jour, `hour: 24`, `minute: -1`, `timezone: "Mars/Olympus"`, `currency: "gbp"`, `coin_id: "../x"`, `frequency: "monthly"`.
  - `PATCH /price-schedules/3` → `set_active(USER, 3, False)` ; `DELETE` → 204.
  - `POST /price-schedules/unsubscribe` sans connexion → 200, `{"deactivated": 2}`.
- [ ] **Step 2: Lancer, vérifier l'échec** — Run: `python -m pytest tests/integration/test_price_schedules_routes.py -v` — Expected: FAIL (404 ou import).
- [ ] **Step 3: Implémenter** le contrôleur et l'enregistrer dans `api_router`.
- [ ] **Step 4: Lancer toute la suite backend** — Run: `python -m pytest -q` — Expected: PASS.

---

### Task 7: Client API et fonctions d'aide du front

**Files:**
- Create: `frontend/app/lib/api/priceSchedules.ts`
- Create: `frontend/app/components/PriceSchedules/scheduleHelpers.ts`
- Test: `frontend/__tests__/components/PriceSchedules/scheduleHelpers.test.ts`

**Interfaces:**
- Produces (`priceSchedules.ts`, sur le modèle de `alerts.ts`) : types `ScheduleFrequency`, `PriceSchedule` (champs de `ScheduleOut`), `SchedulesOverview`, `NewSchedule` (`coin_id, currency, frequency, weekday: number | null, hour, minute, timezone`) ; `getSchedules(tools)`, `createSchedule(schedule, tools)`, `setScheduleActive(id, isActive, tools)`, `deleteSchedule(id, tools)`.
- Produces (`scheduleHelpers.ts`) :
  - `WEEKDAYS = ["lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi", "dimanche"]` (indice = `weekday` de l'API)
  - `describeSchedule(s: Pick<PriceSchedule, "frequency" | "weekday" | "hour" | "minute">): string`
  - `parseTime(value: string): { hour: number; minute: number } | null`
  - `browserTimeZone(): string` (`Intl.DateTimeFormat().resolvedOptions().timeZone`, `"UTC"` à défaut)
  - `formatInZone(iso: string, timeZone: string): string` (`toLocaleString("fr-FR", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone })`)
  - `currencyLabel(currency): string` → « en euros » / « en dollars »

- [ ] **Step 1: Écrire les tests**
  - `describeSchedule` : quotidien 10:00 → « Chaque jour à 10:00 » ; hebdo lundi 8:30 → « Chaque lundi à 08:30 » ; dimanche 0:05 → « Chaque dimanche à 00:05 ».
  - `parseTime` : `"10:00"` → `{hour: 10, minute: 0}` ; `"08:30"` → `{8, 30}` ; `""`, `"10h"`, `"25:00"`, `"10:60"` → `null`.
  - `formatInZone("2026-12-11T09:00:00Z", "Europe/Paris")` → `"ven. 11 déc., 10:00"` ; avec `"America/New_York"` → `"ven. 11 déc., 04:00"` (sortie vérifiée sous Node 22).
  - `browserTimeZone` rend `"UTC"` quand `resolvedOptions().timeZone` est vide (via `vi.spyOn`).
  - `currencyLabel("eur")` → « en euros ».
- [ ] **Step 2: Lancer, vérifier l'échec** — Run: `npx vitest run __tests__/components/PriceSchedules` — Expected: FAIL.
- [ ] **Step 3: Implémenter** les deux fichiers.
- [ ] **Step 4: Lancer, vérifier le succès** — même commande, Expected: PASS.

---

### Task 8: La section « Envois programmés » de la page `/alertes`

**Files:**
- Create: `frontend/app/components/Alerts/Choice.tsx` (le composant `Choice` sorti de `AlertForm.tsx`, exporté) ; Modify: `frontend/app/components/Alerts/AlertForm.tsx` (l'importe)
- Create: `frontend/app/components/PriceSchedules/useSchedules.ts`, `ScheduleForm.tsx`, `ScheduleList.tsx`, `SchedulesSection.tsx`
- Modify: `frontend/app/(app)/alertes/page.tsx` (rend `AlertsPanel` puis `SchedulesSection` ; titre « Alertes et envois programmés »)
- Modify: `frontend/app/components/AppShell/appNav.ts:74` (titre « Alertes et envois programmés »)
- Test: `frontend/__tests__/components/PriceSchedules/SchedulesSection.test.tsx`

**Interfaces:**
- Consumes : tâche 7 ; `CoinSearchField`, `useCoinSearch`, `CoinChoice` de `SimulationPro/ProTradeForm` ; `CoinAvatar` ; `OrderReason`.
- Produces : `useSchedules()` → `{ overview, loadError, reload, add, setActive, remove }` (comme `useAlerts`, sans la confirmation d'adresse ; recharge au retour sur l'onglet tant que l'adresse n'est pas confirmée) ; `SchedulesSection` (sans props).

Comportement (spec, « Page /alertes ») :
- Disposition des alertes : formulaire (360 px) à gauche, liste à droite, sous un titre de section « Envois programmés ».
- Formulaire « Nouvel envoi programmé » : recherche de crypto, devise (`Choice`, devise d'affichage par défaut), fréquence (`Choice` : « Chaque jour » / « Chaque semaine »), `<select>` du jour (lundi par défaut, visible seulement en hebdo), champ `type="time"` (« 10:00 » par défaut), sous lequel « Heure de {fuseau} ». Bouton « Programmer l'envoi » (« Programmation… » pendant l'envoi). Raisons de blocage : « Cherche et choisis une crypto. », « Choisis une heure. », message de limite de la tâche 3.
- `schedules_available` faux → « Les envois programmés ne sont pas disponibles pour le moment. » à la place du formulaire. Adresse non confirmée → « Confirme d'abord ton adresse e-mail pour programmer un envoi. » à la place du formulaire (le bouton de confirmation reste celui des alertes, en haut de page).
- Liste « Mes envois programmés » avec « n / max » ; vide : « Aucun envoi programmé. Par exemple : le cours du BTC chaque jour à 10:00. » Chaque ligne : avatar, nom et symbole, `describeSchedule` + « · » + `currencyLabel`, puis « Prochain envoi : {formatInZone(next_send_at, timezone)} » ou « En pause », puis le fuseau en petit. Boutons « Mettre en pause » / « Réactiver » (réactiver seulement si disponible et confirmé) et « Supprimer », avec des `aria-label` qui nomment l'envoi (« Supprimer l'envoi BTC chaque jour à 10:00 »).

- [ ] **Step 1: Écrire les tests** (sur le modèle de `AlertsPanel.test.tsx` : `stubApi` qui répond `GET …/price-schedules`, `makeProStore`, `searchSymbols`/`fetchMarketCoin` simulés ; `vi.spyOn(Intl.DateTimeFormat.prototype, "resolvedOptions")` renvoie `timeZone: "Europe/Paris"`)
  - affiche un envoi : « Chaque jour à 10:00 · en euros », « Prochain envoi : ven. 11 déc., 10:00 », « Europe/Paris ».
  - création quotidienne : corps du POST `{coin_id: "bitcoin", currency: "eur", frequency: "daily", weekday: null, hour: 10, minute: 0, timezone: "Europe/Paris"}` ; l'envoi rendu apparaît dans la liste.
  - « Chaque semaine » affiche le jour, et le POST contient `weekday: 0` ; choisir vendredi → `weekday: 4`.
  - heure vidée → bouton désactivé et « Choisis une heure. ».
  - limite atteinte (3 / 3) → bouton désactivé et message de limite.
  - adresse non confirmée → pas de formulaire, message ; service indisponible → message.
  - mettre en pause → `PATCH` avec `{is_active: false}` et « En pause » ; supprimer → `DELETE` et ligne retirée ; refus de l'API → message affiché au-dessus de la liste.
- [ ] **Step 2: Lancer, vérifier l'échec** — Run: `npx vitest run __tests__/components/PriceSchedules __tests__/components/Alerts` — Expected: FAIL (nouveaux tests seulement).
- [ ] **Step 3: Implémenter** `Choice`, les composants, le hook, la page et le titre.
- [ ] **Step 4: Lancer, vérifier le succès** — même commande, Expected: PASS (tests des alertes compris).
- [ ] **Step 5: Lint et types, comme la CI** — Run: `npm run lint` puis `npm run type-check` — Expected: aucune erreur.

---

### Task 9: Page de désabonnement et README

**Files:**
- Create: `frontend/app/(public)/desabonnement/envois/page.tsx`
- Test: `frontend/__tests__/pages/desabonnement/envois.test.tsx`
- Modify: `README.md`

**Interfaces:**
- Consumes : `EmailLinkAction` ; route `POST /price-schedules/unsubscribe` (tâche 6).

Textes de la page (`EmailLinkAction`, `robots: noindex`) : `path="/price-schedules/unsubscribe"`, titre « Arrêter mes envois programmés », intro « Tous tes envois programmés seront mis en pause : tu ne recevras plus le cours par e-mail. Tes alertes de prix ne changent pas. », bouton « Arrêter tous mes envois », succès « Envois arrêtés » / « Tu ne recevras plus le cours par e-mail. Tu peux réactiver tes envois à tout moment depuis ton compte. »

- [ ] **Step 1: Écrire le test** : avec `?token=abc` (mock de `useSearchParams`, comme `EmailLinkAction.test.tsx`), un clic sur « Arrêter tous mes envois » envoie `POST …/price-schedules/unsubscribe` avec `{"token": "abc"}` et affiche « Envois arrêtés ».
- [ ] **Step 2: Lancer, vérifier l'échec** — Run: `npx vitest run __tests__/pages/desabonnement` — Expected: FAIL.
- [ ] **Step 3: Implémenter** la page.
- [ ] **Step 4: Lancer, vérifier le succès** — même commande, Expected: PASS.
- [ ] **Step 5: README** : une ligne « ⏰ Envois programmés » dans le tableau des fonctionnalités (Compte) ; une section « Envois programmés » après « Alertes de prix » (fréquences, heure du fuseau du navigateur et changement d'heure, limite de 3, e-mail groupé, retard de plus d'une heure sauté, désabonnement via `/desabonnement/envois`) ; une puce « Envois programmés » dans « Fonctionnement du backend » ; `PRICE_SCHEDULE_INTERVAL` dans le tableau des variables (facultative, 60 par défaut, 0 pour désactiver).
- [ ] **Step 6: Vérification finale** — Run : `python -m pytest -q` (backend), `npx vitest run`, `npm run lint` et `npm run type-check` (frontend) — Expected : tout passe. Puis, avec `docker compose -f docker-compose-dev.yml up` et un SMTP de test configuré, programmer un envoi deux minutes plus tard depuis `/alertes` et vérifier la réception de l'e-mail et le lien « Arrêter tous mes envois ». Si aucun SMTP de test n'est disponible, le dire plutôt que de sauter l'étape en silence.
