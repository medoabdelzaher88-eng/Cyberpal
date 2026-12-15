# Cyberpal

A standalone, responsive security-tools dashboard. No build step is required.

## Run locally

From this directory, start a static web server:

```sh
python3 -m http.server 4173
```

Then open `http://localhost:4173`.

## What’s included

- **Public IP:** uses the ipwho.is public lookup API. Your public IP is sent to that provider only when you choose to run the check.
- **Password strength:** evaluated in the browser; the password is not sent or saved.
- **Domain details:** queries public RDAP and Cloudflare DNS-over-HTTPS endpoints.
- **Phishing scan:** checks message text locally for common warning signs and, with consent, sends it to Gemini through an authenticated Supabase Edge Function for a second opinion. Messages aren’t saved by Cyberpal; remove sensitive details before submitting. Neither result guarantees safety.
- **VirusTotal URL check:** submits a URL only after explicit consent, through an authenticated Supabase Edge Function. VirusTotal may share submitted URLs with its security partners.
- **Cyberpal AI assistant:** sends chat messages to Gemini through an authenticated Supabase Edge Function. Chat messages are not saved by Cyberpal, but are sent to Google Gemini for a response. Avoid sharing sensitive information.
- **Accounts and admin:** Supabase Auth handles passwords; account profiles use row-level security. The first admin is restricted to the verified email in `supabase-config.js` and `supabase/schema.sql`.

## Connect secure accounts

The public GitHub Pages site does not include backend credentials. Sign-up remains disabled until a Supabase project is connected.

1. Create a Supabase project.
2. In the Supabase SQL Editor, run `supabase/schema.sql`. It creates the profile table, account policies, and a one-time first-admin promotion function for `medoabdelzaher88@gmail.com`.
3. In `supabase-config.js`, set `url` to the project URL and `anonKey` to the project’s publishable/anon key. These two values are intended to be public.
4. In Supabase Authentication settings, set the site URL to `https://medoabdelzaher88-eng.github.io/Cyberpal/` and allow that URL as a redirect.
5. Commit and push the config change. The Pages workflow will redeploy the site.
6. Create an account with the admin email and confirm the email address. On the first confirmed sign-in, Cyberpal assigns admin access if no administrator exists.

## Enable the Gemini AI assistant

The Gemini API key must be stored as a Supabase Edge Function secret and never added to the website or this repository. Gemini usage may be subject to provider quotas or charges.

1. Create a Gemini API key in Google AI Studio.
2. Deploy `supabase/functions/cyberpal-ai-chat/index.ts` to the existing Supabase Edge Function used by the site (`cyberpal_ai_chat`).
3. In Supabase Edge Function secrets, add `GEMINI_API_KEY` with your Gemini API key.
4. In the function settings, turn off **Verify JWT with legacy secret**. The function verifies the user's Supabase access token itself and requires a confirmed account.
5. Sign in with a confirmed account to use the assistant or request Gemini phishing analysis. The phishing checker sends a message only after you check its consent box and click **Scan message**.

## Enable VirusTotal URL checks

The VirusTotal key is used only by the Edge Function and must never be added to the website config or GitHub.

1. Get your API key from your VirusTotal account’s API key page.
2. In the Supabase dashboard, deploy the function source at `supabase/functions/virustotal-url-check/index.ts` as a function named `virustotal-url-check`.
3. In the Supabase dashboard’s Edge Function secrets, add `VIRUSTOTAL_API_KEY` with your VirusTotal key. Supabase provides `SUPABASE_URL` and `SUPABASE_ANON_KEY` to the function.
4. In the function settings, turn off **Verify JWT with legacy secret**. The function verifies the user's Supabase access token itself and requires a confirmed account. Consent is required each time a URL is submitted.

VirusTotal’s public API has rate limits. Checks require a confirmed Cyberpal account. New URL submissions are sent to VirusTotal and may be shared with security partners; don’t submit private links, password-reset links, or URLs containing personal tokens.

Never put a Supabase `service_role` key, database password, VirusTotal API key, or other secret in this repository or in `supabase-config.js`.
