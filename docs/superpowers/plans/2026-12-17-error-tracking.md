# Suivi des erreurs (branche 2) — plan de développement

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** voir dans Sentry les erreurs de l'API et du site (navigateur et serveur Next), avec la ligne de code en cause, sans qu'aucune donnée personnelle ne parte.

**Architecture:** un module de filtrage par côté (`backend/app/core/monitoring.py`, `frontend/app/lib/monitoring/scrub.ts`), branché sur `before_send` / `beforeSend` et `before_breadcrumb` / `beforeBreadcrumb`. Les SDK sont réglés pour ne collecter que les erreurs. Sans DSN, aucun des deux ne démarre.

**Tech Stack:** `sentry-sdk` 3.1 (FastAPI), `@sentry/nextjs` 11.27 (Next 16 en webpack) ; pytest, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-17-monitoring-design.md`, partie « Branche 2 ».

## Ce qui est déjà en place (2026-12-17)

- Organisation Sentry `none-zcz`, région UE, projets `crypto-explorer-api` (python-fastapi) et `crypto-explorer-web` (javascript-nextjs). Les DSN se lisent avec `sentry dsn list none-zcz/<projet>` : la commande `sentry` est installée et connectée sur ce PC.
- Choix de l'utilisateur : **erreurs seulement**. Ni suivi des performances, ni logs, ni enregistrement de session, ni widget de retours, malgré le guide de Sentry qui les conseille.

## Vérifié avant d'écrire ce plan

Essai avec `sentry-sdk` 3.1 et un transport factice, sur une app FastAPI :
- Avec le `data_collection` de la tâche 2, il ne part ni en-têtes, ni cookies, ni corps de requête, ni paramètres d'URL, ni variables locales, ni IP.
- Restent visibles et doivent être filtrés : les adresses e-mail dans les messages d'exception, et les URL des requêtes sortantes (`hc-ping.com/…`) dans les breadcrumbs `httplib`.
- `logger.exception` ne crée une erreur qu'avec `LoggingIntegration(event_level=logging.ERROR)`.

Dans `@sentry/nextjs` 11.27 :
- `browserTracingIntegration` est ajoutée par défaut. Elle n'écrit rien dans le navigateur (`linkPreviousTrace: "in-memory"`), mais elle ajoute des en-têtes de trace aux appels vers l'API. `bundleSizeOptimizations.excludeTracing: true` la retire du bundle.
- Sans `replayIntegration` ni tracing, aucun accès à `localStorage`, `sessionStorage` ni aux cookies n'a été trouvé.

## Global Constraints

- Branche `feat/error-tracking`, depuis `dev`. **Un commit par tâche**, tests verts. Ne pas pousser.
- Variables, toutes facultatives et vides par défaut : `SENTRY_DSN` (`.env`), `NEXT_PUBLIC_SENTRY_DSN` (`frontend/.env`, lue au build), `SENTRY_AUTH_TOKEN` (`frontend/.env` du serveur, build seulement, jamais commitée).
- `environment` : `settings.ENV` côté API, `process.env.NODE_ENV` côté Next.
- Pas de `traces_sample_rate` / `tracesSampleRate`, pas de `replayIntegration`, pas de `feedbackIntegration`, pas d'`enableLogs`, pas de `tunnel`.
- Jamais de vraie adresse e-mail, de jeton ou d'adresse `hc-ping.com` dans un envoi à Sentry. Masque : `[email]`.
- Une même erreur de l'API part au plus une fois par heure (`RATE_LIMIT_SECONDS = 3600`).
- Textes visibles en français, avec « vous ». Code et commentaires en anglais.
- Couverture du nouveau code ≥ 80 %. Départ : 886 tests backend, 709 frontend.
- Commandes : backend `python -m pytest …` depuis `backend/` ; frontend `npx vitest run …`, `npm run type-check`, `npm run lint`, `npm run build` depuis `frontend/`.

## Review Focus

1. **Une adresse e-mail dans une exception SMTP ou SQL** (`(550, '…', 'carol@example.com')`, `Key (email)=(a@b.fr) already exists`) : masquée. Test : tâches 1 et 3.
2. **Un lien reçu par e-mail** (`/confirmer-email?token=…`, `/desabonnement?token=…`) qui plante : l'URL part sans `?token=…`. Test : tâche 3.
3. **La recherche d'un compte par l'admin** (`/admin/users?query=…`) qui plante : pas de requête dans l'envoi. Test : tâches 1 et 2.
4. **Une alerte dont l'adresse est refusée, réessayée toutes les 10 minutes** : une seule erreur par heure. Test : tâche 1.
5. **Le build en CI ou sur le VPS sans `SENTRY_AUTH_TOKEN` ni DSN** : il réussit, rien n'est envoyé. Test : tâche 4.

---

### Task 1: Filtre et limite d'envoi de l'API

**Files:**
- Create: `backend/app/core/monitoring.py`
- Test: `backend/tests/unit/test_monitoring.py`

**Interfaces:**
- Produces: `scrub_event(event: dict, hint: dict) -> dict | None`, `scrub_breadcrumb(crumb: dict, hint: dict) -> dict | None`, `class OncePerWindow(seconds: float, clock: Callable[[], float] = time.monotonic)` avec `allows(key: str) -> bool`, constante `RATE_LIMIT_SECONDS = 3600`, fonction `error_key(event: dict) -> str`.

- [ ] **Step 1: Écrire les tests**

```python
def test_masks_emails_in_exception_values_and_log_messages()
    # exception.values[].value, logentry.message, logentry.formatted, message -> "[email]"
def test_drops_query_and_fragment_from_the_request_url()   # "https://x/admin/users?query=a@b.fr#x" -> "https://x/admin/users"
def test_drops_breadcrumbs_to_healthchecks()               # data.url host hc-ping.com -> None
def test_strips_query_from_other_breadcrumb_urls()         # CoinGecko url keeps path, loses ?ids=…
def test_masks_emails_in_breadcrumb_messages()
def test_leaves_an_event_without_personal_data_unchanged()
def test_same_error_once_per_hour()                        # allows(k) True, False at +3599 s, True at +3600 s
def test_different_errors_are_counted_apart()
def test_error_key_uses_the_log_template_not_its_arguments()  # "Price alert %s could not be emailed" for alerts 7 and 8: same key
def test_error_key_without_log_uses_type_and_place()       # exception type + module + function of the last frame
```

- [ ] **Step 2: Vérifier l'échec** — Run: `python -m pytest tests/unit/test_monitoring.py -q` — Expected: erreur d'import.

- [ ] **Step 3: Implémenter**

Regex des adresses : `[\w.+-]+@[\w-]+(\.[\w-]+)+`. `scrub_event` applique le masque, retire `?…` et `#…` de `request.url`, puis rend `None` si `OncePerWindow` refuse la clé (instance module, `RATE_LIMIT_SECONDS`).

- [ ] **Step 4: Vérifier** — même commande — Expected: PASS.

- [ ] **Step 5: Commit** — `feat(monitoring): filter personal data out of API error reports`

---

### Task 2: SDK Sentry dans l'API

**Files:**
- Modify: `backend/requirements.txt` (ajouter `sentry-sdk>=3.1,<4`)
- Modify: `backend/app/core/config.py` (`SENTRY_DSN: str = ""`, ajouté à `MISSING_MONITORING`)
- Modify: `backend/app/core/monitoring.py` (`init_sentry`)
- Modify: `backend/app/main.py` (appel avant `FastAPI(...)`)
- Modify: `backend/app/db/session.py` (`hide_parameters=True` sur `create_async_engine`)
- Test: `backend/tests/unit/test_monitoring.py`, `backend/tests/unit/test_app_startup.py`

**Interfaces:**
- Consumes: `scrub_event`, `scrub_breadcrumb` (tâche 1).
- Produces: `init_sentry(dsn: str, environment: str, transport=None) -> bool` (False sans DSN).

- [ ] **Step 1: Écrire les tests**, avec un transport qui garde les enveloppes, comme l'essai décrit plus haut, et une petite app FastAPI de test.

```python
def test_no_dsn_starts_nothing()                       # init_sentry("", "production") is False, sentry_sdk.get_client().is_active() is False
def test_logger_exception_becomes_one_error()          # event.logger == "app.services.alerts"
def test_logger_warning_sends_nothing()
def test_a_500_is_reported_without_request_data()      # no headers, cookies, body, query, user, frame vars
def test_an_http_404_is_not_reported()
def test_an_email_in_an_smtp_error_is_masked()         # OSError("(550, '…', 'carol@example.com')")
def test_heartbeat_requests_leave_no_trace()           # a ping to hc-ping.com, then an error: no hc-ping.com anywhere in the event
def test_database_errors_hide_their_parameters()       # engine.hide_parameters is True
```

`test_app_startup.py` : le message de variables manquantes gagne `SENTRY_DSN`, en dernier.

- [ ] **Step 2: Vérifier l'échec** — Run: `python -m pytest tests/unit/test_monitoring.py tests/unit/test_app_startup.py -q`

- [ ] **Step 3: Implémenter**

`init_sentry` : `environment`, `send_default_pii` absent, `max_request_body_size="never"`, `data_collection={"stack_frame_variables": False, "http_bodies": [], "cookies": {"mode": "off"}, "http_headers": {"request": {"mode": "off"}}, "url_query_params": {"mode": "off"}, "user_info": False}`, `integrations=[LoggingIntegration(event_level=logging.ERROR)]`, `before_send=scrub_event`, `before_breadcrumb=scrub_breadcrumb`. Pas de `traces_sample_rate`. Les tests ferment le client après usage, pour ne pas toucher les autres tests.

- [ ] **Step 4: Vérifier** — Run: `python -m pytest -q` — Expected: PASS, aucun ancien test modifié hors `test_app_startup.py`.

- [ ] **Step 5: Commit** — `feat(monitoring): report API errors to Sentry`

---

### Task 3: Filtre du site

**Files:**
- Create: `frontend/app/lib/monitoring/scrub.ts`
- Test: `frontend/__tests__/lib/monitoring-scrub.test.ts`

**Interfaces:**
- Produces: `scrubEvent<T extends ScrubbableEvent>(event: T): T`, `scrubBreadcrumb<T extends ScrubbableBreadcrumb>(crumb: T): T | null`, `stripQuery(url: string): string`. Les types `Scrubbable…` sont locaux et ne décrivent que les champs filtrés : ce module ne dépend pas du SDK, installé à la tâche 4.

- [ ] **Step 1: Écrire les tests**

```ts
it("removes the token of an email link from the page URL")      // request.url "https://crypto-explorer.fr/desabonnement?token=abc#x" -> "…/desabonnement"
it("masks emails in exception values and messages")
it("removes queries from navigation and fetch breadcrumbs")       // data.from, data.to, data.url
it("masks emails in console breadcrumbs")
it("keeps a relative URL relative")                               // "/blog?x=1" -> "/blog"
it("leaves an event without personal data as it was")
```

- [ ] **Step 2: Vérifier l'échec** — Run: `npx vitest run __tests__/lib/monitoring-scrub.test.ts`

- [ ] **Step 3: Implémenter** — même regex que l'API.

- [ ] **Step 4: Vérifier** — même commande — Expected: PASS.

- [ ] **Step 5: Commit** — `feat(monitoring): filter personal data out of site error reports`

---

### Task 4: SDK Sentry dans le site

**Files:**
- Modify: `frontend/package.json`, `frontend/package-lock.json` (`npm install @sentry/nextjs@^11.27.0`)
- Create: `frontend/instrumentation.ts`, `frontend/instrumentation-client.ts`, `frontend/sentry.server.config.ts`, `frontend/app/lib/monitoring/options.ts`
- Create: `frontend/app/global-error.tsx`
- Modify: `frontend/app/error.tsx`, `frontend/next.config.ts`, `frontend/app/lib/security/csp.ts`, `frontend/proxy.ts`
- Test: `frontend/__tests__/lib/monitoring-options.test.ts`, `frontend/__tests__/lib/csp.test.ts`, `frontend/__tests__/pages/not-found/ErrorPage.test.tsx`, `frontend/__tests__/pages/not-found/GlobalError.test.tsx`

**Interfaces:**
- Consumes: `scrubEvent`, `scrubBreadcrumb` (tâche 3).
- Produces: `sentryOptions(dsn: string | undefined, environment: string | undefined): Sentry.BrowserOptions | null` (null sans DSN), partagée par les deux `init` ; `CspOptions.sentryDsn?: string`.

- [ ] **Step 1: Installer le SDK** — `npm install @sentry/nextjs@^11.27.0`.

- [ ] **Step 2: Écrire les tests**

```ts
// monitoring-options.test.ts
it("is null without a DSN")
it("collects errors only")            // no tracesSampleRate, no replay/feedback integration, no enableLogs, no tunnel
it("sends no user, cookie, header, query or body")   // dataCollection: userInfo/cookies/httpHeaders/urlQueryParams false, httpBodies []
it("uses the filters")                // beforeSend === scrubEvent, beforeBreadcrumb === scrubBreadcrumb
// csp.test.ts
it("lets the page send errors to the DSN's host only")   // "https://abc@o1.ingest.de.sentry.io/2" -> connect-src has "https://o1.ingest.de.sentry.io"
it("adds nothing for Sentry without a DSN")
// ErrorPage.test.tsx
it("reports the error to Sentry")     // vi.mock("@sentry/nextjs"): captureException called with the error
// GlobalError.test.tsx
it("reports the error and offers to reload, in French")
```

- [ ] **Step 3: Vérifier l'échec** — Run: `npx vitest run __tests__/lib/monitoring-options.test.ts __tests__/lib/csp.test.ts __tests__/pages/not-found`

- [ ] **Step 4: Implémenter**

- `instrumentation-client.ts` et `sentry.server.config.ts` : `Sentry.init(options)` seulement si `sentryOptions(process.env.NEXT_PUBLIC_SENTRY_DSN, process.env.NODE_ENV)` n'est pas nul.
- `instrumentation.ts` : `register()` importe la config serveur si `NEXT_RUNTIME === "nodejs"`, et exporte `onRequestError = Sentry.captureRequestError`. Pas de config edge : `proxy.ts` tourne sous Node avec Next 16 (à vérifier au build ; sinon, ajouter `sentry.edge.config.ts` avec les mêmes options, en ruling).
- `next.config.ts` : `withSentryConfig(nextConfig, { org: "none-zcz", project: "crypto-explorer-web", authToken: process.env.SENTRY_AUTH_TOKEN, silent: !process.env.CI, telemetry: false, bundleSizeOptimizations: { excludeTracing: true, excludeDebugStatements: true }, sourcemaps: <suppression des source maps du navigateur après envoi> })`. Noms exacts à lire dans `node_modules/@sentry/nextjs/build/types/config/types.d.ts`.
- `global-error.tsx` : sa propre balise `<html lang="fr">` et le même message que `error.tsx`, avec un bouton qui recharge la page.
- CSP : origine du DSN dans `connect-src`, lue dans `proxy.ts` depuis `NEXT_PUBLIC_SENTRY_DSN`.

- [ ] **Step 5: Vérifier**

Run: `npx vitest run && npm run type-check && npm run lint`, puis `npm run build` **sans** `SENTRY_AUTH_TOKEN` ni DSN.
Expected: tout passe, le build réussit. Ensuite `grep -rl "sessionStorage\|localStorage" .next/static/chunks` ne doit trouver aucun fichier venant de Sentry.

- [ ] **Step 6: Commit** — `feat(monitoring): report site errors to Sentry`

---

### Task 5: Politique de confidentialité et README

**Files:**
- Modify: `frontend/app/(public)/politique-de-confidentialite/page.tsx`, `README.md`
- Test: le test existant de cette page s'il y en a un ; sinon `frontend/__tests__/pages/legal/PrivacyPolicy.test.tsx`

- [ ] **Step 1: Test** — la page cite Sentry parmi les destinataires, dit « rapports d'erreurs techniques », l'intérêt légitime et 30 jours de conservation.

- [ ] **Step 2: Texte**
  - **Données :** « Rapports d'erreurs techniques : quand une page ou le serveur rencontre une erreur, son type, la page concernée (sans ses paramètres) et votre navigateur, sans adresse e-mail ni adresse IP. »
  - **Base légale :** intérêt légitime, au même titre que la sécurité du site.
  - **Destinataires :** « Sentry (Functional Software, Inc.), pour le suivi des erreurs, avec des données hébergées dans l'Union européenne ».
  - **Durée de conservation :** 30 jours.
  - **Cookies et traceurs :** ce suivi ne dépose ni cookie ni traceur.

- [ ] **Step 3: README** — dans « Surveillance » : les trois variables, la lecture des DSN (`sentry dsn list`), la création d'un jeton d'organisation pour les source maps, et le rappel que les variables `NEXT_PUBLIC_*` demandent de reconstruire le frontend. Mettre aussi à jour le tableau des variables.

- [ ] **Step 4: Vérifier** — Run: `npx vitest run __tests__/pages` — Expected: PASS.

- [ ] **Step 5: Commit** — `docs: explain error tracking and update the privacy policy`

---

### Task 6: Vérification de bout en bout (étape 6 du guide de Sentry)

Rien à committer : tout ce que cette tâche ajoute est retiré à la fin.

- [ ] **Step 1: API** — lancer uvicorn sur SQLite avec `SENTRY_DSN` du projet `crypto-explorer-api` passé en variable d'environnement (le `.env` ne change pas) et `ENV=development`. Ajouter une route temporaire, non commitée, qui lève `RuntimeError("Sentry test error <horodatage> for test@example.com")`, puis l'appeler deux fois.
  Expected : `sentry issue list none-zcz/crypto-explorer-api --query "Sentry test error" --period 1h` montre **un** événement, dont le message contient `[email]`, et `sentry issue view` montre une trace lisible.

- [ ] **Step 2: Site** — même chose avec `npm run dev` et `NEXT_PUBLIC_SENTRY_DSN` du projet `crypto-explorer-web` : un bouton temporaire qui lève une erreur, déclenché dans le navigateur depuis `/desabonnement?token=secret`.
  Expected : l'événement arrive sans `token=secret`.

- [ ] **Step 3: Nettoyer** — retirer la route et le bouton, puis résoudre les deux erreurs de test dans Sentry. `git status` ne doit montrer aucun changement.

- [ ] **Step 4: Production** — ne rien déployer. Présenter à l'utilisateur ce qu'il faudra mettre sur le serveur (`SENTRY_DSN`, `NEXT_PUBLIC_SENTRY_DSN`, `SENTRY_AUTH_TOKEN`) et demander son accord avant de créer le jeton.
