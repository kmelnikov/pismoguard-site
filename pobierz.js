// Cookieless 1st-party pilot download page controller (0 cookies, 0 localStorage, 0 3P pixels).
const WORKSPACE_ENDPOINT =
  window.PISMOGUARD_WAITLIST_URL ||
  "https://script.google.com/macros/s/AKfycbxcHkFmUU7cMmc6lQI9EiqWYuSzfXrEZjdgMfTA4ad_dGTrc5WrChMYFi3mzQSyldRd/exec";

const MANIFEST_URL = window.PISMOGUARD_MANIFEST_URL || "release-manifest.json";

function createEphemeralSid() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return "sid_" + Math.random().toString(36).slice(2) + Date.now().toString(36);
}

function parseAttribution(search) {
  const params = new URLSearchParams(search || "");
  const clean = (key) => (params.get(key) || "").trim().slice(0, 120);
  return {
    rawSearch: (search || "").slice(0, 400),
    gclid: clean("gclid"),
    fbclid: clean("fbclid"),
    bridge: clean("utm_source") === "meta_form" ? "meta_form_bridge" : "",
  };
}

function buildCompactUtm(attr, sid) {
  const parts = [];
  if (attr.rawSearch) parts.push(attr.rawSearch.replace(/^\?/, ""));
  parts.push("sid=" + encodeURIComponent(sid), "page=pobierz");
  return "?" + parts.join("&");
}

function trackPilotEvent(ctx, eventName, extra = {}) {
  if (!WORKSPACE_ENDPOINT) return Promise.resolve(false);
  const payload = {
    type: "event",
    event: eventName,
    ts: new Date().toISOString(),
    sid: ctx.sid,
    utm: buildCompactUtm(ctx.attr, ctx.sid),
    gclid: ctx.attr.gclid,
    fbclid: ctx.attr.fbclid,
    bridge: ctx.attr.bridge,
    ...extra,
  };
  return fetch(WORKSPACE_ENDPOINT, {
    method: "POST",
    mode: "no-cors",
    credentials: "omit",
    keepalive: true,
    headers: { "Content-Type": "text/plain;charset=UTF-8" },
    body: JSON.stringify(payload),
  })
    .then(() => true)
    .catch((err) => {
      console.warn("PismoGuard pilot telemetry failed", { event: eventName, message: String(err) });
      return false;
    });
}

function isSafeDownloadUrl(url) {
  if (typeof url !== "string") return false;
  const trimmed = url.trim();
  return /^(?:\.\/)?downloads\/[^\s]+$/i.test(trimmed) || /^https:\/\/[^\s]+$/i.test(trimmed);
}

function isHex64(value) {
  return typeof value === "string" && /^[0-9a-fA-F]{64}$/.test(value.trim());
}

function setTextById(id, value) {
  const el = document.getElementById(id);
  if (el && value) el.textContent = value;
}

function getReleaseUi() {
  return {
    card: document.getElementById("download-card"),
    badge: document.getElementById("dl-badge"),
    btn: document.getElementById("download-exe-btn"),
    fallback: document.getElementById("waitlist-fallback-link"),
    pendingNote: document.getElementById("dl-pending-note"),
    shaBox: document.getElementById("sha-box"),
    shaVal: document.getElementById("sha256-value"),
  };
}

function applyReleaseMetadata(manifest) {
  const version = manifest.version || "0.1.0";
  const platform = manifest.platform || "Windows 11 (64-bit)";
  setTextById("dl-filename", manifest.file_name || "PismoGuard_Setup.exe");
  setTextById("dl-version", `v${version} · ${platform}`);
  setTextById("dl-size", manifest.size_mb || "9,4 MB");
  setTextById("dl-signer", manifest.signer || "Konstantin Melnikov (Certum Code Signing)");
  if (manifest.registry_date) {
    setTextById("dl-registry", `${manifest.registry_date} (ISAP/ELI · SAOS · CBOSA)`);
  }
}

function renderPendingState(ui, manifest) {
  ui.card.classList.remove("is-ready");
  ui.card.classList.add("is-pending");
  ui.badge.className = "dl-badge pending";
  ui.badge.textContent = "Finalizacja podpisu Certum";
  ui.btn.setAttribute("aria-disabled", "true");
  ui.btn.setAttribute("href", "#");
  ui.btn.textContent = "Instalator w trakcie podpisywania Certum";
  if (manifest.pending_note) ui.pendingNote.textContent = manifest.pending_note;
  ui.pendingNote.classList.remove("hidden");
  ui.shaBox.classList.add("hidden");
  ui.fallback.classList.remove("hidden");
}

function renderReadyState(ui, manifest, ctx) {
  const version = manifest.version || "0.1.0";
  const sizeMb = manifest.size_mb || "9,4 MB";
  ui.card.classList.remove("is-pending");
  ui.card.classList.add("is-ready");
  ui.badge.className = "dl-badge ready";
  ui.badge.textContent = manifest.released_at
    ? `Podpisany · wydanie ${manifest.released_at}`
    : "Podpisany cyfrowo (Certum)";
  ui.btn.removeAttribute("aria-disabled");
  ui.btn.setAttribute("href", manifest.download_url.trim());
  ui.btn.setAttribute("download", manifest.file_name || "PismoGuard_Setup.exe");
  ui.btn.textContent = `Pobierz PismoGuard_Setup.exe (${sizeMb})`;
  ui.btn.addEventListener("click", () => trackPilotEvent(ctx, "exe_download_click", { version }));
  ui.pendingNote.classList.add("hidden");
  ui.fallback.classList.add("hidden");
  ui.shaVal.textContent = manifest.sha256.trim().toLowerCase();
  ui.shaBox.classList.remove("hidden");
}

function renderRelease(manifest, ctx) {
  applyReleaseMetadata(manifest);
  const ui = getReleaseUi();
  const ready =
    manifest.ready === true &&
    isSafeDownloadUrl(manifest.download_url) &&
    isHex64(manifest.sha256);
  if (ready) {
    renderReadyState(ui, manifest, ctx);
  } else {
    renderPendingState(ui, manifest);
  }
}

function bindCopyShaAction(ctx) {
  const copyBtn = document.getElementById("copy-sha-btn");
  const copyStatus = document.getElementById("copy-sha-status");
  if (!copyBtn) return;
  copyBtn.addEventListener("click", async () => {
    const shaText = (document.getElementById("sha256-value")?.textContent || "").trim();
    if (!shaText) return;
    trackPilotEvent(ctx, "sha256_copy");
    try {
      await navigator.clipboard.writeText(shaText);
      if (copyStatus) copyStatus.textContent = "Skopiowano SHA-256 ✓";
    } catch (err) {
      console.warn("Clipboard write unavailable", { message: String(err) });
      if (copyStatus) copyStatus.textContent = "Zaznacz i skopiuj skrót ręcznie.";
    }
  });
}

function bindAuxiliaryActions(ctx) {
  bindCopyShaAction(ctx);
  const details = document.getElementById("smartscreen-details");
  if (details) {
    let opened = false;
    details.addEventListener("toggle", () => {
      if (!details.open || opened) return;
      opened = true;
      trackPilotEvent(ctx, "smartscreen_help_open");
    });
  }
  const feedback = document.getElementById("pilot-feedback-btn");
  if (feedback) {
    feedback.addEventListener("click", () => trackPilotEvent(ctx, "pilot_feedback_click"));
  }
}

async function initPilotPage() {
  const ctx = { sid: createEphemeralSid(), attr: parseAttribution(window.location.search) };
  trackPilotEvent(ctx, "pilot_page_view");
  bindAuxiliaryActions(ctx);
  try {
    const resp = await fetch(MANIFEST_URL, { cache: "no-store", credentials: "omit" });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    renderRelease(await resp.json(), ctx);
  } catch (err) {
    console.warn("PismoGuard release manifest unavailable", { message: String(err) });
    renderRelease({ ready: false }, ctx);
  }
}

initPilotPage();
