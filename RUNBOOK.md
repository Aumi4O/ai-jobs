## AI-Leads Scout – Runbook

### 1) Prereqs
- Node 20+
- npm
- Upwork API app (basic permissions):
  - Read marketplace Job Postings – Public
  - Messaging – Read-Only Access
  - Ontology – Read-Only Access
- Callback URLs:
  - Prod: https://aifashionartists.com/upwork/callback
  - Dev:  http://localhost:8787/upwork/callback

### 2) Install

```bash
npm install
```

### 3) Configure .env
Copy `.env.example` to `.env` and fill:
- UPWORK_CLIENT_ID
- UPWORK_CLIENT_SECRET
- UPWORK_REFRESH_TOKEN
- UPWORK_TENANT_ID
- OPENAI_API_KEY
- ALLOW_API_SEND=false
- TELEGRAM_BOT_TOKEN / TELEGRAM_CHAT_ID (optional)
- TWILIO_ACCOUNT_SID / TWILIO_AUTH_TOKEN / TWILIO_FROM (optional)

### 4) Build & Run

```bash
npm run build
node index.js
```

### 5) CLI commands (Upwork)
- Scan recent jobs:
  ```bash
  node index.js scan
  ```
- Show top:
  ```bash
  node index.js top
  ```
- Open job in browser / copy pitch:
  ```bash
  node index.js open <jobId>
  node index.js copy <jobId>
  ```
- Inbox utilities:
  ```bash
  node index.js inbox
  node index.js reply <roomId>
  ```

### 6) External Submissions pipeline (separate)
- Sources file: `src/app/sources/sources.yaml`
- Scan & list:
  ```bash
  node index.js ext:scan
  node index.js ext:list
  ```
- Open portal page:
  ```bash
  node index.js ext:open <id>
  ```
- Prepare email draft (copies to clipboard):
  ```bash
  node index.js ext:send <id>
  ```

### 7) Notifications (optional)
- Telegram: set `TELEGRAM_BOT_TOKEN` & `TELEGRAM_CHAT_ID`.
- Twilio SMS: set `TWILIO_*` env vars.

### 8) Troubleshooting
- Build errors: `npm run build` and check TypeScript output.
- Missing Upwork envs: app will start but skip token fetch; fill `.env`.
- GraphQL 403/401: ensure refresh token is valid and `X-Upwork-API-TenantId` matches account.
- Clipboard/Opening: ensure default opener/clipboard tools installed.

### 9) Safety & Limits
- Upwork API: ≤10 rps; 24h caching; retries on 429/5xx.
- External: legal-only; email only to publicly listed addresses; no login automation.

### 10) Roadmap
- Notifier flows end-to-end
- Healthcheck endpoint
- Rich scorer and LLM pitch generator
