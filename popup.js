// Claude Account Switcher
// Saves the claude.ai login cookies of each account in chrome.storage.local
// (on this computer only) and swaps them in when you switch.

const DOMAIN = "claude.ai";
const HOME = "https://claude.ai/new";

const $ = (id) => document.getElementById(id);

let sayTimer;
function say(text, isError = false) {
  const m = $("msg");
  m.textContent = text;
  m.className = "show" + (isError ? " err" : "");
  clearTimeout(sayTimer);
  sayTimer = setTimeout(() => { m.className = isError ? "err" : ""; }, 4000);
}

// ---------- storage ----------
async function load() {
  const { accounts = {}, order = [], active = null } =
    await chrome.storage.local.get(["accounts", "order", "active"]);
  return { accounts, order, active };
}
async function save(st) {
  await chrome.storage.local.set(st);
}

// ---------- cookies ----------
async function snapshot() {
  const all = await chrome.cookies.getAll({ domain: DOMAIN });
  return all.map((c) => ({
    name: c.name, value: c.value, domain: c.domain, path: c.path,
    secure: c.secure, httpOnly: c.httpOnly, sameSite: c.sameSite,
    hostOnly: c.hostOnly, session: c.session, expirationDate: c.expirationDate,
  }));
}

function cookieUrl(c) {
  return `https://${c.domain.replace(/^\./, "")}${c.path}`;
}

async function clearAll() {
  const all = await chrome.cookies.getAll({ domain: DOMAIN });
  await Promise.all(all.map((c) =>
    chrome.cookies.remove({ url: cookieUrl(c), name: c.name, storeId: c.storeId })
  ));
}

async function restore(cookies) {
  const now = Date.now() / 1000;
  for (const c of cookies) {
    if (!c.session && c.expirationDate && c.expirationDate < now) continue;
    const d = {
      url: cookieUrl(c), name: c.name, value: c.value, path: c.path,
      secure: c.secure, httpOnly: c.httpOnly, sameSite: c.sameSite,
    };
    if (!c.hostOnly) d.domain = c.domain;
    if (!c.session && c.expirationDate) d.expirationDate = c.expirationDate;
    try { await chrome.cookies.set(d); } catch (e) { console.warn("cookie", c.name, e); }
  }
}

function looksLoggedIn(cookies) {
  return cookies.some((c) => /session/i.test(c.name));
}

// ---------- tabs ----------
async function reloadClaudeTabs() {
  const tabs = await chrome.tabs.query({ url: ["https://claude.ai/*", "https://*.claude.ai/*"] });
  if (tabs.length === 0) {
    await chrome.tabs.create({ url: HOME });
  } else {
    for (const t of tabs) chrome.tabs.update(t.id, { url: HOME });
    chrome.tabs.update(tabs[0].id, { active: true });
  }
}

// Keep the active account's saved copy fresh (cookies get refreshed by the site).
async function refreshActive(st) {
  if (!st.active || !st.accounts[st.active]) return;
  const now = await snapshot();
  if (looksLoggedIn(now)) st.accounts[st.active].cookies = now;
}

// ---------- actions ----------
async function switchTo(id) {
  const st = await load();
  if (!st.accounts[id]) return;
  await refreshActive(st);
  await clearAll();
  await restore(st.accounts[id].cookies);
  st.active = id;
  await save(st);
  await reloadClaudeTabs();
  say(`Switched to ${st.accounts[id].name}`);
  render();
}

async function addCurrent() {
  const cookies = await snapshot();
  if (!looksLoggedIn(cookies)) {
    say("Age claude.ai-te login korun, tarpor Save chapun.", true);
    return;
  }
  const st = await load();
  if (st.active && st.accounts[st.active]) {
    // Already saved: just refresh it instead of making a duplicate.
    st.accounts[st.active].cookies = cookies;
    await save(st);
    say(`${st.accounts[st.active].name} updated. Notun account-er jonno 'Log in another' chapun.`);
    return;
  }
  const id = "a" + Date.now();
  const name = `Account ${st.order.length + 1}`;
  st.accounts[id] = { name, cookies };
  st.order.push(id);
  st.active = id;
  await save(st);
  say(`${name} saved. Nam bodlate ✎ chapun.`);
  render();
}

async function loginAnother() {
  const st = await load();
  await refreshActive(st);
  st.active = null;
  await save(st);
  await clearAll();
  const tabs = await chrome.tabs.query({ url: ["https://claude.ai/*", "https://*.claude.ai/*"] });
  if (tabs.length) {
    await chrome.tabs.update(tabs[0].id, { url: "https://claude.ai/login", active: true });
  } else {
    await chrome.tabs.create({ url: "https://claude.ai/login" });
  }
  say("Notun account-e login korun, tarpor '+ Save this account' chapun.");
  render();
}

async function remove(id) {
  const st = await load();
  delete st.accounts[id];
  st.order = st.order.filter((x) => x !== id);
  if (st.active === id) st.active = null;
  await save(st);
  render();
}

async function rename(id, name) {
  const st = await load();
  if (st.accounts[id] && name.trim()) st.accounts[id].name = name.trim();
  await save(st);
  render();
}

// ---------- UI ----------
const COLORS = [
  ["#e8936f", "#c4613f"], ["#7aa7f0", "#4b74c9"], ["#8fcf9f", "#4c9a67"],
  ["#c79af0", "#8a5bc4"], ["#f0c46e", "#c08f2c"], ["#f08fb0", "#c45579"],
];
const ICON_EDIT = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/></svg>';
const ICON_DEL = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/></svg>';

function el(tag, cls, html) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html != null) e.innerHTML = html;
  return e;
}

async function render() {
  const st = await load();
  const list = $("list");
  list.innerHTML = "";
  const n = st.order.length;
  $("count").textContent = n === 0 ? "No accounts yet"
    : `${n} account${n > 1 ? "s" : ""} saved` + (st.active ? ` · ${st.accounts[st.active]?.name} active` : "");
  $("label").style.display = n ? "" : "none";

  if (n === 0) {
    list.innerHTML =
      '<div class="empty"><b>Shuru korun:</b><ol>' +
      "<li>claude.ai-te 1st account-e login → <b>Save this account</b></li>" +
      "<li><b>Log in another account</b> → 2nd account-e login → abar <b>Save</b></li>" +
      "</ol></div>";
    return;
  }

  st.order.forEach((id, i) => {
    const acc = st.accounts[id];
    const isActive = id === st.active;
    const row = el("div", "acc" + (isActive ? " active" : " clickable"));
    if (!isActive) row.onclick = () => switchTo(id);

    const [c1, c2] = COLORS[i % COLORS.length];
    const av = el("div", "avatar");
    av.style.background = `linear-gradient(135deg, ${c1}, ${c2})`;
    av.textContent = (acc.name.trim()[0] || "?").toUpperCase();
    row.appendChild(av);

    const info = el("div", "info");
    const name = el("div", "name");
    name.textContent = acc.name;
    const state = el("div", "state");
    state.textContent = isActive ? "Active now" : "Click to switch";
    info.append(name, state);
    row.appendChild(info);

    const tools = el("div", "tools");
    const ed = el("button", "icon", ICON_EDIT);
    ed.title = "Rename";
    ed.onclick = (e) => {
      e.stopPropagation();
      const inp = document.createElement("input");
      inp.value = acc.name;
      inp.onclick = (ev) => ev.stopPropagation();
      name.textContent = "";
      name.appendChild(inp);
      inp.focus();
      inp.select();
      inp.onblur = () => rename(id, inp.value);
      inp.onkeydown = (ev) => { if (ev.key === "Enter") inp.blur(); if (ev.key === "Escape") render(); };
    };
    const del = el("button", "icon del", ICON_DEL);
    del.title = "Remove from list";
    del.onclick = (e) => {
      e.stopPropagation();
      if (del.dataset.armed) return remove(id);
      del.dataset.armed = "1";
      del.classList.add("armed");
      del.title = "Click again to remove";
      say(`'${acc.name}' remove korte abar click korun.`, true);
      setTimeout(() => { del.dataset.armed = ""; del.classList.remove("armed"); }, 2500);
    };
    tools.append(ed, del);
    row.appendChild(tools);

    if (!isActive) row.appendChild(el("span", "go", "Switch"));
    list.appendChild(row);
  });
}

$("add").onclick = addCurrent;
$("another").onclick = loginAnother;
render();
