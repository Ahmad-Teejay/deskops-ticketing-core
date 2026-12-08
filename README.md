# DeskOps — Ticketing Core

DeskOps is a multi-tenant ticketing demo for tracking property maintenance issues. Residents and staff can view tickets, use public or internal comments, and receive live updates. Incoming email can create a ticket or add a reply to an existing ticket.

## Live demo

- **Web app:** https://deskops-frontend.onrender.com
- **API health check:** https://deskops-backend.onrender.com/api/v1/health
- **Source code:** https://github.com/Ahmad-Teejay/deskops-ticketing-core

## Reviewer accounts

These are dedicated demo accounts for reviewing the live app. Replace the password and resident email placeholders with the values you created.

- **Admin email:** `admin@example.com`
- **Admin password:** `68614266`
- **Resident email:** `resident@example.com`
- **Resident password:** `80854177`

## Main features

- Tenant-isolated ticket access
- Ticket status transitions with role-based permissions
- Email-to-ticket webhook with reply tokens
- Public and internal comments with role-based visibility
- Live ticket updates using Socket.IO

## Technology

- **Frontend:** React, TypeScript, Vite
- **Backend:** Node.js, Express, TypeScript
- **Database:** PostgreSQL, Prisma
- **Live updates:** Socket.IO
- **Deployment:** Docker, GitHub Actions, Render

## Run locally on Windows

### Requirements

Install:

1. [Git for Windows](https://git-scm.com/download/win)
2. [Docker Desktop](https://www.docker.com/products/docker-desktop/)
3. [Node.js 22](https://nodejs.org/)
4. [Visual Studio Code](https://code.visualstudio.com/) (recommended)

Start Docker Desktop and wait for it to finish starting.

### 1. Clone the repository

Open PowerShell and run:

```powershell
cd $HOME\Documents
git clone https://github.com/Ahmad-Teejay/deskops-ticketing-core.git
cd deskops-ticketing-core
```

### 2. Create the local backend environment file

Create a file named `backend\.env`. These values are for local development only:

```env
JWT_SECRET=local-only-demo-secret
INBOUND_EMAIL_WEBHOOK_SECRET=local-demo-secret
FRONTEND_ORIGIN=http://localhost:5173
SEED_ORG_NAME=DeskOps Local
SEED_ADMIN_EMAIL=admin@example.com
SEED_ADMIN_PASSWORD=local-admin-password
SEED_RESIDENT_EMAIL=resident@example.com
SEED_RESIDENT_PASSWORD=local-resident-password
```

Do not commit `backend\.env`. It is ignored by Git.

### 3. Start the backend and database

From the project root, run:

```powershell
docker compose up --build
```

Keep this PowerShell window open while the backend and database are running.

### 4. Create local demo accounts

Open a second PowerShell window, go to the project folder, and create the accounts:

```powershell
cd $HOME\Documents\deskops-ticketing-core
docker compose exec backend npx tsx src/seed.ts
docker compose exec backend npx tsx src/seedResident.ts
```

The local admin and resident passwords are the values in `backend\.env`.

### 5. Start the frontend

Open another PowerShell window and run:

```powershell
cd $HOME\Documents\deskops-ticketing-core\frontend
npm ci
$env:VITE_API_URL = "http://localhost:8081"
npm run dev
```

Open the local app at:

[http://localhost:5173](http://localhost:5173)

### 6. Check the backend

In PowerShell, run:

```powershell
Invoke-RestMethod http://localhost:8081/api/v1/health
```

The backend should return a status of `UP`.

### 7. Stop the project

Stop the frontend with **Ctrl+C** in its PowerShell window.

Stop the backend and database with **Ctrl+C** in the Docker window, then run:

```powershell
docker compose down
```