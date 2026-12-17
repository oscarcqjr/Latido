import { wallet } from "./wallet.js";
const byId = (id) => document.getElementById(id);
const action = byId("action"),
  dialog = document.querySelector("dialog");
const time = (seconds) =>
  [Math.floor(seconds / 60), seconds % 60]
    .map((n) => String(n).padStart(2, "0"))
    .join(":");
let recording,
  attestation,
  expiryTimer,
  observer,
  demo,
  adapter,
  account,
  txHash;
let mainnet = false,
  signing = false,
  busy = false,
  generation = 0,
  stage = "load";
const select = byId("select");
const text = (id, value) => {
  byId(id).textContent = value;
};
const stacked = matchMedia("(max-width:850px)");
function placeAction() {
  const target =
    stacked.matches && (attestation || recording?.imported)
      ? ".result"
      : ".intro";
  document.querySelector(target).append(action);
}
stacked.addEventListener("change", placeAction);

function shape(parent, tag, attrs, text) {
  const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
  Object.entries(attrs).forEach(([key, value]) =>
    node.setAttribute(key, value),
  );
  if (text !== undefined) node.textContent = text;
  parent.append(node);
  return node;
}

// A line engraving for the unsigned state, independent of the recording.
const seal = byId("seal");
for (let i = 0; i < 50; i++) {
  shape(seal, "ellipse", {
    rx: 88,
    ry: 43,
    transform: "rotate(" + i * 3.6 + ")",
  });
}
shape(seal, "path", { d: "M-24 0h12l7-18L5 18l7-18h12", "stroke-width": 3 });

function renderRecording({ samples, start, end, challengeId }) {
  const span = (Date.parse(end) - Date.parse(start)) / 1000;
  const points = samples.map(({ t, bpm }) => ({
    s: (Date.parse(t) - Date.parse(start)) / 1000,
    bpm,
  }));
  const values = points.map((p) => p.bpm);
  const max = Math.max(...values),
    min = Math.min(...values);
  byId("avg").textContent = (
    values.reduce((a, b) => a + b) / values.length
  ).toFixed(1);
  byId("peak").textContent = max;
  byId("duration").textContent = time(span);
  byId("count").textContent = samples.length;
  byId("challenge").textContent = challengeId;
  const chart = byId("chart");
  chart.setAttribute(
    "aria-label",
    "Heart rate from " +
      min +
      " to " +
      max +
      " bpm over " +
      time(span) +
      ". View samples for exact readings.",
  );
  observer?.disconnect();
  observer = new ResizeObserver(() => {
    const width = chart.clientWidth,
      height = chart.clientHeight;
    if (!width) return;
    const step = Math.max(5, Math.ceil((max - min) / 25) * 5);
    const left = 36,
      right = width - 28,
      bottom = height - 30;
    const x = (s) => left + (s / span) * (right - left);
    const y = (bpm) => 14 + ((max - bpm) / (max - min + step)) * (bottom - 14);
    chart.replaceChildren();
    for (let v = Math.max(0, min - step); v <= max; v += step) {
      shape(chart, "line", {
        x1: left,
        x2: right,
        y1: y(v),
        y2: y(v),
        stroke: "var(--line)",
        "stroke-dasharray": "3 5",
      });
      shape(chart, "text", { x: 0, y: y(v) + 4 }, v);
    }
    const ticks = Math.min(span, width < 360 ? 2 : 5);
    for (let i = 0; i <= ticks; i++) {
      const t = Math.round((span * i) / ticks);
      shape(
        chart,
        "text",
        { x: x(t), y: height - 5, "text-anchor": "middle" },
        time(Math.round(t)),
      );
    }
    const trace = shape(chart, "g", { class: "trace" });
    const d = "M" + points.map((p) => x(p.s) + "," + y(p.bpm)).join(" L");
    shape(trace, "path", {
      d: d + " V" + bottom + " H" + left + " Z",
      fill: "var(--soft)",
      "fill-opacity": 0.65,
    });
    shape(trace, "path", { d, stroke: "currentColor", "stroke-width": 2 });
    const marker = shape(chart, "g", { visibility: "hidden" });
    const guide = shape(marker, "line", {
      y1: 14,
      y2: bottom,
      stroke: "var(--muted)",
      "stroke-dasharray": "3 4",
    });
    const dot = shape(marker, "circle", {
      r: 4.5,
      fill: "currentColor",
      stroke: "white",
      "stroke-width": 2,
    });
    const label = shape(marker, "g", {});
    shape(label, "rect", {
      width: 128,
      height: 32,
      rx: 8,
      fill: "white",
      stroke: "var(--line)",
    });
    const text = shape(label, "text", {
      x: 64,
      y: 20,
      "text-anchor": "middle",
    });
    chart.onpointermove = chart.onpointerdown = (event) => {
      const px = event.clientX - chart.getBoundingClientRect().left;
      const point = points.reduce((a, b) =>
        Math.abs(x(a.s) - px) < Math.abs(x(b.s) - px) ? a : b,
      );
      const cx = x(point.s),
        cy = y(point.bpm);
      guide.setAttribute("x1", cx);
      guide.setAttribute("x2", cx);
      dot.setAttribute("cx", cx);
      dot.setAttribute("cy", cy);
      label.setAttribute(
        "transform",
        "translate(" +
          Math.max(0, Math.min(width - 128, cx - 64)) +
          " " +
          (cy < 48 ? cy + 12 : cy - 44) +
          ")",
      );
      text.textContent = time(point.s) + " · " + point.bpm + " bpm";
      marker.setAttribute("visibility", "visible");
    };
    chart.onpointerleave = () => marker.setAttribute("visibility", "hidden");
  });
  observer.observe(chart);
}

function modal(title) {
  byId("title").textContent = title;
  byId("content").replaceChildren();
  dialog.showModal();
  dialog.scrollTop = 0;
  return byId("content");
}
dialog.addEventListener("close", () => byId("content").replaceChildren());
dialog.querySelector("button").onclick = () => dialog.close();
dialog.onclick = (event) => {
  const rect = dialog.getBoundingClientRect();
  if (
    event.target === dialog &&
    (event.clientX < rect.left ||
      event.clientX > rect.right ||
      event.clientY < rect.top ||
      event.clientY > rect.bottom)
  )
    dialog.close();
};
byId("source").onclick = () => {
  const table = document.createElement("table");
  table.innerHTML =
    "<thead><tr><th>Time (UTC)</th><th>Heart rate (bpm)</th></tr></thead>";
  const body = table.createTBody();
  for (const { t, bpm } of recording.session.samples) {
    const row = body.insertRow();
    row.insertCell().textContent = t.slice(11, 19);
    row.insertCell().textContent = bpm;
  }
  modal("Recording samples").append(table);
};
byId("details").onclick = () => {
  if (!attestation) {
    modal("How it works").innerHTML = `
      <p>The oracle checks timing, sample density, gaps and heart rate limits. Its score measures recording quality and continuity.</p>
      <p>Demo signatures use a temporary key on dev. Mainnet requires a separate wallet authorization, an oracle signature and a paid transaction. Your address, score, challenge, session hash and acceptance day become public.</p>
      <p>The historical proof is a separate synthetic session. C1 prevents exact reuse. Changing a reading or shifting timestamps can change the hash.</p>`;
    return;
  }
  const list = document.createElement("dl");
  for (const [key, name] of Object.entries({
    chainId: "Chain",
    realmPath: "Realm",
    user: "Account",
    challengeId: "Challenge",
    sessionHash: "C1 session hash",
    score: "Quality score",
    expires: "Expiration (Unix seconds)",
    publicKey: "Oracle public key",
    signature: "Ed25519 signature",
  })) {
    const dt = document.createElement("dt"),
      dd = document.createElement("dd");
    dt.textContent = name;
    dd.textContent = attestation[key];
    list.append(dt, dd);
  }
  modal(mainnet ? "Mainnet attestation" : "Demo attestation").append(list);
};

function setAction(text, icon) {
  action.querySelector("span").textContent = text;
  action.querySelector("use").setAttribute("href", "#" + icon);
  action.disabled = false;
}
function status(title, body, icon) {
  const state = byId("state");
  state.textContent = title;
  const svg = shape(state, "svg", {
    viewBox: "0 0 24 24",
    "aria-hidden": "true",
  });
  shape(svg, "use", { href: "#" + icon });
  state.prepend(svg);
  byId("description").textContent = body;
}
function download() {
  const blob = new Blob([JSON.stringify(attestation, null, 2)], {
    type: "application/json",
  });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "latido-local-attestation.json";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
const reasons = {
  too_large: "The file exceeds 2,000,000 bytes.",
  format: "Choose one .json or .tcx file.",
  invalid_number: "Use exact integers for numeric fields.",
  invalid_json: "Check the JSON structure and remove duplicate keys.",
  invalid_body: "Check UTF-8 encoding and the TCX or JSON structure.",
  invalid_session:
    "Use the v1 JSON schema with a user, challenge, source, start, end and 2–20,000 samples.",
  invalid_tcx:
    "Use one TCX v2 activity with a device and a timestamp and heart rate for each trackpoint.",
  bad_timestamps:
    "Use increasing UTC timestamps. Check for duplicates after truncation to seconds.",
  unknown_source: "Include a named device. TCX requires a Device_t creator.",
  manual_entry: "Manually entered recordings are ineligible.",
  future: "The recording ends in the future.",
  stale: "The recording must start within the last 72 hours.",
  too_short: "Record at least 10 minutes.",
  too_long: "Recordings must be at most four hours long.",
  low_density: "The average interval must be at most 10 seconds.",
  out_of_range: "Heart rate must stay between 35 and 220 bpm.",
  gap: "A gap exceeds 60 seconds.",
  flatline: "The heart rate must vary.",
  timeout: "Processing timed out. Try a smaller file.",
  busy: "Too many requests. Try again in a minute.",
  disabled:
    "Read-only mainnet · Explore challenges and profiles. Signing and submissions are disabled.",
  key_mismatch:
    "Signing suspended. The server key differs from the authorized oracle key.",
  wallet:
    "Unlock or update the Adena browser extension and allow access to gnoland-1.",
  network: "Select Gno.land mainnet (gnoland-1) in Adena and reconnect.",
  account:
    "The wallet account changed or is unavailable. Reconnect to continue.",
  cancelled: "Wallet request cancelled.",
  rejected: "Transaction rejected",
  uncertain:
    "Adena did not confirm the outcome. Check wallet activity before retrying.",
  auth: "Wallet authentication failed or expired. Use an Adena version with origin-bound SignArbitrary.",
  expired: "Authorization expired. Analyze the file again.",
  duplicate: "This recording is already claimed or bound to another request.",
  daily: "This account has already claimed this challenge today (UTC).",
  inactive: "Choose an active challenge.",
  changed: "The demo server restarted. Reload the page.",
  unavailable:
    "The server or mainnet RPC is unavailable. Check your connection and retry.",
};
function warn(code) {
  byId("notice").hidden = !code;
  text("notice", code ? reasons[code] || reasons.unavailable : "");
}
async function post(path, data = {}, format) {
  const r = await fetch("/" + path, {
    method: "POST",
    headers: format
      ? { "Content-Type": "application/octet-stream", "X-Format": format }
      : { "Content-Type": "application/json" },
    body: format ? data : JSON.stringify(data),
    signal: AbortSignal.timeout(20000),
  });
  const body = await r.json();
  if (!r.ok) throw Error(body.error || "unavailable");
  return body;
}
function next(name, label, icon = "scan") {
  stage = name;
  byId("connect").hidden = name === "connect";
  byId("refresh").hidden = name === "refresh";
  setAction(label, icon);
  action.hidden = !name;
  action.disabled = busy;
  placeAction();
}
async function run(task) {
  if (busy) return;
  busy = true;
  warn();
  const controls = [
    action,
    ...document.querySelectorAll(
      "#demo,#mainnet,#connect,#refresh,#reset,#select,#choose,#more",
    ),
  ];
  controls.forEach((el) => (el.disabled = true));
  try {
    await task();
  } catch (e) {
    warn(e.message || "unavailable");
    byId("notice").scrollIntoView({ block: "nearest" });
    if (e.message === "expired") next("choose", "Reimport recording");
    if (e.message === "account" || e.message === "network") disconnect();
  } finally {
    busy = false;
    controls.forEach((el) => (el.disabled = false));
  }
}
function resetResult() {
  if (!recording) return;
  if (dialog.open) dialog.close();
  byId("content").replaceChildren();
  clearTimeout(expiryTimer);
  attestation = null;
  txHash = null;
  byId("transaction").hidden = byId("proof").hidden = true;
  text("tx", "");
  byId("proof").removeAttribute("href");
  byId("details").querySelector("span").textContent = "How it works";
  text("domain", mainnet ? "Ed25519 · gnoland-1" : "Ed25519 · dev");
  text("panelName", mainnet ? "Recording analysis" : "Demo analysis");
  text(
    "challenge",
    mainnet
      ? select.value || "gnoland-1"
      : recording?.imported
        ? "Off-chain"
        : "heart-demo",
  );
  seal.removeAttribute("hidden");
  byId("score").hidden = true;
  if (recording?.imported) {
    text("panelName", "Analysis result");
    return showAdmission();
  }
  text("state", "Ready to analyze");
  text(
    "description",
    mainnet
      ? "Check the recording’s quality without signing or submitting a transaction."
      : "Check recording quality and verify the local oracle’s signature.",
  );
  next("analyze", "Analyze recording");
}
function showAdmission() {
  const a = recording.session;
  if (a.reason) {
    status(
      "Not admissible",
      reasons[a.reason] || "Recording rejected.",
      "info",
    );
    text("panelName", "Analysis result");
    return next("choose", "Choose another file");
  }
  seal.setAttribute("hidden", "");
  byId("score").hidden = false;
  text("value", a.score);
  status(
    "Admissible",
    mainnet
      ? "Analysis only · No transaction submitted."
      : "Off-chain analysis · No signature requested.",
    "check",
  );
  if (!mainnet) return next("mode", "Use mainnet");
  if (!account && select.value) return next("connect", "Connect Adena");
  if (!select.value) return next("refresh", "Refresh challenges");
  if (!signing) return next("refresh", "Refresh profile");
  next("authorize", "Request attestation");
}
async function loadDemo() {
  const r = await (await fetch("/recording")).json();
  demo = r;
  recording = r;
  text("kind", "Synthetic recording");
  renderRecording(r.session);
  byId("source").disabled = false;
  resetResult();
}
async function processFile(file, format) {
  resetResult();
  if (!file || !["tcx", "json"].includes(format)) throw Error("format");
  if (file.size > 2000000) throw Error("too_large");
  const session = await post("inspect", file, format);
  recording = { session, imported: true };
  text(
    "kind",
    file instanceof File
      ? format.toUpperCase() + " recording"
      : "Synthetic recording",
  );
  renderRecording(session);
  byId("source").disabled = false;
  resetResult();
  if (stacked.matches)
    document.querySelector(".result").scrollIntoView({ block: "center" });
}
function files(list) {
  const file = list.length === 1 ? list[0] : null;
  const ext = file?.name.match(/\.(tcx|json)$/i)?.[1].toLowerCase();
  byId("file").value = "";
  run(async () => {
    try {
      await processFile(file, ext);
    } catch (error) {
      observer?.disconnect();
      recording = null;
      clearTimeout(expiryTimer);
      dialog.close();
      byId("content").replaceChildren();
      const chart = byId("chart");
      chart.replaceChildren();
      chart.onpointermove = chart.onpointerdown = chart.onpointerleave = null;
      chart.removeAttribute("aria-label");
      for (const id of ["avg", "peak", "duration", "count", "challenge"])
        text(id, "–");
      text("kind", "No recording");
      byId("source").disabled = true;
      byId("score").hidden = true;
      seal.removeAttribute("hidden", "");
      status("Import failed", "Select a valid TCX or JSON file.", "info");
      next("choose", "Choose another file");
      throw error;
    }
  });
}
byId("file").onchange = (e) => files(e.target.files);
byId("choose").onclick = () => byId("file").click();
byId("reset").onclick = () => run(loadDemo);
const drop = byId("drop");
window.ondragover = (e) => e.preventDefault();
window.ondrop = (e) => e.preventDefault();
drop.ondragover = (e) => {
  e.preventDefault();
  drop.classList.add("over");
};
drop.ondragleave = () => drop.classList.remove("over");
drop.ondrop = (e) => {
  e.preventDefault();
  drop.classList.remove("over");
  if (!busy) files(e.dataTransfer.files);
};

function proofURL(hash) {
  return "https://" + demo.network.realmPath + ":proof/" + hash;
}
async function profile(offset = 0) {
  const owner = account;
  const p = await post("profile", { user: owner, offset });
  if (owner !== account) return;
  text("address", owner);
  text(
    "totals",
    p.points +
      " points · " +
      p.streak +
      "-day streak · Accepted proofs: " +
      p.count,
  );
  if (offset === 0) byId("history").replaceChildren();
  for (const row of p.history) {
    const link = document.createElement("a");
    link.className = "plain";
    link.href = proofURL(row.sessionHash);
    link.target = "_blank";
    link.rel = "noopener";
    link.textContent =
      new Date(row.day * 86400000).toISOString().slice(0, 10) +
      " · " +
      row.challengeId +
      " · " +
      row.score +
      " points ↗";
    byId("history").append(link);
  }
  byId("profile").hidden = false;
  byId("more").hidden = offset + p.history.length >= p.count;
}
byId("more").onclick = () =>
  run(() => profile(byId("history").childElementCount));
function disconnect() {
  generation++;
  adapter?.disconnect();
  account = null;
  text("connect", "Connect Adena");
  byId("profile").hidden = true;
  byId("profile").open = false;
  for (const id of ["address", "totals", "history"]) text(id, "");
  if (recording) resetResult();
  else byId("connect").hidden = false;
}
async function connect() {
  if (account) return disconnect();
  if (!window.adena) throw Error("wallet");
  adapter ??= wallet(window.adena, demo.network, () => {
    disconnect();
    warn("account");
  });
  account = await adapter.connect();
  text("connect", "Disconnect");
  if (recording) resetResult();
  await profile();
  byId("profile").open = true;
}
async function refresh() {
  const previous = select.value;
  signing = false;
  text("availability", "Reading Gno.land mainnet…");
  select.replaceChildren();
  try {
    const result = await post("challenges");
    for (const row of result.rows) select.add(new Option(row.id, row.id));
    if (result.rows.some((r) => r.id === previous)) select.value = previous;
    signing = result.signing === "ready";
    text(
      "availability",
      !result.rows.length
        ? "No active challenges."
        : signing
          ? "Signing available. Adena approval is required for each transaction."
          : reasons[result.signing],
    );
    if (account) await profile();
  } catch (e) {
    text("availability", "Unable to refresh mainnet. Try again.");
    throw e;
  } finally {
    if (recording && !attestation) resetResult();
  }
}
async function mode(enabled) {
  if (!demo) return location.reload();
  if (mainnet === enabled) return;
  mainnet = enabled;
  byId("chain").hidden = !enabled;
  byId("demo").setAttribute("aria-pressed", String(!enabled));
  byId("mainnet").setAttribute("aria-pressed", String(enabled));
  disconnect();
  if (enabled) await refresh();
}
byId("demo").onclick = () => run(() => mode(false));
byId("mainnet").onclick = () => run(() => mode(true));
byId("connect").onclick = () => run(connect);
byId("refresh").onclick = () => run(refresh);
select.onchange = () => {
  if (recording) resetResult();
};

function showSigned(result) {
  attestation = result;
  seal.setAttribute("hidden", "");
  byId("score").hidden = false;
  text("value", result.score);
  text("panelName", mainnet ? "Mainnet attestation" : "Demo attestation");
  byId("details").querySelector("span").textContent = "Technical details";
  const until = new Date(result.expires * 1000).toISOString().slice(11, 19);
  status(
    "Signature verified",
    (mainnet ? "Not submitted" : "Admissible · Demo only") +
      " · Expires at " +
      until +
      " UTC",
    "check",
  );
  if (mainnet) {
    text(
      "description",
      "Not submitted · Expires at " +
        until +
        " UTC. Review fees and storage deposit in Adena. Your address, challenge, hash and score will be public.",
    );
    next("submit", "Submit proof");
  } else next("download", "Download attestation", "down");
  expiryTimer = setTimeout(
    () => {
      if (attestation !== result || txHash) return;
      status(
        "Attestation expired",
        "Request a fresh analysis before continuing.",
        "info",
      );
      next(
        mainnet ? "choose" : "analyze",
        mainnet ? "Reimport recording" : "Analyze again",
      );
    },
    result.expires * 1000 - Date.now(),
  );
  if (stacked.matches)
    document.querySelector(".result").scrollIntoView({ block: "center" });
}
async function authorize() {
  const id = generation;
  const { ticket, sessionHash, score } = recording.session;
  const challengeId = select.value,
    user = account;
  const { nonce, request } = await post("nonce", { ticket, user, challengeId });
  if (id !== generation) return;
  if (
    request.signer !== user ||
    request.purpose !== "latido/Attest" ||
    !request.data.includes(sessionHash) ||
    !request.data.includes(nonce)
  )
    throw Error("auth");
  const proof = await adapter.authorize(request);
  if (id !== generation) return;
  const a = await post("attest", { nonce, proof });
  if (id !== generation) return;
  if (
    a.user !== user ||
    a.sessionHash !== sessionHash ||
    a.challengeId !== challengeId ||
    a.score !== score ||
    a.chainId !== demo.network.chainId ||
    a.realmPath !== demo.network.realmPath ||
    a.expires <= Date.now() / 1000
  )
    throw Error("auth");
  showSigned(a);
}
async function confirmTx() {
  const hash = txHash;
  const { user, sessionHash, challengeId, score } = attestation;
  let result;
  try {
    result = await post("receipt", {
      txHash: hash,
      user,
      sessionHash,
      challengeId,
      score,
    });
  } catch {
    if (hash === txHash)
      status(
        "Transaction submitted",
        "Confirmation pending or RPC unavailable. Check again without resubmitting.",
        "info",
      );
    return;
  }
  if (hash !== txHash) return;
  if (result.state === "rejected") {
    status(
      "Transaction rejected",
      "The transaction failed on mainnet.",
      "info",
    );
    return next(null, "");
  }
  if (result.state !== "accepted") throw Error("uncertain");
  status(
    "Proof accepted",
    "Confirmed on gnoland-1 · Block " + result.height,
    "check",
  );
  byId("proof").href = proofURL(sessionHash);
  byId("proof").hidden = false;
  next(null, "");
  await profile();
}
async function submit() {
  const a = attestation;
  await post("preflight", {
    user: a.user,
    challengeId: a.challengeId,
    sessionHash: a.sessionHash,
  });
  if (a !== attestation) return;
  if (a.expires * 1000 <= Date.now()) throw Error("expired");
  status("Awaiting confirmation", "Review the transaction in Adena.", "info");
  try {
    const hash = await adapter.submit(a);
    if (a !== attestation) return;
    clearTimeout(expiryTimer);
    txHash = hash;
    text("tx", hash);
    byId("transaction").hidden = false;
    status(
      "Transaction submitted",
      "Checking the transaction and proof on mainnet.",
      "info",
    );
    next("confirm", "Check confirmation");
  } catch (e) {
    if (a !== attestation) return;
    if (e.message === "network" || e.message === "account") throw e;
    if (e.message === "rejected") {
      status(
        "Transaction rejected",
        "You declined the request in Adena.",
        "info",
      );
      return;
    }
    status(
      "Confirmation unavailable",
      reasons[e.message] || reasons.uncertain,
      "info",
    );
    next(null, "");
    return;
  }
  await confirmTx();
}
action.onclick = () =>
  run(async () => {
    switch (stage) {
      case "load":
        return location.reload();
      case "choose":
        return byId("file").click();
      case "analyze":
        if (mainnet)
          return processFile(new Blob([JSON.stringify(demo.session)]), "json");
        return showSigned(await post("analyze", { hash: demo.hash }));
      case "mode":
        return mode(true);
      case "refresh":
        return refresh();
      case "connect":
        return connect();
      case "authorize":
        return authorize();
      case "submit":
        return submit();
      case "confirm":
        return confirmTx();
      case "download":
        if (attestation.expires * 1000 > Date.now()) download();
        return;
    }
  });
try {
  await loadDemo();
} catch {
  status("Recording unavailable", "Check the demo server and reload.", "info");
  next("load", "Reload recording");
}
