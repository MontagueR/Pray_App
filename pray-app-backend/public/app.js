const DEVICE_FINGERPRINT = "web-console-device";

function stepsForPersona(persona) {
  const base = [
    { targetId: "quickStartSignupBtn", pane: "auth", label: "Tap Start Signup to create account and send signup OTP." },
    { targetId: "quickContinueLoginBtn", pane: "auth", label: "Enter signup OTP, then tap Continue Login to send MFA OTP." },
    { targetId: "quickFinishMfaBtn", pane: "auth", label: "Enter MFA OTP, then tap Finish MFA to authenticate." }
  ];

  if (persona === "COORDINATOR") {
    return [
      ...base,
      { targetId: "groupsSearchBtn", pane: "groups", label: "Tap Load Groups to browse available groups." },
      { targetId: "joinGroupBtn", pane: "groups", label: "Tap Request Join for a selected group." },
      { targetId: "viewGroupRequestsBtn", pane: "groups", label: "Tap View Pending Requests to show moderation queue." },
      { targetId: "refreshReportBtn", pane: "prayers", label: "Tap Refresh Report to capture latest readiness metrics." },
      { targetId: "shareSnapshotBtn", pane: "prayers", label: "Tap Share Snapshot to copy a concise stakeholder update." }
    ];
  }

  if (persona === "MEMBER") {
    return [
      ...base,
      { targetId: "seedPrayerBtn", pane: "prayers", label: "Tap Create Test Data to generate a sample prayer." },
      { targetId: "prayNamedBtn", pane: "prayers", label: "Tap Pray (Named) on the selected prayer." },
      { targetId: "loadNotificationsBtn", pane: "notifications", label: "Tap Load Notifications to show delivery activity." },
      { targetId: "shareSnapshotBtn", pane: "prayers", label: "Tap Share Snapshot to copy a concise stakeholder update." }
    ];
  }

  return [
    ...base,
    { targetId: "demoPackBtn", pane: "prayers", label: "Tap Run Demo Pack to generate and load demo data." },
    { targetId: "refreshReportBtn", pane: "prayers", label: "Tap Refresh Report to capture latest readiness metrics." },
    { targetId: "shareSnapshotBtn", pane: "prayers", label: "Tap Share Snapshot to copy a concise stakeholder update." },
    { targetId: "printReportBtn", pane: "prayers", label: "Tap Print Report for a clean one-page handoff view." }
  ];
}

const state = {
  apiBaseUrl: localStorage.getItem("apiBaseUrl") || window.location.origin,
  accessToken: localStorage.getItem("accessToken") || "",
  refreshToken: localStorage.getItem("refreshToken") || "",
  challengeId: "",
  activePane: localStorage.getItem("activePane") || "auth",
  feed: null,
  groups: [],
  notifications: [],
  metrics: {
    apiTimings: [],
    actionTimings: [],
    lastApi: null,
    lastAction: null
  },
  demoScript: {
    active: false,
    index: 0,
    persona: "ADMIN",
    steps: stepsForPersona("ADMIN")
  },
  preDemo: {
    apiUrl: false,
    backend: false,
    creds: false,
    otpReady: false
  },
  smoke: {
    auth: null,
    prayer: null,
    feed: null,
    groups: null,
    notifications: null
  },
  historyEntries: [],
  quick: {
    registered: false,
    signupOtpSent: false,
    signupVerified: false,
    loginStarted: false,
    mfaSent: false,
    authenticated: Boolean(localStorage.getItem("accessToken"))
  }
};

const $ = (id) => document.getElementById(id);
const HISTORY_LIMIT = 25;
const METRICS_LIMIT = 30;

function maskToken(token) {
  if (!token) return null;
  return `${token.slice(0, 6)}...${token.slice(-4)}`;
}

function status(msg, kind = "") {
  const el = $("statusBanner");
  el.classList.remove("ok", "err");
  if (kind) {
    el.classList.add(kind);
  }
  el.textContent = msg;
}

function showToast(msg, kind = "") {
  const el = $("toast");
  if (!el) return;
  el.classList.remove("ok", "err", "show");
  if (kind) el.classList.add(kind);
  el.textContent = msg;
  requestAnimationFrame(() => {
    el.classList.add("show");
    window.setTimeout(() => el.classList.remove("show"), 1800);
  });
}

function setButtonBusy(button, busy) {
  if (!button) return;
  if (busy) {
    if (!button.dataset.originalLabel) {
      button.dataset.originalLabel = button.textContent || "";
    }
    button.disabled = true;
    button.textContent = "Working...";
  } else {
    button.disabled = false;
    if (button.dataset.originalLabel) {
      button.textContent = button.dataset.originalLabel;
    }
  }
}

function toMessage(error) {
  const text = String(error?.message || error || "Unknown error");
  const marker = "\"message\":\"";
  const idx = text.indexOf(marker);
  if (idx >= 0) {
    const rest = text.slice(idx + marker.length);
    const end = rest.indexOf("\"");
    if (end > 0) return rest.slice(0, end);
  }
  return text;
}

function parseApiFailure(error) {
  const raw = String(error?.message || error || "");
  const m = raw.match(/^(\d{3})\s+(.*)$/s);
  if (!m) return { status: null, code: "", message: raw };
  const status = Number(m[1]);
  const payloadText = m[2];
  try {
    const parsed = JSON.parse(payloadText);
    const code = parsed?.error?.code || "";
    const message = parsed?.error?.message || raw;
    return { status, code, message };
  } catch {
    return { status, code: "", message: raw };
  }
}

function adminDemoErrorMessage(error) {
  const parsed = parseApiFailure(error);
  if (parsed.code === "AUTH_TOKEN_REQUIRED" || parsed.status === 401) {
    return "Sign in first with an admin account.";
  }
  if (parsed.code === "FORBIDDEN" && parsed.message.includes("ALLOW_DEMO_ADMIN")) {
    return "Server guard is enabled. Set ALLOW_DEMO_ADMIN=true to use demo seed/cleanup.";
  }
  if (parsed.code === "FORBIDDEN" || parsed.status === 403) {
    return "Admin permissions are required for demo seed/cleanup.";
  }
  return toMessage(error);
}

function clearInvalids() {
  document.querySelectorAll("input.invalid, textarea.invalid").forEach((el) => el.classList.remove("invalid"));
}

function invalidate(el, message) {
  if (!el) return;
  el.classList.add("invalid");
  el.focus();
  throw new Error(message);
}

function readTrim(id) {
  return ($(id)?.value || "").trim();
}

function validatePhone(id = "phone") {
  const value = readTrim(id);
  if (!/^\+[1-9]\d{6,14}$/.test(value)) {
    invalidate($(id), "Use phone format like +16145550123.");
  }
  return value;
}

function validatePassword(id = "password") {
  const value = ($(id)?.value || "");
  const strong = /[A-Z]/.test(value) && /[a-z]/.test(value) && /[0-9]/.test(value) && value.length >= 8 && value.length <= 20;
  if (!strong) {
    invalidate($(id), "Password must be 8-20 chars and include upper/lowercase + number.");
  }
  return value;
}

function validateOtp(id) {
  const value = readTrim(id);
  if (!/^\d{4,10}$/.test(value)) {
    invalidate($(id), "OTP must be 4-10 digits.");
  }
  return value;
}

function validateUuid(id, label) {
  const value = readTrim(id);
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)) {
    invalidate($(id), `${label} must be a valid UUID.`);
  }
  return value;
}

async function runAction(name, fn, button = null) {
  const startedAt = performance.now();
  try {
    setButtonBusy(button, true);
    status(`${name}...`);
    const result = await fn();
    maybeAdvanceDemoScript(button?.id || "");
    recordActionTiming(name, performance.now() - startedAt, true);
    status(`${name} complete.`, "ok");
    showToast(`${name} complete`, "ok");
    return result;
  } catch (error) {
    recordActionTiming(name, performance.now() - startedAt, false);
    const msg = toMessage(error);
    status(`${name} failed: ${msg}`, "err");
    showToast(`${name} failed`, "err");
    logResult(`${name} Error`, msg);
    return null;
  } finally {
    setButtonBusy(button, false);
  }
}

function currentDemoStep() {
  return state.demoScript.steps[state.demoScript.index] || null;
}

function clearDemoFocus() {
  document.querySelectorAll(".demo-focus").forEach((el) => el.classList.remove("demo-focus"));
}

function renderDemoScript() {
  const hint = $("demoScriptHint");
  const nextBtn = $("nextDemoStepBtn");
  const startBtn = $("startDemoScriptBtn");
  const stopBtn = $("stopDemoScriptBtn");
  clearDemoFocus();

  if (!state.demoScript.active) {
    hint.textContent = "Demo Script: inactive.";
    nextBtn.disabled = true;
    stopBtn.disabled = true;
    startBtn.disabled = false;
    return;
  }

  const step = currentDemoStep();
  if (!step) {
    hint.textContent = "Demo Script complete. You can share or print the report.";
    nextBtn.disabled = true;
    stopBtn.disabled = false;
    startBtn.disabled = true;
    return;
  }

  setActivePane(step.pane);
  hint.textContent = `${state.demoScript.persona} Step ${state.demoScript.index + 1}/${state.demoScript.steps.length}: ${step.label}`;
  const target = $(step.targetId);
  if (target) {
    target.classList.add("demo-focus");
    target.scrollIntoView({ behavior: "smooth", block: "center" });
  }
  nextBtn.disabled = false;
  stopBtn.disabled = false;
  startBtn.disabled = true;
}

function startDemoScript() {
  const persona = $("demoPersonaSelect").value || "ADMIN";
  state.demoScript.persona = persona;
  state.demoScript.steps = stepsForPersona(persona);
  state.demoScript.active = true;
  state.demoScript.index = 0;
  renderDemoScript();
}

function stopDemoScript() {
  state.demoScript.active = false;
  renderDemoScript();
}

function nextDemoStep() {
  if (!state.demoScript.active) {
    startDemoScript();
    return;
  }
  state.demoScript.index += 1;
  if (state.demoScript.index >= state.demoScript.steps.length) {
    state.demoScript.index = state.demoScript.steps.length;
  }
  renderDemoScript();
}

function maybeAdvanceDemoScript(buttonId) {
  if (!state.demoScript.active) return;
  const step = currentDemoStep();
  if (!step) return;
  if (step.targetId === buttonId) {
    nextDemoStep();
  }
}

function clearSession() {
  state.accessToken = "";
  state.refreshToken = "";
  state.challengeId = "";
  state.quick.authenticated = false;
  state.smoke.auth = null;
  renderSmokeChecklist();
  localStorage.removeItem("accessToken");
  localStorage.removeItem("refreshToken");
}

function phoneLooksValid() {
  return /^\+[1-9]\d{6,14}$/.test(readTrim("phone"));
}

function passwordLooksValid() {
  const value = ($("password")?.value || "");
  return /[A-Z]/.test(value) && /[a-z]/.test(value) && /[0-9]/.test(value) && value.length >= 8 && value.length <= 20;
}

function setPrecheckRow(id, pass, label) {
  const el = $(id);
  el.classList.remove("pass", "fail");
  el.classList.add(pass ? "pass" : "fail");
  el.textContent = `${label}: ${pass ? "ok" : "missing"}`;
}

function renderPreDemoChecklist() {
  setPrecheckRow("precheckApiUrl", state.preDemo.apiUrl, "API base URL configured");
  setPrecheckRow("precheckBackend", state.preDemo.backend, "Backend health reachable");
  setPrecheckRow("precheckCreds", state.preDemo.creds, "Phone + password look valid");
  setPrecheckRow("precheckOtp", state.preDemo.otpReady, "OTP access confirmed");
  $("preDemoStartBtn").disabled = !(state.preDemo.apiUrl && state.preDemo.backend && state.preDemo.creds && state.preDemo.otpReady);
}

async function refreshPreDemoChecklist() {
  state.preDemo.apiUrl = Boolean(state.apiBaseUrl);
  state.preDemo.creds = phoneLooksValid() && passwordLooksValid();
  state.preDemo.otpReady = Boolean($("otpReadyCheck").checked);
  state.preDemo.backend = false;
  renderPreDemoChecklist();
  try {
    const res = await fetch(`${state.apiBaseUrl}/v1/health/live`);
    const body = await res.json();
    state.preDemo.backend = Boolean(res.ok && body?.data?.status === "ok");
  } catch {
    state.preDemo.backend = false;
  }
  renderPreDemoChecklist();
}

function openPreDemoModal() {
  $("preDemoModal").classList.remove("hidden");
  refreshPreDemoChecklist();
}

function closePreDemoModal() {
  $("preDemoModal").classList.add("hidden");
}

function openCleanupConfirmModal() {
  $("cleanupConfirmInput").value = "";
  $("cleanupConfirmRunBtn").disabled = true;
  $("cleanupConfirmModal").classList.remove("hidden");
  $("cleanupConfirmInput").focus();
}

function closeCleanupConfirmModal() {
  $("cleanupConfirmModal").classList.add("hidden");
}

function refreshCleanupConfirmState() {
  $("cleanupConfirmRunBtn").disabled = readTrim("cleanupConfirmInput").toUpperCase() !== "CLEANUP";
}

function clearPersistedUiState() {
  [
    "accessToken",
    "refreshToken",
    "activePane",
    "ui.groupId",
    "ui.prayerId",
    "ui.phone"
  ].forEach((k) => localStorage.removeItem(k));
}

function resetDemoUiState() {
  stopDemoScript();
  closePreDemoModal();
  clearPersistedUiState();
  clearSession();

  state.feed = null;
  state.groups = [];
  state.notifications = [];
  state.historyEntries = [];
  state.metrics.apiTimings = [];
  state.metrics.actionTimings = [];
  state.metrics.lastApi = null;
  state.metrics.lastAction = null;
  state.preDemo.apiUrl = false;
  state.preDemo.backend = false;
  state.preDemo.creds = false;
  state.preDemo.otpReady = false;

  resetSmokeChecklist();
  resetQuickStartState();
  state.quick.authenticated = false;
  state.challengeId = "";

  $("otpReadyCheck").checked = false;
  $("challengeId").value = "";
  $("signupOtp").value = "";
  $("mfaOtp").value = "";
  $("selectedPrayerId").value = "";
  $("groupIdInput").value = "";
  $("groupsQuery").value = "";
  $("feedCards").innerHTML = "";
  $("groupsCards").innerHTML = "";
  $("notificationsCards").innerHTML = "";

  setActivePane("auth");
  syncSessionDump();
  renderQuickStart();
  renderSmokeChecklist();
  renderDemoReport();
  renderHistoryEntries();
}

function resolveEnvironmentTag(apiBaseUrl) {
  try {
    const host = new URL(apiBaseUrl).hostname.toLowerCase();
    if (host === "localhost" || host === "127.0.0.1") return "DEV";
    if (host.includes("stage") || host.includes("staging") || host.includes("test")) return "STAGE";
    return "PROD";
  } catch {
    return "DEV";
  }
}

function syncSessionDump() {
  $("sessionDump").textContent = JSON.stringify(
    {
      apiBaseUrl: state.apiBaseUrl,
      challengeId: state.challengeId || null,
      accessToken: maskToken(state.accessToken),
      refreshToken: maskToken(state.refreshToken)
    },
    null,
    2
  );
  $("apiLabel").textContent = state.apiBaseUrl;
  const env = resolveEnvironmentTag(state.apiBaseUrl);
  const envBadge = $("envBadge");
  envBadge.textContent = env;
  envBadge.classList.remove("dev", "stage", "prod");
  envBadge.classList.add(env.toLowerCase());
}

function renderHistoryEntries() {
  const container = $("resultHistory");
  if (!container) return;
  container.innerHTML = "";
  state.historyEntries.slice(0, HISTORY_LIMIT).forEach((entry) => {
    const card = document.createElement("article");
    card.className = "history-card";
    card.innerHTML = `
      <h4>${entry.title}</h4>
      <p class="meta">${new Date(entry.timestamp).toLocaleTimeString()}</p>
      <pre>${entry.message}</pre>
    `;
    container.appendChild(card);
  });
}

function logResult(title, payload) {
  const timestamp = new Date().toISOString();
  const message = typeof payload === "string" ? payload : JSON.stringify(payload, null, 2);
  state.historyEntries.unshift({ timestamp, title, message });
  if (state.historyEntries.length > HISTORY_LIMIT) {
    state.historyEntries.length = HISTORY_LIMIT;
  }
  renderHistoryEntries();
}

function bindPersistedInput(inputId, storageKey) {
  const el = $(inputId);
  if (!el) return;
  const saved = localStorage.getItem(storageKey);
  if (saved && !el.value) {
    el.value = saved;
  }
  el.addEventListener("change", () => {
    localStorage.setItem(storageKey, el.value.trim());
  });
}

function invokeButtonHandler(id) {
  const button = $(id);
  if (!button || typeof button.onclick !== "function") {
    return Promise.resolve(null);
  }
  return button.onclick({ currentTarget: button });
}

function nextQuickStartActionId() {
  if (state.quick.authenticated) return "open-prayers";
  if (state.quick.mfaSent) return "quickFinishMfaBtn";
  if (state.quick.loginStarted || state.quick.signupOtpSent) return "quickContinueLoginBtn";
  return "quickStartSignupBtn";
}

function renderQuickStart() {
  const map = [
    ["qs-register", state.quick.registered],
    ["qs-signup-send", state.quick.signupOtpSent],
    ["qs-signup-verify", state.quick.signupVerified],
    ["qs-login", state.quick.loginStarted],
    ["qs-mfa-send", state.quick.mfaSent],
    ["qs-mfa-verify", state.quick.authenticated]
  ];
  map.forEach(([id, done]) => {
    const el = $(id);
    if (el) el.classList.toggle("done", Boolean(done));
  });
  const hint = $("quickHint");
  if (!hint) return;
  if (state.quick.authenticated) {
    hint.textContent = "Signed in. You can now use Prayers, Groups, and Inbox tabs.";
  } else if (state.quick.mfaSent) {
    hint.textContent = "Enter MFA OTP, then tap Finish MFA.";
  } else if (state.quick.loginStarted) {
    hint.textContent = "Tap Continue Login again to send MFA OTP.";
  } else if (state.quick.signupOtpSent) {
    hint.textContent = "Enter signup OTP, then tap Continue Login.";
  } else {
    hint.textContent = "Tap Start Signup to register and request OTP.";
  }

  const launchSummary = $("demoLaunchSummary");
  const launchContinue = $("demoLandingContinueBtn");
  if (!launchSummary || !launchContinue) return;
  const next = nextQuickStartActionId();
  if (next === "open-prayers") {
    launchSummary.textContent = "Authenticated. Continue with prayer and group demo actions.";
    launchContinue.textContent = "Go to Prayers";
    return;
  }
  if (next === "quickFinishMfaBtn") {
    launchSummary.textContent = "MFA sent. Enter OTP, then finish sign-in.";
    launchContinue.textContent = "Finish MFA";
    return;
  }
  if (next === "quickContinueLoginBtn") {
    launchSummary.textContent = "Signup OTP phase is active. Continue login flow.";
    launchContinue.textContent = "Continue Login";
    return;
  }
  launchSummary.textContent = "New demo session: create account and request signup OTP.";
  launchContinue.textContent = "Start Signup";
}

function renderSmokeChecklist() {
  const entries = [
    ["auth", "smoke-auth", "Auth"],
    ["prayer", "smoke-prayer", "Create Prayer"],
    ["feed", "smoke-feed", "Feed"],
    ["groups", "smoke-groups", "Groups"],
    ["notifications", "smoke-notifications", "Notifications"]
  ];
  entries.forEach(([key, id, label]) => {
    const el = $(id);
    if (!el) return;
    const value = state.smoke[key];
    el.classList.remove("pass", "fail");
    if (value === true) {
      el.classList.add("pass");
      el.textContent = `${label}: pass`;
    } else if (value === false) {
      el.classList.add("fail");
      el.textContent = `${label}: fail`;
    } else {
      el.textContent = `${label}: pending`;
    }
  });
  renderDemoReport();
}

function setSmokeStatus(key, value) {
  state.smoke[key] = value;
  renderSmokeChecklist();
}

function resetSmokeChecklist() {
  state.smoke.auth = null;
  state.smoke.prayer = null;
  state.smoke.feed = null;
  state.smoke.groups = null;
  state.smoke.notifications = null;
  renderSmokeChecklist();
}

function resetQuickStartState() {
  state.quick.registered = false;
  state.quick.signupOtpSent = false;
  state.quick.signupVerified = false;
  state.quick.loginStarted = false;
  state.quick.mfaSent = false;
  state.quick.authenticated = Boolean(state.accessToken);
}

function exportEvidenceSnapshot() {
  const payload = {
    exportedAt: new Date().toISOString(),
    apiBaseUrl: state.apiBaseUrl,
    smoke: { ...state.smoke },
    quickStart: { ...state.quick },
    metrics: {
      apiTimings: [...state.metrics.apiTimings],
      actionTimings: [...state.metrics.actionTimings],
      lastApi: state.metrics.lastApi,
      lastAction: state.metrics.lastAction
    },
    history: [...state.historyEntries]
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `pray-app-evidence-${new Date().toISOString().replace(/[:.]/g, "-")}.json`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

function smokePassCount() {
  return Object.values(state.smoke).filter((v) => v === true).length;
}

function feedCount() {
  const data = state.feed || {};
  const mine = Array.isArray(data.myPrayers) ? data.myPrayers.length : 0;
  const shared = Array.isArray(data.sharedPrayers) ? data.sharedPrayers.length : 0;
  return mine + shared;
}

function averageMs(values) {
  if (!values.length) return null;
  return Math.round(values.reduce((sum, value) => sum + value, 0) / values.length);
}

function formatLatency(samples, last) {
  const avg = averageMs(samples);
  if (avg === null) return "n/a";
  const suffix = last ? ` (last: ${Math.round(last.durationMs)}ms)` : "";
  return `${avg}ms${suffix}`;
}

function readinessState() {
  const passCount = smokePassCount();
  const auth = state.quick.authenticated;
  const avgApi = averageMs(state.metrics.apiTimings);
  const avgAction = averageMs(state.metrics.actionTimings);
  const fastEnough = (avgApi === null || avgApi <= 1500) && (avgAction === null || avgAction <= 1800);

  if (auth && passCount === 5 && fastEnough) {
    return {
      level: "good",
      message: "Ready: all smoke checks passed, authenticated, latency within target."
    };
  }

  if ((auth && passCount >= 3) || passCount >= 4) {
    return {
      level: "warn",
      message: "Needs Attention: partial readiness. Complete remaining checks or improve latency."
    };
  }

  return {
    level: "bad",
    message: "Not Ready: run Demo Pack and verify sign-in plus smoke checks."
  };
}

function recordApiTiming(path, durationMs, ok) {
  state.metrics.apiTimings.unshift(durationMs);
  if (state.metrics.apiTimings.length > METRICS_LIMIT) {
    state.metrics.apiTimings.length = METRICS_LIMIT;
  }
  state.metrics.lastApi = { path, durationMs, ok, at: new Date().toISOString() };
  renderDemoReport();
}

function recordActionTiming(name, durationMs, ok) {
  state.metrics.actionTimings.unshift(durationMs);
  if (state.metrics.actionTimings.length > METRICS_LIMIT) {
    state.metrics.actionTimings.length = METRICS_LIMIT;
  }
  state.metrics.lastAction = { name, durationMs, ok, at: new Date().toISOString() };
  renderDemoReport();
}

function renderDemoReport() {
  const now = new Date().toLocaleString();
  $("reportGenerated").textContent = now;
  $("reportAuth").textContent = state.quick.authenticated ? "yes" : "no";
  $("reportSmokeSummary").textContent = `${smokePassCount()}/5 pass`;
  $("reportFeedCount").textContent = String(feedCount());
  $("reportGroupsCount").textContent = String(state.groups.length);
  $("reportNotificationsCount").textContent = String(state.notifications.length);
  $("reportApiLatency").textContent = formatLatency(state.metrics.apiTimings, state.metrics.lastApi);
  $("reportActionLatency").textContent = formatLatency(state.metrics.actionTimings, state.metrics.lastAction);
  const gate = $("readinessGate");
  const readiness = readinessState();
  gate.classList.remove("good", "warn", "bad");
  gate.classList.add(readiness.level);
  gate.textContent = readiness.message;

  const successPanel = $("demoSuccessPanel");
  const successText = $("demoSuccessText");
  const showSuccess = readiness.level === "good";
  successPanel.hidden = !showSuccess;
  if (showSuccess) {
    successText.textContent = `Smoke ${smokePassCount()}/5, authenticated, and latency in target at ${now}.`;
  }
}

function buildDemoSnapshotText() {
  const readiness = readinessState();
  const avgApi = formatLatency(state.metrics.apiTimings, state.metrics.lastApi);
  const avgAction = formatLatency(state.metrics.actionTimings, state.metrics.lastAction);
  return [
    `Pray App Demo Snapshot (${new Date().toLocaleString()})`,
    `Environment: ${resolveEnvironmentTag(state.apiBaseUrl)} | API: ${state.apiBaseUrl}`,
    `Readiness: ${readiness.level.toUpperCase()} | ${readiness.message}`,
    `Smoke: ${smokePassCount()}/5 pass | Auth: ${state.quick.authenticated ? "yes" : "no"}`,
    `Counts: feed=${feedCount()} groups=${state.groups.length} notifications=${state.notifications.length}`,
    `Latency: api=${avgApi} action=${avgAction}`
  ].join("\n");
}

function buildDemoHandoffText() {
  return [
    buildDemoSnapshotText(),
    `App URL: ${window.location.origin}`,
    "Next step: open app, run Auth > Start Here, then Prayers > Run Demo Pack."
  ].join("\n");
}

async function copyDemoSnapshot() {
  const text = buildDemoSnapshotText();
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fall through to legacy method
  }
  const ta = document.createElement("textarea");
  ta.value = text;
  ta.setAttribute("readonly", "");
  ta.style.position = "fixed";
  ta.style.opacity = "0";
  document.body.appendChild(ta);
  ta.select();
  const ok = document.execCommand("copy");
  ta.remove();
  return ok;
}

async function importEvidenceSnapshot(file) {
  if (!file) {
    throw new Error("Choose a JSON evidence file.");
  }
  const parsed = JSON.parse(await file.text());
  if (!parsed || typeof parsed !== "object") {
    throw new Error("Evidence file is not a valid JSON object.");
  }
  const smoke = parsed.smoke || {};
  const readSmoke = (key) => (typeof smoke[key] === "boolean" ? smoke[key] : null);
  state.smoke.auth = readSmoke("auth");
  state.smoke.prayer = readSmoke("prayer");
  state.smoke.feed = readSmoke("feed");
  state.smoke.groups = readSmoke("groups");
  state.smoke.notifications = readSmoke("notifications");

  const quick = parsed.quickStart || {};
  const readQuick = (key, fallback = false) => (typeof quick[key] === "boolean" ? quick[key] : fallback);
  state.quick.registered = readQuick("registered", false);
  state.quick.signupOtpSent = readQuick("signupOtpSent", false);
  state.quick.signupVerified = readQuick("signupVerified", false);
  state.quick.loginStarted = readQuick("loginStarted", false);
  state.quick.mfaSent = readQuick("mfaSent", false);
  state.quick.authenticated = readQuick("authenticated", Boolean(state.accessToken));

  const metrics = parsed.metrics || {};
  const apiTimings = Array.isArray(metrics.apiTimings) ? metrics.apiTimings.filter((n) => Number.isFinite(n)).slice(0, METRICS_LIMIT) : [];
  const actionTimings = Array.isArray(metrics.actionTimings) ? metrics.actionTimings.filter((n) => Number.isFinite(n)).slice(0, METRICS_LIMIT) : [];
  state.metrics.apiTimings = apiTimings;
  state.metrics.actionTimings = actionTimings;
  state.metrics.lastApi = metrics.lastApi && typeof metrics.lastApi === "object" ? metrics.lastApi : null;
  state.metrics.lastAction = metrics.lastAction && typeof metrics.lastAction === "object" ? metrics.lastAction : null;

  const history = Array.isArray(parsed.history) ? parsed.history : [];
  state.historyEntries = history
    .filter((entry) => entry && typeof entry.title === "string")
    .slice(0, HISTORY_LIMIT)
    .map((entry) => ({
      timestamp: typeof entry.timestamp === "string" ? entry.timestamp : new Date().toISOString(),
      title: entry.title,
      message: typeof entry.message === "string" ? entry.message : JSON.stringify(entry.message ?? "", null, 2)
    }));

  renderSmokeChecklist();
  renderQuickStart();
  renderHistoryEntries();
}

function setActivePane(pane) {
  state.activePane = pane;
  localStorage.setItem("activePane", pane);
  const visible = new Set([pane]);
  if (pane === "auth" || pane === "connect") {
    visible.add("session");
    visible.add("logs");
  }
  if (pane === "prayers") {
    visible.add("feed");
  }
  if (pane === "groups") {
    visible.add("groupsdata");
  }
  if (pane === "notifications") {
    visible.add("notificationsdata");
  }
  document.querySelectorAll(".pane").forEach((node) => {
    const isVisible = visible.has(node.dataset.pane);
    node.classList.toggle("is-active", isVisible);
    node.setAttribute("aria-hidden", isVisible ? "false" : "true");
  });
  document.querySelectorAll(".tab").forEach((node) => {
    const active = node.dataset.tab === pane;
    node.classList.toggle("is-active", active);
    node.setAttribute("aria-selected", active ? "true" : "false");
    node.tabIndex = active ? 0 : -1;
  });
}

async function refreshSession() {
  if (!state.refreshToken) {
    throw new Error("No refresh token available.");
  }
  const res = await fetch(`${state.apiBaseUrl}/v1/auth/refresh`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      refreshToken: state.refreshToken,
      deviceFingerprint: DEVICE_FINGERPRINT
    })
  });
  const body = await res.json();
  if (!res.ok) {
    clearSession();
    syncSessionDump();
    throw new Error(`Refresh failed: ${res.status} ${JSON.stringify(body)}`);
  }
  state.accessToken = body.data.accessToken;
  state.refreshToken = body.data.refreshToken;
  state.quick.authenticated = true;
  setSmokeStatus("auth", true);
  localStorage.setItem("accessToken", state.accessToken);
  localStorage.setItem("refreshToken", state.refreshToken);
  renderQuickStart();
  syncSessionDump();
  return body;
}

async function api(path, init = {}) {
  const startedAt = performance.now();
  const headers = { "content-type": "application/json", ...(init.headers || {}) };
  if (state.accessToken) {
    headers.authorization = `Bearer ${state.accessToken}`;
  }
  let res = await fetch(`${state.apiBaseUrl}${path}`, { ...init, headers });
  if (res.status === 401 && !init._retry && state.refreshToken) {
    await refreshSession();
    const retryHeaders = { ...headers, authorization: `Bearer ${state.accessToken}` };
    res = await fetch(`${state.apiBaseUrl}${path}`, { ...init, _retry: true, headers: retryHeaders });
  }
  let body;
  try {
    body = await res.json();
  } catch {
    body = { raw: await res.text() };
  }
  if (!res.ok) {
    recordApiTiming(path, performance.now() - startedAt, false);
    throw new Error(`${res.status} ${JSON.stringify(body)}`);
  }
  recordApiTiming(path, performance.now() - startedAt, true);
  return body;
}

function renderFeedCards(data) {
  const container = $("feedCards");
  container.innerHTML = "";
  const rows = [...(data.myPrayers || []), ...(data.sharedPrayers || [])];
  if (!rows.length) {
    container.innerHTML = '<div class="item-card"><p class="meta">No prayers in feed.</p></div>';
    return;
  }
  rows.forEach((row) => {
    const card = document.createElement("article");
    card.className = "item-card";
    card.innerHTML = `
      <h3>${row.title || "(untitled prayer)"}</h3>
      <p class="meta">id: ${row.id} | visibility: ${row.visibility} | count: ${row.prayerCount ?? "n/a"}</p>
      <div class="row">
        <button class="btn-secondary" data-a="select">Select</button>
        <button data-a="pray-named">Pray</button>
        <button data-a="pray-anon">Pray Anon</button>
        <button class="btn-warn" data-a="hide">Hide</button>
      </div>
    `;
    card.querySelector('[data-a="select"]').onclick = () => {
      $("selectedPrayerId").value = row.id;
      logResult("Select Prayer", { prayerId: row.id });
    };
    card.querySelector('[data-a="pray-named"]').onclick = async (e) =>
      runAction(
        "Pray (Named)",
        async () => {
          const result = await api(`/v1/prayers/${row.id}/pray`, {
            method: "POST",
            body: JSON.stringify({ identity: "NAMED" })
          });
          logResult("Pray (Named)", result);
        },
        e.currentTarget
      );
    card.querySelector('[data-a="pray-anon"]').onclick = async (e) =>
      runAction(
        "Pray (Anonymous)",
        async () => {
          const result = await api(`/v1/prayers/${row.id}/pray`, {
            method: "POST",
            body: JSON.stringify({ identity: "ANONYMOUS" })
          });
          logResult("Pray (Anonymous)", result);
        },
        e.currentTarget
      );
    card.querySelector('[data-a="hide"]').onclick = async (e) =>
      runAction(
        "Hide Prayer",
        async () => {
          const result = await api(`/v1/prayers/${row.id}/hide`, {
            method: "POST",
            body: JSON.stringify({})
          });
          logResult("Hide Prayer", result);
        },
        e.currentTarget
      );
    container.appendChild(card);
  });
}

function renderGroupsCards(items) {
  const container = $("groupsCards");
  container.innerHTML = "";
  if (!items.length) {
    container.innerHTML = '<div class="item-card"><p class="meta">No groups to show.</p></div>';
    return;
  }
  items.forEach((item) => {
    const card = document.createElement("article");
    const isRequestRow = Boolean(item.userId);
    card.className = "item-card";
    if (isRequestRow) {
      card.innerHTML = `
        <h3>${item.fullName || item.userId}</h3>
        <p class="meta">request userId: ${item.userId} | status: ${item.status}</p>
        <div class="row">
          <button data-a="approve">Approve</button>
          <button class="btn-warn" data-a="deny">Deny</button>
        </div>
      `;
      card.querySelector('[data-a="approve"]').onclick = async (e) =>
        runAction(
          "Approve Join Request",
          async () => {
            const groupId = $("groupIdInput").value.trim();
            const result = await api(`/v1/groups/${groupId}/join-requests/${item.userId}/approve`, {
              method: "POST",
              body: JSON.stringify({})
            });
            logResult("Approve Join Request", result);
          },
          e.currentTarget
        );
      card.querySelector('[data-a="deny"]').onclick = async (e) =>
        runAction(
          "Deny Join Request",
          async () => {
            const groupId = $("groupIdInput").value.trim();
            const result = await api(`/v1/groups/${groupId}/join-requests/${item.userId}/deny`, {
              method: "POST",
              body: JSON.stringify({})
            });
            logResult("Deny Join Request", result);
          },
          e.currentTarget
        );
    } else {
      card.innerHTML = `
        <h3>${item.name || "(unnamed group)"}</h3>
        <p class="meta">id: ${item.id} | status: ${item.status} | visibility: ${item.visibility}</p>
        <div class="row">
          <button class="btn-secondary" data-a="select">Select</button>
          <button data-a="join">Request Join</button>
        </div>
      `;
      card.querySelector('[data-a="select"]').onclick = () => {
        $("groupIdInput").value = item.id;
      };
      card.querySelector('[data-a="join"]').onclick = async (e) =>
        runAction(
          "Join Request",
          async () => {
            const result = await api(`/v1/groups/${item.id}/join-requests`, {
              method: "POST",
              body: JSON.stringify({})
            });
            $("groupIdInput").value = item.id;
            logResult("Join Request", result);
          },
          e.currentTarget
        );
    }
    container.appendChild(card);
  });
}

function renderNotificationCards(items) {
  const container = $("notificationsCards");
  container.innerHTML = "";
  if (!items.length) {
    container.innerHTML = '<div class="item-card"><p class="meta">No notifications yet.</p></div>';
    return;
  }
  items.forEach((item) => {
    const card = document.createElement("article");
    card.className = "item-card";
    card.innerHTML = `
      <h3>${item.kind}</h3>
      <p class="meta">channel: ${item.channel} | mode: ${item.deliveryMode} | status: ${item.status}</p>
      <pre>${JSON.stringify(item.payload, null, 2)}</pre>
    `;
    container.appendChild(card);
  });
}

async function loadFeedData() {
  try {
    const result = await api("/v1/prayers/feed?limit=10&offset=0", { method: "GET" });
    state.feed = result.data;
    const firstId = result.data.sharedPrayers?.[0]?.id || result.data.myPrayers?.[0]?.id;
    if (firstId) {
      $("selectedPrayerId").value = firstId;
    }
    renderFeedCards(result.data);
    logResult("Feed", result);
    setSmokeStatus("feed", true);
    return result;
  } catch (error) {
    setSmokeStatus("feed", false);
    throw error;
  }
}

async function loadGroupsData() {
  try {
    const q = $("groupsQuery").value.trim();
    const path = q ? `/v1/groups?q=${encodeURIComponent(q)}&limit=20&offset=0` : "/v1/groups?limit=20&offset=0";
    const result = await api(path, { method: "GET" });
    state.groups = result.data || [];
    if (state.groups[0]?.id) {
      $("groupIdInput").value = state.groups[0].id;
    }
    renderGroupsCards(state.groups);
    logResult("Groups Directory", result);
    setSmokeStatus("groups", true);
    return result;
  } catch (error) {
    setSmokeStatus("groups", false);
    throw error;
  }
}

async function loadNotificationsData() {
  try {
    const result = await api("/v1/notifications?limit=25&offset=0", { method: "GET" });
    state.notifications = result.data || [];
    renderNotificationCards(state.notifications);
    logResult("Notifications", result);
    setSmokeStatus("notifications", true);
    return result;
  } catch (error) {
    setSmokeStatus("notifications", false);
    throw error;
  }
}

function attachHandlers() {
  $("apiBaseUrl").value = state.apiBaseUrl;
  bindPersistedInput("phone", "ui.phone");
  bindPersistedInput("groupIdInput", "ui.groupId");
  bindPersistedInput("selectedPrayerId", "ui.prayerId");

  $("saveApiBase").onclick = () => {
    state.apiBaseUrl = $("apiBaseUrl").value.trim().replace(/\/$/, "");
    localStorage.setItem("apiBaseUrl", state.apiBaseUrl);
    syncSessionDump();
    logResult("API Base Saved", state.apiBaseUrl);
  };

  document.querySelectorAll(".tab").forEach((node) => {
    node.addEventListener("click", () => setActivePane(node.dataset.tab));
  });

  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    if (!$("preDemoModal").classList.contains("hidden")) {
      closePreDemoModal();
    }
    if (!$("cleanupConfirmModal").classList.contains("hidden")) {
      closeCleanupConfirmModal();
    }
  });

  $("startDemoScriptBtn").onclick = () => {
    openPreDemoModal();
  };

  $("demoLandingContinueBtn").onclick = async () => {
    const next = nextQuickStartActionId();
    if (next === "open-prayers") {
      setActivePane("prayers");
      status("Signed in. Continue in Prayers.", "ok");
      return;
    }
    await invokeButtonHandler(next);
  };

  $("demoLandingScriptBtn").onclick = () => {
    setActivePane("prayers");
    openPreDemoModal();
  };

  $("demoLandingPackBtn").onclick = async () => {
    if (!state.accessToken) {
      setActivePane("auth");
      status("Sign in first, then run Demo Pack.", "err");
      showToast("Sign in required", "err");
      return;
    }
    setActivePane("prayers");
    await invokeButtonHandler("demoPackBtn");
  };

  $("nextDemoStepBtn").onclick = () => {
    nextDemoStep();
  };

  $("stopDemoScriptBtn").onclick = () => {
    stopDemoScript();
    logResult("Demo Script", "Stopped.");
  };

  $("demoPersonaSelect").onchange = () => {
    if (state.demoScript.active) {
      startDemoScript();
      logResult("Demo Script Persona", `Switched to ${state.demoScript.persona}.`);
    }
  };

  $("otpReadyCheck").onchange = () => {
    refreshPreDemoChecklist();
  };

  $("preDemoCancelBtn").onclick = () => {
    closePreDemoModal();
  };

  $("preDemoStartBtn").onclick = () => {
    closePreDemoModal();
    startDemoScript();
    logResult("Demo Script", `Started guided walkthrough (${state.demoScript.persona}).`);
  };

  $("cleanupConfirmInput").oninput = () => {
    refreshCleanupConfirmState();
  };

  $("cleanupConfirmCancelBtn").onclick = () => {
    closeCleanupConfirmModal();
  };

  $("cleanupConfirmRunBtn").onclick = async (e) =>
    runAction("Admin Cleanup Demo Data", async () => {
      closeCleanupConfirmModal();
      let result;
      try {
        result = await api("/v1/admin/demo/cleanup", {
          method: "POST",
          body: JSON.stringify({})
        });
      } catch (error) {
        throw new Error(adminDemoErrorMessage(error));
      }
      logResult("Admin Demo Cleanup", result);
      await loadFeedData();
      await loadGroupsData();
      await loadNotificationsData();
      renderDemoReport();
    }, e.currentTarget);

  $("smokeResetBtn").onclick = () => {
    resetSmokeChecklist();
    logResult("Smoke Checklist Reset", { ok: true });
  };

  $("demoResetBtn").onclick = () => {
    resetDemoUiState();
    logResult("Demo Reset", "Cleared local/demo UI state. Backend data unchanged.");
  };

  $("adminSeedDemoDataBtn").onclick = async (e) =>
    runAction("Admin Seed Demo Data", async () => {
      const prayerCount = Number($("adminSeedPrayerCount").value || 3);
      const notificationCount = Number($("adminSeedNotificationCount").value || 5);
      const includeGroup = Boolean($("adminSeedIncludeGroup").checked);
      let result;
      try {
        result = await api("/v1/admin/demo/seed", {
          method: "POST",
          body: JSON.stringify({ prayerCount, notificationCount, includeGroup })
        });
      } catch (error) {
        throw new Error(adminDemoErrorMessage(error));
      }
      logResult("Admin Demo Seed", result);
      await loadFeedData();
      await loadGroupsData();
      await loadNotificationsData();
      renderDemoReport();
    }, e.currentTarget);

  $("adminCleanupDemoDataBtn").onclick = () => {
    openCleanupConfirmModal();
  };

  $("refreshReportBtn").onclick = () => {
    renderDemoReport();
    logResult("Demo Report Refreshed", {
      smoke: state.smoke,
      feedCount: feedCount(),
      groupsCount: state.groups.length,
      notificationsCount: state.notifications.length
    });
  };

  $("shareSnapshotBtn").onclick = async (e) =>
    runAction("Share Snapshot", async () => {
      renderDemoReport();
      const ok = await copyDemoSnapshot();
      if (!ok) {
        throw new Error("Clipboard copy failed. Copy from Action History instead.");
      }
      logResult("Demo Snapshot Copied", buildDemoSnapshotText());
    }, e.currentTarget);

  $("demoSuccessCopyBtn").onclick = async (e) =>
    runAction("Copy Handoff Note", async () => {
      const text = buildDemoHandoffText();
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        throw new Error("Clipboard unavailable in this browser.");
      }
      logResult("Demo Handoff Copied", text);
    }, e.currentTarget);

  $("demoSuccessResetBtn").onclick = async () => {
    await invokeButtonHandler("demoResetBtn");
    setActivePane("auth");
    status("Reset complete. Ready for next demo.", "ok");
  };

  $("printReportBtn").onclick = () => {
    renderDemoReport();
    window.print();
  };

  $("importEvidenceBtn").onclick = () => {
    $("importEvidenceFile").click();
  };

  $("importEvidenceFile").onchange = async (e) => {
    const file = e.target?.files?.[0];
    await runAction("Import Evidence", async () => {
      await importEvidenceSnapshot(file);
      logResult("Evidence Imported", { ok: true, entries: state.historyEntries.length, smoke: state.smoke });
    }, $("importEvidenceBtn"));
    e.target.value = "";
  };

  $("exportEvidenceBtn").onclick = () => {
    exportEvidenceSnapshot();
    logResult("Evidence Exported", { ok: true, entries: state.historyEntries.length, smoke: state.smoke });
  };

  $("quickStartSignupBtn").onclick = async (e) =>
    runAction("Quick Start: Signup", async () => {
      await invokeButtonHandler("registerBtn");
      await invokeButtonHandler("sendSignupOtpBtn");
      renderQuickStart();
    }, e.currentTarget);

  $("quickContinueLoginBtn").onclick = async (e) =>
    runAction("Quick Start: Continue Login", async () => {
      if (readTrim("signupOtp")) {
        await invokeButtonHandler("verifySignupBtn");
      }
      await invokeButtonHandler("loginBtn");
      await invokeButtonHandler("sendMfaBtn");
      renderQuickStart();
    }, e.currentTarget);

  $("quickFinishMfaBtn").onclick = async (e) =>
    runAction("Quick Start: Finish MFA", async () => {
      await invokeButtonHandler("verifyMfaBtn");
      renderQuickStart();
    }, e.currentTarget);

  $("quickResetBtn").onclick = async (e) =>
    runAction("Quick Start: Reset", async () => {
      resetQuickStartState();
      renderQuickStart();
      logResult("Quick Start Reset", { ok: true, authenticated: state.quick.authenticated });
    }, e.currentTarget);

  $("registerBtn").onclick = async (e) =>
    runAction("Register", async () => {
    clearInvalids();
    const phone = validatePhone("phone");
    const password = validatePassword("password");
    const payload = {
      fullName: "Web Console User",
      phone,
      password,
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "America/New_York"
    };
    const result = await api("/v1/auth/register", { method: "POST", body: JSON.stringify(payload) });
    state.quick.registered = true;
    renderQuickStart();
    logResult("Register", result);
    }, e.currentTarget);

  $("sendSignupOtpBtn").onclick = async (e) =>
    runAction("Send Signup OTP", async () => {
    clearInvalids();
    const phone = validatePhone("phone");
    const result = await api("/v1/auth/verify-phone/send", {
      method: "POST",
      body: JSON.stringify({ phone, purpose: "SIGNUP_VERIFY" })
    });
    state.quick.signupOtpSent = true;
    renderQuickStart();
    logResult("Send Signup OTP", result);
    }, e.currentTarget);

  $("verifySignupBtn").onclick = async (e) =>
    runAction("Verify Signup OTP", async () => {
    clearInvalids();
    const phone = validatePhone("phone");
    const code = validateOtp("signupOtp");
    const result = await api("/v1/auth/verify-phone/check", {
      method: "POST",
      body: JSON.stringify({ phone, code })
    });
    state.quick.signupVerified = true;
    renderQuickStart();
    logResult("Verify Signup OTP", result);
    }, e.currentTarget);

  $("loginBtn").onclick = async (e) =>
    runAction("Login", async () => {
    clearInvalids();
    const phone = validatePhone("phone");
    const password = validatePassword("password");
    const result = await api("/v1/auth/login", {
      method: "POST",
      body: JSON.stringify({ phone, password })
    });
    state.challengeId = result.data.challengeId;
    $("challengeId").value = state.challengeId;
    state.quick.loginStarted = true;
    renderQuickStart();
    syncSessionDump();
    logResult("Login", result);
    }, e.currentTarget);

  $("sendMfaBtn").onclick = async (e) =>
    runAction("Send MFA OTP", async () => {
    clearInvalids();
    const challengeId = readTrim("challengeId") || state.challengeId;
    if (!challengeId) {
      invalidate($("challengeId"), "Challenge ID is required.");
    }
    if (!/^[0-9a-f-]{36}$/i.test(challengeId)) {
      invalidate($("challengeId"), "Challenge ID must be a UUID.");
    }
    const result = await api("/v1/auth/login/mfa/send", {
      method: "POST",
      body: JSON.stringify({ challengeId })
    });
    state.quick.mfaSent = true;
    renderQuickStart();
    logResult("Send MFA OTP", result);
    }, e.currentTarget);

  $("verifyMfaBtn").onclick = async (e) =>
    runAction("Verify MFA", async () => {
    clearInvalids();
    const challengeId = readTrim("challengeId") || state.challengeId;
    if (!challengeId) {
      invalidate($("challengeId"), "Challenge ID is required.");
    }
    if (!/^[0-9a-f-]{36}$/i.test(challengeId)) {
      invalidate($("challengeId"), "Challenge ID must be a UUID.");
    }
    const code = validateOtp("mfaOtp");
    const result = await api("/v1/auth/login/mfa/verify", {
      method: "POST",
      body: JSON.stringify({
        challengeId,
        code,
        trustDevice: true,
        deviceFingerprint: DEVICE_FINGERPRINT,
        deviceName: "Web Console"
      })
    });
    state.accessToken = result.data.accessToken;
    state.refreshToken = result.data.refreshToken;
    localStorage.setItem("accessToken", state.accessToken);
    localStorage.setItem("refreshToken", state.refreshToken);
    state.quick.authenticated = true;
    setSmokeStatus("auth", true);
    renderQuickStart();
    syncSessionDump();
    logResult("Verify MFA", result);
    }, e.currentTarget);

  $("refreshSessionBtn").onclick = async (e) =>
    runAction("Refresh Session", async () => {
    const result = await refreshSession();
    logResult("Refresh Session", result);
    }, e.currentTarget);

  $("logoutBtn").onclick = async (e) =>
    runAction("Logout", async () => {
    if (state.refreshToken) {
      try {
        const result = await api("/v1/auth/logout", {
          method: "POST",
          body: JSON.stringify({ refreshToken: state.refreshToken })
        });
        logResult("Logout", result);
      } catch (error) {
        logResult("Logout Error", String(error));
      }
    }
    clearSession();
    state.quick.authenticated = false;
    renderQuickStart();
    syncSessionDump();
    }, e.currentTarget);

  $("createPrayerBtn").onclick = async (e) =>
    runAction("Create Prayer", async () => {
    clearInvalids();
    const title = readTrim("prayerTitle");
    if (!title) {
      invalidate($("prayerTitle"), "Prayer title is required.");
    }
    const payload = {
      title,
      note: $("prayerNote").value.trim(),
      visibility: "SHARED_ALL",
      shareAnonymous: false
    };
    const result = await api("/v1/prayers", { method: "POST", body: JSON.stringify(payload) });
    setSmokeStatus("prayer", true);
    logResult("Create Prayer", result);
    $("selectedPrayerId").value = result.data.id;
    }, e.currentTarget);

  $("seedPrayerBtn").onclick = async (e) =>
    runAction("Create Test Data", async () => {
      const stamp = new Date().toISOString().slice(0, 19).replace("T", " ");
      const payload = {
        title: `Test Prayer ${stamp}`,
        note: "Generated from mobile quick test action.",
        visibility: "SHARED_ALL",
        shareAnonymous: false
      };
      const result = await api("/v1/prayers", { method: "POST", body: JSON.stringify(payload) });
      setSmokeStatus("prayer", true);
      $("selectedPrayerId").value = result.data.id;
      logResult("Create Test Prayer", result);
      await loadFeedData();
    }, e.currentTarget);

  $("demoPackBtn").onclick = async (e) =>
    runAction("Run Demo Pack", async () => {
      resetSmokeChecklist();
      setSmokeStatus("auth", Boolean(state.accessToken));
      const stamp = new Date().toISOString().slice(0, 19).replace("T", " ");
      const payload = {
        title: `Demo Pack Prayer ${stamp}`,
        note: "Generated by Demo Pack for end-to-end smoke testing.",
        visibility: "SHARED_ALL",
        shareAnonymous: false
      };
      try {
        const created = await api("/v1/prayers", { method: "POST", body: JSON.stringify(payload) });
        setSmokeStatus("prayer", true);
        $("selectedPrayerId").value = created.data.id;
        logResult("Demo Pack: Create Prayer", created);
        await loadFeedData();
        await loadGroupsData();
        await loadNotificationsData();
        logResult("Demo Pack Complete", { prayerId: created.data.id, groups: state.groups.length, notifications: state.notifications.length });
      } catch (error) {
        if (state.smoke.prayer === null) setSmokeStatus("prayer", false);
        if (state.smoke.feed === null) setSmokeStatus("feed", false);
        if (state.smoke.groups === null) setSmokeStatus("groups", false);
        if (state.smoke.notifications === null) setSmokeStatus("notifications", false);
        throw error;
      }
    }, e.currentTarget);

  $("feedBtn").onclick = async (e) =>
    runAction("Load Feed", async () => {
      await loadFeedData();
    }, e.currentTarget);

  $("prayNamedBtn").onclick = async (e) =>
    runAction("Pray (Named)", async () => {
    clearInvalids();
    const prayerId = validateUuid("selectedPrayerId", "Prayer ID");
    const result = await api(`/v1/prayers/${prayerId}/pray`, {
      method: "POST",
      body: JSON.stringify({ identity: "NAMED" })
    });
    logResult("Pray (Named)", result);
    }, e.currentTarget);

  $("prayAnonBtn").onclick = async (e) =>
    runAction("Pray (Anonymous)", async () => {
    clearInvalids();
    const prayerId = validateUuid("selectedPrayerId", "Prayer ID");
    const result = await api(`/v1/prayers/${prayerId}/pray`, {
      method: "POST",
      body: JSON.stringify({ identity: "ANONYMOUS" })
    });
    logResult("Pray (Anonymous)", result);
    }, e.currentTarget);

  $("hidePrayerBtn").onclick = async (e) =>
    runAction("Hide Prayer", async () => {
    clearInvalids();
    const prayerId = validateUuid("selectedPrayerId", "Prayer ID");
    const result = await api(`/v1/prayers/${prayerId}/hide`, {
      method: "POST",
      body: JSON.stringify({})
    });
    logResult("Hide Prayer", result);
    }, e.currentTarget);

  $("groupsSearchBtn").onclick = async (e) =>
    runAction("Load Groups", async () => {
      await loadGroupsData();
    }, e.currentTarget);

  $("groupsMineBtn").onclick = async (e) =>
    runAction("Load My Join Requests", async () => {
      const result = await api("/v1/groups?limit=20&offset=0", { method: "GET" });
      state.groups = result.data || [];
      renderGroupsCards(state.groups);
      logResult("Groups Directory (No Filter)", result);
    }, e.currentTarget);

  $("joinGroupBtn").onclick = async (e) =>
    runAction("Request Join", async () => {
      clearInvalids();
      const groupId = validateUuid("groupIdInput", "Group ID");
      const result = await api(`/v1/groups/${groupId}/join-requests`, { method: "POST", body: JSON.stringify({}) });
      logResult("Join Request", result);
    }, e.currentTarget);

  $("viewGroupRequestsBtn").onclick = async (e) =>
    runAction("View Pending Requests", async () => {
      clearInvalids();
      const groupId = validateUuid("groupIdInput", "Group ID");
      const result = await api(`/v1/groups/${groupId}/join-requests`, { method: "GET" });
      state.groups = result.data || [];
      renderGroupsCards(state.groups);
      logResult("Pending Join Requests", result);
    }, e.currentTarget);

  $("loadNotificationsBtn").onclick = async (e) =>
    runAction("Load Notifications", async () => {
      await loadNotificationsData();
    }, e.currentTarget);
}

window.addEventListener("error", (event) => {
  logResult("UI Error", String(event.error || event.message));
});

window.addEventListener("unhandledrejection", (event) => {
  logResult("Unhandled Promise", String(event.reason));
});

attachHandlers();
syncSessionDump();
setActivePane(state.activePane);
status("Ready.");
renderQuickStart();
renderSmokeChecklist();
renderDemoReport();
renderDemoScript();
$("feedCards").innerHTML = "";
$("groupsCards").innerHTML = "";
$("notificationsCards").innerHTML = "";
renderHistoryEntries();
