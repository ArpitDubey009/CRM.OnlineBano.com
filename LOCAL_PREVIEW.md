# Run OnlineBanoCRM locally

Get the full CRM (SPA + API + MariaDB) running on your own machine at **http://localhost:4000**.

## Prerequisites

- **Node.js ≥ 20** — https://nodejs.org (LTS)
- **Docker Desktop** (easiest way to run the database) — https://docker.com/products/docker-desktop
  - *No Docker?* Install MariaDB 10.6+ / MySQL 8 yourself, then create the DB and user:
    ```sql
    CREATE DATABASE onlinebanocrm CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
    CREATE USER 'obcrm'@'%' IDENTIFIED BY 'obcrm_dev_pass';
    GRANT ALL PRIVILEGES ON onlinebanocrm.* TO 'obcrm'@'%';
    FLUSH PRIVILEGES;
    ```

## Quick start (3 commands)

```bash
npm install          # install dependencies (~1 min)
docker compose up -d # start MariaDB in the background
npm run local        # setup (.env + migrate + seed + build) then start
```

Open **http://localhost:4000** and log in:

| Role | Username | Password |
|---|---|---|
| SuperAdmin | `superadmin` | `SuperAdmin@123` |
| Admin — Sharma Electronics | `admin` | `Admin@12345` |
| Admin — Verma Interiors (T-3 expiry alert demo) | `admin2` | `Admin@12345` |
| Employee | `priya` / `rahul` / `amit` / `neha_e` | `Employee@123` |

`npm run local` is idempotent — run it any time; it never overwrites your `api/.env`, re-applies only new migrations, and skips seeding if data exists.

## What the setup script does

1. Creates `api/.env` from the template with **fresh random secrets** (JWT, AES vault key) — skipped if the file exists
2. Waits for the database (up to 60 s while Docker initializes)
3. Applies migrations (21 tables) and seeds demo data (2 tenants, 310 leads, 6 users)
4. Builds `shared` → `api` → `web`
5. Starts Express on port 4000 serving the SPA **and** `/api/v1`, with the job worker + scheduler in-process

## Everyday commands

```bash
npm start            # run (after setup)
npm run dev:api      # API with hot reload (tsx watch)
npm run dev:web      # Vite dev server on :5173, proxies /api → :4000
npm run build        # rebuild everything
npm test             # unit tests
cd api && node test/smoke.mjs   # 50-check live smoke suite (server must be running)
docker compose down  # stop the database (data persists in the volume)
docker compose down -v  # stop AND wipe the database
```

## Configuration

All config lives in `api/.env` (created on first setup). Useful knobs:

| Variable | Default | Meaning |
|---|---|---|
| `PORT` | `4000` | HTTP port |
| `DB_HOST` / `DB_PORT` | `127.0.0.1:3306` | Database address |
| `LOGIN_RATE_PER_MIN` | `10` | Login attempts per IP per minute |
| `WORKERS_ENABLED` | `true` | In-process job worker + cron scheduler |
| `SMTP_HOST` … | empty | Real email sending (empty = logged to console) |
| `META_APP_SECRET` | demo value | Real Meta webhook signature verification |

For a real deployment set `NODE_ENV=production`, `COOKIE_SECURE=true` (behind HTTPS), strong `DB_PASS`, and your domain in `APP_URL`. See the v2.0 plan's deployment section for the full checklist.

## Troubleshooting

- **`ECONNREFUSED 127.0.0.1:3306`** — the DB isn't up: `docker compose up -d`, wait ~15 s, re-run `npm run local`.
- **Port 3306 already used** — you already run MySQL locally: either use it (create DB/user above) or change the mapping in `docker-compose.yml` to `"3307:3306"` and set `DB_PORT=3307` in `api/.env`.
- **Port 4000 already used** — set `PORT=4100` in `api/.env`.
- **argon2 install fails** — it's optional; the app falls back to bcryptjs automatically.
- **Login says RATE_LIMITED** — wait a minute (10 attempts/min/IP by design), or raise `LOGIN_RATE_PER_MIN`.
- **Windows** — everything works in PowerShell; Docker Desktop needs WSL2 enabled.
