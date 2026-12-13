# ChốtMẫu

[Tiếng Việt](README.md) · **English**

> B2B print-proofing, client-side multi-page PDF splitting, coordinate-pinned revisions via link, handwritten sign-off lock, and VietQR deposit portal for print shops, signage studios, and fabrication teams.

[![Node.js](https://img.shields.io/badge/Node.js-22%2B%20%2F%20Docker%2026-339933?logo=node.js&logoColor=white)](#quick-start)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.9%20Strict-3178C6?logo=typescript&logoColor=white)](#architecture--tech-stack)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-16%2B%20%2F%2018-4169E1?logo=postgresql&logoColor=white)](#architecture--tech-stack)
[![React](https://img.shields.io/badge/React-19%20%2B%20Vite%208-0F62FE?logo=react&logoColor=white)](#architecture--tech-stack)
[![Docker + Caddy](https://img.shields.io/badge/Docker%20%2B%20Caddy-HTTPS%20Ready-2496ED?logo=docker&logoColor=white)](#production-deployment)

![ChốtMẫu landing page](docs/screenshots/landing-hero.png)

---

## Overview & Problem Solved

When proofs are shared over casual messaging apps, images get compressed, revision notes get buried in chat history, older versions are accidentally sent to print, and disputes lack a verifiable sign-off record. **ChốtMẫu** streamlines the entire proofing and deposit workflow behind a single shareable link `/p/:token`:

| Aspect | Traditional Chat Proofing | Workflow with ChốtMẫu |
| :--- | :--- | :--- |
| **Revision feedback** | Vague text descriptions, easy to misread locations | Tap directly on the artwork/PDF to place numbered pins `#1`, `#2` with threaded replies |
| **Version control** | Files buried in chat threads, risk of printing old drafts | Sequential `V1 → V2…` versioning, auto-locked previous versions, side-by-side `V1 ↔ V2` compare |
| **Print sign-off** | Informal chat messages without pre-press checks | Mandatory 4-item pre-press checklist + handwritten canvas signature + verification code `CM-XXXXXX` |
| **Artwork protection** | Public image URLs easily downloaded or leaked | Authenticated `/api/media/...` delivery, diagonal watermark overlay, and optional 4-digit PIN lock |
| **Deposits & Work orders** | Manual bank details and misread production notes | Automatic VietQR deposit card upon approval + printable A4 Production Work Order |

---

## Key Features

### 1. Client Proofing via `/p/:token` (Mobile-First, Zero Login)
- **Zero friction for end clients:** Opens directly in mobile browsers from Zalo/chat; automatically guides clients through unviewed pages/faces before unlocking approval.
- **Multi-page PDF & multi-face proofs:** Splits PDFs up to **20 pages per version** client-side via bundled `pdfjs-dist` (no external upload processing) with customizable page labels.
- **Precision zoom & version diff:** `1x / 1.5x / 2x / 3x` zoom preserves exact pin coordinates; side-by-side `V1 ↔ V2` comparison enforces watermark protection on client links.
- **Handwritten sign-off & A4 Work Order:** Enforces a 4-item confirmation checklist (dimensions, copy, material/colors, and data notice), captures a verified PNG handwritten signature, issues a certificate (`CM-XXXXXX`), and generates an A4 printable work order.

### 2. Deposits & SaaS Billing
- **Automatic VietQR deposits:** Supports 22 Vietnamese banks; clients notify transfer directly on the proof page and studio owners/accountants confirm with one click.
- **Free & Pro plans:** Enforces Free tier limits (5 active orders, 100 MB storage) and supports Pro upgrades via `payOS` (checkout links, webhooks, reconciliation, and full refunds) or manual VietQR transfer verification.

### 3. Multi-Tenant Workspace, Security & Admin
- **3-tier Role-Based Access Control (RBAC):** `owner`, `accountant` (views pricing, confirms deposits, marks orders completed), and `staff` (pricing fields stripped at both API and UI layers; cannot modify PINs, bank accounts, or cancel/delete orders).
- **Defense-in-depth security:** **OWASP Argon2id** password hashing (transparently upgraded from `scrypt`), SHA-256 `HttpOnly` session cookies, strict CSRF `Origin` checks, proxy-aware rate limiting (`TRUST_PROXY`), locked `/uploads/` serving, optional Cloudflare Turnstile, **6-digit Email OTP** password reset (SMTP TLS or Resend), **TOTP 2FA** with recovery codes, and `X-Robots-Tag: noindex` across client proofs and `/admin`.
- **Admin Console (`/admin`) & Legal Hub (`/chinh-sach`):** 6-month gross/net revenue chart, workspace conversion funnel, transaction ledger & refunds, formula-injection-safe CSV exports, PostgreSQL + uploads backup/restore, and public legal/privacy pages (`/chinh-sach`, `/dieu-khoan`, `/bao-mat`).

---

## Screenshots

### Studio Order & Feedback Workspace
![ChốtMẫu Studio workspace](docs/screenshots/studio-workspace.png)

### Mobile Client Proofing Experience
<table>
  <tr>
    <th width="50%">Pending Proof &amp; Coordinate Pins</th>
    <th width="50%">Approved Certificate &amp; VietQR Deposit</th>
  </tr>
  <tr>
    <td align="center">
      <img src="docs/screenshots/review-pending-mobile.png" alt="Mobile pending proof with coordinate pin" width="360" />
    </td>
    <td align="center">
      <img src="docs/screenshots/review-approved-mobile.png" alt="Approved certificate and VietQR deposit card" width="360" />
    </td>
  </tr>
</table>

### Dark Mode & Watermarked `V1 ↔ V2` Version Comparison
![Dark mode V1 vs V2 comparison with watermark](docs/screenshots/version-compare-dark.png)

---

## Architecture & Tech Stack

| Layer | Technology |
| :--- | :--- |
| **Backend API & Auth** | Node.js (ESM), TypeScript 5.9 (strict), `node:http`, Argon2id (`node:crypto`), optional `@sentry/node` |
| **Database** | PostgreSQL (`pg-native` / `libpq`), idempotent migrations `001`–`005` with `pg_advisory_xact_lock`, `pg_dump` / `pg_restore` |
| **Frontend** | React 19, Vite 8, CSS Design Tokens (`light` / `dark`), `pdfjs-dist` (client PDF rendering), self-hosted Three.js & GSAP (`script-src 'self'` CSP compliant) |
| **Billing & OTP** | `@payos/node`, VietQR, direct TLS SMTP (`node:tls`) or Resend API, RFC 6238 TOTP |
| **Testing** | `node:test` (API, security, migrations, mailers, savepoint recovery) & Playwright E2E (`test/browser/studio.spec.ts`) |
| **Deployment** | Docker Compose (`chotmau` + `postgres:18-alpine` + `caddy:2-alpine` automatic HTTPS) |

---

## Quick Start

### Prerequisites
- **Node.js** `22+` (Docker image uses `node:26-alpine`)
- **pnpm** (`corepack enable` or standalone install)
- **PostgreSQL** `16+` with CLI tools (`psql`, `createdb`, `dropdb`, `pg_dump`, `pg_restore`) and `libpq` (`postgresql-dev` when building `pg-native`)

### Run Locally

```bash
# 1. Install dependencies
pnpm install

# 2. Create environment configuration
cp .env.example .env
# Configure PostgreSQL connection (PGHOST/PGPORT/PGUSER/PGDATABASE or DATABASE_URL),
# ADMIN_KEY, and SESSION_SECRET in .env

# 3. Build server (TypeScript) and web bundle (Vite)
pnpm build

# 4. Start the server at http://127.0.0.1:3456
pnpm start
```

- On an empty database, migrations `001`–`005` and a **Demo Workspace** are seeded automatically:
  - Click **Dùng thử Xưởng Demo** on `/`, or sign in with `demo@chotmau.vn` / `demo1234`.
  - Pre-seeded sample proofs: `/p/demo-tra-sua-may` (pending 2-face sign proof) and `/p/demo-tem-caphe` (approved tea label with VietQR deposit).

### Available Scripts

| Command | Description |
| :--- | :--- |
| `pnpm start` | Build and start the Node.js server on port `3456` (default) |
| `pnpm build` | Compile server TypeScript (`build/server/`) and Vite web bundle (`public/dist/`) |
| `pnpm typecheck` | Run TypeScript type checks across server, Studio/UI, and tests |
| `pnpm test` | Build and run the full integration suite against isolated PostgreSQL databases |
| `pnpm check` | Run `pnpm typecheck` followed by `pnpm test` |
| `pnpm test:browser` | Run Playwright browser E2E suite (`test/browser/studio.spec.ts`) |
| `pnpm backup` | Create a PostgreSQL (`postgres.dump`) + `uploads/` snapshot in `BACKUP_DIR` |

---

## Production Deployment

Includes a 3-service Docker Compose stack (`chotmau`, `postgres`, and `caddy` for automatic HTTPS):

```bash
cp .env.example .env
# Set APP_DOMAIN, POSTGRES_PASSWORD, ADMIN_KEY, SESSION_SECRET (and optional SMTP/Resend/Turnstile/payOS keys)
docker compose up -d --build
```

See [docs/deployment.md](docs/deployment.md) for infrastructure verification, scheduled backups, and `pg_restore` disaster recovery procedures.

---

## Project Structure

```text
chotmau/
├── src/
│   ├── server.ts                 # HTTP router, security headers, Studio/client API & maintenance cron
│   ├── admin-routes.ts           # Super-admin API routes (/admin)
│   ├── store*.ts                 # Multi-tenant domain logic, RBAC, proofing, OTP/2FA & billing
│   ├── auth.ts / otp.ts / payos.ts / backup.ts
│   ├── postgres/                 # pg-native wrapper & SQL migrations 001..005
│   ├── studio/                   # Studio app & Vite config
│   └── ui/                       # React views for Landing, Client Review, Admin & Legal Hub
├── public/                       # HTML entrypoints, CSS tokens/themes, demo SVGs & favicon
├── test/                         # API/PostgreSQL test suite (api.test.ts) & Playwright tests (browser/)
├── docs/
│   ├── deployment.md             # Infrastructure, backup & restore guide (Vietnamese)
│   └── screenshots/              # Screenshots for README
├── Dockerfile
├── docker-compose.yml
├── Caddyfile
└── .env.example
```
