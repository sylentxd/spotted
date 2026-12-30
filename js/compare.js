/* Spotted (spotted.sylent.eu): compare.js, the Compare subpage (compare/index.html)
   Two players side by side: each number in a row with bars meeting in the middle, the better one lit,
   and a count of who wins more rows. Under it, the tanks both have played, with each player's numbers.
   The left player is the one looked up last on Spotted; ?a=Name&b=Name picks both,
   and "Copy link" makes such a link. */

(() => {
  "use strict";

  const S = window.Spotted;
  const { make, number, decimal, per, ask, wn8Colour, winColour, ROMAN } = S;
  const app = document.getElementById("app");
  const COMMON_SHOWN = 25;

  // The rows: how to read the number, how to show it, and whether more is better.
  const ROWS = [
    ["Battles", (p) => p.stats.battles, number],
    ["Win rate", (p) => per(p.stats.wins, p.stats.battles) * 100, (v) => `${v.toFixed(2)}%`],
    ["WN8", (p) => p.wn8 ?? 0, number],
    ["Personal rating", (p) => p.rating, number],
    ["Average damage", (p) => per(p.stats.damage, p.stats.battles), number],
    ["Average kills", (p) => per(p.stats.frags, p.stats.battles), (v) => decimal(v, 2)],
    ["Average spots", (p) => per(p.stats.spotted, p.stats.battles), (v) => decimal(v, 2)],
    ["Average XP", (p) => per(p.stats.xp, p.stats.battles), number],
    ["Survival", (p) => per(p.stats.survived, p.stats.battles) * 100, (v) => `${v.toFixed(1)}%`],
    ["Hit rate", (p) => per(p.stats.hits, p.stats.shots) * 100, (v) => `${v.toFixed(1)}%`],
    ["Blocked per battle", (p) => p.stats.blocked, number],
    ["Most damage", (p) => p.stats.maxDamage, number],
    ["Most kills", (p) => p.stats.maxFrags, number],
  ];

  const query = new URLSearchParams(location.search);
  const valid = (name) => (S.NICKNAME.test(String(name ?? "").trim()) ? String(name).trim() : "");
  const names = { a: valid(query.get("a")) || S.latest(), b: valid(query.get("b")) };
  const players = { a: null, b: null };
  const garages = { a: null, b: null };
  let garageError = "";
  let loads = 0;

  const status = make("p", "page-status");
  const result = make("div", "compare");
  const finders = make("div", "compare-finders");
  const finderA = S.makeFinder({ button: "Load", placeholder: "You", value: names.a, choose: (name) => pick("a", name) });
  const versus = make("span", "compare-vs", "vs");
  const finderB = S.makeFinder({ button: "Load", placeholder: "Someone to compare with", value: names.b, choose: (name) => pick("b", name) });
  finders.append(finderA, versus, finderB);
  app.replaceChildren(S.makeHead("Compare", "You against a clanmate, a friend or a rival: every number side by side."), finders, status, result);

  S.followPlayer((name) => { if (name.toLowerCase() !== names.a.toLowerCase()) { finderA.input.value = name; pick("a", name); } });

  function pick(side, name) {
    names[side] = name;
    load();
  }

  async function load() {
    const load = ++loads;
    garageError = "";
    if (!names.a || !names.b) {
      result.replaceChildren();
      status.textContent = !names.a ? "Type your nickname on the left." : "Now someone to compare with on the right.";
      (!names.a ? finderA : finderB).input.focus();
      return;
    }
    // Both players as kept from last time, at once (then the fresh answers).
    const keptA = S.peek("/player", { name: names.a });
    const keptB = S.peek("/player", { name: names.b });
    if (keptA && keptB) {
      Object.assign(players, { a: keptA, b: keptB });
      const ga = S.peek("/garage", { account: keptA.accountId });
      const gb = S.peek("/garage", { account: keptB.accountId });
      Object.assign(garages, ga && gb ? { a: ga.tanks ?? [], b: gb.tanks ?? [] } : { a: null, b: null });
      status.textContent = "";
      draw();
    } else {
      Object.assign(garages, { a: null, b: null });   // the last pair's
      status.textContent = `Loading ${names.a} and ${names.b}…`;
      result.classList.add("compare--loading");
    }
    try {
      const [a, b] = await Promise.all([ask("/player", { name: names.a }), ask("/player", { name: names.b })]);
      if (load !== loads) return;
      Object.assign(players, { a, b });
      S.remember(a);
      draw();
      status.textContent = "";
      let ga, gb;
      try {
        [ga, gb] = await Promise.all([ask("/garage", { account: a.accountId }), ask("/garage", { account: b.accountId })]);
      } catch (error) {
        if (load === loads) { garageError = error.message; draw(); }
        return;
      }
      if (load !== loads) return;
      Object.assign(garages, { a: ga.tanks ?? [], b: gb.tanks ?? [] });
      draw();
    } catch (error) {
      if (load !== loads || (keptA && keptB)) return;
      status.textContent = error.message;
      result.replaceChildren();
    } finally {
      if (load === loads) result.classList.remove("compare--loading");
    }
  }

  function playerHead(player, side) {
    const head = make("div", `compare-player compare-player--${side}`);
    const name = make("a", "compare-name", player.nickname);
    name.href = `../?player=${encodeURIComponent(player.nickname)}`;
    head.appendChild(name);
    if (player.clan?.tag) head.appendChild(make("span", "compare-clan", `[${player.clan.tag}]`));
    const wn8 = make("span", "compare-wn8", player.wn8 == null ? "WN8 –" : `WN8 ${number(player.wn8)}`);
    wn8.style.color = wn8Colour(player.wn8);
    head.appendChild(wn8);
    return head;
  }

  function draw() {
    const { a, b } = players;
    if (!a || !b) return;
    document.title = `${a.nickname} vs ${b.nickname} − Compare | Spotted`;
    let winsA = 0;
    let winsB = 0;

    const table = make("div", "compare-table");
    for (const [label, read, show] of ROWS) {
      const va = read(a);
      const vb = read(b);
      const most = Math.max(va, vb) || 1;
      const tie = show(va) === show(vb);   // the same as shown: nobody's better
      if (!tie && va > vb) winsA++;
      if (!tie && vb > va) winsB++;
      const row = make("div", "compare-row");
      const side = (value, other, which) => {
        const cell = make("div", `compare-cell compare-cell--${which}${!tie && value > other ? " compare-cell--best" : ""}`);
        const bar = make("span", "compare-bar");
        bar.style.width = `${(value / most) * 100}%`;
        cell.append(make("span", "compare-value", show(value)), bar);
        return cell;
      };
      row.append(side(va, vb, "a"), make("div", "compare-label", label), side(vb, va, "b"));
      table.appendChild(row);
    }

    const score = make("p", "compare-score");
    const leader = winsA === winsB ? "It's a draw" : `${winsA > winsB ? a.nickname : b.nickname} wins`;
    score.append(make("strong", "", leader), ` · ${winsA} rows to ${winsB}`);

    const top = make("div", "compare-top");
    top.append(playerHead(a, "a"), make("span", "compare-vs", "vs"), playerHead(b, "b"));

    const actions = make("div", "compare-actions");
    const copy = make("button", "page-button", "Copy link");
    copy.type = "button";
    copy.addEventListener("click", async () => {
      const link = new URL(location.href);
      link.search = new URLSearchParams({ a: a.nickname, b: b.nickname });
      try { await navigator.clipboard.writeText(link.href); copy.textContent = "Link copied"; } catch { copy.textContent = "Couldn't copy"; }
      setTimeout(() => { copy.textContent = "Copy link"; }, 2000);
    });
    const swap = make("button", "page-button", "Swap sides");
    swap.type = "button";
    swap.addEventListener("click", () => {
      [names.a, names.b] = [names.b, names.a];
      [players.a, players.b] = [players.b, players.a];
      [garages.a, garages.b] = [garages.b, garages.a];
      finderA.input.value = names.a;
      finderB.input.value = names.b;
      draw();
      load();   // anything still on its way was for the other sides
    });
    actions.append(copy, swap);

    const older = [a, b].reduce((x, y) => ((Number(y.at) || 0) < (Number(x.at) || 0) ? y : x));
    const fresh = make("p", "compare-fresh");
    fresh.appendChild(S.makeFreshness(older, load, 300));
    result.replaceChildren(top, score, fresh, table, actions, common());
  }

  /** The tanks both have played, most played (together) first. */
  function common() {
    const section = make("section", "compare-common");
    const title = make("h2", "section-title", "Tanks you both play");
    section.appendChild(title);
    if (!garages.a || !garages.b) {
      section.appendChild(make("p", "page-note", garageError || "Loading both garages…"));
      return section;
    }
    const theirs = new Map(garages.b.map((tank) => [tank.id, tank]));
    const both = garages.a.filter((tank) => theirs.has(tank.id))
      .map((tank) => ({ tank, a: tank, b: theirs.get(tank.id) }))
      .sort((x, y) => (y.a.battles + y.b.battles) - (x.a.battles + x.b.battles));
    title.textContent = `Tanks you both play (${number(both.length)})`;
    if (!both.length) {
      section.appendChild(make("p", "page-note", "No tank in common yet."));
      return section;
    }
    const wrap = make("div", "table-wrap");
    const table = make("table", "members-table compare-tanks");
    const { a, b } = players;
    table.innerHTML = `<thead><tr><th>Tank</th>
      <th class="num"></th><th class="num">Battles</th><th class="num">Win rate</th><th class="num">Avg damage</th><th class="num">WN8</th>
      <th class="num"></th><th class="num">Battles</th><th class="num">Win rate</th><th class="num">Avg damage</th><th class="num">WN8</th></tr></thead>`;
    const headCells = table.querySelectorAll("thead th:empty");
    headCells[0].textContent = a.nickname;
    headCells[1].textContent = b.nickname;
    headCells[0].className = headCells[1].className = "compare-tanks-who";
    const body = make("tbody");
    const cells = (mine, theirsToo) => {
      const out = [];
      const wr = per(mine.wins, mine.battles) * 100;
      const dmg = per(mine.damage, mine.battles);
      const otherWr = per(theirsToo.wins, theirsToo.battles) * 100;
      const otherDmg = per(theirsToo.damage, theirsToo.battles);
      out.push(make("td", "compare-tanks-who"));
      out.push(make("td", "num", number(mine.battles)));
      const winCell = make("td", `num${wr > otherWr && wr.toFixed(1) !== otherWr.toFixed(1) ? " compare-tanks-best" : ""}`, `${wr.toFixed(1)}%`);
      winCell.style.color = winColour(wr);
      out.push(winCell);
      out.push(make("td", `num${dmg > otherDmg && number(dmg) !== number(otherDmg) ? " compare-tanks-best" : ""}`, number(dmg)));
      const wn8 = make("td", "num", mine.wn8 == null ? "–" : number(mine.wn8));
      wn8.style.color = wn8Colour(mine.wn8);
      out.push(wn8);
      return out;
    };
    const rows = both.map(({ tank, a: ta, b: tb }) => {
      const row = make("tr");
      const name = make("td", `compare-tank${tank.premium ? " compare-tank--premium" : ""}`);
      name.append(make("span", "compare-tank-tier", ROMAN[tank.tier] ?? ""), tank.name);
      row.append(name, ...cells(ta, tb), ...cells(tb, ta));
      return row;
    });
    body.append(...rows.slice(0, COMMON_SHOWN));
    table.appendChild(body);
    wrap.appendChild(table);
    section.appendChild(wrap);
    if (rows.length > COMMON_SHOWN) {
      const more = make("button", "page-button compare-more", `Show all ${number(rows.length)}`);
      more.type = "button";
      more.addEventListener("click", () => { body.append(...rows.slice(COMMON_SHOWN)); more.remove(); });
      section.appendChild(more);
    }
    return section;
  }

  load();
})();
