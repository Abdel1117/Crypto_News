# Surveillance du site (branche 1) — plan de développement

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** recevoir un e-mail quand le site ne répond plus, ou quand une tâche de fond ou la sauvegarde ne réussit plus.

**Architecture:** une route `/health` dans l'API (teste la base) et une dans Next (teste l'API), que Sentry surveille de l'extérieur. Les trois boucles de fond et `backup.sh` envoient un signal à Healthchecks.io après chaque passage réussi ; l'absence de signal déclenche l'e-mail. Chaque service dit à sa boucle si le passage a raté par un attribut `round_failed`.

**Tech Stack:** FastAPI, SQLAlchemy, httpx, pytest ; Next.js 16, Vitest ; Docker Compose, shell BusyBox.

**Spec:** `docs/superpowers/specs/2026-12-17-monitoring-design.md`, partie « Branche 1 ». La branche 2 (`feat/error-tracking`) aura son propre plan.

## Global Constraints

- Branche `feat/monitoring`. **Un commit par tâche**, tests verts (demandé par l'utilisateur le 2026-12-17). Ne pas pousser.
- Aucun nouveau conteneur, aucune nouvelle dépendance.
- Une panne de Healthchecks.io ne bloque ni n'arrête jamais une boucle ou une sauvegarde.
- Variables, toutes facultatives, vides par défaut : `HEALTHCHECK_PRICE_ALERTS_URL`, `HEALTHCHECK_PRICE_SCHEDULES_URL`, `HEALTHCHECK_SNAPSHOTS_URL`, `HEALTHCHECK_BACKUP_URL`. Vide : rien n'est envoyé.
- Délais maximaux : base 3 s (`/health` de l'API), API 5 s (`/health` de Next), signal 10 s.
- Les adresses de signal ne sont jamais écrites dans les logs : qui les connaît peut envoyer de faux signaux.
- Les valeurs de retour de `check_all`, `send_due` et `snapshot_all` ne changent pas, et les tests existants restent verts sans être modifiés (départ : 845 backend, 703 frontend).
- Code, noms et commentaires en anglais ; README en français, avec « vous ».
- Couverture du nouveau code ≥ 80 % (SonarCloud).
- Commandes : backend depuis `backend/` avec `python -m pytest …` ; frontend depuis `frontend/` avec `npx vitest run …`.

## Review Focus

1. **Adresse de signal mal recopiée** (sans `https://`) : un avertissement, la boucle continue. Test : tâche 2.
2. **Un e-mail échoue mais un autre part au même passage** : le SMTP fonctionne, le passage est réussi. Test : tâche 3.
3. **Alerte mise en pause entre la lecture et l'envoi** : rien ne part, mais ce n'est pas un échec. Test : tâche 3.
4. **Envoi programmé d'une crypto retirée de CoinGecko** : aucun e-mail tenté, ce n'est pas un échec. Test : tâche 3.
5. **Aucune URL d'API configurée côté Next** : `/health` rend 503, pas une page d'erreur 500. Test : tâche 4.

---

### Task 1: Route `/health` de l'API

**Files:**
- Create: `backend/app/controllers/health_controller.py`
- Modify: `backend/app/controllers/__init__.py` (inclure `health_router`)
- Test: `backend/tests/integration/test_health_routes.py`

**Interfaces:**
- Produces: `GET /health` → 200 `{"status": "ok"}` ou 503 `{"status": "unavailable"}` ; constante `DB_TIMEOUT = 3.0` (secondes) dans `health_controller`.

- [ ] **Step 1: Écrire les tests**

Fixture `client` de `tests/integration/conftest.py` ; la session est remplacée par `app.dependency_overrides[get_session]`.

```python
class TestHealth:
    async def test_ok_with_a_real_database(self, client):
        # real AsyncSession on create_async_engine("sqlite+aiosqlite://")
        assert (res.status_code, res.json()) == (200, {"status": "ok"})

    async def test_503_when_the_database_fails(self, client):
        # session.execute raises OSError("connection refused at db:5432")
        assert (res.status_code, res.json()) == (503, {"status": "unavailable"})  # no detail

    async def test_503_when_the_database_hangs(self, client, monkeypatch):
        # DB_TIMEOUT patched to 0.01, session.execute awaits asyncio.sleep(5)
        assert res.status_code == 503
```

- [ ] **Step 2: Vérifier l'échec**

Run: `python -m pytest tests/integration/test_health_routes.py -v`
Expected: 3 FAIL (404).

- [ ] **Step 3: Implémenter `async def get_health(session: AsyncSession = Depends(get_session)) -> JSONResponse`**

`SELECT 1` par `sqlalchemy.text`, dans `asyncio.wait_for(..., DB_TIMEOUT)`. Toute `Exception` donne 503 et `logger.warning("Health check failed: %s", type(exc).__name__)`. Aucun appel à CoinGecko.

- [ ] **Step 4: Vérifier**

Run: `python -m pytest tests/integration/test_health_routes.py -v`
Expected: 3 PASS.

---

### Task 2: Envoi du signal, variables et avertissement au démarrage

**Files:**
- Create: `backend/app/services/heartbeat.py`
- Modify: `backend/app/core/config.py`, `backend/app/main.py` (`on_startup`)
- Test: `backend/tests/unit/test_heartbeat.py`, `backend/tests/unit/test_app_startup.py`

**Interfaces:**
- Produces: `async def ping(url: str) -> None` dans `app.services.heartbeat`, ne lève jamais d'erreur réseau ou d'adresse ; constante `PING_TIMEOUT = 10.0`.
- Produces: les quatre variables `HEALTHCHECK_*_URL: str = ""` de `Settings`, et la propriété `MISSING_MONITORING -> list[str]` : les noms des variables vides, dans l'ordre des contraintes globales.

- [ ] **Step 1: Écrire les tests**

`httpx.MockTransport` ou un `httpx.AsyncClient` remplacé ; `caplog` pour les logs.

```python
URL = "https://hc-ping.com/11111111-2222-3333-4444-555555555555"

async def test_no_url_sends_nothing(): ...            # ping(""): no request made
async def test_calls_the_url_once(): ...              # GET URL, timeout == PING_TIMEOUT == 10.0

@pytest.mark.parametrize("failure", [httpx.ConnectError("x"), httpx.ReadTimeout("x"), "HTTP 500"])
async def test_a_failure_is_only_logged(failure, caplog):
    await ping(URL)                                   # doesn't raise
    assert "Heartbeat could not be sent" in caplog.text
    assert "hc-ping.com" not in caplog.text           # the address stays out of the logs

@pytest.mark.parametrize("url", ["hc-ping.com/abc", "https://[bad"])
async def test_a_mistyped_url_is_only_logged(url, caplog): ...   # same two assertions, real httpx client
```

Dans `test_app_startup.py`, `patch.object(main.logger, "warning")` comme les tests voisins :

```python
async def test_production_lists_the_missing_monitoring(...):
    # ENV="production", only HEALTHCHECK_SNAPSHOTS_URL set
    warning.assert_called_once_with(
        "Monitoring is off, variables not set: %s",
        "HEALTHCHECK_PRICE_ALERTS_URL, HEALTHCHECK_PRICE_SCHEDULES_URL, HEALTHCHECK_BACKUP_URL",
    )
async def test_production_with_everything_set_says_nothing(...)   # warning not called
async def test_development_says_nothing(...)                      # none set, ENV="development"
```

- [ ] **Step 2: Vérifier l'échec**

Run: `python -m pytest tests/unit/test_heartbeat.py tests/unit/test_app_startup.py -v`
Expected: nouveaux tests en échec, anciens verts.

- [ ] **Step 3: Implémenter**

`ping` : `httpx.AsyncClient(timeout=PING_TIMEOUT)`, `raise_for_status`, puis `except (httpx.HTTPError, httpx.InvalidURL)` avec `logger.warning("Heartbeat could not be sent: %s", type(exc).__name__)` — le texte de l'exception contient l'adresse, le type suffit. `on_startup` avertit seulement si `settings.ENV == "production"`.

- [ ] **Step 4: Vérifier**

Run: la commande de l'étape 2.
Expected: PASS.

---

### Task 3: Les trois boucles signalent leurs passages réussis

**Files:**
- Modify: `backend/app/services/alerts/price_alert_service.py` (`__init__`, `check_all`, `_fire`, `price_alert_loop`)
- Modify: `backend/app/services/price_schedules/price_schedule_service.py` (`__init__`, `send_due`, `_send_to_user`, `price_schedule_loop`)
- Modify: `backend/app/services/simulation/simulation_service.py` (`__init__`, `snapshot_all`, `snapshot_loop`)
- Modify: `backend/app/main.py` (`on_startup`)
- Test: `test_price_alert_service.py`, `test_price_schedule_service.py`, `test_simulation_service.py`, `test_app_startup.py` (dans `backend/tests/unit/`)

**Interfaces:**
- Consumes: `ping(url: str) -> None` et les variables `HEALTHCHECK_*_URL` (tâche 2).
- Produces: attribut `round_failed: bool` des trois services, `False` à la création et remis à `False` au début de chaque `check_all`, `send_due` ou `snapshot_all`.
- Produces: dernier paramètre `heartbeat_url: str = ""` des trois boucles, **passé par nom** depuis `main.py` : `test_app_startup.py` lit l'intervalle dans `args[-1]`.

- [ ] **Step 1: Écrire les tests des services**

| Service | Situation | `round_failed` |
|---|---|---|
| Alertes | aucune alerte ; seuil non atteint ; e-mail parti | `False` |
| Alertes | `market.fail` | `True` |
| Alertes | un seul e-mail dû, `sender.fail_all` | `True` |
| Alertes | deux dus, un échoue (`fail_for`), un part | `False` |
| Alertes | `repo.claim` rend `False` (mise en pause entre-temps) | `False` |
| Alertes | un passage raté puis un réussi, même service | `True` puis `False` |
| Envois | rien de dû ; e-mail parti | `False` |
| Envois | `market.fail` avec un envoi dû | `True` |
| Envois | un seul dû, `sender.fail_all` | `True` |
| Envois | deux utilisateurs, un échoue, un part | `False` |
| Envois | `_send_to_user` lève une exception pour le seul utilisateur dû | `True` |
| Envois | seule crypto due sans prix (`market.prices = {}`) | `False` |
| Snapshots | aucun portefeuille ; un enregistré | `False` |
| Snapshots | `record_snapshot` échoue pour tous | `True` |
| Snapshots | `record_snapshot` échoue pour un sur deux | `False` |

- [ ] **Step 2: Écrire les tests des boucles**

Avec le `run_loop` existant des alertes et des envois, étendu d'un argument `heartbeat_url`, et un équivalent pour `snapshot_loop` ; `ping` remplacé par un `AsyncMock` dans le module du service. Pour chacune des trois boucles :

```python
async def test_a_good_round_sends_the_heartbeat(...): ping.assert_awaited_once_with(URL)
async def test_a_failed_round_stays_silent(...):      ping.assert_not_awaited()   # round_failed True
async def test_a_crashed_round_stays_silent(...):     ping.assert_not_awaited()   # the service raises
```

Dans `test_app_startup.py` : chaque boucle reçoit `heartbeat_url` avec sa propre variable (trois valeurs différentes, pour voir une inversion).

- [ ] **Step 3: Vérifier l'échec**

Run: `python -m pytest tests/unit/test_price_alert_service.py tests/unit/test_price_schedule_service.py tests/unit/test_simulation_service.py tests/unit/test_app_startup.py -q`
Expected: nouveaux tests en échec, anciens verts.

- [ ] **Step 4: Implémenter**

- Alertes et envois : compter les échecs d'envoi du passage dans les blocs `except Exception` existants (`_fire`, `_send_to_user`, et la boucle par utilisateur de `send_due`). En fin de passage, `round_failed = échecs > 0 and sent == 0`. Sur `httpx.HTTPError` de `get_live_prices`, `round_failed = True` avant le `return 0`.
- Une ligne sans prochaine heure valide (`_next_or_log`) ne compte pas comme un échec : elle ferait échouer tous les passages suivants.
- Snapshots : `round_failed = bool(portfolios) and done == 0`.
- Boucles : `if not service.round_failed: await ping(heartbeat_url)`, dans le `try` mais **après** la sortie du `async with session_factory()`, pour ne pas garder une connexion à la base pendant l'appel.
- `main.py` : `email_loops` gagne un troisième élément, l'adresse de signal.

- [ ] **Step 5: Vérifier**

Run: `python -m pytest -q`
Expected: PASS, aucun ancien test modifié.

---

### Task 4: Route `/health` de Next

**Files:**
- Create: `frontend/app/lib/api/serverApi.ts` (fonction `serverApi` déplacée de `blog.ts`, avec son commentaire)
- Create: `frontend/app/health/route.ts`
- Modify: `frontend/app/lib/api/blog.ts` (importer `serverApi`)
- Test: `frontend/__tests__/pages/health/route.test.ts`

**Interfaces:**
- Consumes: `GET /health` de l'API (tâche 1).
- Produces: `serverApi(): string`, lit les variables **à l'appel** ; `GET /health` du site → 200 `{"status":"ok"}` ou 503 `{"status":"unavailable"}`, en-tête `Cache-Control: no-store`.

- [ ] **Step 1: Écrire les tests**

Première ligne `// @vitest-environment node` (route serveur : `Response` et `AbortSignal` de Node) ; `vi.stubEnv` et `vi.stubGlobal("fetch", …)`.

```ts
it("is ok when the API is ok")                  // 200 {status:"ok"}; fetch called with
                                                // "http://backend:4000/health", cache "no-store", a signal
it("asks for no caching")                       // Cache-Control: no-store, for the 200 and the 503
it("is unavailable when the API answers 503")   // 503 {status:"unavailable"}
it("is unavailable when the API can't be reached or is too slow")  // fetch rejects -> 503
it("is unavailable without any API URL")        // both variables "", real fetch -> 503, no throw
```

- [ ] **Step 2: Vérifier l'échec**

Run: `npx vitest run __tests__/pages/health`
Expected: FAIL, module introuvable.

- [ ] **Step 3: Implémenter `export async function GET(): Promise<Response>`**

`export const dynamic = "force-dynamic"` ; `fetch(`${serverApi()}/health`, { cache: "no-store", signal: AbortSignal.timeout(5000) })`.

- [ ] **Step 4: Vérifier**

Run: `npx vitest run __tests__/pages/health __tests__/pages/blog && npm run type-check && npm run lint`
Expected: PASS, aucune erreur.

- [ ] **Step 5: Vérifier pour de vrai, sans Docker**

Démarrer l'API (`uvicorn app.main:app --port 4000`, base SQLite, `PRICE_ALERT_INTERVAL=0 PRICE_SCHEDULE_INTERVAL=0 SIM_SNAPSHOT_INTERVAL=0`) et Next (`npm run dev`) avec `API_INTERNAL_URL=http://localhost:4000`, puis `curl -i http://localhost:3000/health`.
Expected: 200 ; après l'arrêt de l'API, 503.

---

### Task 5: Docker Compose et sauvegarde

**Files:**
- Modify: `docker-compose-prod.yml`, `backup/backup.sh`

**Interfaces:**
- Consumes: `GET /health` de l'API (tâche 1) ; variable `HEALTHCHECK_BACKUP_URL`.

- [ ] **Step 1: `docker-compose-prod.yml`**

- Ancre `x-logging: &logging`, pilote `json-file`, `max-size: "10m"`, `max-file: "3"`, reprise par `logging: *logging` dans `frontend`, `backend`, `db`, `nginx` et `x-backup`.
- `backend.healthcheck` : `wget -q -T 5 -O /dev/null http://127.0.0.1:${PORT_BACK}/health`, `interval: 30s`, `timeout: 10s`, `retries: 3`, `start_period: 60s`. Les `depends_on` ne changent pas : une API en panne ne doit pas empêcher nginx de démarrer.
- `HEALTHCHECK_BACKUP_URL: ${HEALTHCHECK_BACKUP_URL:-}` dans l'`environment` de `x-backup` (l'ajouter à `db-backup` seul remplacerait tout le bloc hérité).

- [ ] **Step 2: `backup.sh`**

Tout à la fin, après la ligne « backup ok » et seulement si la variable est remplie : `wget -q -T 10 -O /dev/null "$HEALTHCHECK_BACKUP_URL"`. En cas d'échec, une ligne datée « heartbeat FAILED » sur stderr, sans l'adresse, et le script finit quand même avec le code 0 (attention à `set -e`).

- [ ] **Step 3: Vérifier la configuration**

Run: `docker compose -f docker-compose-prod.yml config --quiet && grep -c 'logging: \*logging' docker-compose-prod.yml`
Expected: aucune erreur, puis `5`. Ne pas lancer `config` sans `--quiet` : il affiche les secrets du `.env`.

- [ ] **Step 4: Vérifier `backup.sh` dans la vraie image** (Docker Desktop démarré)

```bash
export MSYS_NO_PATHCONV=1
docker network create mon-test
docker run -d --name mon-pg --network mon-test -e POSTGRES_PASSWORD=x postgres:15-alpine
try() { docker run --rm --network mon-test --tmpfs /backups --tmpfs /blog_media \
  -e PGHOST=mon-pg -e PGUSER=postgres -e PGPASSWORD=x -e PGDATABASE=postgres \
  -e HEALTHCHECK_BACKUP_URL="$1" -v "$(pwd -W)/backup:/scripts:ro" \
  --entrypoint sh postgres:15-alpine /scripts/backup.sh; echo "exit $?"; }
try ""                          # backup ok, exit 0, no heartbeat line
try "https://127.0.0.1:1/x"     # backup ok, heartbeat FAILED, exit 0
try "https://healthchecks.io/"  # backup ok, exit 0, no heartbeat line: HTTPS works
docker rm -f mon-pg && docker network rm mon-test
```

Si le troisième essai échoue sur HTTPS, s'arrêter et le dire : il faudra une autre façon d'envoyer ce signal.

- [ ] **Step 5: Vérifier le `healthcheck` du backend**

Run: construire l'image du backend et la lancer sur SQLite avec la commande `uvicorn` de production (`--root-path /api` compris), puis exécuter le `wget` du `healthcheck` dans le conteneur.
Expected: code 0. Supprimer ensuite le conteneur et l'image de test.

---

### Task 6: README et vérification finale

**Files:**
- Modify: `README.md`

- [ ] **Step 1: Documenter**

- Nouvelle section « Surveillance » après « Sauvegardes » : ce qui est surveillé, puis les étapes à la main.
  - **Healthchecks.io :** les quatre tâches avec leur variable, période et tolérance (tableau de la spec), et le rappel de changer la période si on change un `*_INTERVAL`.
  - **Sentry :** organisation en région UE (choix définitif), moniteur sur `https://crypto-explorer.fr/health` chaque minute, 3 échecs de suite, **et sa règle d'alerte par e-mail**, sans laquelle rien n'est envoyé.
  - **Essai de chaque canal :** moniteur d'abord créé sur une adresse qui n'existe pas, tâche Healthchecks.io sur une période d'une minute. Une alerte jamais reçue ne compte pas.
- Les quatre variables dans « Variables d'environnement », et `/health` dans le tableau de l'API.
- « Sauvegardes », puce « Contrôle » : ajouter l'e-mail en cas d'absence de sauvegarde.

- [ ] **Step 2: Vérification finale**

Run: `python -m pytest --cov -q` (backend), puis `npx vitest run`, `npm run type-check`, `npm run lint`, `npm run build` (frontend).
Expected: tout passe ; `health_controller.py` et `heartbeat.py` au-dessus de 80 %.

- [ ] **Step 3: Relire le diff**

Run: `git status --short && git diff --stat`
Expected: uniquement les fichiers de ce plan, la spec et le plan.
