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
- **Phishing scan:** checks message text locally for common warning signs. It is a heuristic, not a guarantee.
- **Cyberpal assistant:** a local demo assistant with general, rule-based guidance. It is not connected to a live AI model.
- **Sign-up/sign-in:** demo-only browser storage. Do not reuse a real password; production accounts require a secure server-side authentication system.
