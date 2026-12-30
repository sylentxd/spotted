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

  const CLAN = String(window.WOT_CLAN || "").trim();   // our clan
  const CLAN_SITE = String(window.WOT_CLAN_SITE || "");   // its own site (dopamine.sylent.eu): our clan's links go there
  const fromAddress = (key) => new URLSearchParams(location.search).get(key)?.trim() || "";
  let playerName = "";   // "" when not on a player's page
  let clanTag = "";      // "" when not on a clan page
  let onBoard = false;   // the scoreboard (?board)
  let shownScore = null; // the player's score (from their garage answer), for the rank pill in the header
  // ▲ ▼: what was shown for each player the last time their profile was opened, before this visit (it stays
  // the same through this visit; what's shown now is kept for next time).
  const before = new Map();   // accountId → { at, stats, tanks } | null
  const round = (value, digits = 0) => (Number.isFinite(value) ? Number(value.toFixed(digits)) : null);
  const CLAN_TAG = /^[\w-]{2,5}$/;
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

  // The helpers, colours and names every page shares, and asking the helper (js/shared.js): answers are
  // kept in this browser, shown at once next time, and stand in (marked as old) when Wargaming doesn't answer.
  const S = window.Spotted;
  const {
    API, NICKNAME, make, number, percent, per, ago, memory, safeImage, ask,
    WN8_TIERS, WNX_TIERS, tierOf, wn8Colour, wnxColour, winColour, NATIONS, TYPES, typeName, ROMAN,
    lastSeen, keepSeen, makeChange,
  } = S;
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

    // The links under the name, as on Cheevio: Wargaming's page for them, their Wrapped, Copy link,
    // and "Updated … · ↻ Refresh".
    const links = make("p", "player-links");
    const official = make("a", "player-action", "Wargaming profile ↗");
    official.href = `https://worldoftanks.eu/en/community/accounts/${encodeURIComponent(player.accountId)}-${encodeURIComponent(player.nickname)}/`;
    official.target = "_blank";
    official.rel = "noopener noreferrer";
    official.title = "Their profile on worldoftanks.eu";
    const wrapped = make("a", "player-action player-action--wrapped", "Wrapped");
    wrapped.href = `wrapped/?${new URLSearchParams({ player: player.nickname })}`;
    wrapped.title = "Their World of Tanks career, as slides";
    links.append(official,
      S.makeCopyLink(player, "player-action", { keepQuery: true }),   // with the garage's filters
      wrapped,
      S.makeFreshness(player, () => load(), 300));
    const scoreSlot = make("span", "score-slot");
    if (shownScore != null) {
      const pill = S.makeRankPill(shownScore, { href: "?board" });
      pill.dataset.nav = "";
      scoreSlot.appendChild(pill);
    }
    title.appendChild(scoreSlot);
    header.append(title, ...(bits.length ? [meta] : []), links);
    return header;
  }

  /** The numbers on a player's tiles that get ▲ ▼, as shown (rounded). */
  function statNumbers(player) {
    const s = player.stats;
    return {
      winRate: round(per(s.wins, s.battles) * 100, 2), wn8: player.wn8, wnx: player.wnx ?? null,
      damage: round(per(s.damage, s.battles)), assist: round(s.assisted), xp: round(per(s.xp, s.battles)),
      kills: round(per(s.frags, s.battles), 2), survival: round(per(s.survived, s.battles) * 100, 2),
      hitRate: round(per(s.hits, s.shots) * 100, 2),
    };
  }

  function makeStats(player) {
    const s = player.stats;
    const box = make("section", "stats stats--player");
    const now = statNumbers(player);
    const then = before.get(player.accountId);
    // key: which number it is, for the ▲ ▼ against last time (shown with `shown`).
    const tile = (value, label, { colour, note, key, shown = number } = {}) => {
      const item = make("div", "stat");
      const big = make("span", "stat-value", value);
      if (colour) big.style.color = colour;
      const arrow = key ? makeChange(now[key], then?.stats?.[key], shown, then?.at) : null;
      if (arrow) big.appendChild(arrow);
      item.append(big, make("span", "stat-label", label));
      if (note) item.title = note;
      return item;
    };
    const winRate = per(s.wins, s.battles) * 100;
    const rating = (value, tiers, about) => {
      const tier = value == null ? null : tierOf(tiers, value);
      return tier ? `${tier[1]}. ${about}` : "Couldn't be worked out right now.";
    };
    const fixed = (value) => value.toFixed(2);
    box.append(
      tile(player.wn8 == null ? "–" : number(player.wn8), "WN8", {
        colour: wn8Colour(player.wn8), key: "wn8",
        note: rating(player.wn8, WN8_TIERS, "WN8 compares damage, kills, spots, defence and wins with what's expected in the same tanks."),
      }),
      tile(player.wnx == null ? "–" : number(player.wnx), "WNX", {
        colour: wnxColour(player.wnx), key: "wnx",
        note: rating(player.wnx, WNX_TIERS, "WNX (tomato.gg's rating) compares damage with assisted damage, kills and spots with what a player around average does in the same tanks. Wins don't count."),
      }),
      tile(percent(winRate), "Win rate", { colour: winColour(winRate), key: "winRate", shown: percent }),
      tile(number(s.battles), "Battles", { note: `${number(s.wins)} wins · ${number(s.losses)} losses · ${number(s.draws)} draws` }),
      tile(number(per(s.damage, s.battles)), "Avg. damage", { note: `Best: ${number(s.maxDamage)} damage in one battle`, key: "damage" }),
      tile(number(s.assisted), "Avg. assist", { note: "Damage done by others to tanks you spotted or tracked, a battle", key: "assist" }),
      tile(number(per(s.xp, s.battles)), "Avg. XP", { note: `Best: ${number(s.maxXp)} XP in one battle`, key: "xp" }),
      tile(fixed(per(s.frags, s.battles)), "Kills per battle", { note: `Best: ${number(s.maxFrags)} kills in one battle`, key: "kills", shown: fixed }),
      tile(percent(per(s.survived, s.battles) * 100), "Survival", { key: "survival", shown: percent }),
      tile(percent(per(s.hits, s.shots) * 100), "Hit rate", { note: `${number(s.hits)} hits from ${number(s.shots)} shots`, key: "hitRate", shown: percent }),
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
    tier: (value) => value === "all" || /^(?:[1-9]|1[01])$/.test(value),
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

    const section = make("section", "garage garage--waiting");   // no filters or columns before there are tanks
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
    const tierSelect = select("Tier", [["all", "All tiers"], ...ROMAN.slice(1, 12).reverse().map((roman, i) => [String(11 - i), `Tier ${roman}`])], "tier");
    // The types as buttons, side by side; set like the selects (value) by "Reset filters".
    const typeTabs = make("div", "type-tabs");
    typeTabs.setAttribute("role", "group");
    typeTabs.setAttribute("aria-label", "Type");
    for (const [value, text] of [["all", "All"], ...TYPES]) {
      const tab = Object.assign(make("button", "type-tab", text), { type: "button", value });
      tab.addEventListener("click", () => { settings.type = selects.type.value = value; changed(); });
      typeTabs.appendChild(tab);
    }
    selects.type = {
      get value() { return settings.type; },
      set value(value) { for (const tab of typeTabs.children) tab.setAttribute("aria-pressed", String(tab.value === value)); },
    };
    selects.type.value = settings.type;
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
    controls.append(typeTabs, search, tierSelect, nationSelect, premiumSelect, sortBox);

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
    // The columns' names, for the eye: each number has its own (hidden) name in its row.
    const columns = make("div", "tank-columns");
    columns.setAttribute("aria-hidden", "true");
    for (const [name, label] of [["name", "Tank"], ["tier", "Tier"], ["battles", "Battles"], ["winrate", "Win rate"],
      ["wn8", "WN8"], ["wnx", "WNX"], ["damage", "Damage"], ["marks", "Marks"]]) columns.appendChild(make("span", `tank-col tank-col--${name}`, label));
    section.append(head, controls, bar, columns, list);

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

    let loaded = false;
    /** Instead of the tanks, until they're in: a line of text and, with `retry`, a button. */
    function say(text, retry = null) {
      if (loaded) return;
      const line = make("li", retry ? "empty" : "loading", text);
      if (retry) {
        const button = make("button", "page-button garage-retry", "Try again");
        button.type = "button";
        button.addEventListener("click", retry);
        line.appendChild(button);
      }
      list.replaceChildren(line);
    }
    say("Loading the garage…");

    return {
      section,
      say,
      render(next) { loaded = true; section.classList.remove("garage--waiting"); tanks = next; draw(); },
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

  /** A tank's row in the garage; on phones the numbers that don't fit are in the part that opens. */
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
    const body = make("div", "tank-body");
    const name = make("h3", "tank-name");
    name.append(...marked(tank.name, search));
    name.title = tank.name;
    const tier = ROMAN[tank.tier] ?? String(tank.tier);
    const info = make("p", "tank-info");
    info.append(make("span", "tank-info-tier", `Tier ${tier} · `), [typeName(tank.type), NATIONS[tank.nation] ?? tank.nation].filter(Boolean).join(" · ")
      + (tank.premium ? " · Premium" : ""));
    const badges = make("div", "tank-badges tank-col--marks");
    if (MASTERY[tank.mastery]) {
      const [label, kind] = MASTERY[tank.mastery];
      badges.appendChild(make("span", `badge badge--${kind}`, label));
    }
    if (tank.marks) badges.appendChild(S.makeMarks(tank.marks));
    const numbers = make("dl", "tank-numbers");
    // key: which number it is, for the ▲ ▼ against last time (shown with `shown`).
    const now = tankNumbers(tank);
    const seen = before.get(parts?.player?.accountId);
    const then = seen?.tanks?.[tank.id];
    const pair = (into, label, value, colour, key, shown = number, className = "") => {
      const box = make("div", className);
      const dt = make("dt", "", label);
      const dd = make("dd", "", value);
      if (colour) dd.style.color = colour;
      const arrow = key && then ? makeChange(now[key], then[key], shown, seen.at) : null;
      if (arrow) dd.appendChild(arrow);
      box.append(dt, dd);
      into.appendChild(box);
      return box;
    };
    const fixed = (value) => value.toFixed(2);
    const winRate = per(tank.wins, tank.battles) * 100;
    const wnx = ["WNX", tank.wnx == null ? "–" : number(tank.wnx), wnxColour(tank.wnx), "wnx", number];
    const damage = ["Damage", number(per(tank.damage, tank.battles)), "", "damage", number];
    pair(numbers, "Tier", tier, "", "", number, "tank-col--tier");
    pair(numbers, "Battles", number(tank.battles), "", "", number, "tank-col--battles");
    const winBox = pair(numbers, "Win rate", percent(winRate), winColour(winRate), "winRate", percent, "tank-col--winrate");
    winBox.style.setProperty("--share", winRate / 100);
    winBox.style.setProperty("--colour", winColour(winRate));
    pair(numbers, "WN8", tank.wn8 == null ? "–" : number(tank.wn8), wn8Colour(tank.wn8), "wn8", number, "tank-col--wn8");
    pair(numbers, ...wnx, "tank-col--wnx");
    pair(numbers, ...damage, "tank-col--damage");
    body.append(name, info, badges, numbers);

    // Clicked (or Enter): more numbers, and the tank on the other pages.
    const more = make("div", "tank-more");
    more.id = `tank-more-${tank.id}`;
    const extra = make("dl", "tank-extra");
    // Not in the row on narrow screens (css shows these there).
    pair(extra, "Battles", number(tank.battles), "", "", number, "tank-extra--phone");
    pair(extra, ...wnx, "tank-extra--narrow");
    pair(extra, ...damage, "tank-extra--phone");
    pair(extra, "Kills", fixed(per(tank.frags, tank.battles)), "", "kills", fixed);
    pair(extra, "Spots", fixed(per(tank.spotted, tank.battles)), "", "spots", fixed);
    if (tank.assisted != null) pair(extra, "Assist", number(per(tank.assisted, tank.battles)), "", "assist");
    pair(extra, "XP", number(per(tank.xp, tank.battles)), "", "xp");
    pair(extra, "Survival", percent(per(tank.survived, tank.battles) * 100), "", "survival", percent);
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
        if (keptGarage) { garage.render(keptGarage.tanks ?? []); showScore(keptGarage.score); keepTanks(keptPlayer, keptGarage.tanks); }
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
    garage.say("Loading the garage…");
    // One of ours: who's on fire this week (then the header again, with the flair).
    if (isOurClan(player.clan?.tag)) askFire().then((found) => { if (found && !stale() && onFire.has(player.accountId)) showPlayer(player); });
    try {
      const { tanks, score } = await ask("/garage", { account: player.accountId });
      if (stale()) return;
      garage.render(tanks ?? []);
      showScore(score);
      keepTanks(player, tanks);
    } catch (error) {
      if (stale()) return;
      console.warn("wot: no garage", error);
      garage.say("The garage couldn't be loaded.", () => load());   // the garage on screen (if any) stays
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

  /** A tank's numbers that get ▲ ▼, as shown (rounded). */
  function tankNumbers(tank) {
    const b = tank.battles;
    return {
      winRate: round(per(tank.wins, b) * 100, 2), wn8: tank.wn8, wnx: tank.wnx ?? null, damage: round(per(tank.damage, b)),
      kills: round(per(tank.frags, b), 2), spots: round(per(tank.spotted, b), 2),
      assist: tank.assisted == null ? null : round(per(tank.assisted, b)), xp: round(per(tank.xp, b)),
      survival: round(per(tank.survived, b) * 100, 2),
    };
  }

  /** The tanks' numbers as shown, kept for the ▲ ▼ next time. */
  function keepTanks(player, tanks) {
    keepSeen(player.accountId, { tanks: Object.fromEntries((tanks ?? []).map((tank) => [tank.id, tankNumbers(tank)])) });
  }

  /** The player's header and numbers: drawn the first time, swapped in after. */
  // Cheevio's site achievements (cheevio.sylent.eu): looking up a player here unlocks "Tanker" there. Kept in
  // a cookie for every sylent.eu site ("sylent_feats": ids, comma-separated), which Cheevio reads; nothing is sent.
  function cheevioFeat(id) {
    try {
      const had = decodeURIComponent(document.cookie.match(/(?:^|;\s*)sylent_feats=([^;]*)/)?.[1] ?? "");
      const ids = new Set(had.split(",").filter(Boolean));
      if (ids.has(id)) return;
      ids.add(id);
      document.cookie = `sylent_feats=${encodeURIComponent([...ids].join(","))}; domain=.sylent.eu; path=/; max-age=31536000; SameSite=Lax; Secure`;
    } catch { /* cookies off: no achievement, nothing else changes */ }
  }

  function showPlayer(player) {
    document.title = `${player.nickname} − Stats | Spotted`;
    cheevioFeat("tanker");
    S.remember(player);
    if (!before.has(player.accountId)) before.set(player.accountId, lastSeen(player.accountId));
    keepSeen(player.accountId, { stats: statNumbers(player) });
    const header = makeHeader(player);
    const stats = makeStats(player);
    if (!parts) {
      garage = makeGarage();
      parts = { header, stats, player };
      app.replaceChildren(header, stats, garage.section);
    } else {
      parts.header.replaceWith(header);
      parts.stats.replaceWith(stats);
      parts = { header, stats, player };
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
    // Not on the home page: it has its own big one.
    topFinder?.classList.toggle("finder--off", !playerName && !clanTag && !onBoard);
    // The menu's "Stats" and "Scoreboard" links: lit on their own page.
    for (const [link, here] of [[statsLink, !onBoard], [boardLink, onBoard]]) {
      if (here) link?.setAttribute("aria-current", "page");
      else link?.removeAttribute("aria-current");
    }
    if (!playerName && !clanTag && !onBoard) return showHome();
    app.replaceChildren(make("p", "loading", onBoard ? "Loading the scoreboard…" : "Loading…"));
    load();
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

  /** The scoreboard's first five on the home page; only its link until (or unless) the helper answers. */
  function makeHomeBoard() {
    const box = make("section", "home-board");
    const head = make("div", "home-board-head");
    const all = make("a", "hero-clan", "See all →");
    all.href = "?board";
    all.dataset.nav = "";
    all.setAttribute("aria-label", "See the whole scoreboard");
    head.append(make("h2", "home-board-title", "Scoreboard"), all);
    const list = make("ol", "home-board-list");
    box.append(head, list);
    const draw = (answer) => list.replaceChildren(...(answer?.players ?? []).slice(0, 5).map((entry, index) => {
      const row = make("li");
      const link = make("a", "home-board-row");
      link.href = `?player=${encodeURIComponent(entry.nickname)}`;
      link.dataset.nav = "";
      const wn8 = make("span", "home-board-wn8");
      if (entry.wn8 != null) {
        const value = make("span", "", number(entry.wn8));
        value.style.color = wn8Colour(entry.wn8);
        wn8.append(value, " WN8");
      }
      link.append(make("span", "home-board-pos", String(index + 1)), make("span", "home-board-name", entry.nickname), wn8,
        make("span", "home-board-score", number(entry.score)));
      row.appendChild(link);
      return row;
    }));
    const params = { limit: BOARD_SIZE };   // the same question as the scoreboard's page, so one kept answer does for both
    draw(S.peek("/scoreboard", params));
    if (API) ask("/scoreboard", params).then(draw, () => { /* what's there stays */ });
    return box;
  }

  function showHome() {
    window.showBackdrop?.();
    loadCount++;   // a player's page still loading mustn't draw over the home page
    document.title = "Stats | Spotted";
    const hero = make("section", "hero");
    const title = make("h1", "hero-heading", "World of Tanks stats, live.");
    const tagline = make("p", "hero-tagline",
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
    wireFinder(form);
    hero.appendChild(form);

    const recent = memory.get(RECENT_KEY, []).filter((item) => item?.nickname && NICKNAME.test(item.nickname));
    hero.appendChild(makeRecent());

    hero.appendChild(makeHomeBoard());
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
  /** The Stats page's search boxes (the top bar's, the home page's): the name chosen opens that player. */
  const wireFinder = (form) => S.wireFinder(form, { clear: true, choose: (name) => go({ player: name }) });

  if (topFinder) {
    wireFinder(topFinder);
    document.querySelector("#navbar .nav-brand")?.after(topFinder.parentElement);   // in the menu, under the logo
  }
  const statsLink = document.querySelector('#navbar [data-page="stats"]');
  const boardLink = document.querySelector('#navbar [data-page="board"]');
  // Links inside Spotted (the logo, recent players) change the view without a reload.
  document.addEventListener("click", (event) => {
    const link = event.target.closest("a[data-nav]");
    if (!link || event.defaultPrevented || event.button !== 0) return;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    go(Object.fromEntries(new URL(link.href).searchParams));
  });
  window.addEventListener("popstate", route);
  // A player looked up in another tab: only the home page's list of players changes. Every tab keeps its own page.
  window.addEventListener("storage", (event) => {
    if (event.key === RECENT_KEY) app.querySelector(".hero .recent")?.replaceWith(makeRecent());
  });

  route();
  setInterval(() => { if (!document.hidden) load(); }, REFRESH_MS);
  // Back to the page after a while: ask again straight away (not more than once a minute).
  document.addEventListener("visibilitychange", () => { if (!document.hidden && Date.now() - lastLoad > 60000) load(); });
})();
