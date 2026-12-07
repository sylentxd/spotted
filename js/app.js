/* Spotted (spotted.sylent.eu): app.js, Stats: the main page (index.html)
   The player's World of Tanks numbers (from the helper, worker/wot.js) and their garage: every tank
   they've played, with search, filters and sorting; and a clan's page (?clan=TAG). Like Cheevio: with
   no ?player=Name in the address it's a big search box for your own nickname (EU server) and the
   players looked up before in this browser; on a player's page a small one in the top bar finds the
   next. A player's
   page is asked again every few minutes while it's in view, so it stays live. ?board is the
   scoreboard: everyone looked up on Spotted, by Spotted score (counted by the helper), as on Cheevio. */

(() => {
  "use strict";

  const API = String(window.WOT_API || "").replace(/\/+$/, "");
  const CLAN = String(window.WOT_CLAN || "").trim();   // our clan
  const CLAN_SITE = String(window.WOT_CLAN_SITE || "");   // its own site (dopamine.sylent.eu): our clan's links go there
  const fromAddress = (key) => new URLSearchParams(location.search).get(key)?.trim() || "";
  let playerName = "";   // "" when not on a player's page
  let clanTag = "";      // "" when not on a clan page
  let onBoard = false;   // the scoreboard (?board)
  let shownScore = null; // the player's score (from their garage answer), for the rank pill in the header
  const CLAN_TAG = /^[\w-]{2,5}$/;
  const NICKNAME = /^[\w-]{3,24}$/;
  const REFRESH_MS = 5 * 60000;
  const LIST_KEY = "wot.list";   // the garage's search, filters and sort, remembered in this browser
  const RECENT_KEY = "wot.recent";   // the players looked up in this browser, newest first
  const RECENT_MAX = 8;
  const MINE_KEY = "spotted.mine";     // the visitor's own player (the heart): { nickname, accountId }
  const SAVED_KEY = "spotted.saved";   // players saved with the pin (at most SAVED_MAX), the same shape
  const SAVED_MAX = 5;

  const app = document.getElementById("app");
  const topFinder = document.getElementById("top-finder");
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

  // Asking the helper (js/shared.js): answers are kept in this browser, shown at once next time, and
  // stand in (marked as old) when Wargaming doesn't answer.
  const S = window.Spotted;
  const ask = S.ask;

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

  /** A clan's colour from Wargaming ("#RRGGBB"), or nothing if it's anything else. */
  const clanColour = (colour) => (/^#[0-9a-f]{6}$/i.test(colour) ? colour : "");

  function makeEmblem(src, className) {
    const safe = safeImage(src);
    if (!safe) return null;
    const image = make("img", className);
    image.src = safe;
    image.alt = "";
    image.decoding = "async";
    return image;
  }

  const isOurClan = (tag) => Boolean(CLAN_SITE) && String(tag).toLowerCase() === CLAN.toLowerCase();

  /** [TAG] with the emblem, next to a player's name: goes to the clan's page (ours: its own site). */
  function makeClanTag(clan) {
    const link = make("a", "clan-tag");
    if (isOurClan(clan.tag)) link.href = CLAN_SITE;
    else {
      link.href = `?clan=${encodeURIComponent(clan.tag)}`;
      link.dataset.nav = "";
    }
    link.title = [clan.name, clan.role].filter(Boolean).join(" · ");
    const emblem = makeEmblem(clan.emblem, "clan-tag-emblem");
    if (emblem) link.appendChild(emblem);
    const text = make("span", "", `[${clan.tag}]`);
    if (clanColour(clan.color)) text.style.color = clanColour(clan.color);
    link.appendChild(text);
    return link;
  }

  function makeHeader(player) {
    const header = make("header", "player");
    const title = make("div", "player-title");
    title.append(make("h1", "player-name", player.nickname));
    if (player.clan?.tag) title.appendChild(makeClanTag(player.clan));
    // Flairs: the developer, our clan's leader (a crown), and our clan's most active this week (on fire).
    const developer = S.developerFlair(player.accountId);
    if (developer) title.appendChild(developer);
    if (isOurClan(player.clan?.tag) && /commander/i.test(player.clan.role ?? "")) title.appendChild(S.makeFlair("leader", "Leader", `[${player.clan.tag}]'s commander`));
    const hot = isOurClan(player.clan?.tag) ? onFire.get(player.accountId) : null;
    if (hot) title.appendChild(S.makeFlair("fire", "On fire", `#${hot.place} in [${player.clan.tag}] for battles this week: ${number(hot.battles)}`));
    title.appendChild(make("span", "pill", "EU"));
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
    if (bits.length) meta.append(" · ");
    meta.appendChild(S.makeFreshness(player, () => load(), 300));
    title.appendChild(S.makeCopyLink(player, "pill pill--button", { keepQuery: true }));   // with the garage's filters
    const scoreSlot = make("span", "score-slot");
    if (shownScore != null) {
      const pill = S.makeRankPill(shownScore, { href: "?board" });
      pill.dataset.nav = "";
      scoreSlot.appendChild(pill);
    }
    title.appendChild(scoreSlot);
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

  // The garage's filters and sort, also kept in the address (?player=Name&tier=10&type=heavyTank…) so a
  // copied link shows the same list. Only what's not the default is written there.
  const GARAGE_DEFAULTS = { search: "", tier: "all", type: "all", nation: "all", premium: "all", sort: "battles", dir: "desc" };
  const GARAGE_PARAMS = { search: "q", tier: "tier", type: "type", nation: "nation", premium: "premium", sort: "sort", dir: "dir" };
  const GARAGE_VALID = {
    search: (value) => value.length <= 40,
    tier: (value) => value === "all" || /^(?:[1-9]|10)$/.test(value),
    type: (value) => value === "all" || TYPES.some(([id]) => id === value),
    nation: (value) => value === "all" || value in NATIONS,
    premium: (value) => ["all", "premium", "regular"].includes(value),
    sort: (value) => SORTS.some(([id]) => id === value),
    dir: (value) => value === "asc" || value === "desc",
  };
  const cleanGarage = (settings) => Object.fromEntries(Object.entries(GARAGE_DEFAULTS).map(([key, fallback]) => {
    const value = String(settings[key] ?? fallback);
    return [key, GARAGE_VALID[key](value) ? value : fallback];
  }));

  function makeGarage() {
    // The address wins when it has any of the garage's settings; otherwise what this browser remembers
    // (but never the search: that's only for now).
    const query = new URLSearchParams(location.search);
    const fromUrl = Object.entries(GARAGE_PARAMS).some(([, param]) => query.has(param));
    const settings = cleanGarage(fromUrl
      ? Object.fromEntries(Object.entries(GARAGE_PARAMS).map(([key, param]) => [key, query.get(param)?.trim() ?? undefined]))
      : { ...memory.get(LIST_KEY, {}), search: "" });
    let tanks = [];
    const open = new Set();   // the tanks opened (their more numbers and links shown): kept through redraws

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
    search.value = settings.search;
    const selects = {};
    const select = (label, options, key) => {
      const element = make("select", "input");
      element.setAttribute("aria-label", label);
      for (const [value, text] of options) element.appendChild(Object.assign(make("option", "", text), { value }));
      element.value = settings[key];
      element.addEventListener("change", () => { settings[key] = element.value; changed(); });
      selects[key] = element;
      return element;
    };
    const tierSelect = select("Tier", [["all", "All tiers"], ...ROMAN.slice(1, 11).reverse().map((roman, i) => [String(10 - i), `Tier ${roman}`])], "tier");
    const typeSelect = select("Type", [["all", "All types"], ...TYPES], "type");
    const nationSelect = select("Nation", [["all", "All nations"], ...Object.entries(NATIONS).sort((a, b) => a[1].localeCompare(b[1]))], "nation");
    const premiumSelect = select("Premium or not", [["all", "Premium and regular"], ["premium", "Premium only"], ["regular", "Regular only"]], "premium");
    const sortBox = make("div", "garage-sort");
    const sortSelect = select("Sort", SORTS.map(([id, label]) => [id, `Sort: ${label}`]), "sort");
    const flip = make("button", "input garage-flip");
    flip.type = "button";
    flip.addEventListener("click", () => { settings.dir = settings.dir === "asc" ? "desc" : "asc"; changed(); });
    sortBox.append(sortSelect, flip);
    let typing = 0;
    search.addEventListener("input", () => {
      settings.search = search.value.trim().toLowerCase();
      draw();
      clearTimeout(typing);
      typing = setTimeout(save, 400);   // the address, once the typing stops
    });
    controls.append(search, tierSelect, typeSelect, nationSelect, premiumSelect, sortBox);

    // Under the controls: the shown tanks added up (when it's not the whole garage), and a reset.
    const bar = make("div", "garage-bar");
    const summary = make("p", "garage-summary");
    const reset = make("button", "garage-reset", "Reset filters");
    reset.type = "button";
    reset.addEventListener("click", () => {
      Object.assign(settings, GARAGE_DEFAULTS);
      search.value = "";
      for (const [key, element] of Object.entries(selects)) element.value = settings[key];
      changed();
    });
    bar.append(summary, reset);

    const list = make("ol", "tank-list");
    section.append(head, controls, bar, list);

    function changed() { save(); draw(); }

    function save() {
      const { search: _, ...kept } = settings;
      memory.set(LIST_KEY, kept);
      const url = new URL(location.href);
      for (const [key, param] of Object.entries(GARAGE_PARAMS)) {
        if (settings[key] === GARAGE_DEFAULTS[key]) url.searchParams.delete(param);
        else url.searchParams.set(param, settings[key]);
      }
      if (url.href !== location.href) history.replaceState(history.state, "", url);
    }

    function draw() {
      const sorter = SORTS.find(([id]) => id === settings.sort)[2];
      const ordered = settings.dir === "asc" ? (a, b) => sorter(b, a) : sorter;
      const filtered = Object.entries(GARAGE_DEFAULTS).some(([key, value]) => key !== "sort" && key !== "dir" && settings[key] !== value);
      const shown = tanks.filter((tank) =>
        (settings.tier === "all" || tank.tier === Number(settings.tier))
        && (settings.type === "all" || tank.type === settings.type)
        && (settings.nation === "all" || tank.nation === settings.nation)
        && (settings.premium === "all" || tank.premium === (settings.premium === "premium"))
        && (!settings.search || tank.name.toLowerCase().includes(settings.search) || tank.short.toLowerCase().includes(settings.search)))
        .sort(ordered);
      count.textContent = shown.length === tanks.length ? `${number(tanks.length)} tanks played` : `${number(shown.length)} of ${number(tanks.length)}`;
      const down = settings.dir === "desc";
      flip.textContent = down ? "↓" : "↑";
      flip.title = settings.sort === "name" ? (down ? "A to Z: click for Z to A" : "Z to A: click for A to Z")
        : (down ? "Highest first: click for lowest first" : "Lowest first: click for highest first");
      flip.setAttribute("aria-label", flip.title);
      reset.hidden = Object.entries(GARAGE_DEFAULTS).every(([key, value]) => settings[key] === value);
      summary.replaceChildren(...(filtered && shown.length ? summaryOf(shown) : []));
      bar.hidden = reset.hidden && !summary.childNodes.length;
      // A card with the keyboard's focus keeps it through the redraw (filters, or the numbers asked again).
      const focused = list.contains(document.activeElement) ? document.activeElement.closest(".tank")?.dataset.tank : null;
      list.replaceChildren(...shown.map((tank) => makeTankCard(tank, { search: settings.search, open })));
      if (focused) list.querySelector(`.tank[data-tank="${focused}"]`)?.focus({ preventScroll: true });
      if (!shown.length) list.appendChild(make("li", "empty", tanks.length ? "No tanks match." : "No tanks yet."));
    }

    return {
      section,
      render(next) { tanks = next; draw(); },
    };
  }

  /** The shown tanks added up: battles, win rate, damage, and their WN8 weighed by battles. */
  function summaryOf(shown) {
    const sum = (key) => shown.reduce((total, tank) => total + (tank[key] ?? 0), 0);
    const battles = sum("battles");
    const rated = shown.filter((tank) => tank.wn8 != null);
    const ratedBattles = rated.reduce((total, tank) => total + tank.battles, 0);
    const wn8 = ratedBattles ? rated.reduce((total, tank) => total + tank.wn8 * tank.battles, 0) / ratedBattles : null;
    const winRate = per(sum("wins"), battles) * 100;
    const part = (label, value, colour, note) => {
      const item = make("span", "garage-summary-part");
      const strong = make("strong", "", value);
      if (colour) strong.style.color = colour;
      item.append(strong, ` ${label}`);
      if (note) item.title = note;
      return item;
    };
    const parts = [
      part(battles === 1 ? "battle" : "battles", number(battles)),
      part("win rate", percent(winRate), winColour(winRate)),
      part("avg. damage", number(per(sum("damage"), battles))),
    ];
    if (wn8 != null) parts.push(part("WN8", `≈ ${number(wn8)}`, wn8Colour(wn8), "The tanks' WN8, weighed by battles: close to a real WN8 for these tanks, not the exact one."));
    return parts.flatMap((item, index) => (index ? [make("span", "garage-summary-dot", "·"), item] : [item]));
  }

  /** `text` with the first `search` in it marked (for the garage's "Find a tank"). */
  function marked(text, search) {
    const at = search ? text.toLowerCase().indexOf(search) : -1;
    if (at < 0) return [text];
    return [text.slice(0, at), make("mark", "find-match", text.slice(at, at + search.length)), text.slice(at + search.length)].filter((part) => part !== "");
  }

  function makeTankCard(tank, { search = "", open = new Set() } = {}) {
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
    const name = make("h3", "tank-name");
    name.append(...marked(tank.name, search));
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
    const pair = (into, label, value, colour) => {
      const dt = make("dt", "", label);
      const dd = make("dd", "", value);
      if (colour) dd.style.color = colour;
      into.append(dt, dd);
    };
    const winRate = per(tank.wins, tank.battles) * 100;
    pair(numbers, "Battles", number(tank.battles));
    pair(numbers, "Win rate", percent(winRate), winColour(winRate));
    pair(numbers, "WN8", tank.wn8 == null ? "–" : number(tank.wn8), wn8Colour(tank.wn8));
    pair(numbers, "Damage", number(per(tank.damage, tank.battles)));
    body.append(name, info, badges, numbers);

    // Clicked (or Enter): more numbers, and the tank on the other pages.
    const more = make("div", "tank-more");
    more.id = `tank-more-${tank.id}`;
    const extra = make("dl", "tank-numbers");
    pair(extra, "Kills", per(tank.frags, tank.battles).toFixed(2));
    pair(extra, "Spots", per(tank.spotted, tank.battles).toFixed(2));
    pair(extra, "XP", number(per(tank.xp, tank.battles)));
    pair(extra, "Survival", percent(per(tank.survived, tank.battles) * 100));
    const links = make("p", "tank-links");
    const who = encodeURIComponent(playerName);
    const link = (text, href) => Object.assign(make("a", "tank-link", text), { href });
    if (tank.tier >= 5) links.appendChild(link("Marks", `marks/?player=${who}&tank=${tank.id}`));
    links.appendChild(link("Milestones", `milestones/?player=${who}`));
    links.appendChild(link("Compare", `compare/?a=${who}`));
    more.append(extra, links);
    body.appendChild(more);

    item.dataset.tank = String(tank.id);
    item.tabIndex = 0;
    item.setAttribute("aria-controls", more.id);
    const show = (on) => {
      if (on) open.add(tank.id); else open.delete(tank.id);
      item.classList.toggle("tank--open", on);
      item.setAttribute("aria-expanded", String(on));
      more.hidden = !on;
    };
    show(open.has(tank.id));
    item.addEventListener("click", (event) => {
      if (event.target.closest("a, .tank-more") || String(getSelection()).length) return;   // a link, the opened part, or selecting text
      show(!open.has(tank.id));
    });
    item.addEventListener("keydown", (event) => {
      if (event.target !== item || (event.key !== "Enter" && event.key !== " ")) return;
      event.preventDefault();
      show(!open.has(tank.id));
    });
    item.append(art, body);
    return item;
  }

  // --- Putting it together, and keeping it live ---------------------------------------------------------

  let garage = null;
  let parts = null;
  let lastLoad = 0;
  let loadCount = 0;   // a newer load (another player) makes an older one's answers stale

  async function load() {
    lastLoad = Date.now();
    const mine = ++loadCount;
    const stale = () => mine !== loadCount;
    if (clanTag) return loadClan(stale);
    if (onBoard) return showBoard(stale);
    if (!playerName) return;   // the home page: nothing to keep live
    if (!API) {
      app.replaceChildren(make("p", "message", "The helper isn't set up yet (js/config.js)."));
      return;
    }
    // First what was kept from last time (at once), then the fresh answer.
    if (!parts) {
      const keptPlayer = S.peek("/player", { name: playerName });
      if (keptPlayer) {
        showPlayer(keptPlayer);
        const keptGarage = S.peek("/garage", { account: keptPlayer.accountId });
        if (keptGarage) { garage.render(keptGarage.tanks ?? []); showScore(keptGarage.score); }
      }
    }
    let player;
    try {
      player = await ask("/player", { name: playerName });
    } catch (error) {
      if (stale()) return;
      if (!parts) app.replaceChildren(make("p", "message", error.message));
      return;   // a later try may work; what's on screen stays
    }
    if (stale()) return;
    showPlayer(player);
    // One of ours: who's on fire this week (then the header again, with the flair).
    if (isOurClan(player.clan?.tag)) askFire().then((found) => { if (found && !stale() && onFire.has(player.accountId)) showPlayer(player); });
    try {
      const { tanks, score } = await ask("/garage", { account: player.accountId });
      if (stale()) return;
      garage.render(tanks ?? []);
      showScore(score);
    } catch (error) {
      console.warn("wot: no garage", error);   // the garage on screen (if any) stays
    }
  }

  // Our clan's most active this week (the clan log's week), for the "On fire" flair: asked for once a while.
  const FIRE_PLACES = 3;
  let onFire = new Map();   // accountId → { place, battles }
  let fireAskedAt = 0;
  async function askFire() {
    if (!CLAN || Date.now() - fireAskedAt < 10 * 60000) return false;
    fireAskedAt = Date.now();
    try {
      const log = await ask("/clanlog", { tag: CLAN });
      const top = (log.members ?? []).filter((member) => member.week?.battles > 0)
        .sort((a, b) => b.week.battles - a.week.battles).slice(0, FIRE_PLACES);
      onFire = new Map(top.map((member, index) => [member.accountId, { place: index + 1, battles: member.week.battles }]));
      return onFire.size > 0;
    } catch {
      return false;   // no clan log (yet): no flair
    }
  }

  /** The rank pill in the player's header, once the garage (which carries the score) is in. */
  function showScore(score) {
    if (!Number.isFinite(score?.score)) return;
    shownScore = score.score;
    const slot = parts?.header.querySelector(".score-slot");
    if (!slot) return;
    const pill = S.makeRankPill(shownScore, { href: "?board" });
    pill.dataset.nav = "";
    slot.replaceChildren(pill);
  }

  /** The player's header and numbers: drawn the first time, swapped in after. */
  function showPlayer(player) {
    document.title = `${player.nickname} − Stats | Spotted`;
    remember(player);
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
  }

  // --- The scoreboard (?board), as on Cheevio ---------------------------------------------------------------

  const BOARD_SIZE = 100;
  const PODIUM = 3;   // the first places get a trophy and a row in their medal's colour
  const OPT_OUT_URL = "https://steamcommunity.com/id/slntxd";   // where to ask to be taken off

  async function showBoard(stale) {
    document.title = "Scoreboard | Spotted";
    let players;
    try {
      players = (await ask("/scoreboard", { limit: BOARD_SIZE })).players ?? [];
    } catch (error) {
      if (stale()) return;
      if (!app.querySelector(".board-list")) app.replaceChildren(make("p", "message", error.message));
      return;
    }
    if (stale() || !onBoard) return;   // moved on meanwhile

    const intro = make("header", "board-intro");
    intro.append(make("h1", "board-title", "Scoreboard"));
    const about = make("p", "board-about");
    about.append("Every player looked up on Spotted, ranked by Spotted score: everything done in random battles, "
      + "times a multiplier from WN8. Want to be taken off? ");
    const optOut = make("a", "", "Message me on Steam ↗");
    optOut.href = OPT_OUT_URL;
    optOut.target = "_blank";
    optOut.rel = "noopener noreferrer";
    about.append(optOut, " or on Discord: ", make("strong", "board-discord", "@sylentxd"), ".");
    const how = make("details", "board-how");
    how.appendChild(make("summary", "", "How the score is counted"));
    const rules = make("ul", "board-rules");
    for (const line of S.SCORE_RULES) rules.appendChild(make("li", "", line));
    const ranks = make("p", "board-ranks");
    for (const rank of S.RANKS) ranks.appendChild(S.makeRankPill(rank.min, { withScore: false }))
      .appendChild(make("span", "score-value", `${number(rank.min)}+`));
    how.append(rules, ranks);
    intro.append(about, how);

    if (!players.length) {
      app.replaceChildren(intro, make("p", "message", "Nobody is on the scoreboard yet. Look up a player and let their garage load."));
      return;
    }
    const you = new Set([memory.get(MINE_KEY)?.accountId, ...memory.get(RECENT_KEY, []).slice(0, 1).map((item) => item?.accountId)].filter(Boolean));
    const list = make("ol", "board-list");
    players.forEach((entry, index) => list.appendChild(makeBoardRow(entry, index + 1, you.has(entry.accountId))));
    app.replaceChildren(intro, list);
  }

  /** A trophy in the medal's colour (CSS sets it), with the place on the cup (as on Cheevio). */
  function trophySvg(position) {
    return `<svg viewBox="0 0 64 72" aria-hidden="true">
      <path d="M19 12h-6.5c0 9 3.5 14 9.5 15.5M45 12h6.5c0 9-3.5 14-9.5 15.5" fill="none" stroke="currentColor" stroke-width="3.5" stroke-linecap="round"/>
      <path d="M17 6h30v13c0 11-6.5 19-15 19s-15-8-15-19z" fill="currentColor"/>
      <path d="M21 10h4v9c0 6 2 10 5 13-6-1-9-7-9-13z" fill="#fff" opacity="0.3"/>
      <text x="32" y="25" text-anchor="middle" font-size="14" font-weight="800" fill="#000" opacity="0.28" font-family="system-ui, sans-serif">${position}</text>
      <path d="M29 38h6v8c0 2 2 4 4 4H25c2 0 4-2 4-4z" fill="currentColor"/>
      <rect x="23" y="50" width="18" height="4" rx="1" fill="currentColor"/>
      <rect x="18" y="54" width="28" height="12" rx="2" fill="#3b2a20"/>
      <rect x="23" y="57.5" width="18" height="5" rx="1" fill="currentColor" opacity="0.85"/>
    </svg>`;
  }

  /** One row: position (a trophy for the top 3), name and clan, the numbers, the rank pill, the score. Opens the player. */
  function makeBoardRow(entry, position, isYou) {
    const row = make("li");
    const top = position <= PODIUM;
    const link = make("a", `board-row${top ? ` board-row--top board-row--${position}` : ""}${isYou ? " board-row--you" : ""}`);
    link.href = `?player=${encodeURIComponent(entry.nickname)}`;
    link.dataset.nav = "";
    const pos = make("span", "board-pos", top ? "" : String(position));
    if (top) {
      pos.innerHTML = trophySvg(position);   // our own SVG, the number is an integer
      pos.setAttribute("aria-label", `Place ${position}`);
    }
    const who = make("span", "board-who");
    const name = make("span", "board-name", entry.nickname);
    if (entry.clanTag) {
      const tag = make("span", "board-clan", `[${entry.clanTag}]`);
      if (/^#[0-9a-f]{6}$/i.test(entry.clanColor ?? "")) tag.style.color = entry.clanColor;
      name.append(" ", tag);
    }
    const developer = S.developerFlair(entry.accountId);
    if (developer) name.append(" ", developer);
    if (isYou) name.appendChild(make("span", "board-you", "You"));
    const meta = [];
    if (entry.wn8 != null) meta.push(`WN8 ${number(entry.wn8)} (×${Number(entry.multiplier ?? 1).toFixed(2)})`);
    if (entry.battles) meta.push(`${number(entry.battles)} battles`);
    if (entry.marks) meta.push(`${number(entry.marks)} marks`);
    if (entry.counted) meta.push(`counted ${ago(entry.counted)}`);
    who.append(name, make("span", "board-meta", meta.join(" · ")));
    const pill = S.makeRankPill(entry.score, { withScore: false });
    pill.classList.add("board-rank");
    const points = make("span", "board-score", number(entry.score));
    points.style.setProperty("--rank-colour", S.rankOf(entry.score).colour);
    link.append(pos, who, pill, points);
    row.appendChild(link);
    return row;
  }

  // --- A clan's page ------------------------------------------------------------------------------------------

  const MEMBER_SORTS = [
    ["role", "Role", null],   // as the helper lists them: highest role first
    ["nickname", "Player", (a, b) => a.nickname.localeCompare(b.nickname)],
    ["battles", "Battles", (a, b) => b.battles - a.battles],
    ["winrate", "Win rate", (a, b) => per(b.wins, b.battles) - per(a.wins, a.battles)],
    ["damage", "Avg. damage", (a, b) => per(b.damage, b.battles) - per(a.damage, a.battles)],
    ["rating", "PR", (a, b) => b.rating - a.rating],
    ["last", "Last battle", (a, b) => b.lastBattle - a.lastBattle],
    ["joined", "Joined", (a, b) => a.joined - b.joined],
  ];
  let clanView = null;   // { sort, search, members, table body, count } while on a clan page

  async function loadClan(stale) {
    if (!API) {
      app.replaceChildren(make("p", "message", "The helper isn't set up yet (js/config.js)."));
      return;
    }
    let clan;
    try {
      clan = await ask("/clan", { tag: clanTag });
    } catch (error) {
      if (stale()) return;
      if (!clanView) app.replaceChildren(make("p", "message", error.message));
      return;   // a later try may work; what's on screen stays
    }
    if (stale()) return;
    document.title = `[${clan.tag}] ${clan.name} − Clan | Spotted`;
    updated.replaceChildren(S.makeFreshness(clan, () => load(), 600));
    const header = makeClanHeader(clan);
    const stats = makeClanStats(clan);
    if (!clanView || clanView.tag !== clanTag) {
      clanView = makeMembers();
      clanView.tag = clanTag;
      clanView.parts = { header, stats };
      app.replaceChildren(header, stats, clanView.section);
    } else {
      clanView.parts.header.replaceWith(header);
      clanView.parts.stats.replaceWith(stats);
      clanView.parts = { header, stats };
    }
    clanView.render(clan.members ?? []);
  }

  function makeClanHeader(clan) {
    const header = make("header", "player clan-head");
    const title = make("div", "player-title");
    const emblem = makeEmblem(clan.emblem, "clan-emblem");
    if (emblem) title.appendChild(emblem);
    const name = make("h1", "player-name");
    const tag = make("span", "clan-head-tag", `[${clan.tag}]`);
    if (clanColour(clan.color)) tag.style.color = clanColour(clan.color);
    name.append(tag, ` ${clan.name}`);
    title.append(name, make("span", "pill", "EU"));
    header.appendChild(title);
    if (clan.motto) header.appendChild(make("p", "clan-motto", clan.motto));
    const bits = [`${number(clan.count)} member${clan.count === 1 ? "" : "s"}`];
    if (clan.leader) bits.push(`led by ${clan.leader}`);
    if (clan.created) bits.push(`founded ${new Date(clan.created * 1000).getFullYear()}`);
    header.appendChild(make("p", "player-meta", bits.join(" · ")));
    return header;
  }

  /** The clan as a whole: battles, its win rate and damage over all its members' battles, PR, who's active. */
  function makeClanStats(clan) {
    const members = clan.members ?? [];
    const sum = (key) => members.reduce((total, member) => total + member[key], 0);
    const battles = sum("battles");
    const rated = members.filter((member) => member.rating);
    const weekAgo = Date.now() / 1000 - 7 * 86400;
    const active = members.filter((member) => member.lastBattle > weekAgo).length;
    const winRate = per(sum("wins"), battles) * 100;
    const box = make("section", "stats");
    const tile = (value, label, { colour, note } = {}) => {
      const item = make("div", "stat");
      const big = make("span", "stat-value", value);
      if (colour) big.style.color = colour;
      item.append(big, make("span", "stat-label", label));
      if (note) item.title = note;
      return item;
    };
    box.append(
      tile(number(members.length), "Members"),
      tile(percent(winRate), "Win rate", { colour: winColour(winRate), note: "Over all the members' battles together" }),
      tile(number(per(sum("damage"), battles)), "Avg. damage", { note: "Over all the members' battles together" }),
      tile(number(per(rated.reduce((total, member) => total + member.rating, 0), rated.length)), "Avg. PR", { note: "Wargaming's personal rating, the members' average" }),
      tile(number(battles), "Battles"),
      tile(`${active} / ${members.length}`, "Played this week", { note: "Members with a battle in the last 7 days" }),
    );
    box.classList.add("stats--clan");
    return box;
  }

  function makeMembers() {
    const view = { sort: "role", search: "", members: [] };
    const section = make("section", "garage members");
    const head = make("div", "garage-head");
    const count = make("span", "garage-count");
    head.append(make("h2", "section-title", "Members"), count);
    const search = make("input", "input members-search");
    search.type = "search";
    search.placeholder = "Find a member";
    search.setAttribute("aria-label", "Find a member");
    search.addEventListener("input", () => { view.search = search.value.trim().toLowerCase(); draw(); });

    const wrap = make("div", "table-wrap");
    const table = make("table", "members-table");
    const headRow = make("tr");
    const buttons = [];
    for (const [id, label] of MEMBER_SORTS) {
      const th = make("th");
      th.scope = "col";
      if (["battles", "winrate", "damage", "rating"].includes(id)) th.className = "num";
      const button = make("button", "sort-button", label);
      button.type = "button";
      button.addEventListener("click", () => { view.sort = id; draw(); });
      buttons.push([id, th]);
      th.appendChild(button);
      headRow.appendChild(th);
    }
    const thead = make("thead");
    thead.appendChild(headRow);
    const tbody = make("tbody");
    table.append(thead, tbody);
    wrap.appendChild(table);
    section.append(head, search, wrap);

    function draw() {
      const sorter = MEMBER_SORTS.find(([id]) => id === view.sort)[2];
      const shown = view.members.filter((member) => !view.search || member.nickname.toLowerCase().includes(view.search));
      if (sorter) shown.sort(sorter);
      for (const [id, th] of buttons) th.setAttribute("aria-sort", id === view.sort ? (id === "nickname" || id === "role" || id === "joined" ? "ascending" : "descending") : "none");
      count.textContent = shown.length === view.members.length ? `${number(view.members.length)} members` : `${number(shown.length)} of ${number(view.members.length)}`;
      tbody.replaceChildren(...shown.map(makeMemberRow));
      if (!shown.length) {
        const row = make("tr");
        const cell = make("td", "empty", view.members.length ? "No members match." : "No members.");
        cell.colSpan = MEMBER_SORTS.length;
        row.appendChild(cell);
        tbody.appendChild(row);
      }
    }

    return Object.assign(view, {
      section,
      render(members) { view.members = members; draw(); },
    });
  }

  function makeMemberRow(member) {
    const row = make("tr");
    const cell = (content, className = "") => {
      const td = make("td", className);
      if (content instanceof Node) td.appendChild(content);
      else td.textContent = content;
      row.appendChild(td);
      return td;
    };
    const winRate = per(member.wins, member.battles) * 100;
    cell(member.roleName, "member-role");
    const link = make("a", "member-name", member.nickname);
    link.href = `?player=${encodeURIComponent(member.nickname)}`;
    link.dataset.nav = "";
    cell(link);
    cell(number(member.battles), "num");
    cell(member.battles ? percent(winRate) : "–", "num").style.color = member.battles ? winColour(winRate) : "";
    cell(member.battles ? number(per(member.damage, member.battles)) : "–", "num");
    cell(member.rating ? number(member.rating) : "–", "num");
    cell(member.lastBattle ? ago(member.lastBattle) : "–", "muted");
    cell(member.joined ? new Date(member.joined * 1000).toLocaleDateString() : "–", "muted");
    return row;
  }

  // --- Home, recent players, and finding a player ----------------------------------------------------------

  /**
   * Go to a page: { player: "Name" }, { clan: "TAG" } or {} (home). The address changes, so it can be
   * shared and Back works.
   */
  function go(params) {
    const url = new URL(location.href);
    url.search = new URLSearchParams(Object.entries(params).map(([key, value]) => [key, String(value).trim()])).toString();
    if (url.href !== location.href) history.pushState(null, "", url);
    route();
    window.scrollTo(0, 0);
  }

  function route() {
    clanView = null;
    clanTag = CLAN_TAG.test(fromAddress("clan")) ? fromAddress("clan") : "";
    // Our clan has its own site now: old ?clan=D4ME links go there.
    if (clanTag && isOurClan(clanTag)) { location.replace(CLAN_SITE); return; }
    onBoard = !clanTag && new URLSearchParams(location.search).has("board");
    playerName = clanTag || onBoard ? "" : fromAddress("player");
    parts = null;
    garage = null;
    shownScore = null;
    updated.textContent = "";
    // Invisible (not removed) on the home page, so the top bar is the same height on every page.
    topFinder?.classList.toggle("finder--off", !playerName && !clanTag && !onBoard);
    // The menu's "Stats" and "Clan [TAG]" links: lit on their own page.
    const onClan = Boolean(clanTag) && clanTag.toLowerCase() === CLAN.toLowerCase();
    for (const [link, here] of [[statsLink, !onClan], [clanLink, onClan]]) {
      if (here) link?.setAttribute("aria-current", "page");
      else link?.removeAttribute("aria-current");
    }
    if (!playerName && !clanTag && !onBoard) return showHome();
    app.replaceChildren(make("p", "loading", onBoard ? "Loading the scoreboard…" : "Loading…"));
    load();
  }

  function remember(player) {
    const entry = { nickname: player.nickname, accountId: player.accountId };
    const recent = memory.get(RECENT_KEY, []).filter((item) => item?.nickname && item.accountId !== entry.accountId);
    memory.set(RECENT_KEY, [entry, ...recent].slice(0, RECENT_MAX));
    if (memory.get(MINE_KEY)?.accountId === entry.accountId) memory.set(MINE_KEY, entry);
    const saved = memory.get(SAVED_KEY, []);
    if (saved.some((item) => item?.accountId === entry.accountId)) {
      memory.set(SAVED_KEY, saved.map((item) => (item?.accountId === entry.accountId ? entry : item)));
    }
  }

  // The heart (My profile) and the pushpin (saved), outlined when off and filled in when on (CSS), as on Cheevio.
  const PIN_ICON = '<svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true" fill="none" stroke="currentColor" '
    + 'stroke-width="1.4" stroke-linejoin="round" stroke-linecap="round">'
    + '<path class="again-pin-fill" d="M9.6 1.8l4.6 4.6-1.6.6-2.3 2.3.3 3.1-1.3 1.3-6.9-6.9 1.3-1.3 3.1.3 2.3-2.3z"/><path d="M5.2 10.8 1.8 14.2"/></svg>';
  const HEART_ICON = '<svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round">'
    + '<path class="again-pin-fill" d="M8 14.2S1.5 10.3 1.5 5.9A3.4 3.4 0 0 1 8 4.4a3.4 3.4 0 0 1 6.5 1.5c0 4.4-6.5 8.3-6.5 8.3z"/></svg>';

  /**
   * On the home page, each one click away: "My profile" (the heart), the saved players (the pin, at
   * most SAVED_MAX), then the recent ones not saved. On each, the heart makes it "My profile" (or
   * stops it being that) and the pin saves it (or unsaves it). Nothing when there are none.
   */
  function makeRecent() {
    const valid = (item) => item?.nickname && NICKNAME.test(item.nickname);
    const recent = memory.get(RECENT_KEY, []).filter(valid);
    const mine = valid(memory.get(MINE_KEY)) ? memory.get(MINE_KEY) : null;
    const saved = memory.get(SAVED_KEY, []).filter(valid);
    const same = (a, b) => Boolean(a && b) && (a.accountId && b.accountId ? a.accountId === b.accountId
      : a.nickname.toLowerCase() === b.nickname.toLowerCase());
    const isSaved = (item) => saved.some((other) => same(other, item));
    const others = saved.filter((item) => !same(item, mine));
    const unsaved = recent.filter((item) => !same(item, mine) && !isSaved(item));
    const box = make("div", "recent");
    if (!mine && !others.length && !unsaved.length) return box;
    const redraw = () => box.replaceWith(makeRecent());

    const button = (kind, on, title, onClick) => {
      const it = make("button", `again-pin again-pin--${kind}${on ? " is-on" : ""}`);
      it.type = "button";
      it.innerHTML = kind === "heart" ? HEART_ICON : PIN_ICON;   // our own SVGs
      it.title = title;
      it.setAttribute("aria-label", title);
      it.setAttribute("aria-pressed", String(on));
      it.addEventListener("click", onClick);
      return it;
    };
    const chip = (item, where) => {
      const row = make("div", `again-row again-row--${where}`);
      const link = make("a", "recent-player");
      link.href = `?player=${encodeURIComponent(item.nickname)}`;
      link.dataset.nav = "";
      link.appendChild(make("span", "again-name", item.nickname));
      if (where === "mine") link.appendChild(make("span", "again-mine", "My profile"));
      const isMine = where === "mine";
      const heart = button("heart", isMine, isMine ? "Not my profile" : "This is my profile", () => {
        if (isMine) memory.set(MINE_KEY, null);
        else {
          memory.set(MINE_KEY, item);
          memory.set(SAVED_KEY, saved.filter((other) => !same(other, item)));   // it has its own place now
        }
        redraw();
      });
      row.append(link, heart);
      if (!isMine) {
        const on = where === "saved";
        const full = !on && saved.length >= SAVED_MAX;
        const pin = button("pin", on, on ? "Unsave" : full ? `Up to ${SAVED_MAX} saved: unsave one first` : "Save", () => {
          if (on) memory.set(SAVED_KEY, saved.filter((other) => !same(other, item)));
          else if (!full) memory.set(SAVED_KEY, [...saved, item]);
          redraw();
        });
        if (full) pin.classList.add("is-full");
        row.appendChild(pin);
      }
      return row;
    };
    const group = (label, items, where) => {
      if (!items.length) return;
      box.appendChild(make("span", "recent-label", label));
      for (const item of items) box.appendChild(chip(item, where));
    };
    if (mine) box.appendChild(chip(mine, "mine"));
    group(`Saved (${others.length}/${SAVED_MAX})`, others, "saved");
    group("Looked up before", unsaved.slice(0, RECENT_MAX), "recent");
    return box;
  }

  function showHome() {
    loadCount++;   // a player's page still loading mustn't draw over the home page
    document.title = "Stats | Spotted";
    const hero = make("section", "hero");
    const title = make("h1", "hero-heading", "Stats");
    const tagline = make("p", "hero-tagline");
    tagline.append(make("strong", "hero-tagline-lead", "Your World of Tanks stats, live."),
      "WN8, win rate, marks of excellence and every tank in your garage. Type your nickname to see yours.");
    hero.append(title, tagline);

    const form = make("form", "finder finder--big");
    form.setAttribute("role", "search");
    form.autocomplete = "off";
    form.innerHTML = `
      <div class="finder-box">
        <input class="input finder-input" type="search" name="player" placeholder="Your nickname (EU server)"
               aria-label="Your World of Tanks nickname (EU server)" spellcheck="false" maxlength="24"
               role="combobox" aria-autocomplete="list" aria-expanded="false">
        <ul class="finder-list" role="listbox" hidden></ul>
      </div>
      <button class="finder-button" type="submit">Show stats</button>`;
    wireFinder(form, "home");
    hero.appendChild(form);

    const recent = memory.get(RECENT_KEY, []).filter((item) => item?.nickname && NICKNAME.test(item.nickname));
    hero.appendChild(makeRecent());

    const board = make("a", "hero-clan", "See the scoreboard →");
    board.href = "?board";
    board.dataset.nav = "";
    hero.appendChild(board);
    hero.appendChild(make("p", "hero-note", "EU server only for now. Stats come from Wargaming's public API and refresh every few minutes."));
    if (!API) hero.appendChild(make("p", "hero-note hero-note--warn", "The helper isn't set up yet (js/config.js)."));
    app.replaceChildren(hero);
    // The player last looked up anywhere on Spotted (Spin and Wrapped too), ready to go.
    const mine = memory.get(MINE_KEY);
    if (mine?.nickname && NICKNAME.test(mine.nickname)) form.elements.player.value = mine.nickname;
    else if (recent.length) form.elements.player.value = recent[0].nickname;
    else form.elements.player.focus();
  }

  /** A search form (an input, a suggestion list and a button): suggests EU nicknames as you type. */
  function wireFinder(form, id) {
    const input = form.querySelector(".finder-input");
    const list = form.querySelector(".finder-list");
    if (!input || !list) return;
    list.id = `finder-list-${id}`;
    input.setAttribute("aria-controls", list.id);
    const found = new Map();   // what each search gave, so typing back and forth doesn't ask again
    let options = [];
    let active = -1;
    let timer = 0;
    let latest = "";

    function close() {
      list.hidden = true;
      input.setAttribute("aria-expanded", "false");
      input.removeAttribute("aria-activedescendant");
      active = -1;
    }
    function highlight(index) {
      active = index;
      [...list.children].forEach((item, i) => item.setAttribute("aria-selected", String(i === index)));
      if (index >= 0) input.setAttribute("aria-activedescendant", `${list.id}-${index}`);
      else input.removeAttribute("aria-activedescendant");
    }
    function open(players) {
      options = players;
      list.replaceChildren(...players.map((p, i) => {
        const item = make("li", "finder-option", p.nickname);
        item.id = `${list.id}-${i}`;
        item.setAttribute("role", "option");
        // mousedown, not click: it comes before the input loses focus (which closes the list).
        item.addEventListener("mousedown", (event) => { event.preventDefault(); choose(p.nickname); });
        return item;
      }));
      if (!players.length) { close(); return; }
      list.hidden = false;
      input.setAttribute("aria-expanded", "true");
      highlight(-1);
    }
    function choose(name) {
      if (!NICKNAME.test(name.trim())) return;
      close();
      input.value = "";
      input.blur();
      go({ player: name });
    }
    async function suggest(q) {
      const key = q.toLowerCase();
      if (!found.has(key)) {
        try {
          found.set(key, (await ask("/search", { q })).players ?? []);
        } catch {
          return;   // no suggestions; Enter still works
        }
      }
      if (latest === q && document.activeElement === input) open(found.get(key));
    }

    input.addEventListener("input", () => {
      clearTimeout(timer);
      const q = input.value.trim();
      latest = q;
      if (!NICKNAME.test(q)) { close(); return; }
      timer = setTimeout(() => suggest(q), 250);
    });
    input.addEventListener("keydown", (event) => {
      if (event.key === "Escape") { close(); return; }
      if (list.hidden || !options.length) return;
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        // Cycles through the options and back to "none" (-1), which leaves what was typed.
        const step = event.key === "ArrowDown" ? 1 : -1;
        const slots = options.length + 1;
        highlight(((active + 1 + step + slots) % slots) - 1);
      }
    });
    input.addEventListener("blur", close);
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const name = active >= 0 ? options[active].nickname : input.value.trim();
      if (!NICKNAME.test(name)) {
        input.focus();
        return;
      }
      choose(name);
    });
  }

  if (topFinder) wireFinder(topFinder, "top");
  const statsLink = document.querySelector('#navbar [data-page="stats"]');
  const clanLink = document.querySelector('#navbar [data-page="clan"]');
  // Links inside Spotted (the logo, recent players) change the view without a reload.
  document.addEventListener("click", (event) => {
    const link = event.target.closest("a[data-nav]");
    if (!link || event.defaultPrevented || event.button !== 0) return;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    go(Object.fromEntries(new URL(link.href).searchParams));
  });
  window.addEventListener("popstate", route);
  // A player looked up in another tab (any Spotted page): follow them here too, unless on a clan's page.
  window.addEventListener("storage", (event) => {
    if (event.key !== RECENT_KEY || clanTag) return;
    const name = memory.get(RECENT_KEY, [])[0]?.nickname ?? "";
    if (!NICKNAME.test(name)) return;
    if (!playerName) { showHome(); return; }
    if (name.toLowerCase() !== playerName.toLowerCase()) go({ player: name });
  });

  route();
  setInterval(() => { if (!document.hidden) load(); }, REFRESH_MS);
  // Back to the page after a while: ask again straight away (not more than once a minute).
  document.addEventListener("visibilitychange", () => { if (!document.hidden && Date.now() - lastLoad > 60000) load(); });
})();
