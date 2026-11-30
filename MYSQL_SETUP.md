# Run OnlineBanoCRM with your own MySQL (no Docker needed)

You already installed MySQL — this guide uses it directly. **Skip Docker entirely.**

> ✅ Your database schema is written for **MySQL 8 / MariaDB 11** compatibility.
> ⚠️ **MySQL must be 8.0 or newer.** MySQL 5.7 will fail (the job queue uses `FOR UPDATE SKIP LOCKED`).

---

## STEP 1 — Check your MySQL version

### ⚠️ If you see `'mysql' is not recognized as an internal or external command`

**This does NOT mean MySQL is missing.** It means the MySQL `bin` folder isn't in your Windows PATH. Fix it one of these ways:

**Way 1 — Use the Start Menu shortcut (no commands needed)**
Press `Win`, type **MySQL Command Line Client**, open it, enter your root password. This works regardless of PATH.

**Way 2 — Find mysql.exe and use its full path**
In Command Prompt:
```cmd
dir /s /b "C:\Program Files\mysql.exe"
```
If nothing is found, try:
```cmd
dir /s /b "C:\Program Files (x86)\mysql.exe"
dir /s /b "C:\mysql.exe"
```
You'll get a path like `C:\Program Files\MySQL\MySQL Server 8.4\bin\mysql.exe`. Use it in quotes:
```cmd
"C:\Program Files\MySQL\MySQL Server 8.4\bin\mysql.exe" --version
```

**Way 3 — Add MySQL to PATH permanently (recommended)**
In **PowerShell**, auto-find and add it:
```powershell
$exe = Get-ChildItem "C:\Program Files","C:\Program Files (x86)" -Filter mysql.exe -Recurse -ErrorAction SilentlyContinue | Select-Object -First 1
$exe.FullName
$bin = Split-Path $exe.FullName
[Environment]::SetEnvironmentVariable("Path", $env:Path + ";$bin", "User")
```
**Close and reopen** Command Prompt, then `mysql --version` works.

**Way 4 — Check whether MySQL is installed at all**
Press `Win+R` → `services.msc` → look for **MySQL80** / **MySQL84** / **MySQL**.
- **Found it?** MySQL is installed. Right-click → **Start** if it's stopped.
- **Not found?** You may have installed only *MySQL Workbench* (a GUI tool) or *MySQL Installer* (a downloader) — not the server. Install **MySQL Community Server** from https://dev.mysql.com/downloads/installer/ and choose **Server only** or **Developer Default**.

> 💡 **Important:** you do **not** need the `mysql` command to run the CRM. The app connects to MySQL on its own. You only need it to create the database/user — and you can do that in **MySQL Workbench** (GUI) instead. See Step 2.

### Version requirement
Once you can run it, you need **8.0.x**, **8.4.x** or **9.x**. If it shows 5.7, upgrade MySQL first.

---

## STEP 2 — Create the database and user

Open **MySQL Command Line Client**, enter your **root password**, then paste this:

```sql
CREATE DATABASE onlinebanocrm CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER 'obcrm'@'%' IDENTIFIED BY 'obcrm_dev_pass';
GRANT ALL PRIVILEGES ON onlinebanocrm.* TO 'obcrm'@'%';
FLUSH PRIVILEGES;
EXIT;
```

Or from PowerShell:
```powershell
mysql -u root -p
```
…then paste the SQL above.

### 🖱️ No command line? Use MySQL Workbench (GUI) instead

1. Open **MySQL Workbench** (installed with MySQL).
2. Click your **Local instance MySQL80/84** connection → enter root password.
3. In the query editor, paste the SQL from above and click the **⚡ lightning bolt** (Execute).
4. Done — the database and user are created.

This is the easiest route if the `mysql` command isn't working.

> 💡 **Use this exact username/password** (`obcrm` / `obcrm_dev_pass`) — the setup script configures the app to match automatically, so you won't have to edit any config files.

---

## STEP 3 — Get the project onto your laptop

1. Download **`OnlineBanoCRM-local.zip`** from the workspace.
2. Right-click → **Extract All** → to **`C:\OnlineBanoCRM`**.
3. Make sure **Node.js 20+** is installed (`node -v`). If not: https://nodejs.org/en/download

---

## STEP 4 — Install and start (2 commands)

Open **PowerShell**:

```powershell
cd C:\OnlineBanoCRM
npm install
npm run local
```

**Do NOT run `docker compose`** — you're using your own MySQL.

`npm run local` automatically:
1. Creates `api\.env` with the matching database password
2. Waits for your MySQL to respond
3. Creates all **21 tables**
4. Loads demo data (2 companies, 310 leads, 6 users)
5. Builds the app and starts the server

---

## STEP 5 — Open the app

### 👉 http://localhost:4000

| Role | Username | Password |
|---|---|---|
| **Admin** (Sharma Electronics) | `admin` | `Admin@12345` |
| SuperAdmin | `superadmin` | `SuperAdmin@123` |
| Admin (Verma Interiors) | `admin2` | `Admin@12345` |
| Employee | `priya` / `rahul` | `Employee@123` |

**No authentication errors here** — running on your own machine means no iframe restrictions. Login stays working.

---

## STEP 6 — Verify the database is really connected

```powershell
mysql -u obcrm -p onlinebanocrm -e "SELECT COUNT(*) AS leads FROM leads; SHOW TABLES;"
```
Enter `obcrm_dev_pass`. You should see **310** leads and **21 tables**.

**Prove it's live:** add a lead in the app, then re-run:
```sql
SELECT name, phone, status FROM leads ORDER BY id DESC LIMIT 5;
```
Your new lead appears. ✅

---

## Using a different MySQL user or password?

If you'd rather use your own credentials, edit **`api\.env`** (created on first run):

```env
DB_HOST=127.0.0.1
DB_PORT=3306
DB_NAME=onlinebanocrm
DB_USER=your_mysql_user
DB_PASS=your_mysql_password
```

Then run `npm run local` again. (Grant that user full privileges on `onlinebanocrm`.)

---

## Troubleshooting

| Error | Fix |
|---|---|
| **`ER_NOT_SUPPORTED_AUTH_MODE`** | MySQL 8 auth plugin mismatch. Run:<br>`ALTER USER 'obcrm'@'%' IDENTIFIED WITH mysql_native_password BY 'obcrm_dev_pass'; FLUSH PRIVILEGES;` |
| **`ECONNREFUSED 127.0.0.1:3306`** | MySQL service isn't running. Press `Win+R` → `services.msc` → find **MySQL80** → right-click → **Start** |
| **`Access denied for user 'obcrm'`** | Re-run the `CREATE USER` + `GRANT` SQL in Step 2 |
| **`Unknown database 'onlinebanocrm'`** | Re-run the `CREATE DATABASE` line in Step 2 |
| **Port 3306 already used** | Another MySQL instance is running. Set `DB_PORT=3307` in `api\.env` (and match your MySQL port) |
| **Port 4000 already used** | Set `PORT=4100` in `api\.env`, then `npm start` |
| **`SKIP LOCKED` syntax error** | Your MySQL is older than 8.0 — upgrade it |
| **`argon2` install warning** | Safe to ignore — falls back to `bcryptjs` automatically |

---

## Everyday commands

| Action | Command |
|---|---|
| Start the app | `npm start` |
| Full setup + start | `npm run local` |
| Rebuild after changes | `npm run build` |
| Run the 50-check test suite | `cd api` then `node test/smoke.mjs` |

Your MySQL data **persists** — stopping the app doesn't delete anything.

---

## Before real business use

- Change the demo passwords (Settings → Employees; SuperAdmin → Clients)
- Change `DB_PASS` from `obcrm_dev_pass` to a strong password (update it in MySQL **and** `api\.env`)
- Delete the 310 demo leads when you're ready for your own data
- Set strong `JWT_SECRET` and `TOKEN_ENC_KEY` in `api\.env`

---

**Cheat sheet:** MySQL `127.0.0.1:3306` · db `onlinebanocrm` · user `obcrm` · pass `obcrm_dev_pass` · app **http://localhost:4000**
