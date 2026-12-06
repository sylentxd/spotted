/* Spotted (spotted.sylent.eu): app.js
   The player's World of Tanks numbers (from the helper, worker/wot.js) and their garage: every tank
   they've played, with search, filters and sorting. Everything is asked again every few minutes
   while the page is in view, so it stays live. */

(() => {
  "use strict";

  const API = String(window.WOT_API || "").replace(/\/+$/, "");
  const PLAYER = new URLSearchParams(location.search).get("player") || window.WOT_PLAYER || "Sylentxd";
  const REFRESH_MS = 5 * 60000;
  const LIST_KEY = "wot.list";   // the garage's search, filters and sort, remembered in this browser

  const app = document.getElementById("app");
  const updated = document.getElementById("updated");

  // --- Small helpers -----------------------------------------------------------------------------------

  function make(tag, className = "", text = "") {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== "") element.textContent = text;
    return element;
  }
  const numberFormat = new Intl.NumberFormat();
  const number = (value) => numberFormat.format(Math.round(value));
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
  /** Only Wargaming's own picture addresses are used, always over https (the API gives some as http://). */
  const safeImage = (src) => {
    const secure = String(src ?? "").replace(/^http:\/\//, "https://");
    return /^https:\/\/([\w-]+\.)*(wgcdn\.co|worldoftanks\.eu|wargaming\.net)\//.test(secure) ? secure : "";
  };

  async function ask(path, params) {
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

  // --- Colours: WN8 and win rate, from weak to unicum ---------------------------------------------------

  const WN8_TIERS = [
    [0, "Beginner", "#9a9a9a"], [300, "Basic", "#d9534f"], [450, "Below average", "#f0883e"],
    [650, "Average", "#e6c84a"], [900, "Good", "#7ccf5a"], [1200, "Very good", "#3fb950"],
    [1600, "Great", "#4aa8ff"], [2000, "Unicum", "#b07cf5"], [2450, "Super unicum", "#d65cff"],
  ];
  const WIN_TIERS = [[0, "#d9534f"], [46, "#f0883e"], [48, "#e6c84a"], [50, "#7ccf5a"], [52, "#3fb950"], [55, "#4aa8ff"], [60, "#b07cf5"]];
  const tierOf = (tiers, value) => tiers.filter((tier) => value >= tier[0]).at(-1) ?? tiers[0];
  const wn8Colour = (value) => (value == null ? "var(--text-muted)" : tierOf(WN8_TIERS, value)[2]);
  const winColour = (value) => tierOf(WIN_TIERS, value)[1];

  // --- Names ------------------------------------------------------------------------------------------

  const NATIONS = {
    ussr: "USSR", germany: "Germany", usa: "USA", china: "China", france: "France", uk: "UK",
    japan: "Japan", czech: "Czechoslovakia", sweden: "Sweden", poland: "Poland", italy: "Italy",
  };
  const TYPES = [
    ["lightTank", "Light"], ["mediumTank", "Medium"], ["heavyTank", "Heavy"], ["AT-SPG", "Tank destroyer"], ["SPG", "Artillery"],
  ];
  const typeName = (type) => TYPES.find(([id]) => id === type)?.[1] ?? type;
  const ROMAN = ["", "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI"];
  const MASTERY = { 4: ["Ace Tanker", "ace"], 3: ["1st Class", "first"], 2: ["2nd Class", "second"], 1: ["3rd Class", "third"] };

  // --- The player ---------------------------------------------------------------------------------------

  function makeHeader(player) {
    const header = make("header", "player");
    const title = make("div", "player-title");
    title.append(make("h1", "player-name", player.nickname), make("span", "pill", "EU"));
    if (player.rating) {
      const rating = make("span", "pill pill--rating", `${number(player.rating)} PR`);
      rating.title = "Wargaming's personal rating";
      title.appendChild(rating);
    }
    const meta = make("p", "player-meta");
    const bits = [];
    if (player.lastBattle) bits.push(`Last battle ${ago(player.lastBattle)}`);
    if (player.created) bits.push(`playing since ${new Date(player.created * 1000).getFullYear()}`);
    meta.textContent = bits.join(" · ");
    header.append(title, meta);
    return header;
  }

  function makeStats(player) {
    const s = player.stats;
    const box = make("section", "stats");
    const tile = (value, label, { colour, note } = {}) => {
      const item = make("div", "stat");
      const big = make("span", "stat-value", value);
      if (colour) big.style.color = colour;
      item.append(big, make("span", "stat-label", label));
      if (note) item.title = note;
      return item;
    };
    const winRate = per(s.wins, s.battles) * 100;
    const wn8Tier = player.wn8 == null ? null : tierOf(WN8_TIERS, player.wn8);
    box.append(
      tile(number(s.battles), "Battles", { note: `${number(s.wins)} wins · ${number(s.losses)} losses · ${number(s.draws)} draws` }),
      tile(percent(winRate), "Win rate", { colour: winColour(winRate) }),
      tile(player.wn8 == null ? "–" : number(player.wn8), "WN8", {
        colour: wn8Colour(player.wn8),
        note: wn8Tier ? `${wn8Tier[1]}. WN8 compares damage, kills, spots, defence and wins with what's expected in the same tanks.` : "Couldn't be worked out right now.",
      }),
      tile(number(per(s.damage, s.battles)), "Avg. damage", { note: `Best: ${number(s.maxDamage)} damage in one battle` }),
      tile(number(per(s.xp, s.battles)), "Avg. XP", { note: `Best: ${number(s.maxXp)} XP in one battle` }),
      tile(per(s.frags, s.battles).toFixed(2), "Kills per battle", { note: `Best: ${number(s.maxFrags)} kills in one battle` }),
      tile(percent(per(s.survived, s.battles) * 100), "Survival"),
      tile(percent(per(s.hits, s.shots) * 100), "Hit rate", { note: `${number(s.hits)} hits from ${number(s.shots)} shots` }),
    );
    return box;
  }

  // --- The garage -----------------------------------------------------------------------------------------

  const SORTS = [
    ["battles", "Most battles", (a, b) => b.battles - a.battles],
    ["wn8", "WN8", (a, b) => (b.wn8 ?? -1) - (a.wn8 ?? -1)],
    ["winrate", "Win rate", (a, b) => per(b.wins, b.battles) - per(a.wins, a.battles) || b.battles - a.battles],
    ["damage", "Avg. damage", (a, b) => per(b.damage, b.battles) - per(a.damage, a.battles)],
    ["marks", "Marks", (a, b) => b.marks - a.marks || b.mastery - a.mastery || b.battles - a.battles],
    ["tier", "Tier", (a, b) => b.tier - a.tier || b.battles - a.battles],
    ["name", "Name", (a, b) => a.name.localeCompare(b.name)],
  ];

  function makeGarage() {
    const settings = { search: "", tier: "all", type: "all", nation: "all", sort: "battles", ...memory.get(LIST_KEY, {}) };
    settings.search = "";
    if (!SORTS.some(([id]) => id === settings.sort)) settings.sort = "battles";
    let tanks = [];

    const section = make("section", "garage");
    const head = make("div", "garage-head");
    const title = make("h2", "section-title", "Garage");
    const count = make("span", "garage-count");
    head.append(title, count);

    const controls = make("div", "garage-controls");
    const search = make("input", "input");
    search.type = "search";
    search.placeholder = "Find a tank";
    search.setAttribute("aria-label", "Find a tank");
    const select = (label, options, key) => {
      const element = make("select", "input");
      element.setAttribute("aria-label", label);
      for (const [value, text] of options) element.appendChild(Object.assign(make("option", "", text), { value }));
      element.value = settings[key];
      element.addEventListener("change", () => { settings[key] = element.value; save(); draw(); });
      return element;
    };
    const tierSelect = select("Tier", [["all", "All tiers"], ...ROMAN.slice(1, 11).reverse().map((roman, i) => [String(10 - i), `Tier ${roman}`])], "tier");
    const typeSelect = select("Type", [["all", "All types"], ...TYPES], "type");
    const nationSelect = select("Nation", [["all", "All nations"], ...Object.entries(NATIONS).sort((a, b) => a[1].localeCompare(b[1]))], "nation");
    const sortSelect = select("Sort", SORTS.map(([id, label]) => [id, `Sort: ${label}`]), "sort");
    search.addEventListener("input", () => { settings.search = search.value.trim().toLowerCase(); draw(); });
    controls.append(search, tierSelect, typeSelect, nationSelect, sortSelect);

    const list = make("ol", "tank-list");
    section.append(head, controls, list);

    function save() {
      const { search: _, ...kept } = settings;
      memory.set(LIST_KEY, kept);
    }

    function draw() {
      const sorter = SORTS.find(([id]) => id === settings.sort)[2];
      const shown = tanks.filter((tank) =>
        (settings.tier === "all" || tank.tier === Number(settings.tier))
        && (settings.type === "all" || tank.type === settings.type)
        && (settings.nation === "all" || tank.nation === settings.nation)
        && (!settings.search || tank.name.toLowerCase().includes(settings.search) || tank.short.toLowerCase().includes(settings.search)))
        .sort(sorter);
      count.textContent = shown.length === tanks.length ? `${number(tanks.length)} tanks played` : `${number(shown.length)} of ${number(tanks.length)}`;
      list.replaceChildren(...shown.map(makeTankCard));
      if (!shown.length) list.appendChild(make("li", "empty", tanks.length ? "No tanks match." : "No tanks yet."));
    }

    return {
      section,
      render(next) { tanks = next; draw(); },
    };
  }

  function makeTankCard(tank) {
    const item = make("li", `tank${tank.premium ? " tank--premium" : ""}`);
    const art = make("div", "tank-art");
    const src = safeImage(tank.image);
    if (src) {
      const image = make("img", "tank-image");
      image.src = src;
      image.alt = "";
      image.loading = "lazy";
      image.decoding = "async";
      art.appendChild(image);
    }
    art.appendChild(make("span", "tank-tier", ROMAN[tank.tier] ?? String(tank.tier)));
    const body = make("div", "tank-body");
    const name = make("h3", "tank-name", tank.name);
    name.title = tank.name;
    const info = make("p", "tank-info", [typeName(tank.type), NATIONS[tank.nation] ?? tank.nation].filter(Boolean).join(" · ")
      + (tank.premium ? " · Premium" : ""));
    const badges = make("div", "tank-badges");
    if (MASTERY[tank.mastery]) {
      const [label, kind] = MASTERY[tank.mastery];
      badges.appendChild(make("span", `badge badge--${kind}`, label));
    }
    if (tank.marks) {
      const marks = make("span", "marks");
      marks.title = `${tank.marks} mark${tank.marks === 1 ? "" : "s"} of excellence`;
      for (let i = 1; i <= 3; i++) marks.appendChild(make("span", `mark${i <= tank.marks ? " mark--on" : ""}`));
      badges.appendChild(marks);
    }
    const numbers = make("dl", "tank-numbers");
    const pair = (label, value, colour) => {
      const dt = make("dt", "", label);
      const dd = make("dd", "", value);
      if (colour) dd.style.color = colour;
      numbers.append(dt, dd);
    };
    const winRate = per(tank.wins, tank.battles) * 100;
    pair("Battles", number(tank.battles));
    pair("Win rate", percent(winRate), winColour(winRate));
    pair("WN8", tank.wn8 == null ? "–" : number(tank.wn8), wn8Colour(tank.wn8));
    pair("Damage", number(per(tank.damage, tank.battles)));
    body.append(name, info, badges, numbers);
    item.append(art, body);
    return item;
  }

  // --- Putting it together, and keeping it live ---------------------------------------------------------

  let garage = null;
  let parts = null;
  let lastLoad = 0;

  async function load() {
    lastLoad = Date.now();
    if (!API) {
      app.replaceChildren(make("p", "message", "The helper isn't set up yet (js/config.js)."));
      return;
    }
    let player;
    try {
      player = await ask("/player", { name: PLAYER });
    } catch (error) {
      if (!parts) app.replaceChildren(make("p", "message", error.message));
      return;   // a later try may work; what's on screen stays
    }
    document.title = `${player.nickname} · Spotted`;
    const header = makeHeader(player);
    const stats = makeStats(player);
    if (!parts) {
      garage = makeGarage();
      parts = { header, stats };
      app.replaceChildren(header, stats, garage.section);
    } else {
      parts.header.replaceWith(header);
      parts.stats.replaceWith(stats);
      parts = { header, stats };
    }
    updated.textContent = `Updated ${new Date(player.at * 1000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}.`;
    try {
      const { tanks } = await ask("/garage", { account: player.accountId });
      garage.render(tanks ?? []);
    } catch (error) {
      console.warn("wot: no garage", error);   // the garage on screen (if any) stays
    }
  }

  load();
  setInterval(() => { if (!document.hidden) load(); }, REFRESH_MS);
  // Back to the page after a while: ask again straight away (not more than once a minute).
  document.addEventListener("visibilitychange", () => { if (!document.hidden && Date.now() - lastLoad > 60000) load(); });
})();
