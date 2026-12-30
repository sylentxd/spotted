/* Spotted (spotted.sylent.eu): shared.js
   What every page (Stats, Spin, Marks, Compare, Wrapped, Milestones) has in common: small helpers, the
   colours and names, asking the helper (worker/wot.js), the player search box with suggestions, and the
   player looked up last anywhere on Spotted (localStorage "wot.recent", newest first). Sets window.Spotted. */

(() => {
  "use strict";

  const API = String(window.WOT_API || "").replace(/\/+$/, "");
  const NICKNAME = /^[\w-]{3,24}$/;
  const RECENT_KEY = "wot.recent";
  const RECENT_MAX = 8;

  // --- Small helpers -----------------------------------------------------------------------------------

  function make(tag, className = "", text = "") {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== "") element.textContent = text;
    return element;
  }
  const numberFormat = new Intl.NumberFormat();
  const number = (value) => numberFormat.format(Math.round(value));
  const decimal = (value, digits = 1) => new Intl.NumberFormat(undefined, { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(value);
  const percent = (value, digits = 2) => `${value.toFixed(digits)}%`;
  const per = (total, battles) => (battles ? total / battles : 0);
  const relative = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });
  function ago(seconds) {
    let value = seconds - Date.now() / 1000;
    for (const [size, unit] of [[60, "second"], [60, "minute"], [24, "hour"], [7, "day"], [4.345, "week"], [12, "month"], [Infinity, "year"]]) {
      if (Math.abs(value) < size) return relative.format(Math.round(value), unit);
      value /= size;
    }
    return "";
  }
  const memory = {
    get(key, fallback) { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } },
    set(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* fine */ } },
  };
  /** Only Wargaming's own picture addresses, always over https. */
  const safeImage = (src) => {
    const secure = String(src ?? "").replace(/^http:\/\//, "https://");
    return /^https:\/\/([\w-]+\.)*(wgcdn\.co|worldoftanks\.eu|wargaming\.net)\//.test(secure) ? secure : "";
  };

  /** A tank's or medal's picture; an empty space the same size when there's none, or it doesn't load. */
  function makePicture(src, className) {
    const safe = safeImage(src);
    if (!safe) return make("div", className);
    const image = make("img", className);
    image.alt = "";
    image.loading = "lazy";
    image.addEventListener("error", () => image.replaceWith(make("div", className)), { once: true });
    image.src = safe;
    return image;
  }

  // --- Asking the helper, and keeping its answers ---------------------------------------------------
  // Every answer is kept in this browser (CACHE_PREFIX + what was asked). A page shows the kept one at
  // once (peek) and then the fresh one; when the helper or Wargaming doesn't answer, ask() hands back
  // the kept one instead, marked stale (savedAt says when it was kept).

  const CACHE_PREFIX = "spotted.cache:";
  const CACHE_INDEX = "spotted.cache";   // [[key, saved at], …], newest first
  const CACHE_MAX = 40;
  const cacheKey = (path, params) => `${CACHE_PREFIX}${path}?${new URLSearchParams(Object.entries(params)
    .map(([key, value]) => [key, String(value).toLowerCase()]).sort()).toString()}`;
  const kept = new WeakMap();   // answer → { savedAt, stale }

  function keep(key, data) {
    const index = memory.get(CACHE_INDEX, []).filter(([item]) => item !== key);
    index.unshift([key, Date.now()]);
    for (const [old] of index.splice(CACHE_MAX)) localStorage.removeItem(old);
    try {
      localStorage.setItem(key, JSON.stringify({ savedAt: Date.now(), data }));
    } catch {
      // Full: forget the older half and try once more.
      for (const [old] of index.splice(Math.ceil(index.length / 2))) localStorage.removeItem(old);
      try { localStorage.setItem(key, JSON.stringify({ savedAt: Date.now(), data })); } catch { /* fine */ }
    }
    memory.set(CACHE_INDEX, index);
  }

  /** The answer kept from last time, or null. */
  function peek(path, params = {}) {
    const entry = memory.get(cacheKey(path, params), null);
    if (!entry?.data) return null;
    kept.set(entry.data, { savedAt: entry.savedAt, stale: false });
    return entry.data;
  }

  // The owner (the helper's EXEMPT_IPS) has no Refresh cooldown: the helper says so ("free" in its
  // answers, remembered here), and while a Refresh runs every question asks for a fresh answer (&fresh=1).
  const FREE_KEY = "spotted.free";
  let free = memory.get(FREE_KEY, false) === true;
  let refreshing = 0;

  async function ask(path, params = {}) {
    if (!API) throw new Error("The helper isn't set up yet (js/config.js).");
    const key = cacheKey(path, params);
    const query = new URLSearchParams(params);
    if (free && refreshing) query.set("fresh", "1");
    const fallback = (message) => {
      const old = path === "/search" ? null : peek(path, params);
      if (!old) throw new Error(message);
      kept.set(old, { savedAt: kept.get(old).savedAt, stale: true });
      return old;
    };
    let response;
    try {
      response = await fetch(`${API}${path}?${query}`);
    } catch {
      return fallback("Couldn't reach the helper. Check your connection and try again.");
    }
    const data = await response.json().catch(() => null);
    if (response.status >= 500 || (response.ok && !data)) return fallback(data?.error || "Wargaming didn't answer. Try again in a minute.");
    if (!response.ok) throw Object.assign(new Error(data?.error || "Wargaming didn't answer. Try again in a minute."), { status: response.status });
    if (typeof data.free === "boolean" && data.free !== free) { free = data.free; memory.set(FREE_KEY, free); }
    if (path !== "/search") keep(key, data);
    return data;
  }

  /** The same answer, apart from when it was made? (Then there's no need to draw it again.) */
  const same = (a, b) => JSON.stringify({ ...a, at: 0 }) === JSON.stringify({ ...b, at: 0 });

  // --- "Updated 3 minutes ago · ↻ Refresh" (as on Cheevio) -----------------------------------------------
  // How fresh an answer is, with a button to load it again. The helper keeps its answers a few minutes
  // (5 for a player, 10 for a garage: `cooldown`), so Refresh counts down until asking again can bring
  // anything new ("↻ Refresh in 4:32"). Green with a tick for the first minute; red, with "Try again",
  // when it's kept numbers because Wargaming isn't answering.

  const CLOCK_ICON = '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" fill="none" stroke="currentColor" '
    + 'stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="8" cy="8" r="6.25"/><path d="M8 4.5V8l2.25 1.5"/></svg>';
  const CLOCK_DONE_ICON = '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" fill="none" stroke="currentColor" '
    + 'stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M14.2 7.2A6.25 6.25 0 1 0 8.8 14.2"/>'
    + '<path d="M8 4.5V8l1.75 1.15"/><path d="M10.4 12.6l1.6 1.6 3.2-3.4"/></svg>';
  const JUST_NOW_SECONDS = 60;
  const clock = (seconds) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;

  /** The line for an answer; `reload` (a function returning a promise) makes the Refresh button. */
  function makeFreshness(data, reload = null, cooldown = 300) {
    const box = make("span", "refresh");
    const when = make("span", "refresh-when");
    when.append(make("span", "refresh-icon"), make("span", "refresh-text"));
    box.appendChild(when);
    if (reload) {
      const button = make("button", "refresh-button");
      button.type = "button";
      button.addEventListener("click", () => {
        if (button.disabled) return;
        box.dataset.loading = "1";
        tickFreshness(box);
        refreshing++;
        Promise.resolve().then(reload).catch(() => {}).finally(() => {
          refreshing--;
          delete box.dataset.loading;
          tickFreshness(box);
        });
      });
      box.appendChild(button);
    }
    box.dataset.cooldown = String(cooldown);
    setFreshness(box, data);
    return box;
  }
  function setFreshness(box, data) {
    if (!box) return;
    const info = kept.get(data);
    const at = Number(data?.at) || (info ? info.savedAt / 1000 : 0);
    box.dataset.at = String(at);
    box.dataset.stale = info?.stale ? "1" : "";
    delete box.dataset.loading;
    box.querySelector(".refresh-when").title = at ? new Date(at * 1000).toLocaleString() : "";
    tickFreshness(box);
  }
  function tickFreshness(box) {
    const at = Number(box.dataset.at);
    const now = Date.now() / 1000;
    const loading = Boolean(box.dataset.loading);
    const stale = Boolean(box.dataset.stale);
    const justNow = !loading && !stale && at && now - at < JUST_NOW_SECONDS;
    const text = loading ? "Updating…"
      : !at ? ""
        : stale ? `Wargaming isn't answering: these are the numbers from ${ago(at)}.`
          : justNow ? "Updated just now" : `Updated ${ago(at)}`;
    const textBox = box.querySelector(".refresh-text");
    if (textBox.textContent !== text) textBox.textContent = text;
    const icon = justNow ? "done" : "clock";
    const iconBox = box.querySelector(".refresh-icon");
    if (iconBox.dataset.icon !== icon) { iconBox.dataset.icon = icon; iconBox.innerHTML = justNow ? CLOCK_DONE_ICON : CLOCK_ICON; }
    box.classList.toggle("refresh--now", Boolean(justNow));
    box.classList.toggle("refresh--stale", stale && !loading);
    const button = box.querySelector(".refresh-button");
    if (!button) return;
    const wait = stale || free ? 0 : Math.max(0, Math.ceil(at + Number(box.dataset.cooldown) - now));
    button.disabled = loading || wait > 0;
    const label = stale ? "↻ Try again" : wait > 0 ? `↻ Refresh in ${clock(wait)}` : "↻ Refresh";
    if (button.textContent !== label) button.textContent = label;
    button.title = wait > 0 ? "Wargaming's numbers are kept a few minutes: nothing newer before then" : "Load the latest from Wargaming";
  }
  setInterval(() => document.querySelectorAll(".refresh").forEach(tickFreshness), 1000);

  /** A button that copies a link to this page for `player` (?player=Name). With keepQuery the rest of the
      address stays (the Stats page's garage filters). */
  // A chain link, as on Cheevio.
  const CHAIN_ICON = '<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" '
    + 'stroke-width="1.5" stroke-linecap="round"><path d="M6.8 9.2a2.8 2.8 0 0 0 4 0l2-2a2.8 2.8 0 0 0-4-4l-.7.7"/>'
    + '<path d="M9.2 6.8a2.8 2.8 0 0 0-4 0l-2 2a2.8 2.8 0 0 0 4 4l.7-.7"/></svg>';

  /** "🔗 Copy link" (as on Cheevio): a link to this page for the player; "Copied!" in green for a moment. */
  function makeCopyLink(player, className = "page-button", { keepQuery = false } = {}) {
    const button = make("button", `${className} copy-link`);
    button.type = "button";
    button.title = "Copy a link to this page";
    button.innerHTML = CHAIN_ICON;
    const label = make("span", "", "Copy link");
    button.appendChild(label);
    let timer = 0;
    button.addEventListener("click", async () => {
      const link = new URL(location.href);
      if (!keepQuery) link.search = "";
      link.searchParams.set("player", player.nickname);
      link.hash = "";
      let done = false;
      try { await navigator.clipboard.writeText(link.href); done = true; } catch { /* not allowed */ }
      label.textContent = done ? "Copied!" : "Couldn't copy";
      button.classList.toggle("copy-link--copied", done);
      clearTimeout(timer);
      timer = setTimeout(() => {
        label.textContent = "Copy link";
        button.classList.remove("copy-link--copied");
      }, 1800);
    });
    return button;
  }

  // --- Colours and names --------------------------------------------------------------------------------

  // --- The Spotted score's ranks (the helper counts the score: worker/wot.js, SCORE and RANKS) -----------
  // Each with a colour and an insignia: chevrons, bars, stars, then a star in a wreath.

  const insignia = (body) => `<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" fill="currentColor">${body}</svg>`;
  const chevron = (y) => `<path d="M2.5 ${y + 3.6}L8 ${y}l5.5 ${3.6}v2.3L8 ${y + 2.3}l-5.5 ${3.6}z"/>`;
  const bar = (y) => `<rect x="2.5" y="${y}" width="11" height="3" rx="0.7"/>`;
  const star = (cx, cy, r) => {
    const points = [];
    for (let i = 0; i < 10; i++) {
      const angle = -Math.PI / 2 + (i * Math.PI) / 5;
      const radius = i % 2 ? r * 0.45 : r;
      points.push(`${(cx + Math.cos(angle) * radius).toFixed(2)},${(cy + Math.sin(angle) * radius).toFixed(2)}`);
    }
    return `<polygon points="${points.join(" ")}"/>`;
  };
  const RANKS = [
    { min: 0, name: "Recruit", colour: "#8a8a8a", icon: insignia('<circle cx="8" cy="8" r="3.4" fill="none" stroke="currentColor" stroke-width="1.7"/>') },
    { min: 10000, name: "Private", colour: "#c49a6c", icon: insignia(chevron(5)) },
    { min: 25000, name: "Corporal", colour: "#4cd964", icon: insignia(chevron(2.8) + chevron(7.4)) },
    { min: 50000, name: "Sergeant", colour: "#818cf8", icon: insignia(chevron(0.8) + chevron(5.2) + chevron(9.6)) },
    { min: 85000, name: "Lieutenant", colour: "#60a5fa", icon: insignia(bar(6.5)) },
    { min: 130000, name: "Captain", colour: "#c084fc", icon: insignia(bar(3.5) + bar(9.5)) },
    { min: 200000, name: "Major", colour: "#fb923c", icon: insignia(star(8, 8.4, 6.6)) },
    { min: 300000, name: "Colonel", colour: "#ef4444", icon: insignia(star(4.4, 8.4, 4) + star(11.6, 8.4, 4)) },
    { min: 500000, name: "General", colour: "#f5c542", icon: insignia(star(8, 4.6, 3.6) + star(3.8, 11, 3.6) + star(12.2, 11, 3.6)) },
    { min: 1000000, name: "Field Marshal", colour: "#ff5c86", icon: insignia(star(8, 7, 4.2)
      + '<path d="M3 5.5c-1.6 3.6-.4 7.4 3.4 8.9M13 5.5c1.6 3.6.4 7.4-3.4 8.9" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>') },
  ];
  const rankOf = (score) => RANKS.filter((rank) => score >= rank.min).at(-1) ?? RANKS[0];
  const SCORE_RULES = [
    "Every battle 1 point, every win 2, every 500 damage 1, every kill 2, every tank spotted 1.",
    "Marks of excellence: 250, 750 or 2,000 points for one, two or three marks, times the tank's tier / 10.",
    "Mastery badges: Ace Tanker 500, 1st class 200, 2nd class 100, 3rd class 50.",
    "All of it times a WN8 multiplier: ×1 at WN8 900, 0.1 more for every 200 above (0.1 less below), from ×0.5 to ×2.5.",
  ];

  /** The rank pill: insignia, rank and (with `withScore`) the points, ringed in the rank's colour; it opens the scoreboard. */
  function makeRankPill(score, { withScore = true, href = "" } = {}) {
    const rank = rankOf(score);
    const pill = make(href ? "a" : "span", "score-badge");
    if (href) pill.href = href;
    pill.style.setProperty("--rank-colour", rank.colour);
    const icon = make("span", "score-icon");
    icon.innerHTML = rank.icon;   // our own SVG
    pill.append(icon, make("span", "score-rank", rank.name));
    if (withScore) pill.appendChild(make("span", "score-value", number(score)));
    const next = RANKS.find((item) => item.min > score);
    pill.title = `Spotted score: ${number(score)} (${rank.name}). ${next ? `${number(next.min - score)} more to ${next.name}.` : "The top rank."}\n\n${SCORE_RULES.join("\n")}`;
    return pill;
  }

  // --- Flairs after a name (as on Cheevio): Developer, the clan leader's crown, On fire -------------------

  const DEVELOPERS = { 700794542: "Made Spotted and Dopamine" };   // account id → what they did (Sylentxd)
  /** A flair pill: kind "developer", "leader" or "fire" (CSS gives each its colour and symbol). */
  function makeFlair(kind, label, about) {
    const flair = make("span", `flair flair--${kind}`, label);
    if (about) flair.title = about;
    return flair;
  }
  const developerFlair = (accountId) => (DEVELOPERS[accountId] ? makeFlair("developer", "Developer", DEVELOPERS[accountId]) : null);

  // [from, name, colour]: WN8's usual bands.
  const WN8_TIERS = [
    [0, "Beginner", "#9a9a9a"], [300, "Basic", "#d9534f"], [450, "Below average", "#f0883e"],
    [650, "Average", "#e6c84a"], [900, "Good", "#7ccf5a"], [1200, "Very good", "#3fb950"],
    [1600, "Great", "#4aa8ff"], [2000, "Unicum", "#b07cf5"], [2450, "Super unicum", "#d65cff"],
  ];
  const WIN_TIERS = [[0, "#d9534f"], [46, "#f0883e"], [48, "#e6c84a"], [50, "#7ccf5a"], [52, "#3fb950"], [55, "#4aa8ff"], [60, "#b07cf5"]];
  const tierOf = (tiers, value) => tiers.filter((tier) => value >= tier[0]).at(-1) ?? tiers[0];
  const wn8Colour = (value) => (value == null ? "var(--text-muted)" : tierOf(WN8_TIERS, value)[2]);
  // WNX (tomato.gg's rating): the same colours as WN8, from the WNX that as many players reach as reach
  // each WN8 step (tomato.gg's table of both by percentile): WN8 900 ≈ WNX 700, 2000 ≈ 1800.
  const WNX_TIERS = [
    [0, "Beginner", "#9a9a9a"], [125, "Basic", "#d9534f"], [250, "Below average", "#f0883e"],
    [450, "Average", "#e6c84a"], [700, "Good", "#7ccf5a"], [1000, "Very good", "#3fb950"],
    [1400, "Great", "#4aa8ff"], [1800, "Unicum", "#b07cf5"], [2300, "Super unicum", "#d65cff"],
  ];
  const wnxColour = (value) => (value == null ? "var(--text-muted)" : tierOf(WNX_TIERS, value)[2]);

  // --- Better or worse than last time: ▲ and ▼ ------------------------------------------------------------
  // The numbers shown for a player are kept in this browser (SEEN_KEY, the last SEEN_MAX players); the next
  // time their profile opens, each number gets ▲ (better) or ▼ (worse) than then. Higher is better for
  // every number compared. Kept as shown (rounded), so a change too small to see gets no arrow.

  const SEEN_KEY = "spotted.lastSeen";   // { accountId: { at, stats: { name: value }, tanks: { id: { name: value } } } }
  const SEEN_MAX = 30;

  /** What was kept for this player the last time (or null). */
  const lastSeen = (accountId) => memory.get(SEEN_KEY, {})[accountId] ?? null;

  /** Keep what's shown now for next time: `part` is { stats } or { tanks } (the rest of the entry stays). */
  function keepSeen(accountId, part) {
    const all = memory.get(SEEN_KEY, {});
    all[accountId] = { ...all[accountId], ...part, at: Date.now() };
    const newest = Object.entries(all).sort((a, b) => b[1].at - a[1].at).slice(0, SEEN_MAX);
    memory.set(SEEN_KEY, Object.fromEntries(newest));
  }

  /** ▲ or ▼ for `now` against `before` (both as shown), its title saying what it was and when; null if the same. */
  function makeChange(now, before, shown, at) {
    if (!Number.isFinite(now) || !Number.isFinite(before) || now === before) return null;
    const up = now > before;
    const arrow = make("span", `trend trend--${up ? "up" : "down"}`, up ? "▲" : "▼");
    arrow.title = `${up ? "Up" : "Down"} from ${shown(before)} when you last looked${at ? ` (${ago(at / 1000)})` : ""}`;
    arrow.setAttribute("aria-label", arrow.title);
    return arrow;
  }
  const winColour = (value) => tierOf(WIN_TIERS, value)[1];

  const NATIONS = {
    ussr: "USSR", germany: "Germany", usa: "USA", china: "China", france: "France", uk: "UK",
    japan: "Japan", czech: "Czechoslovakia", sweden: "Sweden", poland: "Poland", italy: "Italy",
  };
  const nationName = (id) => NATIONS[id] ?? id;
  const TYPES = [["lightTank", "Light"], ["mediumTank", "Medium"], ["heavyTank", "Heavy"], ["AT-SPG", "Tank destroyer"], ["SPG", "Artillery"]];
  const typeName = (type) => TYPES.find(([id]) => id === type)?.[1] ?? type;
  const ROMAN = ["", "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI"];

  /** Marks of excellence as three little bars, `count` of them lit. */
  function makeMarks(count) {
    const marks = make("span", "marks");
    marks.title = count ? `${count} mark${count === 1 ? "" : "s"} of excellence` : "No marks of excellence";
    for (let i = 1; i <= 3; i++) marks.appendChild(make("span", `mark${i <= count ? " mark--on" : ""}`));
    return marks;
  }

  // --- The menu's "Recent players" ------------------------------------------------------------------------
  // The last five, each with the WN8 kept from its last visit (js/nav.js makes the empty box).

  const root = new URL("../", document.currentScript.src);
  function drawMenuRecent() {
    const box = document.querySelector("#navbar .nav-recent");
    if (!box) return;
    const players = recent().slice(0, 5);
    box.replaceChildren(...(players.length ? [make("h2", "nav-recent-title", "Recent players")] : []), ...players.map((item) => {
      const link = make("a", "nav-recent-player");
      const url = new URL(root);
      if (url.protocol === "file:") url.pathname += "index.html";
      url.search = new URLSearchParams({ player: item.nickname });
      link.href = url.href;
      link.dataset.nav = "";   // on the main page (js/app.js): without a reload
      link.appendChild(make("span", "nav-recent-name", item.nickname));
      const wn8 = peek("/player", { name: item.nickname })?.wn8;
      if (wn8 != null) {
        const value = make("span", "", number(wn8));
        value.style.color = wn8Colour(wn8);
        value.title = "WN8";
        link.appendChild(value);
      }
      return link;
    }));
  }

  // --- The player looked up last ---------------------------------------------------------------------

  const recent = () => memory.get(RECENT_KEY, []).filter((item) => item?.nickname && NICKNAME.test(item.nickname));
  const latest = () => recent()[0]?.nickname ?? "";
  function remember(player) {
    const entry = { nickname: player.nickname, accountId: player.accountId };
    const others = recent().filter((item) => item.accountId !== entry.accountId);
    memory.set(RECENT_KEY, [entry, ...others].slice(0, RECENT_MAX));
    drawMenuRecent();
    // The heart and the pins on the Stats page (js/app.js) follow a renamed player.
    if (memory.get("spotted.mine", null)?.accountId === entry.accountId) memory.set("spotted.mine", entry);
    const saved = memory.get("spotted.saved", []);
    if (Array.isArray(saved) && saved.some((item) => item?.accountId === entry.accountId)) {
      memory.set("spotted.saved", saved.map((item) => (item?.accountId === entry.accountId ? entry : item)));
    }
  }
  drawMenuRecent();
  window.addEventListener("storage", (event) => { if (event.key === RECENT_KEY) drawMenuRecent(); });
  /** Calls `change(name)` when this page comes back with Back after someone else was looked up. (Not when
      another tab looks someone up: every tab keeps its own player.) */
  function followPlayer(change) {
    window.addEventListener("pageshow", (event) => { if (event.persisted && latest()) change(latest()); });
  }

  // --- The search box -------------------------------------------------------------------------------------

  let finders = 0;
  /** A search form with nickname suggestions. `choose(name)` runs on Enter, the button or a suggestion. */
  function makeFinder({ button = "Show", placeholder = "Nickname (EU server)", value = "", className = "", choose }) {
    const form = make("form", `finder ${className}`.trim());
    form.setAttribute("role", "search");
    form.autocomplete = "off";
    const box = make("div", "finder-box");
    const input = make("input", "input finder-input");
    Object.assign(input, { type: "search", name: "player", placeholder, spellcheck: false, maxLength: 24, value });
    input.setAttribute("aria-label", `${placeholder}: World of Tanks nickname`);
    input.setAttribute("role", "combobox");
    input.setAttribute("aria-autocomplete", "list");
    input.setAttribute("aria-expanded", "false");
    const list = make("ul", "finder-list");
    list.setAttribute("role", "listbox");
    list.hidden = true;
    box.append(input, list);
    const submit = make("button", "finder-button", button);
    submit.type = "submit";
    form.append(box, submit);
    wireFinder(form, { choose });
    form.input = input;
    form.button = submit;
    return form;
  }

  /**
   * The suggestions and keys of a search form that has an .finder-input and a .finder-list (made by
   * makeFinder, or written in a page's HTML). `choose(name)` gets a valid nickname; with `clear` the box
   * is emptied after (the Stats page's top bar), otherwise it keeps the name.
   */
  function wireFinder(form, { choose, clear = false }) {
    const input = form.querySelector(".finder-input");
    const list = form.querySelector(".finder-list");
    if (!input || !list) return;
    if (!list.id) list.id = `finder-list-${++finders}`;
    input.setAttribute("aria-controls", list.id);

    const found = new Map();   // what each search gave, so typing back and forth doesn't ask again
    let options = [];
    let active = -1;
    let timer = 0;
    let typed = "";
    const close = () => {
      list.hidden = true;
      input.setAttribute("aria-expanded", "false");
      input.removeAttribute("aria-activedescendant");
      active = -1;
    };
    const highlight = (index) => {
      active = index;
      [...list.children].forEach((item, i) => item.setAttribute("aria-selected", String(i === index)));
      if (index >= 0) input.setAttribute("aria-activedescendant", `${list.id}-${index}`);
      else input.removeAttribute("aria-activedescendant");
    };
    const pick = (name) => {
      if (!NICKNAME.test(name.trim())) { input.focus(); return; }
      close();
      input.value = clear ? "" : name.trim();
      input.blur();
      choose(name.trim());
    };
    const open = (players) => {
      options = players;
      list.replaceChildren(...players.map((p, i) => {
        const item = make("li", "finder-option", p.nickname);
        item.id = `${list.id}-${i}`;
        item.setAttribute("role", "option");
        // mousedown, not click: it comes before the input loses focus (which closes the list).
        item.addEventListener("mousedown", (event) => { event.preventDefault(); pick(p.nickname); });
        return item;
      }));
      if (!players.length) { close(); return; }
      list.hidden = false;
      input.setAttribute("aria-expanded", "true");
      highlight(-1);
    };
    input.addEventListener("input", () => {
      clearTimeout(timer);
      const q = input.value.trim();
      typed = q;
      if (!NICKNAME.test(q)) { close(); return; }
      timer = setTimeout(async () => {
        const key = q.toLowerCase();
        if (!found.has(key)) {
          try { found.set(key, (await ask("/search", { q })).players ?? []); } catch { return; }   // no suggestions; Enter still works
        }
        if (typed === q && document.activeElement === input) open(found.get(key));
      }, 250);
    });
    input.addEventListener("keydown", (event) => {
      if (event.key === "Escape") { close(); return; }
      if (list.hidden || !options.length) return;
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        // Cycles through the options and back to "none" (-1), which leaves what was typed.
        const slots = options.length + 1;
        highlight(((active + 1 + (event.key === "ArrowDown" ? 1 : -1) + slots) % slots) - 1);
      }
    });
    input.addEventListener("blur", close);
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      pick(active >= 0 ? options[active].nickname : input.value);
    });
  }

  /** A page's title and one line under it. */
  function makeHead(title, lead) {
    const head = make("header", "page-head");
    head.append(make("h1", "page-title", title), make("p", "page-lead", lead));
    return head;
  }

  window.Spotted = {
    API, NICKNAME, make, number, decimal, percent, per, ago, memory, safeImage, makePicture, ask, peek, same,
    makeFreshness, setFreshness, makeCopyLink,
    WN8_TIERS, WNX_TIERS, WIN_TIERS, tierOf, wn8Colour, wnxColour, winColour, lastSeen, keepSeen, makeChange, NATIONS, nationName, TYPES, typeName, ROMAN, makeMarks,
    RANKS, rankOf, SCORE_RULES, makeRankPill, makeFlair, developerFlair,
    recent, latest, remember, followPlayer, makeFinder, wireFinder, makeHead,
  };
})();
