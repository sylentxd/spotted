/* Spotted (spotted.sylent.eu): milestones.js, the Milestones subpage (milestones/index.html)
   The round numbers a player is heading for (battles, wins, damage, kills, spots, XP): the last one
   passed, the next, how far, and about how many battles that is at their pace. New ones passed since the
   last visit (in this browser) are marked. Then the tanks closest to their next battle count, and the
   player's medals (the epic ones first). The player is the one looked up last on Spotted (and follows
   a new one); ?player=Name picks someone else. */

(() => {
  "use strict";

  const S = window.Spotted;
  const { make, number, ask, safeImage, ROMAN } = S;
  const app = document.getElementById("app");
  const SEEN_KEY = "milestones.seen";   // { accountId: { stat: last milestone passed } }

  // What's counted: the stat's name, how to read it, and its pace per battle.
  const COUNTS = [
    ["battles", "Battles", (s) => s.battles, () => 1],
    ["wins", "Wins", (s) => s.wins, (s) => s.wins / s.battles],
    ["damage", "Damage dealt", (s) => s.damage, (s) => s.damage / s.battles],
    ["frags", "Kills", (s) => s.frags, (s) => s.frags / s.battles],
    ["spotted", "Tanks spotted", (s) => s.spotted, (s) => s.spotted / s.battles],
    ["xp", "Battle XP", (s) => s.xp, (s) => s.xp / s.battles],
    ["survived", "Battles survived", (s) => s.survived, (s) => s.survived / s.battles],
  ];
  const TANK_STEPS = [50, 100, 250, 500, 1000, 1500, 2000, 2500, 3000, 4000, 5000];
  const SECTIONS = [
    ["epic", "Epic medals"], ["battle", "Battle heroes"], ["class", "Class medals"], ["special", "Special"],
    ["group", "Group"], ["memorial", "Commemorative"], ["action", "Events"],
  ];

  /** The round numbers around a value: 1, 2, 2.5 and 5 times a power of ten. */
  function around(value) {
    let previous = 0;
    for (let power = 1; power < 1e13; power *= 10) {
      for (const step of [1, 2, 2.5, 5]) {
        const round = step * power;
        if (round > value) return [previous, round];
        previous = round;
      }
    }
    return [previous, previous * 2];
  }
  const short = (value) => (value >= 1e6 ? `${S.decimal(value / 1e6, value % 1e6 ? 1 : 0)} million` : number(value));

  const fromAddress = new URLSearchParams(location.search).get("player")?.trim();
  let name = (fromAddress && S.NICKNAME.test(fromAddress) ? fromAddress : "") || S.latest();
  let loads = 0;

  const finder = S.makeFinder({ button: "Show milestones", placeholder: "Your nickname (EU server)", value: name, className: "page-finder", choose: (n) => { name = n; load(); } });
  const status = make("p", "page-status");
  const body = make("div", "miles");
  app.replaceChildren(S.makeHead("Milestones", "The round numbers you're closing in on, and the medals you've picked up on the way."), finder, status, body);
  S.followPlayer((n) => { if (n.toLowerCase() !== name.toLowerCase()) { name = n; finder.input.value = n; load(); } });

  async function load() {
    const load = ++loads;
    if (!name) { status.textContent = "Type your nickname to see your milestones."; finder.input.focus(); return; }
    // What was kept from last time at once, then the fresh answers.
    const keptPlayer = S.peek("/player", { name });
    if (keptPlayer) show(keptPlayer, load, true);
    else status.textContent = `Loading ${name}…`;
    try {
      const player = await ask("/player", { name });
      if (load !== loads) return;
      show(player, load, false);
    } catch (error) {
      if (load === loads && !keptPlayer) { status.textContent = error.message; body.replaceChildren(); }
    }
  }

  /** The page for a player; the tanks and medals from what was kept (`kept`) or asked for. */
  function show(player, load, kept) {
    S.remember(player);
    document.title = `${player.nickname} − Milestones | Spotted`;
    status.textContent = "";
    const medalBox = make("section", "miles-section");
    const tankBox = make("section", "miles-section");
    const who = make("div", "page-who");
    who.append(make("h2", "player-name", player.nickname), S.makeCopyLink(player, "player-action"), S.makeFreshness(player, load, 300));
    body.replaceChildren(who, counts(player), tankBox, medalBox);
    if (!player.stats.battles) return;
    const fill = (box, path, params, draw, label) => {
      const keptAnswer = S.peek(path, params);
      if (keptAnswer) { box.replaceWith(draw(keptAnswer)); if (kept) return; }
      else box.appendChild(make("p", "page-note", `Loading ${label}…`));
      if (kept) return;
      ask(path, params)
        .then((answer) => { if (load === loads) (body.contains(box) ? box : body.querySelector(`[data-box="${label}"]`))?.replaceWith(draw(answer)); })
        .catch((error) => { if (load === loads && body.contains(box)) box.replaceChildren(make("p", "page-note", `${label[0].toUpperCase()}${label.slice(1)}: ${error.message}`)); });
    };
    fill(tankBox, "/garage", { account: player.accountId }, (answer) => tagged(tanks(answer.tanks ?? []), "tanks"), "tanks");
    fill(medalBox, "/medals", { account: player.accountId }, (answer) => tagged(medals(answer.medals ?? []), "medals"), "medals");
  }
  const tagged = (element, label) => { element.dataset.box = label; return element; };

  /** A card per count: passed, next, the bar between, what's left. */
  function counts(player) {
    const stats = player.stats;
    const seenAll = S.memory.get(SEEN_KEY, {});
    const seen = seenAll[player.accountId];
    const now = {};
    const list = make("ul", "miles-list");
    const cards = [];
    for (const [key, label, read, pace] of COUNTS) {
      const value = read(stats);
      const [passed, next] = around(value);
      now[key] = passed;
      const left = next - value;
      const perBattle = stats.battles ? pace(stats) : 0;
      const battles = perBattle > 0 ? Math.ceil(left / perBattle) : null;
      const isNew = seen && passed > (seen[key] ?? 0);
      const card = make("li", `miles-card${isNew ? " miles-card--new" : ""}`);
      const top = make("div", "miles-top");
      top.append(make("span", "miles-label", label), make("span", "miles-value", number(value)));
      if (isNew) top.appendChild(make("span", "miles-new", `Passed ${short(passed)}!`));
      const bar = make("div", "miles-bar");
      const fill = make("span", "miles-fill");
      fill.style.width = `${Math.min(100, ((value - passed) / (next - passed)) * 100)}%`;
      bar.appendChild(fill);
      const foot = make("div", "miles-foot");
      foot.append(make("span", "", `Next: ${short(next)}`),
        make("span", "miles-left", `${number(left)} to go${battles != null && key !== "battles" ? ` · ≈ ${number(battles)} battle${battles === 1 ? "" : "s"}` : ""}`));
      card.append(top, bar, foot);
      cards.push([battles ?? Infinity, card]);
    }
    // Closest first.
    cards.sort((a, b) => a[0] - b[0]).forEach(([, card]) => list.appendChild(card));
    seenAll[player.accountId] = now;
    S.memory.set(SEEN_KEY, seenAll);

    const section = make("section", "miles-section");
    section.append(make("h2", "section-title", "Next round numbers"), list);
    if (!seen) section.appendChild(make("p", "page-note", "Come back later: the ones you pass in between get marked."));
    return section;
  }

  /** The tanks closest to their next battle count (50, 100, 250, …). */
  function tanks(garage) {
    const section = make("section", "miles-section");
    section.appendChild(make("h2", "section-title", "Tanks closest to their next battle count"));
    const list = garage.map((tank) => {
      const next = TANK_STEPS.find((step) => step > tank.battles);
      return next ? { tank, next, left: next - tank.battles } : null;
    }).filter((item) => item && item.tank.battles >= 10).sort((a, b) => a.left - b.left || b.next - a.next).slice(0, 8);
    if (!list.length) { section.appendChild(make("p", "page-note", "Nothing close yet.")); return section; }
    const grid = make("ul", "miles-tanks");
    for (const { tank, next, left } of list) {
      const item = make("li", `miles-tank${tank.premium ? " miles-tank--premium" : ""}`);
      const image = make("img", "miles-tank-image");
      image.src = safeImage(tank.image);
      image.alt = "";
      image.loading = "lazy";
      const info = make("div", "miles-tank-info");
      info.append(make("span", "miles-tank-name", `${ROMAN[tank.tier]} ${tank.name}`),
        make("span", "miles-tank-line", `${number(tank.battles)} / ${number(next)} battles`),
        make("strong", "miles-tank-left", `${number(left)} to go`));
      item.append(image, info);
      grid.appendChild(item);
    }
    section.appendChild(grid);
    return section;
  }

  /** Medals by section, the epic ones first; only the first two sections until "Show all". */
  function medals(list) {
    const section = make("section", "miles-section");
    const total = list.reduce((sum, medal) => sum + (medal.type === "class" ? 1 : medal.count), 0);
    section.appendChild(make("h2", "section-title", `Medals (${number(list.length)} kinds, ${number(total)} in all)`));
    if (!list.length) { section.appendChild(make("p", "page-note", "No medals yet.")); return section; }
    const known = new Map(SECTIONS);
    const order = [...SECTIONS.map(([id]) => id), ...new Set(list.map((medal) => medal.section).filter((id) => !known.has(id)))];
    const groups = [];
    for (const id of order) {
      const here = list.filter((medal) => medal.section === id).sort((a, b) => (a.type === "class" ? a.count - b.count : b.count - a.count) || a.name.localeCompare(b.name));
      if (!here.length) continue;
      const group = make("div", "miles-medal-group");
      group.appendChild(make("h3", "miles-medal-title", known.get(id) ?? (id ? id[0].toUpperCase() + id.slice(1) : "Other")));
      const grid = make("ul", "miles-medals");
      for (const medal of here) {
        const item = make("li", "miles-medal");
        item.title = medal.description ? `${medal.name}: ${medal.description}` : medal.name;
        const image = make("img", "miles-medal-image");
        image.src = safeImage(medal.image);
        image.alt = "";
        image.loading = "lazy";
        const count = medal.type === "class" ? `Class ${ROMAN[medal.count] ?? medal.count}` : `× ${number(medal.count)}`;
        item.append(image, make("span", "miles-medal-name", medal.name), make("span", "miles-medal-count", count));
        grid.appendChild(item);
      }
      group.appendChild(grid);
      groups.push(group);
    }
    section.append(...groups.slice(0, 2));
    if (groups.length > 2) {
      const more = make("button", "page-button", "Show all medals");
      more.type = "button";
      more.addEventListener("click", () => { more.replaceWith(...groups.slice(2)); });
      section.appendChild(more);
    }
    return section;
  }

  load();
})();
