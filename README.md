<div align="center">

# 🪙 Crypto-Explorer

**Marchés crypto en temps réel et simulation de portefeuille avec estimation des impôts par pays**

[crypto-explorer.fr](https://crypto-explorer.fr)

<br />

[![CircleCI](https://img.shields.io/badge/CI-CircleCI-343434?logo=circleci&logoColor=white)](https://circleci.com)
[![Next.js](https://img.shields.io/badge/Next.js-16-black?logo=next.js&logoColor=white)](https://nextjs.org)
[![FastAPI](https://img.shields.io/badge/FastAPI-Python-009688?logo=fastapi&logoColor=white)](https://fastapi.tiangolo.com)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-15-4169E1?logo=postgresql&logoColor=white)](https://www.postgresql.org)
[![Docker](https://img.shields.io/badge/Docker-Compose-2496ED?logo=docker&logoColor=white)](https://docs.docker.com/compose)
[![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org)

</div>

---

## 📖 Présentation

**Crypto-Explorer** est une application web full-stack pour suivre les marchés des cryptomonnaies et s'entraîner à investir avec de l'argent fictif. Les données de marché viennent de l'API CoinGecko.

Le projet se compose d'un frontend Next.js et d'une API FastAPI, qui communiquent en REST et en WebSocket. Nginx les sert derrière un même domaine, et Docker Compose orchestre l'ensemble avec PostgreSQL.

---

## ✨ Fonctionnalités

| Module | Description | Accès |
|---|---|---|
| 🏠 **Accueil** | Page de présentation animée, aperçu du dashboard, section contact (lien e-mail) | Public |
| 📊 **Dashboard** | Prix actualisés par WebSocket toutes les 30 s, graphique en bougies ou en courbe (de 1 jour à 1 an), capitalisation, volume et dominance BTC, plus fortes hausses et baisses, recherche | Public |
| ⭐ **Favoris** | Cryptos suivies sur le dashboard, enregistrées dans le navigateur | Public |
| 🗺️ **Heatmap** | Carte du marché proportionnelle à la capitalisation, stablecoins masquables | Public |
| 💼 **Simulation bêta** | 10 000 € fictifs, sans frais ni impôt, enregistrés dans le navigateur | Sans compte |
| 📈 **Simulation complète** | Portefeuille enregistré en base, avec frais, impôts estimés et statistiques (voir ci-dessous) | Compte |
| 📰 **Blog** | Articles en base filtrables par catégorie, page par article (Markdown), articles recommandés | Public |
| 💬 **Blog : lecteurs** | Commentaires, j'aime, favoris (`/blog/favoris`) et sélection « Pour vous » | Compte |
| ✍️ **Rédaction** | Écrire, modifier, publier, dépublier et supprimer les articles, modérer les commentaires (`/redaction`) | Éditeur, Admin |
| 👥 **Équipe** | Attribuer les rôles lecteur, éditeur ou admin (`/redaction/equipe`) | Admin |
| 🔔 **Alertes de prix** | E-mail quand une crypto passe sous ou au-dessus d'un seuil, en euros ou en dollars (voir ci-dessous) | Compte |
| ⏰ **Envois programmés** | Le cours d'une crypto par e-mail, chaque jour ou chaque semaine, à l'heure choisie (voir ci-dessous) | Compte |
| 🔐 **Authentification** | Inscription et connexion par e-mail ou avec Google | Public |
| 👤 **Profil** | Consultation des informations du compte, déconnexion | Compte |
| ⚙️ **Paramètres** | Thème clair ou sombre, devise EUR ou USD, préférences de cookies | Compte |
| ⚖️ **Pages légales** | Mentions légales, politique de confidentialité, bannière de consentement | Public |

### Blog et rôles

Chaque compte a un rôle : **lecteur** (par défaut), **éditeur** ou **admin**. Les éditeurs et les admins gèrent tous les articles et peuvent supprimer n'importe quel commentaire ; seuls les admins attribuent les rôles. L'API vérifie le rôle en base à chaque requête : le rôle contenu dans le token ne sert qu'à afficher les bons menus.

- **Articles :** corps en Markdown (le HTML brut n'est jamais interprété), une catégorie parmi huit, brouillon ou publié. L'adresse `/blog/<slug>` est fixée à la création et ne change plus.
- **Image de couverture :** facultative, en JPEG, PNG ou WebP de 5 Mo au maximum, avec un texte alternatif obligatoire. L'API la décode et la réenregistre en WebP en deux tailles (1600 px et 640 px), sans les métadonnées d'origine comme la position GPS. Les fichiers sont gardés dans le volume `blog_media`, servi directement par nginx en production. Une image remplacée, retirée ou jamais enregistrée avec un article est supprimée un jour plus tard ([`images.py`](backend/app/services/blog/images.py)).
- **Pages publiques :** rendues par le serveur Next pour le référencement (métadonnées, données structurées `BlogPosting`), avec un cache d'une minute : un article publié apparaît sur le blog en moins de 60 s.
- **Recommandations :** même catégorie, catégories aimées ou mises en favori par le lecteur, popularité et fraîcheur ([`recommend.py`](backend/app/services/blog/recommend.py)).

Le premier admin se crée en ligne de commande, une fois son compte inscrit :

```bash
docker compose -f docker-compose-dev.yml exec backend python -m app.scripts.set_role vous@exemple.com admin
```

Il peut ensuite nommer les éditeurs depuis `/redaction/equipe`. Un changement de rôle s'applique tout de suite côté API ; les menus se mettent à jour au prochain chargement de page.

### Simulation complète

La page `/simulation` affiche la version bêta sans connexion et la version complète une fois connecté. Chaque utilisateur a un seul portefeuille.

- **Capital de départ :** de 1 000 à 50 000, en euros ou en dollars.
- **Pays de résidence :** France, Belgique, Suisse, Allemagne, Espagne, Italie, Royaume-Uni ou États-Unis. Il détermine l'impôt estimé et la devise proposée par défaut, et reste modifiable ensuite.
- **Ordres :** n'importe quelle crypto trouvée par la recherche, avec 0,1 % de frais par ordre. Le serveur fixe le prix d'exécution.
- **Suivi en direct :** valeur, gain ou perte, ROI, résultat après impôt estimé et positions, actualisés toutes les 30 s tant que l'onglet est visible.
- **Statistiques :** valeur dans le temps, baisse maximale (max drawdown), volatilité, taux de réussite, meilleure et pire vente, durée moyenne de détention, frais payés.
- **Historique :** export CSV des ordres et réinitialisation du portefeuille.

> L'impôt affiché est une estimation pour la simulation, pas un conseil fiscal. Les règles, leurs sources et leur date de vérification se trouvent dans [`tax_rules.py`](backend/app/services/simulation/tax_rules.py).

### Alertes de prix

La page `/alertes` permet de créer jusqu'à 20 alertes par compte, sur n'importe quelle crypto trouvée par la recherche, par exemple « BTC passe sous 50 000 € » ou « BTC passe au-dessus de 85 000 $ ».

- **Adresse confirmée :** les alertes partent seulement vers une adresse confirmée par un lien reçu par e-mail. Les comptes Google sont confirmés d'office.
- **Déclenchement unique :** une alerte se déclenche une fois, puis reste désactivée jusqu'à ce que l'utilisateur la réactive. Un seuil déjà atteint est refusé à la création et à la réactivation.
- **Fréquence :** les prix sont vérifiés toutes les 10 minutes par défaut (`PRICE_ALERT_INTERVAL`). Un mouvement qui commence et finit entre deux vérifications passe inaperçu.
- **Désinscription :** chaque e-mail contient un lien qui désactive toutes les alertes du compte, sans connexion.

### Envois programmés

La même page `/alertes` permet de recevoir le cours d'une crypto par e-mail, par exemple « le cours du BTC tous les jours à 10:00 » ou « chaque lundi à 08:30 ». L'e-mail donne la valeur, rien de plus.

- **Heure locale :** l'heure est celle du fuseau horaire du navigateur au moment de la création, affiché à côté de chaque envoi. Elle suit les changements d'heure : 10:00 à Paris reste 10:00 en hiver comme en été.
- **Limite :** 3 envois par compte, en pause compris, avec la même adresse confirmée que les alertes.
- **Un seul e-mail :** les envois d'un compte prévus à la même heure partent dans un seul e-mail.
- **Retard :** les envois dus sont cherchés chaque minute (`PRICE_SCHEDULE_INTERVAL`). Un envoi en retard de plus d'une heure, par exemple après un arrêt du serveur, est sauté jusqu'à la prochaine échéance.
- **Désinscription :** chaque e-mail contient un lien vers `/desabonnement/envois` qui met en pause tous les envois du compte, sans toucher aux alertes.

---

## 🏗️ Architecture

```mermaid
graph TB
    Browser["🌐 Navigateur"]
    CoinGecko["API CoinGecko"]

    subgraph Docker["Docker Compose"]
        Nginx["⚙️ Nginx<br/>Reverse proxy"]
        Next["Next.js 16<br/>:3000"]
        FastAPI["FastAPI<br/>:4000"]
        PG[("PostgreSQL 15")]
    end

    Browser -->|"HTTPS"| Nginx
    Nginx -->|"/"| Next
    Nginx -->|"/api/ (REST)"| FastAPI
    Nginx -->|"/ws/ (WebSocket)"| FastAPI
    FastAPI --> PG
    FastAPI -->|"Cache de 30 s"| CoinGecko
```

**Routage en production :**

| Chemin public | Destination |
|---|---|
| `/` | Frontend Next.js |
| `/api/media/*` | Images du blog, lues par nginx dans le volume `blog_media` |
| `/api/*` | API FastAPI, préfixe `/api` retiré |
| `/ws/*` | WebSocket FastAPI, préfixe `/ws` retiré |

En local, le navigateur appelle directement l'API sur le port 4000.

**Fonctionnement du backend :**

- **Couches :** les `controllers` exposent les routes, les `services` portent la logique métier, les `repositories` accèdent à la base et les `clients` aux services externes.
- **Marché :** les réponses de CoinGecko sont gardées 30 s en mémoire. Tant qu'un client est connecté au WebSocket, l'API diffuse le top 20 toutes les 30 s.
- **Simulation :** seuls les ordres sont stockés. Les liquidités, les positions et les impôts sont recalculés à partir d'eux, avec des montants décimaux exacts. Une tâche de fond enregistre chaque heure la valeur du jour de chaque portefeuille.
- **Envois programmés :** chaque envoi garde son heure locale et son fuseau horaire ; le prochain envoi est calculé en UTC à la création, à la réactivation et après chaque envoi. Une tâche de fond cherche chaque minute les envois dus et n'appelle CoinGecko que s'il y en a. Un envoi est réservé avant que l'e-mail parte, donc jamais envoyé deux fois ; si l'e-mail échoue, il est retenté à la minute suivante, dans la limite d'une heure de retard.
- **Alertes :** une tâche de fond interroge CoinGecko sans cache, en un seul appel pour toutes les alertes actives, et aucun appel s'il n'y en a pas. Si CoinGecko est indisponible, la vérification est reportée : aucune alerte ne se déclenche sur un ancien prix. Si l'envoi d'un e-mail échoue, l'alerte est réessayée à la vérification suivante.

---

## 🛠️ Stack technique

### Frontend

| Technologie | Rôle |
|---|---|
| **Next.js 16** + React 19 | Framework principal (App Router) |
| **TypeScript 5** | Typage statique |
| **Redux Toolkit** | État global |
| **Tailwind CSS v4** | Styles, avec le design system Nocturne ([`nocturne.css`](frontend/app/styles/nocturne.css)) |
| **lightweight-charts** | Graphiques de prix et de portefeuille |
| **anime.js** | Animations de l'accueil et de la connexion |
| **@react-oauth/google** | Connexion avec Google |
| **Plausible** | Mesure d'audience, chargée seulement après consentement |
| **Vitest** + Testing Library | Tests |

### Backend

| Technologie | Rôle |
|---|---|
| **FastAPI** + Uvicorn | API asynchrone REST et WebSocket |
| **SQLModel** + SQLAlchemy async | ORM |
| **asyncpg** / **aiosqlite** | Pilotes PostgreSQL / SQLite (tests et lancement sans Docker) |
| **Alembic** | Migrations de base de données |
| **python-jose** + **bcrypt** | Tokens JWT et hachage des mots de passe |
| **google-auth** | Vérification des connexions Google |
| **httpx** | Appels à CoinGecko |
| **aiosmtplib** | Envoi des e-mails (alertes de prix, confirmation d'adresse, route de contact) |
| **pytest** + pytest-asyncio | Tests unitaires et d'intégration |

### Infrastructure

| Technologie | Rôle |
|---|---|
| **Docker** + Docker Compose | Conteneurisation |
| **Nginx** | Reverse proxy, HTTPS, en-têtes de sécurité, limites de débit |
| **PostgreSQL 15** | Base de données |
| **CircleCI** | Tests et déploiement |
| **SonarCloud** | Analyse de la qualité du code sur `dev` |
| **Let's Encrypt** | Certificats HTTPS |
| **Sentry** | Surveillance du site depuis l'extérieur et suivi des erreurs |
| **Healthchecks.io** | Surveillance des tâches de fond et des sauvegardes |

---

## 📁 Structure du projet

```
Crypto_News/
├── frontend/                    # Application Next.js
│   ├── app/
│   │   ├── (landing)/           # Accueil et connexion
│   │   ├── (public)/            # Blog, pages légales, liens reçus par e-mail
│   │   ├── (app)/               # Dashboard, heatmap, simulation, alertes, profil, paramètres
│   │   ├── components/          # Composants métier
│   │   ├── ui/                  # Composants d'interface réutilisables
│   │   ├── context/             # Thème, devise, consentement
│   │   ├── hooks/               # Hooks (useLogin, useRegistration…)
│   │   ├── lib/                 # Store Redux, appels API, auth, WebSocket, analytics
│   │   ├── providers/           # Providers de l'application
│   │   ├── styles/              # Design system Nocturne
│   │   ├── types/               # Types partagés
│   │   └── utils/               # Fonctions utilitaires
│   ├── __tests__/               # Tests Vitest
│   └── public/                  # Fichiers statiques
│
├── backend/                     # API FastAPI
│   ├── app/
│   │   ├── controllers/         # Routes (auth, markets, simulation, alerts, symbols…)
│   │   ├── services/            # Logique métier, dont simulation/, alerts/ et email/
│   │   ├── repositories/        # Accès à la base de données
│   │   ├── clients/             # CoinGecko, Google
│   │   ├── models/              # Tables SQLModel
│   │   ├── schemas/             # Schémas Pydantic
│   │   ├── auth/                # Service de tokens JWT
│   │   ├── dependencies/        # Dépendances FastAPI (utilisateur connecté)
│   │   ├── core/                # Configuration
│   │   └── db/                  # Session de base de données
│   ├── alembic/                 # Migrations
│   └── tests/                   # Tests unit/ et integration/
│
├── nginx/
│   ├── nginx.conf               # Production
│   └── nginx.local.conf         # Développement
├── backup/                      # Sauvegarde et restauration de la base et des images
├── .circleci/                   # Pipeline CI/CD (config.yml, jobs/, env/)
├── docker-compose-dev.yml
├── docker-compose-prod.yml
└── sonar-project.properties
```

---

## 🚀 Installation

### Prérequis

- [Docker](https://www.docker.com/get-started) avec Docker Compose v2
- Ports libres : 80, 3000, 4000 et 5432

### 1. Cloner le dépôt

```bash
git clone https://github.com/Abdel1117/Crypto_News.git
cd Crypto_News
```

### 2. Créer les fichiers d'environnement

Les fichiers `.env` ne sont pas versionnés. Il en faut deux.

`.env` à la racine, pour Docker Compose et le backend :

```env
ENV=development

# Nginx attend ces deux ports : ne pas les changer sans adapter sa configuration.
PORT_FRONT=3000
PORT_BACK=4000

DB_HOST=db
DB_PORT=5432
DB_USER=postgres
DB_PASSWORD=change-me
DB_NAME=crypto_news

JWT_SECRET_KEY=change-me
JWT_ALGORITHM=HS256
JWT_EXPIRATION_MINUTES=15
JWT_REFRESH_EXPIRATION_DAYS=7

CORS_ORIGINS=http://localhost:3000,http://localhost

# Facultatifs
API_KEY_COINGECKO=
GOOGLE_CLIENT_ID=

# Facultatifs : sans SMTP_HOST ni SMTP_USER, les alertes de prix et les envois programmés sont indisponibles.
SMTP_HOST=
SMTP_PORT=587
SMTP_USER=
SMTP_PASSWORD=
SMTP_FROM=
```

`frontend/.env`, pour le frontend :

```env
NEXT_PUBLIC_API_BACK_END=http://localhost:4000
NEXT_PUBLIC_WS_BACK_END=ws://localhost:4000

# Facultatif
NEXT_PUBLIC_GOOGLE_CLIENT_ID=
```

> En local, garder l'API sur `http://localhost:4000`. Le cookie de session est lié au chemin `/auth` : en passant par `http://localhost/api`, le navigateur ne l'enverrait pas et la session ne pourrait pas être renouvelée.

### 3. Lancer le projet

```bash
docker compose -f docker-compose-dev.yml up --build
```

Au démarrage, le backend applique les migrations puis crée les tables manquantes : aucune commande supplémentaire n'est nécessaire.

| Service | URL |
|---|---|
| Application | http://localhost:3000 |
| Application via Nginx | http://localhost |
| API | http://localhost:4000 |
| Documentation de l'API (Swagger) | http://localhost:4000/docs |

### Variables d'environnement

| Variable | Fichier | Rôle |
|---|---|---|
| `ENV` | `.env` | `development` en local, exactement `production` sur le serveur. Seule cette valeur active le cookie `Secure` et le contrôle de `JWT_SECRET_KEY`. |
| `DB_*` | `.env` | Connexion à PostgreSQL. |
| `DATABASE_URL` | `.env` | Facultative. URL complète qui remplace les `DB_*`. |
| `JWT_*` | `.env` | Clé de signature et durées de vie des tokens. |
| `CORS_ORIGINS` | `.env` | Origines autorisées à appeler l'API, séparées par des virgules. |
| `API_KEY_COINGECKO` | `.env` | Facultative. Clé CoinGecko du plan Demo. Sans clé, l'API utilise le quota public, plus bas. |
| `GOOGLE_CLIENT_ID` | `.env` | Facultative. Identifiant OAuth Google. Sans lui, la connexion Google est indisponible. |
| `NEXT_PUBLIC_GOOGLE_CLIENT_ID` | `frontend/.env` | Facultative. Même valeur que `GOOGLE_CLIENT_ID`. |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD` | `.env` | Facultatives. Serveur d'envoi des e-mails, connexion en STARTTLS. Sans `SMTP_HOST` ni `SMTP_USER`, les alertes de prix et les envois programmés sont indisponibles. |
| `SMTP_FROM` | `.env` | Facultative. Expéditeur affiché, par exemple `Crypto-Explorer <alertes@crypto-explorer.fr>` : `SMTP_USER` par défaut. |
| `SMTP_RECIPIENT` | `.env` | Facultative. Destinataire de `POST /contact/send`, une route que l'interface n'appelle pas pour l'instant. |
| `APP_PUBLIC_URL` | `.env` | Facultative. URL du site dans les liens des e-mails : la première valeur de `CORS_ORIGINS` par défaut. |
| `PRICE_ALERT_INTERVAL` | `.env` | Facultative. Secondes entre deux vérifications des alertes : 600 par défaut, 0 pour désactiver. Chaque vérification coûte un appel CoinGecko par tranche de 250 cryptos suivies, soit environ 4 300 appels par mois à 600 s, sur les 10 000 du plan Demo. |
| `PRICE_SCHEDULE_INTERVAL` | `.env` | Facultative. Secondes entre deux recherches des envois programmés dus : 60 par défaut, 0 pour désactiver. CoinGecko n'est appelé que lorsqu'un envoi est dû, un appel pour tous les envois de la minute. |
| `BACKUP_DIR` | `.env` | Facultative, production. Dossier des sauvegardes sur le serveur : `/var/backups/crypto-explorer` par défaut (voir [Sauvegardes](#sauvegardes)). |
| `BACKUP_KEEP_DAYS` | `.env` | Facultative, production. Nombre de jours de conservation des sauvegardes : 14 par défaut. |
| `SIM_SNAPSHOT_INTERVAL` | `.env` | Facultative. Secondes entre deux enregistrements de la valeur des portefeuilles : 3600 par défaut, 0 pour désactiver. |
| `SENTRY_DSN` | `.env` | Facultative, production. Adresse du projet Sentry `crypto-explorer-api`, où l'API envoie ses erreurs (voir [Suivi des erreurs](#suivi-des-erreurs)). Sans elle, rien n'est envoyé. Les tests l'ignorent toujours. |
| `HEALTHCHECK_PRICE_ALERTS_URL`, `HEALTHCHECK_PRICE_SCHEDULES_URL`, `HEALTHCHECK_SNAPSHOTS_URL`, `HEALTHCHECK_BACKUP_URL` | `.env` | Facultatives, production. Adresses données par Healthchecks.io, une par tâche (voir [Surveillance](#surveillance)). Sans adresse, la tâche n'est pas surveillée. Ne pas les publier : qui les connaît peut envoyer de faux signaux. |
| `NEXT_PUBLIC_API_BACK_END` | `frontend/.env` | URL de l'API vue par le navigateur. |
| `API_INTERNAL_URL` | `docker-compose-*.yml` | URL de l'API vue par le serveur Next (pages du blog), déjà réglée sur `http://backend:${PORT_BACK}`. Sans Docker, `NEXT_PUBLIC_API_BACK_END` sert de valeur par défaut. |
| `NEXT_PUBLIC_WS_BACK_END` | `frontend/.env` | URL du WebSocket vue par le navigateur. |
| `NEXT_PUBLIC_APP_URL` | `frontend/.env` | Facultative. URL publique du site pour les métadonnées : `http://localhost:3000` par défaut. |
| `NEXT_PUBLIC_SENTRY_DSN` | `frontend/.env` | Facultative, production. Adresse du projet Sentry `crypto-explorer-web`, pour les erreurs du navigateur et du serveur Next. Lue au build. |
| `SENTRY_AUTH_TOKEN` | `frontend/.env` | Facultative, serveur seulement. Jeton qui envoie les source maps à Sentry pendant le build, pour des erreurs lisibles. Ne jamais le committer. |
| `NEXT_PUBLIC_PLAUSIBLE_DOMAIN` | `frontend/.env` | Facultative. Domaine Plausible. Sans lui, aucune mesure d'audience. |

### Lancer sans Docker

Pour le backend, avec Python 3.11 ou plus récent :

```bash
cd backend
python -m venv .venv
source .venv/bin/activate        # Windows : .venv\Scripts\activate
pip install -r requirements.txt
alembic upgrade head
uvicorn app.main:app --reload --port 4000
```

Sans Docker, l'application ne lit pas le fichier `.env` : les variables doivent être définies dans le shell. Sans `DB_*` ni `DATABASE_URL`, l'API utilise une base SQLite dans `backend/app/data/database.db`.

Pour le frontend, avec Node.js 22 et le fichier `frontend/.env` décrit plus haut :

```bash
cd frontend
npm ci
npm run dev
```

---

## 🔌 API

La documentation complète est générée par Swagger sur http://localhost:4000/docs.

| Préfixe | Routes | Accès |
|---|---|---|
| `/auth` | `POST /register`, `/login`, `/google`, `/refresh`, `/logout`, `/email-verification/confirm` | Public |
| `/auth` | `GET /me`, `POST /email-verification` | Connecté |
| `/alerts` | `GET` et `POST` sur le préfixe, `PATCH/DELETE /{id}` | Connecté |
| `/alerts` | `POST /unsubscribe` (avec le jeton du lien reçu par e-mail) | Public |
| `/price-schedules` | `GET` et `POST` sur le préfixe, `PATCH/DELETE /{id}` | Connecté |
| `/price-schedules` | `POST /unsubscribe` (avec le jeton du lien reçu par e-mail) | Public |
| `/markets` | `GET` sur le préfixe, `GET /markets_view`, `/get_ohlc`, `/get_top_winners_losers`, `/coin`, `/exchange-rate` | Public |
| `/markets` | WebSocket `/ws` | Public |
| `/symbols` | `GET` sur le préfixe, `GET /search` | Public |
| `/trending` | `GET` sur le préfixe | Public |
| `/blog` | `GET /articles`, `/articles/{slug}`, `/articles/{id}/related`, `/articles/{id}/comments` | Public |
| `/blog` | `GET /articles/{id}/me`, `PUT/DELETE /articles/{id}/like` et `/favorite`, `POST /articles/{id}/comments`, `DELETE /comments/{id}`, `GET /favorites`, `/recommendations` | Connecté |
| `/blog` | `GET/POST /manage/articles`, `GET/PATCH/DELETE /manage/articles/{id}`, `POST /manage/images` | Éditeur, Admin |
| `/admin` | `GET /users`, `PATCH /users/{id}/role` | Admin |
| `/simulation` | `GET /countries` | Public |
| `/simulation` | `GET/POST/PATCH /portfolio`, `POST /portfolio/reset`, `GET /quotes`, `GET/POST /trades` | Connecté |
| `/contact` | `POST /send` | Public |
| `/health` | `GET` sur le préfixe : 200 si la base répond, 503 sinon | Public |

---

## 🧪 Tests et qualité

### Frontend

```bash
cd frontend
npm ci
npm test               # Mode watch
npm run coverage       # Une exécution, avec rapport de couverture
npm run type-check     # TypeScript
npm run lint           # ESLint
```

### Backend

```bash
cd backend
pip install -r requirements.txt
pytest tests           # Tests unitaires et d'intégration
pytest tests --cov     # Avec couverture
```

Les tests backend utilisent SQLite : ils ne demandent ni Docker ni PostgreSQL.

---

## 🔄 CI/CD

Chaque évolution part d'une branche créée depuis `dev`, y revient par pull request, puis `dev` est fusionnée dans `prod` pour déployer.

| Branche | Jobs CircleCI |
|---|---|
| Branches de travail | Tests frontend et backend |
| `dev` | Tests, puis analyse SonarCloud |
| `prod` | Tests, puis déploiement |

Le déploiement se connecte au VPS en SSH, récupère la branche `prod`, puis reconstruit et relance les conteneurs avec `docker-compose-prod.yml`.

Le fichier [`.circleci/config.yml`](.circleci/config.yml) assemble le pipeline à partir de `jobs/` et de `env/` selon la branche. L'option *Dynamic config* doit être activée dans les paramètres du projet CircleCI.

---

## 🔐 Sécurité

**Sessions**

- **Access token :** JWT de 15 minutes par défaut, gardé uniquement en mémoire côté client.
- **Refresh token :** JWT de 7 jours par défaut, renouvelé à chaque rafraîchissement, dans un cookie `HttpOnly`, `SameSite=Strict` et `Secure` en production. Ce cookie est limité au chemin des routes d'authentification : `/auth` en local, `/api/auth` en production.
- **Déconnexion :** elle invalide tous les tokens de l'utilisateur grâce à un numéro de version (`token_version`).

**Comptes**

- **Mots de passe :** hachés avec bcrypt, de 8 caractères minimum et 72 octets maximum.
- **Connexion :** même message d'erreur et hachage systématique, pour ne pas révéler les e-mails inscrits.
- **Liens reçus par e-mail :** signés, limités à une seule action et incapables d'ouvrir une session. L'action se fait au clic sur la page, pas à son ouverture, car des antivirus de messagerie ouvrent les liens d'eux-mêmes.
- **Clé de signature :** en production, l'API refuse de démarrer si `JWT_SECRET_KEY` est la valeur par défaut ou fait moins de 32 caractères.

**API et réseau**

- **CORS :** géré par FastAPI à partir de `CORS_ORIGINS`.
- **HTTPS :** redirection automatique, HSTS et en-têtes de sécurité appliqués par Nginx.
- **Limites par IP dans Nginx :**

| Routes | Limite |
|---|---|
| Authentification | 10 requêtes par minute |
| Rafraîchissement du token | 30 requêtes par minute |
| Contact | 3 requêtes par minute |
| Reste de l'API | 10 requêtes par seconde |

---

## 🌍 Production

### Prérequis

- Un serveur avec Docker et Docker Compose v2.
- Un certificat Let's Encrypt dans `/etc/letsencrypt/live/crypto-explorer.fr/`.
- Pour un autre domaine, adapter `server_name`, les redirections et les chemins de certificat dans [`nginx/nginx.conf`](nginx/nginx.conf).

### Configuration

Reprendre les fichiers de l'installation et changer ces valeurs :

`.env`

```env
ENV=production
DB_PASSWORD=<mot de passe robuste>
JWT_SECRET_KEY=<valeur aléatoire d'au moins 32 caractères>
CORS_ORIGINS=https://crypto-explorer.fr
```

`frontend/.env`

```env
NEXT_PUBLIC_API_BACK_END=https://crypto-explorer.fr/api
NEXT_PUBLIC_WS_BACK_END=wss://crypto-explorer.fr/ws
NEXT_PUBLIC_APP_URL=https://crypto-explorer.fr
NEXT_PUBLIC_PLAUSIBLE_DOMAIN=crypto-explorer.fr
```

Pour générer la clé JWT :

```bash
openssl rand -base64 48
```

Les variables `NEXT_PUBLIC_*` sont intégrées au moment du build : il faut reconstruire l'image du frontend après les avoir modifiées.

### Lancement

```bash
docker compose -f docker-compose-prod.yml up --build -d
```

Les migrations s'appliquent au démarrage du backend. Une fusion dans `prod` déclenche ce déploiement automatiquement via CircleCI.

Pour nommer le premier admin du blog :

```bash
docker compose -f docker-compose-prod.yml exec backend python -m app.scripts.set_role vous@exemple.com admin
```

### Sauvegardes

Le service `db-backup` sauvegarde la base et les images du blog à son démarrage, puis toutes les 24 heures. Il démarre avec les autres services : il n'y a rien à lancer.

- **Emplacement :** `/var/backups/crypto-explorer` sur le serveur (`BACKUP_DIR`), hors du dossier du projet : supprimer ou recloner le projet ne les efface pas.
- **Fichiers :** `db-<date>.dump` (base, format de `pg_dump`) et `media-<date>.tar.gz` (images du blog), datés en UTC, par exemple `db-20261209-030000.dump`. Ils contiennent les e-mails et les mots de passe hachés des comptes : seul root peut les lire.
- **Conservation :** 14 jours (`BACKUP_KEEP_DAYS`). Les anciennes sauvegardes ne sont supprimées qu'après une sauvegarde réussie : si les sauvegardes échouent, les précédentes restent.
- **Contrôle :** chaque dump est relu avant d'être gardé. `docker compose -f docker-compose-prod.yml ps` affiche `db-backup` en `unhealthy` quand la dernière sauvegarde réussie a plus de 26 heures, et `docker compose -f docker-compose-prod.yml logs db-backup` montre chaque passage. Avec `HEALTHCHECK_BACKUP_URL`, un e-mail prévient quand une sauvegarde manque (voir [Surveillance](#surveillance)).

> Ces sauvegardes restent sur le serveur : elles protègent d'une erreur (suppression, migration ratée, `docker compose down -v`), pas de la perte du serveur. Pour cela, il faut aussi en garder une copie ailleurs.

Lister les sauvegardes, ou en faire une tout de suite (par exemple avant une opération risquée) :

```bash
docker compose -f docker-compose-prod.yml exec db-backup ls -lh /backups
docker compose -f docker-compose-prod.yml exec db-backup sh /scripts/backup.sh
```

Restaurer, depuis le dossier du projet sur le serveur :

```bash
docker compose -f docker-compose-prod.yml stop backend
docker compose -f docker-compose-prod.yml run --rm db-restore db-20261209-030000.dump media-20261209-030000.tar.gz
docker compose -f docker-compose-prod.yml start backend
```

La restauration remplace les données actuelles : tout ce qui a été écrit depuis la sauvegarde est perdu. Le fichier d'images est facultatif. La restauration vérifie les deux fichiers avant de commencer, refuse de démarrer tant que le backend est connecté à la base, et s'exécute en une seule transaction : en cas d'erreur, la base reste telle qu'elle était. Au redémarrage, le backend applique les migrations plus récentes que la sauvegarde.

### Surveillance

Deux services gratuits préviennent par e-mail quand quelque chose ne marche plus. Ils tournent hors du serveur : ils préviennent donc aussi quand c'est lui qui tombe, et une panne du SMTP du site ne les empêche pas d'écrire.

- **Le site répond-il ?** Sentry ouvre `https://crypto-explorer.fr/health` chaque minute. Cette page interroge l'API, qui interroge la base : une seule adresse teste le nom de domaine, le certificat, nginx, Next, l'API et PostgreSQL.
- **Les tâches de fond tournent-elles ?** Les alertes de prix, les envois programmés, les valeurs des portefeuilles et les sauvegardes envoient un signal à Healthchecks.io après chaque passage réussi. Quand les signaux s'arrêtent, il envoie un e-mail. Une erreur passagère, de CoinGecko par exemple, ne déclenche rien.

À savoir :

- Une panne du SMTP n'est vue que lorsqu'un e-mail doit partir.
- `/health` passe directement de Next à l'API : une panne limitée au relais `/api` de nginx (connexion et prix en panne, pages affichées) n'est pas vue.
- Docker ne redémarre pas un backend bloqué, il l'affiche en `unhealthy` dans `docker compose -f docker-compose-prod.yml ps`. Pour le relancer : `docker compose -f docker-compose-prod.yml restart backend`.
- Un certificat expiré est signalé le jour où il expire, pas avant.

**1. Healthchecks.io :** créer un compte, puis une tâche (« check ») par ligne, avec une période simple.

| Tâche | Variable | Période | Tolérance (« grace time ») |
|---|---|---|---|
| Alertes de prix | `HEALTHCHECK_PRICE_ALERTS_URL` | 10 minutes | 25 minutes |
| Envois programmés | `HEALTHCHECK_PRICE_SCHEDULES_URL` | 1 minute | 15 minutes |
| Valeurs des portefeuilles | `HEALTHCHECK_SNAPSHOTS_URL` | 1 heure | 2 heures |
| Sauvegardes | `HEALTHCHECK_BACKUP_URL` | 1 jour | 2 heures |

Copier l'adresse de chaque tâche (`https://hc-ping.com/…`) dans le `.env` du serveur, puis relancer les services. nginx est relancé aussi : il garde sinon l'ancienne adresse interne du backend.

```bash
docker compose -f docker-compose-prod.yml up -d
docker compose -f docker-compose-prod.yml restart nginx
```

**Vérifier ensuite que les quatre tâches passent au vert** en quelques minutes : chacune envoie un signal au démarrage. Une tâche qui n'a jamais reçu de signal n'envoie jamais d'e-mail, donc elle ne surveille rien. Dans ce cas, vérifier son adresse et les logs du backend ou de `db-backup` ; sans SMTP, les alertes et les envois programmés ne démarrent pas.

Les périodes correspondent aux intervalles par défaut : si vous changez `PRICE_ALERT_INTERVAL`, `PRICE_SCHEDULE_INTERVAL` ou `SIM_SNAPSHOT_INTERVAL`, changez aussi la période de la tâche.

**2. Sentry :** une fois `/health` en ligne, créer une organisation en choisissant la région **UE** (ce choix est définitif), puis :

- un moniteur de disponibilité sur `https://crypto-explorer.fr/health`, chaque minute, en panne après 3 échecs de suite ;
- une règle d'alerte qui envoie un e-mail quand ce moniteur signale une panne. **Sans cette règle, Sentry n'envoie rien.**

**3. Essayer chaque alerte une fois :** une alerte jamais reçue n'est pas une alerte qui marche.

- Sentry : créer d'abord le moniteur sur une adresse qui n'existe pas (`https://crypto-explorer.fr/test-surveillance`), attendre l'e-mail, puis corriger l'adresse.
- Healthchecks.io : créer une tâche d'essai avec une période et une tolérance d'une minute, ouvrir son adresse une fois dans le navigateur, attendre l'e-mail, puis la supprimer.

Au démarrage en production, le backend liste dans ses logs les variables de surveillance qui manquent.

Les logs des conteneurs sont limités à 30 Mo par service. Pour les lire : `docker compose -f docker-compose-prod.yml logs --tail 100 backend`.

### Suivi des erreurs

Les erreurs de l'API, du navigateur et du serveur Next arrivent dans Sentry, regroupées, avec la ligne de code en cause. Une nouvelle erreur envoie un e-mail.

- **Seulement les erreurs :** ni suivi des performances, ni enregistrement des sessions, ni logs.
- **Pas de données personnelles :** ni en-têtes, ni cookies, ni contenu des formulaires, ni adresse IP, ni paramètres d'URL (les liens reçus par e-mail portent un jeton). Les adresses e-mail présentes dans un message d'erreur sont remplacées par `[email]`. Le filtre est dans [`monitoring.py`](backend/app/core/monitoring.py) et [`scrub.ts`](frontend/app/lib/monitoring/scrub.ts).
- **Une même erreur de l'API est envoyée au plus une fois par heure,** pour ne pas épuiser les 5 000 erreurs par mois de l'offre gratuite.
- **Rien n'est déposé dans le navigateur :** le suivi ne demande donc pas de consentement. Il est décrit dans la politique de confidentialité.

Mise en place, sur le serveur :

1. Lire les deux adresses (DSN) dans Sentry, dans les réglages de chaque projet (**Client Keys (DSN)**), ou avec `sentry dsn list none-zcz/crypto-explorer-api` et `sentry dsn list none-zcz/crypto-explorer-web`.
2. Créer un jeton d'organisation dans Sentry (**Settings > Developer Settings > Organization Tokens**).
3. Ajouter `SENTRY_DSN` dans `.env`, puis `NEXT_PUBLIC_SENTRY_DSN` et `SENTRY_AUTH_TOKEN` dans `frontend/.env`.
4. Reconstruire et relancer : `docker compose -f docker-compose-prod.yml up -d --build`, puis `docker compose -f docker-compose-prod.yml restart nginx`.

Sans `SENTRY_AUTH_TOKEN`, le site fonctionne, mais les erreurs du navigateur montrent du code minifié, illisible.

---

## 📄 Licence

Ce projet est sous licence **MIT**.

---

<div align="center">

Fait avec ❤️ par [Abdel1117](https://github.com/Abdel1117)

</div>
