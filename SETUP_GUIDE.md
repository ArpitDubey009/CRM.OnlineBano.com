# OnlineBanoCRM — Step-by-Step Setup on Your PC (with a real database)

This guide gets the full CRM running on your own computer, connected to a **real MariaDB database**, so you can use it and inspect the actual data. Written for **Windows** (macOS/Linux notes included).

> ⏱️ Total time: ~10–15 minutes (mostly waiting for installs).

---

## What you'll end up with

- The CRM running at **http://localhost:4000**
- A real **MariaDB** database named `onlinebanocrm` (21 tables, 310 demo leads)
- A way to open that database in a tool and see/query the live data

---

## STEP 0 — Install the two prerequisites

### A) Node.js (version 20 or newer)
1. Go to **https://nodejs.org**
2. Download the **LTS** installer (Windows `.msi`).
3. Run it, click **Next** through the defaults, finish.
4. Verify: open **PowerShell** (press `Win`, type `powershell`, Enter) and run:
   ```powershell
   node -v
   ```
   You should see `v20.x` or higher.

### B) Docker Desktop (runs the database for you — easiest option)
1. Go to **https://www.docker.com/products/docker-desktop/**
2. Download **Docker Desktop for Windows** and install it.
3. If it asks to enable **WSL2**, accept and restart your PC if prompted.
4. Launch **Docker Desktop** and wait until it says **"Engine running"** (bottom-left, green).
5. Verify in PowerShell:
   ```powershell
   docker -v
   ```

> 💡 **No Docker?** Skip B and use **Option 2** in Step 2 (install MariaDB yourself). Docker is the easy path.

---

## STEP 1 — Download & extract the project

1. Download **`OnlineBanoCRM-local.zip`** (provided in this chat).
2. Right-click it → **Extract All…** → choose a simple folder, e.g. **`C:\OnlineBanoCRM`**.
3. You should now have a folder like `C:\OnlineBanoCRM` containing `package.json`, `docker-compose.yml`, `api\`, `web\`, etc.
4. Open that folder in PowerShell:
   ```powershell
   cd C:\OnlineBanoCRM
   ```
   *(If you extracted to a subfolder, `cd` into the folder that contains `package.json`.)*

---

## STEP 2 — Start the real database

### Option 1 — Docker (recommended)
In the same PowerShell window:
```powershell
docker compose up -d
```
This downloads MariaDB and starts it in the background on port **3306**. Wait ~15–30 seconds. Check it's healthy:
```powershell
docker ps
```
You should see a container named **`obcrm-db`** with status `Up (healthy)`.

### Option 2 — Install MariaDB yourself (no Docker)
1. Download **MariaDB Server** from https://mariadb.org/download/ and install it (remember the root password you set).
2. Open a MariaDB/MySQL prompt and run:
   ```sql
   CREATE DATABASE onlinebanocrm CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
   CREATE USER 'obcrm'@'%' IDENTIFIED BY 'obcrm_dev_pass';
   GRANT ALL PRIVILEGES ON onlinebanocrm.* TO 'obcrm'@'%';
   FLUSH PRIVILEGES;
   ```
3. Make sure it's listening on port **3306**.

---

## STEP 3 — Install, set up, and run the app

In PowerShell (inside the project folder), run these **one at a time**:

```powershell
npm install
```
*(installs dependencies — takes ~1 minute)*

```powershell
npm run local
```
This single command automatically:
1. Creates `api\.env` with fresh secret keys
2. Waits for the database to be ready
3. Creates all **21 tables** (migrations)
4. Loads **demo data** (2 companies, 310 leads, 6 users)
5. Builds the app and **starts the server**

When you see it listening on port 4000, open your browser to:

### 👉 http://localhost:4000

> 🔁 To start it again later: `npm start` (database must be running: `docker compose up -d`).

---

## STEP 4 — Log in

| Role | Username | Password |
|---|---|---|
| **SuperAdmin** (see all companies) | `superadmin` | `SuperAdmin@123` |
| **Admin** — Sharma Electronics | `admin` | `Admin@12345` |
| **Admin** — Verma Interiors | `admin2` | `Admin@12345` |
| **Employee** | `priya` / `rahul` / `amit` / `neha_e` | `Employee@123` |

Start with **`admin` / `Admin@12345`**.

---

## STEP 5 — Connect to the database and check the real data

This is the "see it in real life" part. Use any database tool. Your connection details are:

| Setting | Value |
|---|---|
| **Host** | `127.0.0.1` (or `localhost`) |
| **Port** | `3306` |
| **Database** | `onlinebanocrm` |
| **Username** | `obcrm` |
| **Password** | `obcrm_dev_pass` |

### Easy free tool: DBeaver
1. Download **DBeaver Community** from https://dbeaver.io/download/ and install.
2. Open DBeaver → **New Database Connection** (plug icon, top-left).
3. Choose **MariaDB** (or MySQL) → Next.
4. Fill in: Server `localhost`, Port `3306`, Database `onlinebanocrm`, Username `obcrm`, Password `obcrm_dev_pass`.
5. Click **Test Connection** (it may download a driver the first time — allow it) → **Finish**.
6. Expand the connection → **Tables**. You'll see all 21 tables (`leads`, `users`, `tenants`, …). Double-click `leads` → **Data** tab to browse the 310 real rows.

*(HeidiSQL, MySQL Workbench, or TablePlus work the same way with the details above.)*

### Or use the command line (Docker)
```powershell
docker exec -it obcrm-db mariadb -u obcrm -pobcrm_dev_pass onlinebanocrm
```
Then try:
```sql
SHOW TABLES;
SELECT COUNT(*) FROM leads;                 -- 310
SELECT name, phone, status FROM leads LIMIT 10;
SELECT username, role FROM users;
```
Type `exit` to leave.

### Prove it's live (UI ↔ database)
1. In the CRM (http://localhost:4000), add a new lead or change a lead's status.
2. In DBeaver, re-run `SELECT name, status FROM leads ORDER BY id DESC LIMIT 5;`
3. You'll see your change in the database immediately. That's the real, working system. ✅

---

## Everyday commands

| Action | Command |
|---|---|
| Start the app | `npm start` |
| Start the database | `docker compose up -d` |
| Stop the database (keeps data) | `docker compose down` |
| Stop **and wipe** the database | `docker compose down -v` |
| Rebuild after code changes | `npm run build` |
| Run the 50-check test suite | `cd api` then `node test/smoke.mjs` |

Your data **persists** in the Docker volume `obcrm_db` even after `docker compose down` — only `down -v` deletes it.

---

## Troubleshooting

| Problem | Fix |
|---|---|
| `ECONNREFUSED 127.0.0.1:3306` | Database isn't up. Run `docker compose up -d`, wait 20s, retry `npm run local`. |
| Port **3306** already used | You already run MySQL locally. Either use it (Step 2 Option 2) or change `docker-compose.yml` to `"3307:3306"` and set `DB_PORT=3307` in `api\.env`. |
| Port **4000** already used | Set `PORT=4100` in `api\.env`, then `npm start`. |
| `docker` not recognized | Docker Desktop isn't running — open it and wait for "Engine running". |
| Login says `RATE_LIMITED` | Wait 1 minute (10 attempts/min by design), then retry. |
| `argon2` install error | Safe to ignore — it falls back to `bcryptjs` automatically. |

---

## Before using it for real (important)

- **Change the demo passwords** (Settings → employees; SuperAdmin → clients).
- The database password `obcrm_dev_pass` is a **development default** — set a strong `DB_PASS` in `api\.env` (and matching DB user) for anything beyond local testing.
- For a public/production deployment, set `NODE_ENV=production`, put it behind **HTTPS**, set `COOKIE_SECURE=true`, and your domain in `APP_URL`. See the v2.0 plan's deployment checklist.
- The 310 leads are **demo data** — delete them once you're ready to load your own.

---

**Connection cheat-sheet:** `localhost:3306` · db `onlinebanocrm` · user `obcrm` · pass `obcrm_dev_pass` · app `http://localhost:4000`
