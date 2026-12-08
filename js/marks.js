/* Spotted (spotted.sylent.eu): marks.js, the Marks subpage (marks/index.html)
   A player's marks of excellence: how many tanks have one, two or three, every tank that can earn them
   (tier V and up) in a grid by tier with its marks lit, and the best bets for a next mark. Wargaming's
   API only says how many marks a tank has, not the percentage towards the next, so the best bets are a
   guess from the player's WN8 in each tank (how they do against what's expected in it).
   The player is the one looked up last on Spotted (and follows a new one); ?player=Name picks someone. */

(() => {
  "use strict";

  const S = window.Spotted;
  const { make, number, ask, safeImage, wn8Colour, ROMAN, TYPES, typeName, nationName } = S;
  const app = document.getElementById("app");
  const SETTINGS_KEY = "marks.settings";
  const MIN_TIER = 5;           // marks of excellence start at tier V
  const BET_BATTLES = 20;       // a best bet needs at least this many battles in the tank

  const fromAddress = new URLSearchParams(location.search).get("player")?.trim();
  // ?tank=<id> (from a tank on the Stats page): that tank is shown and lit, once, when the marks are in.
  let picked = Number(new URLSearchParams(location.search).get("tank")) || 0;   // still to scroll to
  let lit = picked;   // stays lit through redraws
  let name = (fromAddress && S.NICKNAME.test(fromAddress) ? fromAddress : "") || S.latest();
  const settings = { show: "all", type: "all", ...S.memory.get(SETTINGS_KEY, {}) };
  let tanks = [];
  let player = null;
  let shown = null;   // the garage answer on screen
  let loads = 0;

  const finder = S.makeFinder({ button: "Show marks", placeholder: "Your nickname (EU server)", value: name, className: "page-finder", choose: (n) => { name = n; load(); } });
  const status = make("p", "page-status");
  const body = make("div", "marks-page");
  app.replaceChildren(S.makeHead("Marks", "Your marks of excellence: what you have, what's missing, and where the next one might come from."), finder, status, body);
  S.followPlayer((n) => { if (n.toLowerCase() !== name.toLowerCase()) { name = n; finder.input.value = n; load(); } });

  async function load() {
    const load = ++loads;
    if (!name) { status.textContent = "Type your nickname to see your marks."; finder.input.focus(); return; }
    // What was kept from last time at once, then the fresh answer (drawn again only if it changed).
    const keptPlayer = S.peek("/player", { name });
    const keptGarage = keptPlayer && S.peek("/garage", { account: keptPlayer.accountId });
    if (keptGarage) show(keptPlayer, keptGarage);
    else status.textContent = `Loading ${name}'s tanks…`;
    try {
      const fresh = await ask("/player", { name });
      const garage = await ask("/garage", { account: fresh.accountId });
      if (load !== loads) return;
      if (keptGarage && keptPlayer.accountId === fresh.accountId && S.same(keptGarage, garage)) {
        S.setFreshness(body.querySelector(".refresh"), garage);
      } else {
        show(fresh, garage);
      }
    } catch (error) {
      if (load === loads && !keptGarage) { status.textContent = error.message; body.replaceChildren(); }
    }
  }

  function show(found, garage) {
    player = found;
    shown = garage;
    S.remember(player);
    tanks = (garage.tanks ?? []).filter((tank) => tank.tier >= MIN_TIER);
    status.textContent = "";
    document.title = `${player.nickname} − Marks | Spotted`;
    draw();
  }

  function draw() {
    const count = (n) => tanks.filter((tank) => tank.marks === n).length;
    const totals = make("div", "stats marks-totals");
    const total = tanks.reduce((sum, tank) => sum + tank.marks, 0);
    for (const [value, label, title] of [
      [count(3), "Three marks", "Tanks with all three marks"],
      [count(2), "Two marks", ""],
      [count(1), "One mark", ""],
      [total, "Marks in all", `${number(tanks.length)} tanks at tier V or above`],
    ]) {
      const stat = make("div", "stat");
      if (title) stat.title = title;
      stat.append(make("span", "stat-value", number(value)), make("span", "stat-label", label));
      totals.appendChild(stat);
    }

    const who = make("div", "page-who");
    who.append(make("h2", "player-name", player.nickname), S.makeCopyLink(player, "player-action"), S.makeFreshness(shown, load, 600));
    body.replaceChildren(who, totals, bets(), grid());
    showPicked();
  }

  /** The tank from ?tank=: scrolled to and lit (the filters let it through, for this visit only). */
  function showPicked() {
    if (!picked) return;
    const tank = tanks.find((item) => item.id === picked);
    picked = 0;
    if (!tank) return;
    const find = () => body.querySelector(`.marks-tank[data-tank="${tank.id}"]`);
    if (!find()) {
      settings.show = "all";
      settings.type = "all";
      body.querySelector(".marks-section:last-child")?.replaceWith(grid());
    }
    const item = find();
    if (!item) return;
    requestAnimationFrame(() => item.scrollIntoView({ block: "center", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }));
  }

  /** Tanks without three marks yet where the player does best against what's expected (WN8). */
  function bets() {
    const section = make("section", "marks-section");
    section.appendChild(make("h2", "section-title", "Best bets for your next mark"));
    const list = tanks.filter((tank) => tank.marks < 3 && tank.battles >= BET_BATTLES && tank.wn8 != null)
      .sort((a, b) => b.wn8 - a.wn8).slice(0, 6);
    if (!list.length) {
      section.appendChild(make("p", "page-note", `Play ${BET_BATTLES} battles in a tier V+ tank and it can show up here.`));
      return section;
    }
    const row = make("ol", "marks-bets");
    for (const tank of list) {
      const item = make("li", "marks-bet");
      const image = make("img", "marks-bet-image");
      image.src = safeImage(tank.image);
      image.alt = "";
      image.loading = "lazy";
      const info = make("div", "marks-bet-info");
      info.append(make("span", "marks-bet-name", `${ROMAN[tank.tier]} ${tank.name}`));
      const line = make("span", "marks-bet-line");
      const wn8 = make("strong", "", `WN8 ${number(tank.wn8)}`);
      wn8.style.color = wn8Colour(tank.wn8);
      line.append(S.makeMarks(tank.marks), wn8);
      info.append(line, make("span", "marks-bet-more", `${number(tank.damage / tank.battles)} avg damage · ${number(tank.battles)} battles`));
      item.append(image, info);
      row.appendChild(item);
    }
    section.append(row, make("p", "page-note", "A guess: Wargaming doesn't share how close you are to a mark, so these are the tanks where you do best against what's expected (WN8)."));
    return section;
  }

  /** Every tier V+ tank the player has, by tier, its marks lit; filters on top. */
  function grid() {
    const section = make("section", "marks-section");
    const head = make("div", "garage-head");
    head.appendChild(make("h2", "section-title", "Every tank"));
    const controls = make("div", "marks-controls");
    const select = (key, options) => {
      const element = make("select", "input");
      for (const [value, text] of options) element.appendChild(Object.assign(make("option", "", text), { value }));
      element.value = settings[key];
      if (element.value !== settings[key]) element.selectedIndex = 0;
      element.addEventListener("change", () => { settings[key] = element.value; S.memory.set(SETTINGS_KEY, settings); fill(); });
      return element;
    };
    controls.append(
      select("show", [["all", "All tanks"], ["3", "Three marks"], ["2", "Two marks"], ["1", "One mark"], ["0", "No marks yet"], ["some", "At least one mark"]]),
      select("type", [["all", "All types"], ...TYPES]),
    );
    head.appendChild(controls);
    const tiers = make("div", "marks-tiers");
    section.append(head, tiers);

    function fill() {
      const shown = tanks.filter((tank) =>
        (settings.type === "all" || tank.type === settings.type)
        && (settings.show === "all" || (settings.show === "some" ? tank.marks > 0 : tank.marks === Number(settings.show))));
      tiers.replaceChildren();
      for (let tier = 11; tier >= MIN_TIER; tier--) {
        const here = shown.filter((tank) => tank.tier === tier).sort((a, b) => b.marks - a.marks || b.battles - a.battles);
        if (!here.length) continue;
        const group = make("div", "marks-tier");
        const all = tanks.filter((tank) => tank.tier === tier);
        const label = make("div", "marks-tier-label");
        label.append(make("span", "marks-tier-roman", ROMAN[tier]),
          make("span", "marks-tier-count", `${all.filter((tank) => tank.marks === 3).length} / ${all.length} three-marked`));
        const list = make("ul", "marks-grid");
        for (const tank of here) {
          const item = make("li", `marks-tank marks-tank--${tank.marks}${tank.premium ? " marks-tank--premium" : ""}`);
          item.dataset.tank = String(tank.id);
          if (tank.id === lit) item.classList.add("marks-tank--picked");
          item.title = `${tank.name} · ${typeName(tank.type)} · ${nationName(tank.nation)} · ${number(tank.battles)} battles`;
          const image = make("img", "marks-tank-image");
          image.src = safeImage(tank.image);
          image.alt = "";
          image.loading = "lazy";
          item.append(image, make("span", "marks-tank-name", tank.short || tank.name), S.makeMarks(tank.marks));
          list.appendChild(item);
        }
        group.append(label, list);
        tiers.appendChild(group);
      }
      if (!tiers.children.length) tiers.appendChild(make("p", "page-note", "No tank matches."));
    }
    fill();
    return section;
  }

  load();
})();
