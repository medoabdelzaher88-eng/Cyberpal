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
- **Phishing scan:** checks message text locally for common warning signs, including several common brand lookalike domains. It is a heuristic, not a guarantee.
- **Cyberpal assistant:** a local demo assistant with general, rule-based guidance. It is not connected to a live AI model.
- **Accounts and admin:** Supabase Auth handles passwords; account profiles use row-level security. The first admin is restricted to the verified email in `supabase-config.js` and `supabase/schema.sql`.

## Connect secure accounts

The public GitHub Pages site does not include backend credentials. Sign-up remains disabled until a Supabase project is connected.

1. Create a Supabase project.
2. In the Supabase SQL Editor, run `supabase/schema.sql`. It creates the profile table, account policies, and a one-time first-admin promotion function for `medoabdelzaher@gmail.com`.
3. In `supabase-config.js`, set `url` to the project URL and `anonKey` to the project’s publishable/anon key. These two values are intended to be public.
4. In Supabase Authentication settings, set the site URL to `https://medoabdelzaher88-eng.github.io/Cyberpal/` and allow that URL as a redirect.
5. Commit and push the config change. The Pages workflow will redeploy the site.
6. Create an account with the admin email and confirm the email address. On the first confirmed sign-in, Cyberpal assigns admin access if no administrator exists.

Never put a Supabase `service_role` key, database password, or other secret in this repository or in `supabase-config.js`.
