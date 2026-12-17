# ClipBridge

A minimal private, cross-device text clipboard. Sign in with the same account on your phone and computer, paste and send text, then copy it on the other device. Every send replaces the last text. No history, sharing links, or separate server.

**Stack:** React, TypeScript, Vite, Supabase Auth + PostgreSQL + Realtime, Vercel.

## One-time setup

1. Create a Supabase project (Free plan if eligible); choose a nearby EU region if appropriate.
2. Open **SQL Editor**, paste and run [supabase/schema.sql](supabase/schema.sql) once. This creates one private clipboard per account, enforces row-level security, and enables Realtime.
3. In **Authentication**, disable public sign-ups and keep email/password sign-in enabled. In **Authentication → Users → Add user**, create your email/password account and confirm it. Do not share the password or commit it to GitHub.
4. Copy the project URL and **publishable** API key from the project's Connect/API settings. Never use a secret or service-role key in the browser.

## Local development

Use Node.js 24 LTS (or a supported Node version for Vite 8).

```bash
npm ci
cp .env.example .env.local
# Fill in VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY.
npm run dev
npm run build
npm test
```

## Deploy

Import this GitHub repository into [Vercel](https://vercel.com/new), select Vite, and configure the two variables from `.env.example` for the deployment. Click Deploy. Future pushes to `main` trigger a build automatically. The Hobby plan is for personal, non-commercial use; check plan eligibility before using a work tool, or choose another static host/eligible plan.

Open the deployed HTTPS URL on both devices, sign in with the same account, and send a test message. Realtime notifications refresh the receiver immediately; if WebSockets are unavailable, the visible page refreshes its clipboard data every five seconds.

## Privacy and behavior

- No public registration UI, no cross-account sharing, and no clipboard history. RLS restricts each account to its own unique row.
- Text is stored in Supabase until replaced or cleared. It is not end-to-end encrypted. Clear removes the current text from the active database; provider backups may have separate retention.
- The latest send wins. Send preserves whitespace and Unicode. The message limit is 100,000 Unicode characters. Larger pastes remain visible but are not sent, with an explicit limit notice. Sending checks the full saved value and copying copies the entire received text, not merely the portion displayed.
- The site reads no device clipboard automatically: use Paste and Copy explicitly.
- Sessions persist in the browser; sign out on shared devices. Use only company-approved, non-sensitive data on company devices/services.
- Configuration is baked into the static build; redeploy after changing environment variables.

## Project structure

- `src/`: sign-in and clipboard UI, Supabase client, validation
- `supabase/schema.sql`: database schema, RLS and Realtime publication
- `tests/`: text validation tests
- `vercel.json`: static hosting configuration

## Browser smoke test

`npx playwright install chromium` then `npm run test:e2e`. The two-device browser test uses mocked Supabase endpoints; it does not require credentials and checks failed-send recovery, cross-device polling, Unicode, copy, clear and sign-out. Verify live Realtime against the actual Supabase project after deploying.
