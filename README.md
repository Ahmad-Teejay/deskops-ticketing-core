# DeskOps — Ticketing Core

DeskOps is a multi-tenant ticketing demo for tracking property maintenance issues. Residents and staff can view tickets, use public or internal comments, and receive live updates. Incoming email can create a ticket or add a reply to an existing ticket.

## Live demo

- **Web app:** https://deskops-frontend.onrender.com
- **API health check:** https://deskops-backend.onrender.com/api/v1/health
- **Source code:** https://github.com/Ahmad-Teejay/deskops-ticketing-core

Render's free services may take a short time to wake after inactivity.

## Reviewer sign-in

Demo accounts are available from the project owner. Request the current email and password privately. Do not publish passwords or secrets in this public repository.

## Create a demo ticket and get its ID

The current web app loads a ticket by ID; it does not have a ticket-creation form. A ticket can be created through the inbound email webhook. The response contains the new `ticketId`.

The webhook secret is private and is not included here. Ask the project owner to provide it privately. Sign in to the web app as the resident and use the **organisation ID** and **user ID** shown there for `organisationId` and `residentId` below. Then run this in PowerShell:

```powershell
$secretSecure = Read-Host "Webhook secret" -AsSecureString
$secret = [System.Net.NetworkCredential]::new("", $secretSecure).Password
$payload = @{
  from = "demo@example.com"
  subject = "Presentation demo ticket"
  text = "Demo ticket created for the presentation."
  context = @{
    organisationId = "PASTE_ORGANISATION_ID"
    propertyId = "demo-property"
    unitId = "demo-unit"
    residentId = "PASTE_RESIDENT_USER_ID"
  }
} | ConvertTo-Json -Depth 5
$response = Invoke-RestMethod `
  -Uri "https://deskops-backend.onrender.com/api/v1/webhooks/inbound-email" `
  -Method Post `
  -Headers @{ "x-webhook-secret" = $secret } `
  -ContentType "application/json" `
  -Body $payload
$response | Select-Object action, ticketId
Remove-Variable secret, secretSecure
```

Copy the `ticketId` from the response. Sign in as the resident account, paste it into **Ticket ID**, and select **Load ticket**. The webhook secret is never needed in the frontend. Do not commit, post, or add it to this README.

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

Install [Git for Windows](https://git-scm.com/download/win), [Docker Desktop](https://www.docker.com/products/docker-desktop/), [Node.js 22](https://nodejs.org/), and optionally [Visual Studio Code](https://code.visualstudio.com/). Start Docker Desktop before continuing.

### 1. Clone the repository

Open PowerShell and run:

```powershell
cd $HOME\Documents
git clone https://github.com/Ahmad-Teejay/deskops-ticketing-core.git
cd deskops-ticketing-core
```

### 2. Create the local backend environment file

Create `backend\.env` for local development. Do not use production credentials or commit this file.

```env
JWT_SECRET=replace-with-a-local-random-secret
INBOUND_EMAIL_WEBHOOK_SECRET=replace-with-a-local-webhook-secret
FRONTEND_ORIGIN=http://localhost:5173
SEED_ORG_NAME=DeskOps Local
SEED_ADMIN_EMAIL=admin@example.com
SEED_ADMIN_PASSWORD=choose-a-local-password
SEED_RESIDENT_EMAIL=resident@example.com
SEED_RESIDENT_PASSWORD=choose-a-different-local-password
```

### 3. Start the backend and database

From the project root, run:

```powershell
docker compose up --build
```

Keep this PowerShell window open while the backend and database are running.

### 4. Create local demo accounts

Open a second PowerShell window and run:

```powershell
cd $HOME\Documents\deskops-ticketing-core
docker compose exec backend npx tsx src/seed.ts
docker compose exec backend npx tsx src/seedResident.ts
```

Use the local email and password values you set in `backend\.env` to sign in.

### 5. Start the frontend

Open another PowerShell window and run:

```powershell
cd $HOME\Documents\deskops-ticketing-core\frontend
npm ci
$env:VITE_API_URL = "http://localhost:8081"
npm run dev
```

Open [http://localhost:5173](http://localhost:5173).

### 6. Check the backend

In PowerShell, run:

```powershell
Invoke-RestMethod http://localhost:8081/api/v1/health
```

The backend should return a status of `UP`.

### 7. Stop the project

Stop the frontend with **Ctrl+C** in its PowerShell window. Stop the backend with **Ctrl+C** in the Docker window, then run:

```powershell
docker compose down
```

## Team workflow

Update `main` and create a branch for your task:

```powershell
git switch main
git pull origin main
git switch -c feature/short-task-name
```

After editing and saving your changes:

```powershell
git status
git add <files-you-changed>
git commit -m "Describe the change"
git push -u origin feature/short-task-name
```

Open a pull request on GitHub with `main` as the base branch. Ask a teammate to review it and wait for the required checks before merging.

## Backend checks

From the repository root, run:

```powershell
cd backend
npm ci
npm run typecheck
```

GitHub Actions runs backend checks for pushes and pull requests. View the result in the repository's **Actions** tab.

## Security

This is a public repository. Never commit passwords, database URLs, API keys, webhook secrets, JWT secrets, or real user data. If a credential was exposed, rotate it in the service where it was created. Removing it from the current README does not invalidate the old credential.
