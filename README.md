# ClipBridge

A focused, private, cross-device text clipboard. Sign in with the same account on your phone and computer, paste and send text, then copy it on the other device. Every send replaces the current text and archives distinct sent texts privately. History includes search, favorites, full-text copy, reuse as a draft, and individual deletion. The history sidebar is always visible on desktop, with one-click copying and favorites, and appears below the editors on mobile. Both light and dark themes, history width and collapse state are saved locally. No sharing links or separate server.

**Stack:** React, TypeScript, Vite, Supabase Auth + PostgreSQL + Realtime, Vercel.

## One-time setup

1. Create a Supabase project (Free plan if eligible); choose a nearby EU region if appropriate.
2. Open **SQL Editor**, paste and run [supabase/schema.sql](supabase/schema.sql) once. This creates one private clipboard per account, enforces row-level security, and enables Realtime. Then run [the V2 history migration](supabase/migrations/20261217000100_clipboard_history.sql) once. For an existing V1 installation, apply only the V2 migration; it preserves the current clipboard and archives the last nonempty message.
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

- No public registration UI or cross-account sharing. RLS restricts each account to its own clipboard and history rows.
- History preserves sent text until the user individually deletes it. Clear only empties the current clipboard; it does not delete history. Identical consecutive sends are not duplicated. Text is not end-to-end encrypted; provider backups may have separate retention.
- The latest send wins. Send preserves whitespace and Unicode. The message limit is 100,000 Unicode characters. Larger pastes remain visible but are not sent, with an explicit limit notice. Sending checks the full saved value and copying copies the entire received text, not merely the portion displayed.
- The site reads no device clipboard automatically: use Paste and Copy explicitly. Keyboard shortcuts: Ctrl/⌘+K to search history, Ctrl/⌘+Enter to send, Ctrl/⌘+Shift+Enter to copy the displayed full text. Select a history item to preview it; Back to latest returns to the current clipboard without re-sending anything.
- Sessions persist in the browser; sign out on shared devices. Use only company-approved, non-sensitive data on company devices/services.
- Configuration is baked into the static build; redeploy after changing environment variables.

## Project structure

- `src/`: sign-in, clipboard, history UI, Supabase client, validation and full-text copy
- `supabase/schema.sql`: original database schema, RLS and Realtime publication
- `supabase/migrations/`: additive history migration
- `tests/`: text validation tests
- `vercel.json`: static hosting configuration

## Browser smoke test

`npx playwright install chromium` then `npm run test:e2e`. The two-device browser test uses mocked Supabase endpoints; it does not require credentials and checks failed-send recovery, cross-device polling, Unicode, copy, clear, history search, favorites, reuse, deletion, responsive layout, persistent theme, sidebar resizing/collapse, preview versus latest, keyboard search and sign-out. Verify live Realtime against the actual Supabase project after deploying.

## Original image transfers (v2.2)

Attach, drop, or paste images in the existing Send panel. The optional text becomes the batch caption. Select one image or a group of any count (up to 50 MB each, up to 1 GB per batch, subject to the account's remaining storage quota). Images remain private in Supabase Storage; the original binary is never resized or converted. Previews are independent thumbnails, never the download source. Clipboard image sources may already have been converted by the device; attach the actual file when byte-for-byte original fidelity is needed.

After all objects exist with the expected sizes, the batch becomes visible to both devices in the common history. Each download is checked against its SHA-256 digest; group downloads use a standard uncompressed ZIP. Files are visible for 48 hours after sending. A scheduled Edge Function runs every 15 minutes to remove expired groups and abandoned pending uploads older than four hours.

Apply the file transfer migration, deploy the cleanup function, then apply the scheduler migration. The random scheduler token is generated in Vault, never in the frontend. The cleanup endpoint verifies this token server-side. The client uses only the project publishable key and the signed-in user's session. The text workflow remains unchanged.
