/* Spotted (spotted.sylent.eu): wrapped.js, the Wrapped subpage (wrapped/index.html)
   A player's whole World of Tanks career as slides, like a year-in-review: battles and time, damage,
   kills and spots, win rate and WN8, favourite tank, top tanks, best tank, nations and types, marks
   and mastery, the garage, and a summary. Wargaming's API only has lifetime totals, so it's the whole
   career, not one year. From the helper (worker/wot.js): /player and /garage.

   The slides move on by themselves (paused while the pointer is on them); click the right or left
   side, or use the arrow keys, to go forward or back. It opens with the player last looked up anywhere
   on Spotted (and follows a new one looked up in another tab); ?player=Name in the address (a shared
   link) picks someone else. */

(() => {
  "use strict";

  const API = String(window.WOT_API || "").replace(/\/+$/, "");
  const NICKNAME = /^[\w-]{3,24}$/;
  const RECENT_KEY = "wot.recent";   // the players looked up on Spotted, newest first (shared by every page)
  const SLIDE_MS = 7000;
  const MINUTES_PER_BATTLE = 5;      // for "time in battle": a rough average
  const BEST_MIN_BATTLES = 30;       // "best tank" needs at least this many battles in it

  const app = document.getElementById("app");

  // --- Small helpers -----------------------------------------------------------------------------------

  function make(tag, className = "", text = "") {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== "") element.textContent = text;
    return element;
  }
  const numberFormat = new Intl.NumberFormat();
  const number = (value) => numberFormat.format(Math.round(value));
  const per = (total, battles) => (battles ? total / battles : 0);
  const percent = (value, digits = 1) => `${value.toFixed(digits)}%`;
  const safeImage = (src) => {
    const secure = String(src ?? "").replace(/^http:\/\//, "https://");
    return /^https:\/\/([\w-]+\.)*(wgcdn\.co|worldoftanks\.eu|wargaming\.net)\//.test(secure) ? secure : "";
  };
  // Asking the helper (js/shared.js): answers kept in this browser stand in when Wargaming doesn't answer.
  const S = window.Spotted;
  const ask = S.ask;

  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  // --- Names and colours --------------------------------------------------------------------------------

  const NATIONS = {
    ussr: "USSR", germany: "Germany", usa: "USA", china: "China", france: "France", uk: "UK",
    japan: "Japan", czech: "Czechoslovakia", sweden: "Sweden", poland: "Poland", italy: "Italy",
  };
  const TYPES = { lightTank: "Light tanks", mediumTank: "Medium tanks", heavyTank: "Heavy tanks", "AT-SPG": "Tank destroyers", SPG: "Artillery" };
  const TYPE_ONE = { lightTank: "light tank", mediumTank: "medium tank", heavyTank: "heavy tank", "AT-SPG": "tank destroyer", SPG: "artillery" };
  const ROMAN = ["", "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI"];
  const WN8_TIERS = [
    [0, "Beginner", "#9a9a9a"], [300, "Basic", "#d9534f"], [450, "Below average", "#f0883e"],
    [650, "Average", "#e6c84a"], [900, "Good", "#7ccf5a"], [1200, "Very good", "#3fb950"],
    [1600, "Great", "#4aa8ff"], [2000, "Unicum", "#b07cf5"], [2450, "Super unicum", "#d65cff"],
  ];
  const WIN_TIERS = [[0, "#d9534f"], [46, "#f0883e"], [48, "#e6c84a"], [50, "#7ccf5a"], [52, "#3fb950"], [55, "#4aa8ff"], [60, "#b07cf5"]];
  const tierOf = (tiers, value) => tiers.filter((tier) => value >= tier[0]).at(-1) ?? tiers[0];
  // Each slide's glow, in turn.
  const HUES = ["#e6b450", "#d9534f", "#4aa8ff", "#3fb950", "#b07cf5", "#f0883e", "#e6b450", "#4aa8ff", "#d65cff", "#3fb950", "#f0883e", "#e6b450"];

  // --- Choosing the player ------------------------------------------------------------------------------

  const head = make("header", "spin-head");
  head.append(make("h1", "spin-title", "Wrapped"),
    make("p", "spin-lead", "Your World of Tanks career, from the first battle to today, in a few slides."));
  const form = make("form", "finder spin-player");
  form.setAttribute("role", "search");
  const input = make("input", "input finder-input");
  input.type = "search";
  input.placeholder = "Your nickname (EU server)";
  input.setAttribute("aria-label", "Your World of Tanks nickname (EU server)");
  input.spellcheck = false;
  input.maxLength = 24;
  const go = make("button", "finder-button", "Unwrap");
  go.type = "submit";
  const box = make("div", "finder-box");
  box.appendChild(input);
  form.append(box, go);
  const status = make("p", "spin-status");
  const stage = make("section", "wrap");
  stage.hidden = true;
  app.replaceChildren(head, form, status, stage);

  const fromAddress = new URLSearchParams(location.search).get("player")?.trim();
  let recent = "";
  try { recent = JSON.parse(localStorage.getItem(RECENT_KEY))?.[0]?.nickname ?? ""; } catch { /* fine */ }
  input.value = (fromAddress && NICKNAME.test(fromAddress) ? fromAddress : "") || recent;

  let current = "";   // whose career is showing

  // Keep up with the player looked up elsewhere on Spotted: in another tab (the shared list changes),
  // or after coming back here with Back (the page is shown again as it was).
  const latest = () => {
    try { return JSON.parse(localStorage.getItem(RECENT_KEY))?.[0]?.nickname ?? ""; } catch { return ""; }
  };
  const followPlayer = () => {
    const name = latest();
    if (NICKNAME.test(name) && name.toLowerCase() !== String(current).toLowerCase() && true) {
      input.value = name;
      load(name);
    }
  };
  window.addEventListener("storage", (event) => { if (event.key === RECENT_KEY) followPlayer(); });
  window.addEventListener("pageshow", (event) => { if (event.persisted) followPlayer(); });

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const name = input.value.trim();
    if (!NICKNAME.test(name)) { input.focus(); return; }
    load(name);
  });

  /** Put the player at the top of the shared "recent players" list (wot.recent, newest first): every
      page (Stats, Spin, Wrapped) opens with whoever is on top, so a name typed on one carries over. */
  function rememberPlayer(player) {
    let recent = [];
    try { recent = JSON.parse(localStorage.getItem(RECENT_KEY)) ?? []; } catch { /* fine */ }
    const entry = { nickname: player.nickname, accountId: player.accountId };
    recent = [entry, ...recent.filter((item) => item?.nickname && item.accountId !== entry.accountId)].slice(0, 8);
    try { localStorage.setItem(RECENT_KEY, JSON.stringify(recent)); } catch { /* fine */ }
  }

  async function load(name, fresh = false) {
    if (!API) { status.textContent = "The helper isn't set up yet (js/config.js)."; return; }
    go.disabled = true;
    // Kept from last time: unwrapped at once (fetched again quietly, for next time).
    const keptPlayer = fresh ? null : S.peek("/player", { name });
    // (Only if it's from the last hour: a career wrapped from old numbers would be a let-down.)
    const recentEnough = keptPlayer && Date.now() / 1000 - (Number(keptPlayer.at) || 0) < 3600;
    const keptGarage = recentEnough ? S.peek("/garage", { account: keptPlayer.accountId }) : null;
    if (!keptGarage) status.textContent = `Unwrapping ${name}'s career…`;
    else ask("/player", { name }).then((p) => ask("/garage", { account: p.accountId })).catch(() => {});
    try {
      const player = keptGarage ? keptPlayer : await ask("/player", { name });
      const { tanks } = keptGarage ?? await ask("/garage", { account: player.accountId });
      const played = (tanks ?? []).filter((tank) => tank.battles > 0);
      if (!player.stats?.battles || !played.length) throw new Error(`${player.nickname} hasn't played any random battles yet.`);
      current = player.nickname;
      document.title = `${player.nickname} − Wrapped | Spotted`;
      input.value = player.nickname;
      rememberPlayer(player);
      status.replaceChildren(S.makeFreshness(player, () => load(player.nickname, true), 300));
      show(slides(player, played));
    } catch (error) {
      status.textContent = error.message;
    } finally {
      go.disabled = false;
    }
  }

  // --- The slides ---------------------------------------------------------------------------------------

  /** A big number that counts up when its slide comes up. */
  function big(value, format = number, className = "") {
    const element = make("span", `wrap-big ${className}`.trim(), format(0));
    element.dataset.to = String(value);
    element.countUp = () => {
      if (reduceMotion) { element.textContent = format(value); return; }
      const start = performance.now();
      const step = (now) => {
        const t = Math.min(1, (now - start) / 1400);
        element.textContent = format(value * (1 - (1 - t) ** 3));
        if (t < 1 && element.isConnected) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    };
    return element;
  }
  const line = (text, className = "wrap-line") => make("p", className, text);
  function tankPicture(tank, className = "wrap-tank") {
    const src = safeImage(tank.image);
    if (!src) return make("div", className);
    const image = make("img", className);
    image.src = src;
    image.alt = "";
    return image;
  }
  /** Bars: [label, value, share 0–1, colour?]. */
  function bars(rows) {
    const list = make("ol", "wrap-bars");
    for (const [label, value, share, colour] of rows) {
      const item = make("li");
      const top = make("div", "wrap-bar-top");
      top.append(make("span", "", label), make("span", "wrap-bar-value", value));
      const track = make("div", "wrap-bar");
      const fill = make("span");
      fill.style.setProperty("--share", String(Math.max(0.02, share)));
      if (colour) fill.style.background = colour;
      track.appendChild(fill);
      item.append(top, track);
      list.appendChild(item);
    }
    return list;
  }

  function slides(player, tanks) {
    const s = player.stats;
    const out = [];
    const add = (kicker, ...content) => {
      const slide = make("div", "wrap-slide");
      slide.append(make("p", "wrap-kicker", kicker), ...content);
      out.push(slide);
      return slide;
    };
    const years = player.created ? Math.max(0, (Date.now() / 1000 - player.created) / (365.25 * 86400)) : 0;
    const since = player.created ? new Date(player.created * 1000).getFullYear() : null;
    const byBattles = [...tanks].sort((a, b) => b.battles - a.battles);
    const favourite = byBattles[0];
    const winRate = per(s.wins, s.battles) * 100;

    // 1. Hello.
    add("Spotted Wrapped",
      make("h2", "wrap-title", player.nickname),
      line(since ? `On the battlefield since ${since}. ${years >= 1 ? `That's ${Math.floor(years)} year${Math.floor(years) === 1 ? "" : "s"} of tanking.` : "Still fresh."}` : "Let's look back at your career."),
      line("Ready? Click, tap or press → to go on.", "wrap-hint"));

    // 2. Battles and time.
    const hours = (s.battles * MINUTES_PER_BATTLE) / 60;
    add("Battles",
      big(s.battles),
      line(`random battles fought. At about ${MINUTES_PER_BATTLE} minutes each, that's roughly`),
      make("p", "wrap-medium", `${number(hours)} hours`),
      line(hours >= 48 ? `or ${number(hours / 24)} whole days in battle.` : "spent in battle."));

    // 3. Damage.
    add("Damage",
      big(s.damage),
      line("damage dealt. That's enough to knock out"),
      make("p", "wrap-medium", `${number(s.damage / 2000)} tier X tanks`),
      line(`at about 2,000 hit points each. Your best single battle: ${number(s.maxDamage)} damage.`));

    // 4. Kills and spots.
    add("Hunting",
      big(s.frags),
      line(`tanks destroyed: ${per(s.frags, s.battles).toFixed(2)} a battle, ${number(s.maxFrags)} in your best one.`),
      make("p", "wrap-medium", `${number(s.spotted)} spotted`),
      line(`for your team, ${per(s.spotted, s.battles).toFixed(2)} a battle. You survived ${percent(per(s.survived, s.battles) * 100)} of your battles.`));

    // 5. Win rate and WN8.
    const wn8Tier = player.wn8 == null ? null : tierOf(WN8_TIERS, player.wn8);
    const rating = add("How you did",
      big(winRate, (value) => percent(value, 2), "wrap-big--colour"),
      line(`win rate: ${number(s.wins)} wins, ${number(s.losses)} losses and ${number(s.draws)} draws.`));
    rating.querySelector(".wrap-big").style.color = tierOf(WIN_TIERS, winRate)[1];
    if (wn8Tier) {
      const wn8 = make("p", "wrap-medium", `${number(player.wn8)} WN8`);
      wn8.style.color = wn8Tier[2];
      rating.append(wn8, line(`${wn8Tier[1]}.${player.rating ? ` Personal rating ${number(player.rating)}.` : ""}`));
    }

    // 6. Favourite tank.
    const favouriteWin = per(favourite.wins, favourite.battles) * 100;
    const fav = add("Your favourite tank",
      tankPicture(favourite),
      make("h2", "wrap-title wrap-title--tank", favourite.name),
      line(`Tier ${ROMAN[favourite.tier] ?? favourite.tier} ${TYPE_ONE[favourite.type] ?? ""}, ${NATIONS[favourite.nation] ?? favourite.nation}.`),
      make("p", "wrap-medium", `${number(favourite.battles)} battles`),
      line(`${percent(per(favourite.battles, s.battles) * 100)} of everything you played, at ${percent(favouriteWin)} wins and ${number(per(favourite.damage, favourite.battles))} damage a battle.`));
    if (favourite.premium) fav.querySelector(".wrap-title").classList.add("wrap-title--premium");

    // 7. Top five.
    const top = byBattles.slice(0, 5);
    add("Most played",
      bars(top.map((tank) => [`${ROMAN[tank.tier] ?? ""} ${tank.name}`, `${number(tank.battles)} battles`, tank.battles / top[0].battles])));

    // 8. Best tank: highest WN8 with enough battles in it.
    const rated = tanks.filter((tank) => tank.wn8 != null);
    const best = [...rated.filter((tank) => tank.battles >= BEST_MIN_BATTLES)].sort((a, b) => b.wn8 - a.wn8)[0]
      ?? [...rated.filter((tank) => tank.battles >= 10)].sort((a, b) => b.wn8 - a.wn8)[0];
    if (best) {
      const bestTier = tierOf(WN8_TIERS, best.wn8);
      const slide = add("Where you shine",
        tankPicture(best),
        make("h2", "wrap-title wrap-title--tank", best.name),
        make("p", "wrap-medium", `${number(best.wn8)} WN8`),
        line(`${bestTier[1]} over ${number(best.battles)} battles, ${percent(per(best.wins, best.battles) * 100)} wins. Your best tank.`));
      slide.querySelector(".wrap-medium").style.color = bestTier[2];
    }

    // 9. Nations and types.
    const share = (key, names) => {
      const totals = {};
      for (const tank of tanks) totals[tank[key]] = (totals[tank[key]] ?? 0) + tank.battles;
      return Object.entries(totals).sort((a, b) => b[1] - a[1]).map(([id, battles]) => [names[id] ?? id, battles]);
    };
    const nations = share("nation", NATIONS);
    const types = share("type", TYPES);
    const all = tanks.reduce((total, tank) => total + tank.battles, 0);
    add("Where your heart is",
      make("p", "wrap-medium", nations[0][0]),
      line(`is your nation: ${percent(per(nations[0][1], all) * 100)} of your battles.`),
      bars(nations.slice(0, 5).map(([name, battles]) => [name, percent(per(battles, all) * 100), battles / nations[0][1]])));
    add("Your style",
      make("p", "wrap-medium", types[0][0]),
      line(`are what you play most: ${percent(per(types[0][1], all) * 100)} of your battles.`),
      bars(types.map(([name, battles]) => [name, percent(per(battles, all) * 100), battles / types[0][1]])));

    // 10. Marks and mastery.
    const marks = [0, 0, 0, 0];
    for (const tank of tanks) marks[tank.marks] = (marks[tank.marks] ?? 0) + 1;
    const aces = tanks.filter((tank) => tank.mastery === 4).length;
    const markSlide = add("Marks and mastery",
      big(aces),
      line(`Ace Tanker badge${aces === 1 ? "" : "s"}, and marks of excellence on ${number(marks[1] + marks[2] + marks[3])} tanks:`));
    const markRow = make("div", "wrap-marks");
    for (const count of [3, 2, 1]) {
      const item = make("div", "wrap-mark");
      const stripes = make("span", "marks");
      for (let i = 1; i <= 3; i++) stripes.appendChild(make("span", `mark${i <= count ? " mark--on" : ""}`));
      item.append(stripes, make("span", "wrap-mark-count", number(marks[count])), make("span", "wrap-mark-label", `${count} mark${count === 1 ? "" : "s"}`));
      markRow.appendChild(item);
    }
    markSlide.appendChild(markRow);
    const threeMarks = tanks.filter((tank) => tank.marks === 3).sort((a, b) => b.tier - a.tier || b.battles - a.battles);
    if (threeMarks.length) markSlide.appendChild(line(`Three marks on: ${threeMarks.slice(0, 4).map((tank) => tank.name).join(", ")}${threeMarks.length > 4 ? ` and ${threeMarks.length - 4} more` : ""}.`));

    // 11. The garage.
    const tierTen = tanks.filter((tank) => tank.tier === 10).length;
    const premiums = tanks.filter((tank) => tank.premium).length;
    add("The garage",
      big(tanks.length),
      line("different tanks played."),
      make("p", "wrap-medium", `${number(tierTen)} at tier X`),
      line(`and ${number(premiums)} premium tank${premiums === 1 ? "" : "s"} among them.`));

    // 12. Summary.
    const summary = add("That's a wrap",
      make("h2", "wrap-title", player.nickname));
    const grid = make("dl", "wrap-summary");
    const cell = (label, value, colour) => {
      const item = make("div");
      const dd = make("dd", "", value);
      if (colour) dd.style.color = colour;
      item.append(make("dt", "", label), dd);
      grid.appendChild(item);
    };
    cell("Battles", number(s.battles));
    cell("Win rate", percent(winRate, 2), tierOf(WIN_TIERS, winRate)[1]);
    cell("WN8", player.wn8 == null ? "–" : number(player.wn8), wn8Tier?.[2]);
    cell("Damage", number(s.damage));
    cell("Kills", number(s.frags));
    cell("Favourite", favourite.short || favourite.name);
    cell("Best tank", best ? best.short || best.name : "–");
    cell("Aces", number(aces));
    summary.appendChild(grid);
    const actions = make("div", "wrap-actions");
    const copy = make("button", "finder-button", "Copy link");
    copy.type = "button";
    copy.addEventListener("click", async (event) => {
      event.stopPropagation();
      try {
        // A link to this player's Wrapped (the address itself stays plain, so the next visit opens
        // whoever was looked up last).
        const link = new URL(location.href);
        link.search = new URLSearchParams({ player: player.nickname }).toString();
        await navigator.clipboard.writeText(link.href);
        copy.textContent = "Link copied";
      } catch {
        copy.textContent = "Couldn't copy";
      }
      setTimeout(() => { copy.textContent = "Copy link"; }, 2000);
    });
    const again = make("button", "spin-skip", "Watch again");
    again.type = "button";
    again.addEventListener("click", (event) => { event.stopPropagation(); goTo(0); });
    actions.append(copy, again);
    summary.appendChild(actions);

    out.forEach((slide, i) => slide.style.setProperty("--hue", HUES[i % HUES.length]));
    return out;
  }

  // --- Playing them -------------------------------------------------------------------------------------

  let list = [];
  let index = 0;
  let timer = 0;
  let paused = false;
  let left = SLIDE_MS;   // what's left of this slide's time
  let started = 0;
  const progress = make("div", "wrap-progress");
  const frame = make("div", "wrap-frame");
  const back = make("button", "wrap-nav wrap-nav--back", "‹");
  back.type = "button";
  back.setAttribute("aria-label", "Previous slide");
  const next = make("button", "wrap-nav wrap-nav--next", "›");
  next.type = "button";
  next.setAttribute("aria-label", "Next slide");
  const counter = make("p", "wrap-counter");
  stage.append(progress, frame, back, next, counter);
  back.addEventListener("click", (event) => { event.stopPropagation(); goTo(index - 1); });
  next.addEventListener("click", (event) => { event.stopPropagation(); goTo(index + 1); });
  // Click the left third to go back, anywhere else to go on.
  frame.addEventListener("click", (event) => {
    const rect = frame.getBoundingClientRect();
    goTo(event.clientX - rect.left < rect.width / 3 ? index - 1 : index + 1);
  });
  // Paused while the pointer is on the slides (the progress bar too), carrying on where it stopped.
  stage.addEventListener("pointerenter", () => {
    if (paused) return;
    paused = true;
    clearTimeout(timer);
    left = Math.max(0, left - (performance.now() - started));
    stage.classList.add("wrap--paused");
  });
  stage.addEventListener("pointerleave", () => {
    paused = false;
    stage.classList.remove("wrap--paused");
    schedule();
  });
  document.addEventListener("keydown", (event) => {
    if (stage.hidden || event.target.closest?.("input, select, textarea")) return;
    if (event.key === "ArrowRight" || event.key === " ") { event.preventDefault(); goTo(index + 1); }
    if (event.key === "ArrowLeft") { event.preventDefault(); goTo(index - 1); }
  });

  function show(slides) {
    list = slides;
    progress.replaceChildren(...list.map(() => make("span", "wrap-progress-bar")));
    stage.hidden = false;
    goTo(0);
  }

  function goTo(i) {
    if (!list.length) return;
    index = Math.max(0, Math.min(list.length - 1, i));
    const slide = list[index];
    frame.replaceChildren(slide);
    frame.style.setProperty("--hue", slide.style.getPropertyValue("--hue"));
    slide.classList.remove("wrap-slide--in");
    void slide.offsetWidth;   // restart the entrance animation
    slide.classList.add("wrap-slide--in");
    slide.querySelectorAll(".wrap-big").forEach((element) => element.countUp?.());
    [...progress.children].forEach((bar, n) => {
      bar.classList.toggle("wrap-progress-bar--done", n < index);
      bar.classList.toggle("wrap-progress-bar--now", n === index);
      bar.style.setProperty("--slide-ms", `${SLIDE_MS}ms`);
    });
    back.disabled = index === 0;
    next.disabled = index === list.length - 1;
    counter.textContent = `${index + 1} / ${list.length}`;
    left = SLIDE_MS;
    schedule();
  }

  function schedule() {
    clearTimeout(timer);
    started = performance.now();
    if (paused || index >= list.length - 1) return;
    timer = setTimeout(() => goTo(index + 1), left);
  }

  if (NICKNAME.test(input.value)) load(input.value);
  else {
    status.textContent = "Type your nickname to unwrap your career.";
    input.focus();
  }
})();
