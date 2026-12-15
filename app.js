(() => {
  const $ = (selector) => document.querySelector(selector);
  const escapeHTML = (value) => String(value).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[character]);

  const toast = (message) => {
    const element = $("#toast");
    element.textContent = message;
    element.classList.add("show");
    window.clearTimeout(toast.timer);
    toast.timer = window.setTimeout(() => element.classList.remove("show"), 3000);
  };

  const setBusy = (button, busy, label) => {
    if (busy) {
      button.dataset.originalLabel = button.innerHTML;
      button.disabled = true;
      button.innerHTML = `<span class="loading-spinner" aria-hidden="true"></span>${label}`;
    } else {
      button.disabled = false;
      if (button.dataset.originalLabel) {
        button.innerHTML = button.dataset.originalLabel;
        delete button.dataset.originalLabel;
      }
    }
  };

  const setButtonStyle = document.createElement("style");
  setButtonStyle.textContent = ".loading-spinner{width:12px;height:12px;border:2px solid #ffffff55;border-top-color:#fff;border-radius:50%;animation:cyberpal-spin .7s linear infinite}@keyframes cyberpal-spin{to{transform:rotate(360deg)}}button:disabled{opacity:.72;cursor:wait}";
  document.head.append(setButtonStyle);

  // Public IP lookup: the user's IP is shared with the selected lookup provider.
  $("#ip-check-button").addEventListener("click", async (event) => {
    const button = event.currentTarget;
    const result = $("#ip-result");
    setBusy(button, true, "Looking up…");
    result.innerHTML = '<div class="result-placeholder"><span class="pulse-dot"></span><span>Contacting IP lookup service…</span></div>';
    try {
      const response = await fetch("https://ipwho.is/", { signal: AbortSignal.timeout(10000) });
      if (!response.ok) throw new Error("The IP lookup service is unavailable right now.");
      const data = await response.json();
      if (!data.success || !data.ip) throw new Error(data.message || "The IP lookup service could not return your address.");
      const location = [data.city, data.region, data.country].filter(Boolean).join(", ");
      const provider = data.connection?.isp || data.connection?.org;
      result.innerHTML = `
        <div class="ip-address">${escapeHTML(data.ip)}</div>
        <div class="ip-location">${location ? `⌖ ${escapeHTML(location)}` : "Location unavailable"}</div>
        <div class="ip-meta">${provider ? `<strong>Network:</strong> ${escapeHTML(provider)}${data.timezone?.id ? " · " + escapeHTML(data.timezone.id) : ""}` : "Approximate details from a public lookup service"}</div>`;
    } catch (error) {
      result.innerHTML = `<div class="tool-error">${escapeHTML(error.name === "TimeoutError" ? "The lookup timed out. Please try again." : error.message || "Could not load your IP details. Check your connection and try again.")}</div>`;
    } finally {
      setBusy(button, false);
    }
  });

  // This heuristic runs only in the browser; the password value is never persisted.
  const passwordInput = $("#password-input");
  const updatePasswordStrength = () => {
    const password = passwordInput.value;
    const meter = $(".strength-meter");
    const bars = [...meter.children];
    const label = $("#strength-label");
    const scoreText = $("#strength-score");

    if (!password) {
      bars.forEach((bar) => { bar.style.background = ""; });
      label.textContent = "Waiting for password";
      scoreText.textContent = "—";
      return;
    }

    let score = 0;
    const checks = [
      password.length >= 8,
      password.length >= 12,
      password.length >= 16,
      /[a-z]/.test(password) && /[A-Z]/.test(password),
      /\d/.test(password),
      /[^A-Za-z0-9]/.test(password),
    ];
    score = checks.filter(Boolean).length;
    const normalized = password.toLowerCase();
    const common = /^(password|qwerty|letmein|welcome|admin|iloveyou|123456|abc123)/i.test(password);
    if (common) score = Math.min(score, 1);
    if (/(.)\1{2,}/.test(password)) score = Math.max(0, score - 1);
    if (/0123|1234|2345|3456|4567|5678|6789|abcd|bcde|cdef|qwer|asdf/i.test(normalized)) score = Math.max(0, score - 1);
    score = Math.min(score, 5);

    const labels = ["Very weak", "Weak", "Fair", "Good", "Strong", "Very strong"];
    const colors = ["#ff746f", "#ff946c", "#f4be66", "#b8ce65", "#65d39a", "#42d5a1"];
    bars.forEach((bar, index) => {
      bar.style.background = index < score ? colors[score] : "";
    });
    label.textContent = common ? "Common password" : labels[score];
    label.style.color = colors[score];
    scoreText.textContent = `${score}/5`;
    scoreText.style.color = colors[score];
  };
  passwordInput.addEventListener("input", updatePasswordStrength);
  $("#password-visibility").addEventListener("click", (event) => {
    const button = event.currentTarget;
    const visible = passwordInput.type === "password";
    passwordInput.type = visible ? "text" : "password";
    button.setAttribute("aria-label", visible ? "Hide password" : "Show password");
  });

  const validDomain = (domain) => domain.length <= 253
    && domain.split(".").length >= 2
    && domain.split(".").every((label) => label.length > 0 && label.length <= 63
      && /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/i.test(label));

  const readDnsRecords = async (domain, type) => {
    const url = new URL("https://cloudflare-dns.com/dns-query");
    url.searchParams.set("name", domain);
    url.searchParams.set("type", type);
    const response = await fetch(url, {
      headers: { accept: "application/dns-json" },
      signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) throw new Error(`DNS ${type} lookup failed.`);
    const data = await response.json();
    return (data.Answer || []).filter((answer) => answer.type === (type === "A" ? 1 : 15)).map((answer) => answer.data);
  };

  const getRegistrar = (rdap) => {
    for (const entity of rdap.entities || []) {
      if (!(entity.roles || []).includes("registrar")) continue;
      const card = entity.vcardArray?.[1] || [];
      const name = card.find((item) => item[0] === "fn")?.[3];
      if (name) return name;
    }
    return null;
  };

  const getRdapDate = (rdap, action) => {
    const event = (rdap.events || []).find((item) => item.eventAction?.toLowerCase().includes(action));
    if (!event?.eventDate) return null;
    const date = new Date(event.eventDate);
    return Number.isNaN(date.getTime()) ? null : date.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
  };

  $("#domain-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const input = $("#domain-input");
    const result = $("#domain-result");
    const button = event.currentTarget.querySelector("button");
    const domain = input.value.trim().toLowerCase().replace(/^https?:\/\//, "").split(/[/?#]/)[0].replace(/\.$/, "");
    if (!validDomain(domain)) {
      result.innerHTML = '<span class="tool-error">Enter a valid domain, like example.com.</span>';
      input.focus();
      return;
    }
    setBusy(button, true, "Checking…");
    result.innerHTML = '<span class="result-placeholder"><span class="pulse-dot"></span> Checking public records…</span>';
    try {
      const [rdapResult, aResult, mxResult] = await Promise.allSettled([
        fetch(`https://rdap.org/domain/${encodeURIComponent(domain)}`, { signal: AbortSignal.timeout(10000) })
          .then(async (response) => {
            if (!response.ok) throw new Error(response.status === 404 ? "No registration record found." : "Registration lookup failed.");
            return response.json();
          }),
        readDnsRecords(domain, "A"),
        readDnsRecords(domain, "MX"),
      ]);

      const rdap = rdapResult.status === "fulfilled" ? rdapResult.value : null;
      const addresses = aResult.status === "fulfilled" ? aResult.value : [];
      const mailServers = mxResult.status === "fulfilled" ? mxResult.value : [];
      const registrar = rdap ? getRegistrar(rdap) : null;
      const expiry = rdap ? getRdapDate(rdap, "expiration") : null;
      const registration = rdap ? getRdapDate(rdap, "registration") : null;
      const registrationStatus = rdap
        ? `<span class="domain-status">Registration record found</span>`
        : `<span class="domain-status">${escapeHTML(rdapResult.reason?.message || "Registration details unavailable")}</span>`;
      const details = [
        registrar && `<strong>Registrar:</strong> ${escapeHTML(registrar)}`,
        registration && `<strong>Registered:</strong> ${escapeHTML(registration)}`,
        expiry && `<strong>Expires:</strong> ${escapeHTML(expiry)}`,
        addresses.length && `<strong>A:</strong> ${addresses.map(escapeHTML).join(", ")}`,
        mailServers.length && `<strong>MX:</strong> ${mailServers.map(escapeHTML).join(", ")}`,
        !addresses.length && aResult.status === "fulfilled" && "<strong>A:</strong> No records",
        !mailServers.length && mxResult.status === "fulfilled" && "<strong>MX:</strong> No records",
      ].filter(Boolean);
      if (!rdap && aResult.status === "rejected" && mxResult.status === "rejected") {
        throw new Error("Couldn’t reach the public lookup services. Check your connection and try again.");
      }
      result.innerHTML = `${registrationStatus}<div class="domain-records">${details.join("<br>") || "No additional records returned."}</div>`;
    } catch (error) {
      result.innerHTML = `<span class="tool-error">${escapeHTML(error.name === "TimeoutError" ? "The lookup timed out. Please try again." : error.message || "Couldn’t check this domain. Please try again.")}</span>`;
    } finally {
      setBusy(button, false);
    }
  });

  const scanMessage = (message) => {
    const indicators = [];
    const text = message.toLowerCase();
    const links = message.match(/(?:https?:\/\/|www\.)[^\s<>"']+/gi) || [];
    const knownBrands = [
      { name: "Google", domain: "google.com", label: "google" },
      { name: "Microsoft", domain: "microsoft.com", label: "microsoft" },
      { name: "Apple", domain: "apple.com", label: "apple" },
      { name: "PayPal", domain: "paypal.com", label: "paypal" },
      { name: "Amazon", domain: "amazon.com", label: "amazon" },
      { name: "Facebook", domain: "facebook.com", label: "facebook" },
      { name: "Instagram", domain: "instagram.com", label: "instagram" },
      { name: "Netflix", domain: "netflix.com", label: "netflix" },
      { name: "LinkedIn", domain: "linkedin.com", label: "linkedin" },
      { name: "Yahoo", domain: "yahoo.com", label: "yahoo" },
      { name: "Dropbox", domain: "dropbox.com", label: "dropbox" },
    ];
    const normalizeLookalike = (host) => host
      .toLowerCase()
      .replace(/[０-９]/g, (digit) => String.fromCharCode(digit.charCodeAt(0) - 0xfee0))
      .replace(/0/g, "o")
      .replace(/1/g, "i")
      .replace(/3/g, "e")
      .replace(/4/g, "a")
      .replace(/5/g, "s")
      .replace(/7/g, "t");
    const urgentPatterns = [
      /\b(act now|immediately|urgent|final notice|within 24 hours|account.{0,20}(?:suspend|locked|terminat)|verify.{0,20}(?:now|immediately))\b/i,
      /\b(password|login|sign in|social security|bank details|credit card|one.time code|verification code)\b.{0,40}\b(confirm|verify|send|provide|update|enter|reply)\b/i,
      /\b(prize|winner|claim your|gift card|free money|refund waiting)\b/i,
      /\b(wire transfer|gift cards?|crypto(?:currency)?|payment.{0,20}immediately)\b/i,
    ];
    const indicatorsByPattern = [
      "Urgent or threatening language that pressures you to act quickly.",
      "A request to share or verify sensitive account information.",
      "A prize or reward claim that may be used to lure you into clicking.",
      "An unusual payment or transfer request.",
    ];
    urgentPatterns.forEach((pattern, index) => {
      if (pattern.test(text)) indicators.push(indicatorsByPattern[index]);
    });
    for (const link of links) {
      const cleaned = link.replace(/[),.!?]+$/, "");
      let parsed;
      try {
        parsed = new URL(cleaned.startsWith("www.") ? `https://${cleaned}` : cleaned);
      } catch {
        indicators.push("A link could not be read clearly. Avoid opening unexpected links.");
        continue;
      }
      const host = parsed.hostname.toLowerCase();
      const bareHost = host.replace(/^www\./, "");
      const normalizedHost = normalizeLookalike(bareHost);
      if (parsed.protocol === "http:") {
        indicators.push("This link uses unencrypted HTTP. The connection is not protected in transit.");
      }
      if (/^(?:\d{1,3}\.){3}\d{1,3}$/.test(host)) indicators.push("A link points directly to a numeric IP address.");
      if (/(bit\.ly|tinyurl\.com|t\.co|rb\.gy|is\.gd|cutt\.ly)$/i.test(host)) indicators.push("A shortened link hides its final destination.");
      if (host.split(".").some((part) => part.length > 28)) indicators.push("A link has an unusually long hostname.");
      if (/^(?:xn--|secure-|account-|login-)/i.test(host)) indicators.push("A link uses a hostname pattern sometimes used to imitate trusted sites.");
      const impersonatedBrand = knownBrands.find(({ domain, label }) => {
        const isOfficialDomain = bareHost === domain || bareHost.endsWith(`.${domain}`);
        const isNormalizedImpersonation = normalizedHost === domain && bareHost !== domain;
        const containsBrandBeforeForeignDomain = bareHost.includes(`${domain}.`);
        const rootLabel = bareHost.split(".").slice(-2, -1)[0] || "";
        const hasBrandInRootLabel = rootLabel !== label
          && (rootLabel.startsWith(`${label}-`) || rootLabel.startsWith(`${label}0`) || rootLabel.startsWith(`${label}1`));
        return !isOfficialDomain && (isNormalizedImpersonation || containsBrandBeforeForeignDomain || hasBrandInRootLabel);
      });
      if (impersonatedBrand) {
        indicators.push(`This domain resembles ${impersonatedBrand.name} but is not its official domain. Don’t sign in or share information through it.`);
      }
    }
    const senderDomain = message.match(/\b[\w.+-]+@([\w.-]+\.[a-z]{2,})\b/i)?.[1]?.toLowerCase();
    if (senderDomain && links.length) {
      try {
        const firstLink = links[0].replace(/[),.!?]+$/, "");
        const linkHost = new URL(firstLink.startsWith("www.") ? `https://${firstLink}` : firstLink).hostname.toLowerCase();
        const registrableLike = (host) => host.split(".").slice(-2).join(".");
        if (registrableLike(senderDomain) !== registrableLike(linkHost)) {
          indicators.push("The sender’s email domain differs from the linked website.");
        }
      } catch {
        // Link parsing above already reports unreadable links.
      }
    }
    const uniqueIndicators = [...new Set(indicators)];
    const score = Math.min(uniqueIndicators.length, 5);
    const level = score >= 3 ? "danger" : score > 0 ? "caution" : "safe";
    return { indicators: uniqueIndicators, level, links: links.length };
  };

  const renderLocalMessageScan = (result, scan) => {
    const title = scan.level === "danger" ? "Several warning signs found" : scan.level === "caution" ? "A few things to double-check" : "No common warning signs found";
    const summary = scan.level === "safe"
      ? "This quick local scan didn’t spot common red flags. That doesn’t prove the message is safe."
      : "Treat this message carefully. Don’t click links or share sensitive details until you verify it.";
    const signals = scan.indicators.length
      ? `<ul>${scan.indicators.map((indicator) => `<li>${escapeHTML(indicator)}</li>`).join("")}</ul>`
      : "<div>No obvious urgency, sensitive-information request, or suspicious link pattern detected.</div>";
    result.innerHTML = `<div class="scan-heading scan-${scan.level}"><span class="scan-dot"></span>${title}</div><div>${summary}</div>${signals}<div style="margin-top:7px;color:#718198;font-size:8px">Local heuristic · ${scan.links} link${scan.links === 1 ? "" : "s"} checked · not a guarantee</div>`;
  };

  const addPhishingNotice = (result, message, kind = "info") => {
    const notice = document.createElement("div");
    notice.className = kind === "error" ? "tool-error" : "phishing-notice";
    notice.textContent = message;
    result.append(notice);
  };

  $("#phishing-check-button").addEventListener("click", async (event) => {
    const button = event.currentTarget;
    const message = $("#message-input").value.trim();
    const result = $("#phishing-result");
    if (!message) {
      result.innerHTML = '<div class="tool-error">Paste a message first. Remove personal information before scanning.</div>';
      $("#message-input").focus();
      return;
    }
    if (message.length > 4000) {
      result.innerHTML = '<div class="tool-error">Messages must be 4,000 characters or fewer.</div>';
      return;
    }

    const scan = scanMessage(message);
    renderLocalMessageScan(result, scan);

    if (!$("#phishing-gemini-consent").checked) {
      addPhishingNotice(result, "The message hasn’t been sent. Check the consent box above and scan again to request Gemini’s analysis.");
      return;
    }
    if (!supabaseClient) {
      addPhishingNotice(result, "Gemini analysis isn’t configured. The local scan above is still available.", "error");
      return;
    }
    if (!currentUser) {
      addPhishingNotice(result, "Sign in to get Gemini’s analysis. The message has not been sent.", "error");
      openAuth("signin");
      return;
    }
    if (!currentUser.email_confirmed_at) {
      addPhishingNotice(result, "Confirm your Cyberpal email before requesting Gemini analysis. The message has not been sent.", "error");
      return;
    }

    setBusy(button, true, "Asking Gemini…");
    const pending = document.createElement("div");
    pending.className = "phishing-notice";
    pending.textContent = "Sending your message to Gemini for analysis…";
    result.append(pending);
    try {
      const { data, error } = await supabaseClient.functions.invoke("cyberpal_ai_chat", {
        body: { mode: "phishing", message },
      });
      if (error) {
        const detail = typeof error.context?.json === "function"
          ? await error.context.json().catch(() => null)
          : null;
        throw new Error(detail?.error || error.message || "Gemini analysis is unavailable.");
      }
      if (typeof data?.reply !== "string" || !data.reply.trim()) {
        throw new Error("Gemini returned an empty analysis. Please try again.");
      }

      pending.remove();
      const heading = document.createElement("div");
      heading.className = "scan-heading scan-caution";
      heading.textContent = "Gemini’s assessment · not a guarantee";
      const analysis = document.createElement("div");
      analysis.className = "phishing-ai-analysis";
      analysis.textContent = data.reply.trim();
      result.append(heading, analysis);
    } catch (error) {
      pending.remove();
      addPhishingNotice(result, error.message || "Gemini couldn’t analyze this message. Please try again.", "error");
    } finally {
      setBusy(button, false);
    }
  });

  const authModal = $("#auth-modal");
  const authForm = $("#auth-form");
  const authName = $("#auth-name");
  const authEmail = $("#auth-email");
  const authPassword = $("#auth-password");
  const authError = $("#auth-error");
  const authNotice = $("#auth-setup-notice");
  const supabaseConfig = window.CYBERPAL_SUPABASE_CONFIG || {};
  const supabaseConfigured = Boolean(
    window.supabase?.createClient
    && /^https:\/\/[^/]+\.supabase\.co$/i.test(supabaseConfig.url || "")
    && supabaseConfig.anonKey
    && !String(supabaseConfig.anonKey).startsWith("YOUR_"),
  );
  const supabaseClient = supabaseConfigured
    ? window.supabase.createClient(supabaseConfig.url, supabaseConfig.anonKey)
    : null;
  const firstAdminEmail = String(supabaseConfig.firstAdminEmail || "").trim().toLowerCase();
  let authMode = "signup";
  let currentUser = null;
  let currentProfile = null;
  let profileLoadId = 0;
  let chatHistory = [];
  let chatOwnerId = null;

  if (!supabaseConfigured) {
    authNotice.hidden = false;
    authNotice.textContent = "Secure sign-in is not connected yet. The site owner needs to finish the Supabase setup before accounts can be created.";
    $("#auth-submit").disabled = true;
  }

  const updateProfile = () => {
    const isSignedIn = Boolean(currentUser?.email);
    const isAdmin = currentProfile?.role === "admin";
    const name = isSignedIn
      ? currentProfile?.display_name || currentUser.user_metadata?.name || currentUser.email.split("@")[0]
      : "Guest";
    $("#profile-name").textContent = name;
    $("#profile-avatar").textContent = (name[0] || "G").toUpperCase();
    $("#profile-status").textContent = isAdmin ? "Administrator" : isSignedIn ? "Member account" : "Not signed in";
    $("#auth-button").textContent = isSignedIn ? "Sign out" : "Sign in";
    $("#admin-nav-link").hidden = !isAdmin;
    $("#admin-panel").hidden = !isAdmin;
    if (!isAdmin) {
      $("#admin-users-body").innerHTML = '<tr><td colspan="4" class="admin-table-state">Administrator access required.</td></tr>';
      $("#admin-user-count").textContent = "— users";
    }
  };

  const openAuth = (mode = "signup") => {
    authMode = mode;
    authError.textContent = "";
    authNotice.hidden = !supabaseConfigured;
    authNotice.classList.remove("auth-info");
    if (!supabaseConfigured) {
      authNotice.textContent = "Secure sign-in is not connected yet. The site owner needs to finish the Supabase setup before accounts can be created.";
    } else authNotice.textContent = "";
    authForm.reset();
    const isSignup = mode === "signup";
    $("#auth-name-field").hidden = !isSignup;
    $("#auth-name").required = isSignup;
    $("#auth-title").textContent = isSignup ? "Create your account" : "Welcome back";
    $("#auth-eyebrow").textContent = isSignup ? "YOUR SPACE, YOUR PACE" : "GOOD TO SEE YOU AGAIN";
    $(".auth-description").textContent = isSignup ? "Create a secure account to personalize your workspace." : "Sign in to your Cyberpal account.";
    $("#auth-submit").textContent = isSignup ? "Create account" : "Sign in";
    $("#auth-submit").disabled = !supabaseConfigured;
    $("#auth-switch-label").textContent = isSignup ? "Already have an account?" : "New to Cyberpal?";
    $("#auth-switch-button").textContent = isSignup ? "Sign in" : "Create account";
    authPassword.autocomplete = isSignup ? "new-password" : "current-password";
    authModal.hidden = false;
    authEmail.focus();
  };

  const closeAuth = () => { authModal.hidden = true; };
  const signOut = async () => {
    if (!supabaseClient) return;
    const { error } = await supabaseClient.auth.signOut();
    if (error) {
      toast(`Couldn’t sign out: ${error.message}`);
      return;
    }
    currentUser = null;
    currentProfile = null;
    updateProfile();
    toast("You’ve signed out of Cyberpal.");
  };
  $("#auth-button").addEventListener("click", () => currentUser ? signOut() : openAuth("signup"));
  $("#profile-button").addEventListener("click", () => currentUser ? signOut() : openAuth("signup"));
  $("#close-auth-button").addEventListener("click", closeAuth);
  authModal.addEventListener("click", (event) => { if (event.target === authModal) closeAuth(); });
  $("#auth-switch-button").addEventListener("click", () => openAuth(authMode === "signup" ? "signin" : "signup"));

  let pendingVirusTotal = null;
  const virusTotalForm = $("#virustotal-form");
  const virusTotalSubmit = $("#virustotal-submit");
  const virusTotalResult = $("#virustotal-result");

  const normalizeCheckUrl = (value) => {
    const candidate = value.trim();
    const normalized = new URL(/^[a-z][a-z\d+.-]*:\/\//i.test(candidate) ? candidate : `https://${candidate}`);
    if (!["http:", "https:"].includes(normalized.protocol)) {
      throw new Error("Enter a web address starting with http:// or https://.");
    }
    if (!normalized.hostname || normalized.username || normalized.password) {
      throw new Error("Enter a valid public web address without a username or password.");
    }
    const hostname = normalized.hostname.toLowerCase().replace(/^\[|\]$/g, "");
    const ipv4 = /^(\d{1,3}\.){3}\d{1,3}$/.test(hostname);
    if (hostname === "localhost" || hostname.endsWith(".localhost") || hostname.endsWith(".local")) {
      throw new Error("Local network addresses can’t be checked with VirusTotal.");
    }
    if (!ipv4 && !hostname.includes(".") && !hostname.includes(":")) {
      throw new Error("Enter a complete public web address, such as example.com.");
    }
    return normalized.href;
  };

  const showVirusTotalMessage = (message, kind = "info") => {
    virusTotalResult.replaceChildren();
    virusTotalResult.className = `virustotal-result vt-${kind}`;
    const paragraph = document.createElement("p");
    paragraph.textContent = message;
    virusTotalResult.append(paragraph);
  };

  const showVirusTotalReport = (report) => {
    virusTotalResult.replaceChildren();
    virusTotalResult.className = `virustotal-result ${report.malicious > 0 ? "vt-danger" : report.suspicious > 0 ? "vt-caution" : "vt-safe"}`;
    const title = document.createElement("strong");
    title.textContent = report.malicious > 0
      ? "VirusTotal detected malicious activity"
      : report.suspicious > 0
        ? "VirusTotal found suspicious signals"
        : "VirusTotal reported no detections";
    const counts = document.createElement("p");
    counts.textContent = `${report.malicious} malicious · ${report.suspicious} suspicious · ${report.harmless} harmless · ${report.undetected} undetected`;
    const note = document.createElement("p");
    note.textContent = "This is a vendor-reputation result, not a guarantee. A clean result does not prove a URL is safe.";
    virusTotalResult.append(title, counts, note);
    if (report.reportUrl) {
      const link = document.createElement("a");
      link.href = report.reportUrl;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.textContent = "View VirusTotal report";
      virusTotalResult.append(link);
    }
  };

  const invokeVirusTotal = async (body) => {
    const { data, error } = await supabaseClient.functions.invoke("virustotal-url-check", { body });
    if (error) {
      if (error.context?.json) {
        const detail = await error.context.json().catch(() => null);
        if (detail?.error) throw new Error(detail.error);
      }
      throw new Error(error.message || "VirusTotal is temporarily unavailable.");
    }
    return data;
  };

  const getVirusTotalStatus = async (analysisId) => invokeVirusTotal({ action: "poll", analysisId });

  virusTotalForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!supabaseClient) {
      showVirusTotalMessage("Secure sign-in isn’t configured yet, so VirusTotal checks are unavailable.", "error");
      return;
    }
    if (!currentUser) {
      showVirusTotalMessage("Sign in to Cyberpal before checking a URL with VirusTotal.", "info");
      openAuth("signin");
      return;
    }
    if (!$("#virustotal-consent").checked) {
      showVirusTotalMessage("Please confirm that you understand the URL will be shared with VirusTotal.", "error");
      return;
    }

    let url;
    try {
      url = normalizeCheckUrl($("#virustotal-url").value);
    } catch (error) {
      showVirusTotalMessage(error.message, "error");
      $("#virustotal-url").focus();
      return;
    }

    setBusy(virusTotalSubmit, true, pendingVirusTotal?.url === url ? "Checking report…" : "Submitting…");
    showVirusTotalMessage("Sending the URL to VirusTotal for a reputation check…");
    try {
      if (!pendingVirusTotal || pendingVirusTotal.url !== url) {
        const submitted = await invokeVirusTotal({ action: "submit", url });
        if (!submitted?.analysisId) throw new Error("VirusTotal did not return an analysis ID.");
        pendingVirusTotal = { url, analysisId: submitted.analysisId };
      }

      let report = null;
      for (let attempt = 0; attempt < 3; attempt += 1) {
        await new Promise((resolve) => window.setTimeout(resolve, 5000));
        report = await getVirusTotalStatus(pendingVirusTotal.analysisId);
        if (report.status === "completed") break;
      }

      if (report?.status === "completed") {
        pendingVirusTotal = null;
        virusTotalSubmit.innerHTML = 'Check URL <span aria-hidden="true">→</span>';
        showVirusTotalReport(report);
      } else {
        virusTotalSubmit.textContent = "Check report status";
        showVirusTotalMessage("VirusTotal is still analyzing this URL. Tap “Check report status” in a few seconds to refresh.", "info");
      }
    } catch (error) {
      showVirusTotalMessage(error.message || "Couldn’t check this URL. Please try again later.", "error");
    } finally {
      virusTotalSubmit.disabled = false;
      let samePendingUrl = false;
      try {
        samePendingUrl = pendingVirusTotal?.url === normalizeCheckUrl($("#virustotal-url").value);
      } catch {
        samePendingUrl = false;
      }
      virusTotalSubmit.innerHTML = samePendingUrl
        ? "Check report status"
        : 'Check URL <span aria-hidden="true">→</span>';
      delete virusTotalSubmit.dataset.originalLabel;
    }
  });

  const setAdminUsers = (users) => {
    $("#admin-user-count").textContent = `${users.length} user${users.length === 1 ? "" : "s"}`;
    $("#admin-users-body").innerHTML = users.length
      ? users.map((user) => {
        const joined = user.created_at ? new Date(user.created_at).toLocaleDateString() : "—";
        const displayName = user.display_name || user.email.split("@")[0];
        return `<tr><td>${escapeHTML(displayName)}</td><td>${escapeHTML(user.email)}</td><td><span class="role-badge ${user.role === "admin" ? "role-admin" : ""}">${escapeHTML(user.role)}</span></td><td>${escapeHTML(joined)}</td></tr>`;
      }).join("")
      : '<tr><td colspan="4" class="admin-table-state">No accounts yet.</td></tr>';
  };

  const loadAdminUsers = async (loadId) => {
    $("#admin-error").textContent = "";
    $("#admin-users-body").innerHTML = '<tr><td colspan="4" class="admin-table-state">Loading accounts…</td></tr>';
    try {
      const { data, error } = await supabaseClient
        .from("profiles")
        .select("id,email,display_name,role,created_at")
        .order("created_at", { ascending: false });
      if (error) throw error;
      if (loadId !== profileLoadId || currentProfile?.role !== "admin") return;
      setAdminUsers(data || []);
    } catch (error) {
      if (loadId !== profileLoadId) return;
      $("#admin-users-body").innerHTML = '<tr><td colspan="4" class="admin-table-state">Couldn’t load accounts.</td></tr>';
      $("#admin-error").textContent = `Admin list unavailable: ${error.message}`;
    }
  };

  const loadAccountProfile = async (user) => {
    const loadId = ++profileLoadId;
    if (user?.id !== chatOwnerId) chatHistory = [];
    chatOwnerId = user?.id || null;
    currentUser = user;
    currentProfile = null;
    updateProfile();
    if (!user || !supabaseClient) return;

    try {
      const { data, error } = await supabaseClient
        .from("profiles")
        .select("id,email,display_name,role,created_at")
        .eq("id", user.id)
        .maybeSingle();
      if (error) throw error;
      if (!data) throw new Error("Your profile is missing. The site owner needs to apply the Supabase database setup.");
      let profile = data;

      if (
        firstAdminEmail
        && user.email_confirmed_at
        && user.email?.toLowerCase() === firstAdminEmail
        && profile.role !== "admin"
      ) {
        const { data: promoted, error: promotionError } = await supabaseClient.rpc("promote_initial_admin");
        if (promotionError) throw promotionError;
        if (promoted) {
          profile = { ...profile, role: "admin" };
          toast("Administrator access is enabled for your account.");
        }
      }

      if (loadId !== profileLoadId) return;
      currentProfile = profile;
      updateProfile();
      if (profile.role === "admin") await loadAdminUsers(loadId);
    } catch (error) {
      if (loadId !== profileLoadId) return;
      currentProfile = { role: "member", display_name: user.user_metadata?.name || null };
      updateProfile();
      toast(`Account loaded, but profile setup needs attention: ${error.message}`);
    }
  };

  if (supabaseClient) {
    supabaseClient.auth.onAuthStateChange((_event, session) => {
      void loadAccountProfile(session?.user || null);
    });
    supabaseClient.auth.getSession().then(({ data, error }) => {
      if (error) {
        toast(`Couldn’t restore your session: ${error.message}`);
        return;
      }
      void loadAccountProfile(data.session?.user || null);
    });
  }

  authForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!supabaseClient) {
      authNotice.hidden = false;
      return;
    }
    authError.textContent = "";
    authNotice.hidden = true;
    const submit = $("#auth-submit");
    setBusy(submit, true, authMode === "signup" ? "Creating…" : "Signing in…");
    try {
      const email = authEmail.value.trim().toLowerCase();
      if (authMode === "signup") {
        const { data, error } = await supabaseClient.auth.signUp({
          email,
          password: authPassword.value,
          options: {
            data: { name: authName.value.trim() },
            emailRedirectTo: window.location.href.split("#")[0],
          },
        });
        if (error) throw error;
        if (!data.session) {
          authNotice.hidden = false;
          authNotice.classList.add("auth-info");
          authNotice.textContent = `Check ${email} for a confirmation link, then return here to sign in.`;
          authPassword.value = "";
          return;
        }
        await loadAccountProfile(data.user);
        closeAuth();
        toast("Your Cyberpal account is ready.");
      } else {
        const { data, error } = await supabaseClient.auth.signInWithPassword({ email, password: authPassword.value });
        if (error) throw error;
        await loadAccountProfile(data.user);
        closeAuth();
        toast("Welcome back to Cyberpal.");
      }
    } catch (error) {
      authError.textContent = error.message || "Couldn’t complete that action. Please try again.";
    } finally {
      submit.disabled = !supabaseConfigured;
      if (submit.dataset.originalLabel) {
        submit.innerHTML = submit.dataset.originalLabel;
        delete submit.dataset.originalLabel;
      }
    }
  });
  updateProfile();

  const chatPanel = $("#chat-panel");
  const chatInput = $("#chat-input");
  const chatMessages = $("#chat-messages");
  const setChatOpen = (open) => {
    chatPanel.hidden = !open;
    $("#chat-launcher").hidden = open;
    if (open) chatInput.focus();
  };
  $("#chat-launcher").addEventListener("click", () => setChatOpen(true));
  $("#open-chat-button").addEventListener("click", () => setChatOpen(true));
  $("#close-chat-button").addEventListener("click", () => setChatOpen(false));

  const addChatMessage = (message, kind) => {
    const bubble = document.createElement("div");
    bubble.className = `chat-message ${kind === "user" ? "user-message" : "assistant-message"}`;
    bubble.textContent = message;
    chatMessages.append(bubble);
    chatMessages.scrollTop = chatMessages.scrollHeight;
    return bubble;
  };

  const chatForm = $("#chat-form");
  const chatSendButton = chatForm.querySelector('button[type="submit"]');
  let chatBusy = false;

  chatForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (chatBusy) return;
    const question = chatInput.value.trim();
    if (!question) return;
    if (!currentUser) {
      addChatMessage("Please sign in to use the AI assistant.", "assistant");
      openAuth("signin");
      return;
    }
    if (!currentUser.email_confirmed_at) {
      addChatMessage("Please confirm your Cyberpal email before chatting.", "assistant");
      return;
    }

    addChatMessage(question, "user");
    chatInput.value = "";
    const pendingBubble = addChatMessage("Thinking…", "assistant");
    const messages = [...chatHistory, { role: "user", text: question }].slice(-12);
    chatBusy = true;
    chatInput.disabled = true;
    setBusy(chatSendButton, true, "…");

    try {
      const { data, error } = await supabaseClient.functions.invoke("cyberpal_ai_chat", {
        body: { messages },
      });
      if (error) {
        const detail = typeof error.context?.json === "function"
          ? await error.context.json().catch(() => null)
          : null;
        throw new Error(detail?.error || error.message || "The AI assistant is unavailable.");
      }
      if (typeof data?.reply !== "string" || !data.reply.trim()) {
        throw new Error("The AI assistant returned an empty reply. Please try again.");
      }

      pendingBubble.textContent = data.reply;
      chatHistory = [...messages, { role: "model", text: data.reply }].slice(-12);
    } catch (error) {
      pendingBubble.textContent = error.message || "Couldn’t reach the AI assistant. Please try again.";
    } finally {
      chatBusy = false;
      chatInput.disabled = false;
      chatSendButton.disabled = false;
      if (chatSendButton.dataset.originalLabel) {
        chatSendButton.innerHTML = chatSendButton.dataset.originalLabel;
        delete chatSendButton.dataset.originalLabel;
      }
      chatInput.focus();
    }
  });
  chatMessages.addEventListener("click", (event) => {
    const chip = event.target.closest(".suggestion-chip");
    if (!chip) return;
    chatInput.value = chip.textContent;
    $("#chat-form").requestSubmit();
  });

  document.querySelectorAll(".nav-link").forEach((link) => {
    link.addEventListener("click", () => {
      document.querySelectorAll(".nav-link").forEach((item) => item.classList.remove("active"));
      link.classList.add("active");
    });
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      closeAuth();
      if (!chatPanel.hidden) setChatOpen(false);
    }
  });
})();
