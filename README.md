# WebIntentOS

**WebIntentOS** is an intent-native operations & commerce web application built with Next.js (App Router), TypeScript, Tailwind CSS, Zustand, SQLite + Prisma, and Zod.

Unlike a chatbot overlay, the intent engine invokes the **exact same typed application actions and `/lib/services/*` functions** as the manual UI, visibly mutating real app state (navigation, filters, product selections, diagnostic views, and reports) with permission enforcement, postcondition verification, failure recovery, and a SHA-256 hash-chained audit trail.

## Quick Start

```bash
npm install --legacy-peer-deps
cp .env.example .env
npx prisma db push
npx prisma generate
npm run demo:reset
npm run dev
```

Open `http://localhost:3000` and press **`Ctrl+K`** (or click **Run Goal**) to launch the Intent Command Bar.

## Demo Scenarios

1. **Context-Aware Product Comparison:** Select 3 products on `/products`, press `Ctrl+K`, and run `"Compare these three"` → skips redundant selection, compares products, and opens `/compare`.
2. **Multi-Step Payment Diagnosis:** Run `"Find why payment P-1042 failed"` → searches failed payments, inspects `#P-1042` (`INSUFFICIENT_FUNDS`), displays diagnosis summary, and opens `/payments/P-1042`.
3. **Report Generation & Export:** Run `"Prepare a report using last month's data"` → resolves last month's range, builds the report, and prepares CSV export on `/reports`.
4. **RBAC & Partial Execution:** Switch **Demo Role** to `Viewer` and run Scenario 3 → executes navigation, blocks `reports.build`/`reports.export` with `"Why was this blocked?"` and `"Request admin approval"`.
5. **Clarification & Admin-Only Retry:** Run `"Retry the failed payments"` → triggers quick-reply clarification; blocked for `Analyst`, succeeds for `Admin`.
6. **Fault Injection & Audit Integrity:** Enable **Fault Sim** in the header (Step 2 transient timeout), run Scenario 2 → retries with backoff, recovers, and records a verifiable SHA-256 hash chain on `/audit`.

## Scripts

- `npm run dev` — Start development server
- `npm run build` — Build production bundle
- `npm run start` — Start production server
- `npm test` — Run all 9 test suites (`tsx --test`)
- `npm run lint` — Run ESLint
- `npm run demo:reset` — Reset and re-seed SQLite demo data
