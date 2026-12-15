import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const allowedOrigins = new Set([
  "https://medoabdelzaher88-eng.github.io",
  "http://localhost:4173",
  "http://127.0.0.1:4173",
]);

const corsHeaders = (origin: string | null) => ({
  "Access-Control-Allow-Origin": origin && allowedOrigins.has(origin)
    ? origin
    : "https://medoabdelzaher88-eng.github.io",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Max-Age": "86400",
  "Vary": "Origin",
});

const jsonResponse = (
  body: Record<string, unknown>,
  status: number,
  origin: string | null,
) => new Response(JSON.stringify(body), {
  status,
  headers: { ...corsHeaders(origin), "Content-Type": "application/json" },
});

const isPrivateIpv4 = (hostname: string) => {
  const octets = hostname.split(".").map(Number);
  if (
    octets.length !== 4
    || octets.some((octet) => !Number.isInteger(octet) || octet < 0 || octet > 255)
  ) return false;
  const [first, second] = octets;
  return first === 0
    || first === 10
    || first === 127
    || (first === 169 && second === 254)
    || (first === 172 && second >= 16 && second <= 31)
    || (first === 192 && second === 168)
    || (first === 100 && second >= 64 && second <= 127)
    || first >= 224;
};

const virusTotalError = async (response: Response) => {
  if (response.status === 429) {
    return { status: 429, message: "VirusTotal’s rate limit was reached. Wait a minute, then try again." };
  }
  if (response.status === 401 || response.status === 403) {
    return { status: 502, message: "The VirusTotal API key is invalid or does not have permission for this check." };
  }
  if (response.status === 400 || response.status === 404 || response.status === 422) {
    return { status: 400, message: "VirusTotal could not analyze this address. Enter a valid public web URL." };
  }
  return { status: 502, message: "VirusTotal could not complete the request. Please try again later." };
};

Deno.serve(async (request: Request) => {
  const origin = request.headers.get("Origin");
  if (request.method === "OPTIONS") {
    if (origin && !allowedOrigins.has(origin)) {
      return new Response("Origin not allowed", { status: 403 });
    }
    return new Response("ok", { headers: corsHeaders(origin) });
  }
  if (request.method !== "POST") {
    return jsonResponse({ error: "Use POST for VirusTotal checks." }, 405, origin);
  }
  if (origin && !allowedOrigins.has(origin)) {
    return jsonResponse({ error: "This website is not allowed to use the VirusTotal checker." }, 403, origin);
  }

  const authorization = request.headers.get("Authorization");
  const bearer = authorization?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!bearer) {
    return jsonResponse({ error: "Sign in to Cyberpal before checking a URL." }, 401, origin);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const virusTotalApiKey = Deno.env.get("VIRUSTOTAL_API_KEY");
  if (!supabaseUrl || !supabaseAnonKey || !virusTotalApiKey) {
    return jsonResponse({ error: "VirusTotal checking is not fully configured on the server yet." }, 503, origin);
  }

  const authClient = createClient(supabaseUrl, supabaseAnonKey);
  const { data: authData, error: authError } = await authClient.auth.getUser(bearer);
  const user = authData.user;
  if (authError || !user) {
    return jsonResponse({ error: "Your session could not be verified. Sign in again and retry." }, 401, origin);
  }
  if (!user.email_confirmed_at) {
    return jsonResponse({ error: "Confirm your Cyberpal email before checking URLs." }, 403, origin);
  }

  let payload: { action?: string; url?: string; analysisId?: string };
  try {
    payload = await request.json();
  } catch {
    return jsonResponse({ error: "Request body must be valid JSON." }, 400, origin);
  }

  if (payload.action === "submit") {
    if (typeof payload.url !== "string" || payload.url.length > 2048) {
      return jsonResponse({ error: "Enter a URL under 2,048 characters." }, 400, origin);
    }

    let url: URL;
    try {
      url = new URL(payload.url);
    } catch {
      return jsonResponse({ error: "Enter a valid public web URL." }, 400, origin);
    }

    const hostname = url.hostname.toLowerCase().replace(/^\[|\]$/g, "");
    const ipv4 = /^(\d{1,3}\.){3}\d{1,3}$/.test(hostname);
    const ipv6 = hostname.includes(":");
    const isLocalHost = hostname === "localhost"
      || hostname.endsWith(".localhost")
      || hostname.endsWith(".local")
      || hostname.endsWith(".internal")
      || hostname === "::1"
      || hostname === "0:0:0:0:0:0:0:1";
    if (
      !["http:", "https:"].includes(url.protocol)
      || url.username
      || url.password
      || isLocalHost
      || (!ipv4 && !ipv6 && !hostname.includes("."))
      || isPrivateIpv4(hostname)
    ) {
      return jsonResponse({ error: "Only public HTTP or HTTPS URLs can be checked." }, 400, origin);
    }

    try {
      const body = new URLSearchParams({ url: url.href });
      const response = await fetch("https://www.virustotal.com/api/v3/urls", {
        method: "POST",
        headers: {
          "x-apikey": virusTotalApiKey,
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body,
        signal: AbortSignal.timeout(15000),
      });
      if (!response.ok) {
        const failure = await virusTotalError(response);
        return jsonResponse({ error: failure.message }, failure.status, origin);
      }

      const result = await response.json();
      const analysisId = result?.data?.id;
      if (typeof analysisId !== "string") {
        return jsonResponse({ error: "VirusTotal did not return an analysis reference." }, 502, origin);
      }
      return jsonResponse({ status: "queued", analysisId }, 202, origin);
    } catch {
      return jsonResponse({ error: "Couldn’t reach VirusTotal. Check your connection and try again." }, 502, origin);
    }
  }

  if (payload.action === "poll") {
    if (typeof payload.analysisId !== "string" || !/^[A-Za-z0-9_-]{10,256}$/.test(payload.analysisId)) {
      return jsonResponse({ error: "The VirusTotal analysis reference is invalid." }, 400, origin);
    }

    try {
      const response = await fetch(
        `https://www.virustotal.com/api/v3/analyses/${encodeURIComponent(payload.analysisId)}`,
        {
          headers: { "x-apikey": virusTotalApiKey },
          signal: AbortSignal.timeout(15000),
        },
      );
      if (!response.ok) {
        const failure = await virusTotalError(response);
        return jsonResponse({ error: failure.message }, failure.status, origin);
      }

      const result = await response.json();
      const attributes = result?.data?.attributes;
      if (!attributes || typeof attributes.status !== "string") {
        return jsonResponse({ error: "VirusTotal returned an incomplete report." }, 502, origin);
      }
      if (attributes.status !== "completed") {
        return jsonResponse({ status: "queued" }, 200, origin);
      }

      const stats = attributes.stats || {};
      const urlId = result?.meta?.url_info?.id;
      return jsonResponse({
        status: "completed",
        malicious: Number(stats.malicious) || 0,
        suspicious: Number(stats.suspicious) || 0,
        harmless: Number(stats.harmless) || 0,
        undetected: Number(stats.undetected) || 0,
        reportUrl: typeof urlId === "string"
          ? `https://www.virustotal.com/gui/url/${encodeURIComponent(urlId)}`
          : null,
      }, 200, origin);
    } catch {
      return jsonResponse({ error: "Couldn’t retrieve the VirusTotal report. Please try again." }, 502, origin);
    }
  }

  return jsonResponse({ error: "Choose a valid VirusTotal check action." }, 400, origin);
});
