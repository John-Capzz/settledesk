# Deploying SettleDesk (Vercel + Supabase)

SettleDesk is one Next.js app plus a Postgres database. Locally it uses embedded PGlite; a deployment needs a real
Postgres because serverless filesystems are read-only. The app refuses to start on Vercel without `DATABASE_URL`.

## 1. Database (Supabase, free tier is enough)

1. Create a project at https://supabase.com. Choose a strong database password and keep it in your password manager.
2. **Connect → Connection string → Transaction pooler** (port `6543`). Copy the URI and put your password in it.
   SettleDesk's driver uses `prepare: false`, which the transaction pooler requires.
3. Nothing else to set up: the schema migrates itself on the first request. Migrations take a Postgres advisory lock,
   so several cold-starting instances can't apply the same migration twice (tested with four concurrent starts).

Row Level Security is enabled on every table with no policies, so Supabase's public REST API (anon key) can read
nothing. The app talks to Postgres only from the server, through `DATABASE_URL`. Never expose that URL to the browser.

Optional demo data: `DATABASE_URL="<uri>" npm run db:seed` from your machine (adds labelled demo suppliers/invoices).
Exception demo scenarios can be loaded from the app (Exceptions → Load demo scenarios).

## 2. App (Vercel)

1. Import the GitHub repository in Vercel (framework preset: Next.js; defaults for build and output).
2. **Settings → Environment Variables** (Production):

| Name | Value | Notes |
|---|---|---|
| `DATABASE_URL` | Supabase transaction-pooler URI | **Secret.** Server-side only. |
| `NEXT_PUBLIC_AEVUM_RPC_URL` | `https://rpc-test.qday.info` | Optional (this is the default). |
| `MIN_CONFIRMATIONS` | `3` | Optional. |
| `GROQ_API_KEY` | your key | Optional. **Secret.** Groq answers the assistant (free tier available). Without any AI key the rules engine answers. |
| `ANTHROPIC_API_KEY` | your key | Optional alternative. **Secret.** Billed to your Anthropic account. |

3. Deploy. Open the site, then check:
   - Overview loads (proves the database connection and migrations).
   - `/api/verify?hash=0x7d87f154183d032d9b3768dbf1294ff839c877ecdc2ca230fb855cb839719704` returns `"status":"confirmed"`
     (proves the server reads Aevum independently).
   - Exceptions → **Scan Aevum now** reports the scanned block range.

`/exceptions` and `/assistant` set `maxDuration = 60` because a chain scan or a Claude answer can take several RPC or
model round trips.

## 3. After deploying

- Pay the live demo invoice from your browser wallet on the deployed URL and confirm it shows **Paid** with a verified tx.
- Record the deployed URL and any new verified transactions in `docs/aevum-test.md` (only after `npm run verify-tx` confirms them).

## Security notes

- No private keys, seed phrases or allowances anywhere: payments are signed in the user's own wallet.
- Accounts are email + password (scrypt hashes; session tokens stored only as SHA-256). No extra secret is needed.
  Anyone can sign up as operator or approver, and *Try the demo* signs in as the shared demo profiles: this is one shared
  testnet workspace, not a multi-tenant product.
- Secrets live only in Vercel's environment settings (and your local `.env.local`, which git ignores).
