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
      if (/^(?:\d{1,3}\.){3}\d{1,3}$/.test(host)) indicators.push("A link points directly to a numeric IP address.");
      if (/(bit\.ly|tinyurl\.com|t\.co|rb\.gy|is\.gd|cutt\.ly)$/i.test(host)) indicators.push("A shortened link hides its final destination.");
      if (host.split(".").some((part) => part.length > 28)) indicators.push("A link has an unusually long hostname.");
      if (/^(?:xn--|secure-|account-|login-)/i.test(host)) indicators.push("A link uses a hostname pattern sometimes used to imitate trusted sites.");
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

  $("#phishing-check-button").addEventListener("click", () => {
    const message = $("#message-input").value.trim();
    const result = $("#phishing-result");
    if (!message) {
      result.innerHTML = '<div class="tool-error">Paste a message first. Remove personal information before scanning.</div>';
      $("#message-input").focus();
      return;
    }
    const scan = scanMessage(message);
    const title = scan.level === "danger" ? "Several warning signs found" : scan.level === "caution" ? "A few things to double-check" : "No common warning signs found";
    const summary = scan.level === "safe"
      ? "This quick local scan didn’t spot common red flags. That doesn’t prove the message is safe."
      : "Treat this message carefully. Don’t click links or share sensitive details until you verify it.";
    const signals = scan.indicators.length
      ? `<ul>${scan.indicators.map((indicator) => `<li>${escapeHTML(indicator)}</li>`).join("")}</ul>`
      : "<div>No obvious urgency, sensitive-information request, or suspicious link pattern detected.</div>";
    result.innerHTML = `<div class="scan-heading scan-${scan.level}"><span class="scan-dot"></span>${title}</div><div>${summary}</div>${signals}<div style="margin-top:7px;color:#718198;font-size:8px">Heuristic only · ${scan.links} link${scan.links === 1 ? "" : "s"} checked · message analyzed on this device</div>`;
  });

  const authModal = $("#auth-modal");
  const authForm = $("#auth-form");
  const authName = $("#auth-name");
  const authEmail = $("#auth-email");
  const authPassword = $("#auth-password");
  const authError = $("#auth-error");
  let authMode = "signup";

  const readStore = (key, fallback) => {
    try {
      const value = localStorage.getItem(key);
      return value ? JSON.parse(value) : fallback;
    } catch {
      throw new Error("Browser storage is unavailable. Check your privacy settings and try again.");
    }
  };

  const writeStore = (key, value) => {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      throw new Error("Couldn’t save this local demo account. Your browser may have storage disabled or full.");
    }
  };

  const getSession = () => {
    try {
      return readStore("cyberpal-session", null);
    } catch {
      return null;
    }
  };

  const updateProfile = () => {
    const session = getSession();
    const isSignedIn = Boolean(session?.email);
    const name = isSignedIn ? session.name || session.email.split("@")[0] : "Guest";
    $("#profile-name").textContent = name;
    $("#profile-avatar").textContent = (name[0] || "G").toUpperCase();
    $("#profile-status").textContent = isSignedIn ? "Demo account" : "Local session";
    $("#auth-button").textContent = isSignedIn ? "Sign out" : "Sign in";
  };

  const openAuth = (mode = "signup") => {
    authMode = mode;
    authError.textContent = "";
    authForm.reset();
    const isSignup = mode === "signup";
    $("#auth-name-field").hidden = !isSignup;
    $("#auth-name").required = isSignup;
    $("#auth-title").textContent = isSignup ? "Create your account" : "Welcome back";
    $("#auth-eyebrow").textContent = isSignup ? "YOUR SPACE, YOUR PACE" : "GOOD TO SEE YOU AGAIN";
    $(".auth-description").textContent = isSignup ? "Create a local demo account to personalize your workspace." : "Sign in to your local Cyberpal demo account.";
    $("#auth-submit").textContent = isSignup ? "Create account" : "Sign in";
    $("#auth-switch-label").textContent = isSignup ? "Already have an account?" : "New to Cyberpal?";
    $("#auth-switch-button").textContent = isSignup ? "Sign in" : "Create account";
    authPassword.autocomplete = isSignup ? "new-password" : "current-password";
    authModal.hidden = false;
    authEmail.focus();
  };

  const closeAuth = () => { authModal.hidden = true; };
  $("#auth-button").addEventListener("click", () => {
    if (getSession()) {
      localStorage.removeItem("cyberpal-session");
      updateProfile();
      toast("You’ve signed out of this demo account.");
    } else openAuth("signup");
  });
  $("#profile-button").addEventListener("click", () => {
    if (getSession()) {
      localStorage.removeItem("cyberpal-session");
      updateProfile();
      toast("You’ve signed out of this demo account.");
    } else openAuth("signup");
  });
  $("#close-auth-button").addEventListener("click", closeAuth);
  authModal.addEventListener("click", (event) => { if (event.target === authModal) closeAuth(); });
  $("#auth-switch-button").addEventListener("click", () => openAuth(authMode === "signup" ? "signin" : "signup"));

  const hashPassword = async (password) => {
    if (!window.crypto?.subtle) throw new Error("Secure browser crypto isn’t available here. Open Cyberpal on localhost or HTTPS to use demo accounts.");
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(password));
    return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  };

  authForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    authError.textContent = "";
    const submit = $("#auth-submit");
    setBusy(submit, true, authMode === "signup" ? "Creating…" : "Signing in…");
    try {
      const email = authEmail.value.trim().toLowerCase();
      const passwordHash = await hashPassword(authPassword.value);
      const accounts = readStore("cyberpal-accounts", []);
      if (!Array.isArray(accounts)) throw new Error("Saved demo account data could not be read. Clear this site’s local storage and try again.");
      if (authMode === "signup") {
        if (accounts.some((account) => account.email === email)) throw new Error("An account with this email already exists in this browser. Sign in instead.");
        const account = { email, name: authName.value.trim(), passwordHash };
        writeStore("cyberpal-accounts", [...accounts, account]);
        writeStore("cyberpal-session", { email, name: account.name });
        toast("Your local demo account is ready.");
      } else {
        const account = accounts.find((item) => item.email === email && item.passwordHash === passwordHash);
        if (!account) throw new Error("Email or password doesn’t match a demo account saved in this browser.");
        writeStore("cyberpal-session", { email, name: account.name });
        toast("Welcome back to Cyberpal.");
      }
      closeAuth();
      updateProfile();
    } catch (error) {
      authError.textContent = error.message || "Couldn’t complete that action. Please try again.";
    } finally {
      setBusy(submit, false);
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

  const getAssistantReply = (question) => {
    const text = question.toLowerCase();
    if (/phish|scam|suspicious|email|text message|link/.test(text)) {
      return "Pause before acting. Check the sender’s full address, watch for pressure or requests for passwords and codes, and avoid unexpected links. If it claims to be from a company, open its official app or type its known address yourself. The scanner is only a quick heuristic, so verify important requests independently.";
    }
    if (/password|passphrase|passkey/.test(text)) {
      return "Use a long, unique passphrase for each account—around 16 characters or more is a good target. A password manager can create and remember unique passwords. Turn on a passkey or two-step verification where available. Don’t reuse a password just because this local checker calls it strong.";
    }
    if (/2fa|two.factor|multi.factor|mfa|authenticator/.test(text)) {
      return "Two-step verification adds a second check when you sign in. A passkey or security key is a strong option; an authenticator app is another good choice. Save recovery codes somewhere private and never share a one-time sign-in code with someone who contacts you.";
    }
    if (/ip address|public ip|ip lookup/.test(text)) {
      return "Your public IP is the address websites and online services can see for your connection. The lookup shares your IP with the third-party service named in the tool. Its location estimate is approximate, and it may show your internet provider or VPN.";
    }
    if (/domain|dns|registr/.test(text)) {
      return "The domain checker asks public RDAP and DNS services for registration and A/MX records. DNS records can change and a missing record isn’t always a sign of trouble. Check domains carefully before entering passwords or payment details.";
    }
    if (/account|secure|protect|start|begin/.test(text)) {
      return "A good first pass: use unique passwords with a password manager, enable two-step verification, install updates, and be cautious with unexpected links or payment requests. Start with one account you care about most and secure its recovery email too.";
    }
    return "I’m a local demo assistant, so I can share general security tips but I’m not connected to a live AI service. Try asking about phishing, passwords, two-step verification, public IPs, or domain checks. Never share passwords, verification codes, or private account details in chat.";
  };

  const addChatMessage = (message, kind) => {
    const bubble = document.createElement("div");
    bubble.className = `chat-message ${kind === "user" ? "user-message" : "assistant-message"}`;
    bubble.textContent = message;
    chatMessages.append(bubble);
    chatMessages.scrollTop = chatMessages.scrollHeight;
  };

  $("#chat-form").addEventListener("submit", (event) => {
    event.preventDefault();
    const question = chatInput.value.trim();
    if (!question) return;
    addChatMessage(question, "user");
    chatInput.value = "";
    window.setTimeout(() => addChatMessage(getAssistantReply(question), "assistant"), 250);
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
