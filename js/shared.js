/* Spotted (spotted.sylent.eu): shared.js
   What the newer subpages (Compare, Marks, Milestones) have in common: small helpers, the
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
  const percent = (value) => `${value.toFixed(2)}%`;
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

  async function ask(path, params = {}) {
    if (!API) throw new Error("The helper isn't set up yet (js/config.js).");
    let response;
    try {
      response = await fetch(`${API}${path}?${new URLSearchParams(params)}`);
    } catch {
      throw new Error("Couldn't reach the helper. Check your connection and try again.");
    }
    const data = await response.json().catch(() => null);
    if (!response.ok) throw new Error(data?.error || "Wargaming didn't answer. Try again in a minute.");
    return data;
  }

  // --- Colours and names --------------------------------------------------------------------------------

  const WN8_TIERS = [[0, "#9a9a9a"], [300, "#d9534f"], [450, "#f0883e"], [650, "#e6c84a"], [900, "#7ccf5a"],
    [1200, "#3fb950"], [1600, "#4aa8ff"], [2000, "#b07cf5"], [2450, "#d65cff"]];
  const WIN_TIERS = [[0, "#d9534f"], [46, "#f0883e"], [48, "#e6c84a"], [50, "#7ccf5a"], [52, "#3fb950"], [55, "#4aa8ff"], [60, "#b07cf5"]];
  const tierOf = (tiers, value) => tiers.filter((tier) => value >= tier[0]).at(-1) ?? tiers[0];
  const wn8Colour = (value) => (value == null ? "var(--text-muted)" : tierOf(WN8_TIERS, value)[1]);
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

  // --- The player looked up last ---------------------------------------------------------------------

  const recent = () => memory.get(RECENT_KEY, []).filter((item) => item?.nickname && NICKNAME.test(item.nickname));
  const latest = () => recent()[0]?.nickname ?? "";
  function remember(player) {
    const entry = { nickname: player.nickname, accountId: player.accountId };
    const others = recent().filter((item) => item.accountId !== entry.accountId);
    memory.set(RECENT_KEY, [entry, ...others].slice(0, RECENT_MAX));
  }
  /** Calls `change(name)` when another tab looks someone up, or this page comes back with Back. */
  function followPlayer(change) {
    window.addEventListener("storage", (event) => { if (event.key === RECENT_KEY && latest()) change(latest()); });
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
    list.id = `finder-list-${++finders}`;
    input.setAttribute("aria-controls", list.id);
    box.append(input, list);
    const submit = make("button", "finder-button", button);
    submit.type = "submit";
    form.append(box, submit);

    const found = new Map();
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
      input.value = name.trim();
      input.blur();
      choose(name.trim());
    };
    const open = (players) => {
      options = players;
      list.replaceChildren(...players.map((p, i) => {
        const item = make("li", "finder-option", p.nickname);
        item.id = `${list.id}-${i}`;
        item.setAttribute("role", "option");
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
          try { found.set(key, (await ask("/search", { q })).players ?? []); } catch { return; }
        }
        if (typed === q && document.activeElement === input) open(found.get(key));
      }, 250);
    });
    input.addEventListener("keydown", (event) => {
      if (event.key === "Escape") { close(); return; }
      if (list.hidden || !options.length) return;
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        const slots = options.length + 1;
        highlight(((active + 1 + (event.key === "ArrowDown" ? 1 : -1) + slots) % slots) - 1);
      }
    });
    input.addEventListener("blur", close);
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      pick(active >= 0 ? options[active].nickname : input.value);
    });
    form.input = input;
    form.button = submit;
    return form;
  }

  /** A page's title and one line under it. */
  function makeHead(title, lead) {
    const head = make("header", "page-head");
    head.append(make("h1", "page-title", title), make("p", "page-lead", lead));
    return head;
  }

  window.Spotted = {
    API, NICKNAME, make, number, decimal, percent, per, ago, memory, safeImage, ask,
    wn8Colour, winColour, NATIONS, nationName, TYPES, typeName, ROMAN, makeMarks,
    recent, latest, remember, followPlayer, makeFinder, makeHead,
  };
})();
