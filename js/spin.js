/* Spotted (spotted.sylent.eu): spin.js, the Spin subpage (spin/index.html)
   Spin the wheel and let it pick your next tank: a player's garage (from the helper, worker/wot.js),
   narrowed by tier, type, nation, battles and premium, on a wheel coloured by tank type. It lands on
   one at random (every tank on the wheel has the same chance) and shows it with the player's numbers.

   Modes: any tank; hard (only the player's worst tanks by WN8, with a damage target to beat); mark hunt
   (tier V+ tanks without three marks where the player does best, with a damage target to aim for).
   Platoon: up to two mates; the wheel then holds only tanks everyone has played, and the result shows
   everyone's numbers in it. Recent results can be left off the wheel (remembered per player). Sound: a
   tick as each slice passes the pointer and a chime when it lands (off until turned on).
   Keys: Space spins (and skips while spinning), Esc skips, H changes mode, M turns the sound on or off.

   The tank under the pointer is always named above the wheel, and hovering a slice names it too.
   "Not this one" takes a tank off the wheel until the page is reloaded; "Copy result" copies a line to
   paste anywhere. Whose garage, the filters, the mode, the platoon and the sound are remembered in this
   browser. The garage is the player last looked up anywhere on Spotted; ?player=Name in the address picks
   someone else. */

(() => {
  "use strict";

  const S = window.Spotted;
  const { make, number, per, memory, safeImage, ask, NICKNAME } = S;
  const SETTINGS_KEY = "spin.settings";
  const HISTORY_KEY = "spin.history";   // { account id: [tank ids, newest first] }: for "leave off recent results"
  const SPIN_MS = 8000;
  const MIN_LABEL_PX = 9;               // names on the slices only when a slice is at least this wide there
  const MATES_MAX = 2;
  const HISTORY_MAX = 20;
  // Hard mode and mark hunt keep a quarter of what the filters leave, at least 5, at most 30.
  const MODE_SHARE = 0.25;
  const MODE_MIN = 5;
  const MODE_MAX = 30;
  const MODES = {
    any: { name: "Any tank", about: "Every tank the filters leave." },
    hard: { name: "Hard", about: "Only your worst tanks (lowest WN8, 10+ battles), with a target to beat.", battles: 10 },
    marks: { name: "Mark hunt", about: "Tier V+ tanks without three marks where you do best (WN8, 20+ battles).", battles: 20 },
  };

  const app = document.getElementById("app");

  // --- Names and colours --------------------------------------------------------------------------------

  const NATIONS = S.NATIONS;
  // Each type's colours on the wheel: its main colour (the legend, the filters, the readout), the one
  // every other slice takes, and the names' colour on them. Two palettes to choose from (WHEEL_PALETTE):
  //   fire  coolors.co/palette/03071e-370617-6a040f-9d0208-d00000-dc2f02-e85d04-f48c06-faa307-ffba08
  //   grey  coolors.co/palette/000000-111111-232323-343434-464646-575757-696969-7a7a7a
  const WHEEL_PALETTE = "grey";
  const DARK_TEXT = "rgba(3, 7, 30, 0.88)";
  const LIGHT_TEXT = "rgba(255, 255, 255, 0.92)";
  const PALETTES = {
    fire: {
      lightTank: ["#ffba08", "#faa307", DARK_TEXT],
      mediumTank: ["#f48c06", "#e85d04", DARK_TEXT],
      "AT-SPG": ["#dc2f02", "#d00000", LIGHT_TEXT],
      heavyTank: ["#9d0208", "#6a040f", LIGHT_TEXT],
      SPG: ["#370617", "#03071e", LIGHT_TEXT],
    },
    grey: {
      lightTank: ["#7a7a7a", "#696969", LIGHT_TEXT],
      mediumTank: ["#696969", "#575757", LIGHT_TEXT],
      "AT-SPG": ["#575757", "#464646", LIGHT_TEXT],
      heavyTank: ["#464646", "#343434", LIGHT_TEXT],
      SPG: ["#343434", "#232323", LIGHT_TEXT],
    },
  };
  const TYPES = [
    ["lightTank", "Light"], ["mediumTank", "Medium"], ["heavyTank", "Heavy"], ["AT-SPG", "Tank destroyer"], ["SPG", "Artillery"],
  ].map(([id, name]) => [id, name, ...PALETTES[WHEEL_PALETTE][id]]);
  const typeOf = (id) => TYPES.find(([type]) => type === id) ?? ["", id || "Tank", "#3a3a3a", "#454545", LIGHT_TEXT];
  const ROMAN = S.ROMAN;
  const MASTERY = { 4: "Ace Tanker", 3: "1st Class", 2: "2nd Class", 1: "3rd Class" };

  // --- State --------------------------------------------------------------------------------------------

  const DEFAULTS = { player: "", tiers: [], types: [], nation: "all", minBattles: 0, premium: "any", mode: "any", avoid: 0, platoon: [], sound: false };
  const settings = { ...DEFAULTS, ...memory.get(SETTINGS_KEY, {}) };
  if (settings.hard) settings.mode = "hard";   // the earlier hard mode switch
  delete settings.hard;
  if (!MODES[settings.mode]) settings.mode = "any";
  settings.platoon = (Array.isArray(settings.platoon) ? settings.platoon : []).filter((name) => NICKNAME.test(name)).slice(0, MATES_MAX);
  // Whose garage: the address's ?player=, else the player last looked up anywhere on Spotted.
  const fromAddress = new URLSearchParams(location.search).get("player")?.trim();
  settings.player = (fromAddress && NICKNAME.test(fromAddress) ? fromAddress : "") || S.latest() || settings.player || "";
  const save = () => memory.set(SETTINGS_KEY, settings);

  let accountId = 0;
  let garage = [];          // every tank the player has played
  let mates = [];           // the platoon: [{ nickname, tanks: Map(id → numbers) }]
  let absent = [];          // mates whose garage couldn't be loaded now: still in the platoon next time
  let skipped = new Set();  // "Not this one": off the wheel until the page is reloaded
  let onWheel = [];         // the tanks on the wheel now, in slice order
  let ranked = [];          // hard mode / mark hunt: every tank that could count, in order
  let rotation = 0;         // the wheel's turn, in degrees (only ever grows)
  let spinning = false;
  let outdated = false;     // the wheel needs making again before the next spin

  // --- The page -----------------------------------------------------------------------------------------

  const head = make("header", "spin-head");
  head.append(make("h1", "spin-title", "Spin"),
    make("p", "spin-lead", "Can't decide what to play? Load your garage, narrow it down, and let the wheel pick."));

  const form = S.makeFinder({ button: "Load garage", placeholder: "Your nickname (EU server)", value: settings.player, className: "spin-player", choose: (name) => load(name) });
  const input = form.input;
  const loadButton = form.button;

  const status = make("p", "spin-status");
  const body = make("div", "spin-body");
  const filters = make("section", "spin-filters");
  const stage = make("section", "spin-stage");
  body.append(filters, stage);
  body.hidden = true;
  app.replaceChildren(head, form, status, body);

  // Keep up with the player looked up elsewhere on Spotted.
  S.followPlayer((name) => {
    if (name.toLowerCase() !== String(settings.player).toLowerCase() && !spinning) {
      input.value = name;
      load(name);
    }
  });

  // --- The filters --------------------------------------------------------------------------------------

  /** A row of on/off chips; none on means "all". */
  function chips(label, options, key) {
    const group = make("fieldset", "spin-group");
    group.appendChild(make("legend", "spin-label", label));
    const row = make("div", "chips");
    for (const [value, text, colour] of options) {
      const chip = make("button", "chip", text);
      chip.type = "button";
      if (colour) chip.style.setProperty("--chip", colour);
      const sync = () => chip.setAttribute("aria-pressed", String(settings[key].includes(value)));
      chip.addEventListener("click", () => {
        settings[key] = settings[key].includes(value) ? settings[key].filter((item) => item !== value) : [...settings[key], value];
        sync();
        changed();
      });
      sync();
      row.appendChild(chip);
    }
    group.appendChild(row);
    return group;
  }

  function select(label, options, key, parse = String) {
    const group = make("label", "spin-group");
    group.appendChild(make("span", "spin-label", label));
    const element = make("select", "input");
    for (const [value, text] of options) element.appendChild(Object.assign(make("option", "", text), { value: String(value) }));
    element.value = String(settings[key]);
    if (element.value !== String(settings[key])) element.selectedIndex = 0;
    element.addEventListener("change", () => { settings[key] = parse(element.value); changed(); });
    group.appendChild(element);
    return group;
  }

  const count = make("p", "spin-count");
  const reset = make("button", "spin-reset", "Clear filters");
  reset.type = "button";
  reset.addEventListener("click", () => {
    Object.assign(settings, { ...DEFAULTS, player: settings.player, mode: settings.mode, platoon: settings.platoon, sound: settings.sound });
    skipped = new Set();
    drawFilters();
    changed();
  });

  // The mode: three buttons side by side, what the chosen one does under them.
  const modeBox = make("fieldset", "spin-group spin-modes");
  modeBox.appendChild(make("legend", "spin-label", "Mode"));
  const modeRow = make("div", "spin-mode-row");
  const modeAbout = make("p", "spin-mode-about");
  const modeButtons = Object.entries(MODES).map(([id, mode]) => {
    const button = make("button", `spin-mode spin-mode--${id}`, mode.name);
    button.type = "button";
    button.addEventListener("click", () => setMode(id));
    modeRow.appendChild(button);
    return [id, button];
  });
  modeBox.append(modeRow, modeAbout);
  function syncMode() {
    for (const [id, button] of modeButtons) button.setAttribute("aria-pressed", String(id === settings.mode));
    modeAbout.textContent = MODES[settings.mode].about;
    wheelBox.classList.toggle("wheel--hard", settings.mode === "hard");
    wheelBox.classList.toggle("wheel--marks", settings.mode === "marks");
  }
  function setMode(id) {
    if (spinning || !MODES[id]) return;
    settings.mode = id;
    syncMode();
    result.replaceChildren();
    changed();
  }

  // The platoon: the mates, each with ×, then a box to add one.
  const platoonBox = make("fieldset", "spin-group spin-platoon");
  const platoonNote = make("p", "spin-platoon-note");
  const mateFinder = S.makeFinder({ button: "Add", placeholder: "Add a platoon mate", className: "finder--small spin-mate-finder", choose: addMate });
  function drawPlatoon() {
    const list = make("div", "chips");
    for (const mate of mates) {
      const chip = make("button", "chip spin-mate", `${mate.nickname} ×`);
      chip.type = "button";
      chip.title = `Take ${mate.nickname} out of the platoon`;
      chip.setAttribute("aria-pressed", "true");
      chip.addEventListener("click", () => {
        mates = mates.filter((item) => item !== mate);
        syncPlatoon();
        drawPlatoon();
        result.replaceChildren();
        changed();
      });
      list.appendChild(chip);
    }
    mateFinder.hidden = mates.length >= MATES_MAX;
    platoonBox.replaceChildren(make("legend", "spin-label", "Platoon"), ...(mates.length ? [list] : []), mateFinder, platoonNote);
    if (!platoonNote.dataset.error) platoonNote.textContent = mates.length ? "Only tanks you all play." : "Add up to two mates: only tanks you all play.";
  }
  /** The platoon to remember: the mates here, then the ones that couldn't be loaded. */
  function syncPlatoon() {
    settings.platoon = [...mates.map((mate) => mate.nickname), ...absent].slice(0, MATES_MAX);
  }
  async function loadMate(name) {
    const build = (player, { tanks }) => ({ nickname: player.nickname, accountId: player.accountId,
      tanks: new Map((tanks ?? []).filter((tank) => tank.battles > 0).map((tank) => [tank.id, tank])) });
    // Kept from last time: straight away (and fetched again quietly, for next time).
    const keptPlayer = S.peek("/player", { name });
    const keptGarage = keptPlayer && S.peek("/garage", { account: keptPlayer.accountId });
    if (keptGarage) {
      ask("/player", { name }).then((player) => ask("/garage", { account: player.accountId })).catch(() => {});
      return build(keptPlayer, keptGarage);
    }
    const player = await ask("/player", { name });
    return build(player, await ask("/garage", { account: player.accountId }));
  }
  async function addMate(name) {
    const note = (text) => { platoonNote.dataset.error = text ? "1" : ""; platoonNote.textContent = text; };
    if (mates.length >= MATES_MAX) return;
    if (name.toLowerCase() === String(settings.player).toLowerCase() || mates.some((mate) => mate.nickname.toLowerCase() === name.toLowerCase())) {
      note(`${name} is already in.`);
      return;
    }
    note(`Loading ${name}…`);
    try {
      const mate = await loadMate(name);
      if (mates.length >= MATES_MAX || mate.accountId === accountId || mates.some((item) => item.accountId === mate.accountId)) { note(""); drawPlatoon(); return; }
      mates.push(mate);
      absent = absent.filter((item) => item.toLowerCase() !== mate.nickname.toLowerCase());
      syncPlatoon();
      mateFinder.input.value = "";
      note("");
      drawPlatoon();
      result.replaceChildren();
      changed();
    } catch (error) {
      note(error.message);
    }
  }

  function drawFilters() {
    syncMode();
    drawPlatoon();
    const nations = [...new Set(garage.map((tank) => tank.nation))].sort((a, b) => (NATIONS[a] ?? a).localeCompare(NATIONS[b] ?? b));
    filters.replaceChildren(
      modeBox,
      chips("Tier", ROMAN.slice(1, 12).map((roman, i) => [i + 1, roman]), "tiers"),
      chips("Type", TYPES.map(([id, name, colour]) => [id, name, colour]), "types"),
      select("Nation", [["all", "All nations"], ...nations.map((id) => [id, NATIONS[id] ?? id])], "nation"),
      select("Battles in it", [[0, "Any"], [1, "At least 1"], [10, "At least 10"], [50, "At least 50"], [100, "At least 100"], [250, "At least 250"]], "minBattles", Number),
      select("Premium", [["any", "Premium or not"], ["only", "Premiums only"], ["none", "No premiums"]], "premium"),
      select("Leave off recent results", [[0, "No, anything goes"], [3, "The last 3"], [5, "The last 5"], [10, "The last 10"]], "avoid", Number),
      platoonBox,
      count,
      reset,
    );
  }

  // --- What goes on the wheel ---------------------------------------------------------------------------

  const history = () => memory.get(HISTORY_KEY, {})[accountId] ?? [];
  function remember(tank) {
    const all = memory.get(HISTORY_KEY, {});
    all[accountId] = [tank.id, ...(all[accountId] ?? []).filter((id) => id !== tank.id)].slice(0, HISTORY_MAX);
    memory.set(HISTORY_KEY, all);
  }

  let recentNote = "";
  function matching() {
    const filtered = garage.filter((tank) =>
      !skipped.has(tank.id)
      && (!settings.tiers.length || settings.tiers.includes(tank.tier))
      && (!settings.types.length || settings.types.includes(tank.type))
      && (settings.nation === "all" || tank.nation === settings.nation)
      && tank.battles >= settings.minBattles
      && (settings.premium === "any" || (settings.premium === "only") === tank.premium)
      && mates.every((mate) => mate.tanks.has(tank.id)));
    const mode = MODES[settings.mode];
    if (settings.mode === "hard") {
      // Worst WN8 first. Tanks without WN8 (no expected values yet) can't be compared with it, so
      // they're left out; ranked by win rate instead only if too few have WN8.
      const played = filtered.filter((tank) => tank.battles >= mode.battles);
      const rated = played.filter((tank) => tank.wn8 != null);
      ranked = rated.length >= MODE_MIN ? rated.sort((a, b) => a.wn8 - b.wn8)
        : played.sort((a, b) => per(a.wins, a.battles) - per(b.wins, b.battles));
    } else if (settings.mode === "marks") {
      ranked = filtered.filter((tank) => tank.tier >= 5 && tank.marks < 3 && tank.battles >= mode.battles && tank.wn8 != null)
        .sort((a, b) => b.wn8 - a.wn8);
    } else {
      ranked = filtered;
    }
    const keep = settings.mode === "any" ? ranked.length
      : Math.min(ranked.length, MODE_MAX, Math.max(MODE_MIN, Math.ceil(ranked.length * MODE_SHARE)));
    // Recent results off; the next ones in line take their place. If nothing would be left, they stay.
    recentNote = "";
    if (settings.avoid) {
      const recent = new Set(history().slice(0, settings.avoid));
      const fresh = ranked.filter((tank) => !recent.has(tank.id));
      const off = ranked.length - fresh.length;
      if (fresh.length) {
        if (off) recentNote = ` · ${off} recent off`;
        return fresh.slice(0, keep);
      }
      if (off) recentNote = " · recent results back on (nothing else left)";
    }
    return ranked.slice(0, keep);
  }

  function changed() {
    save();
    if (spinning) { outdated = true; return; }   // the wheel changes before the next spin
    outdated = false;
    onWheel = shuffle(matching());
    const extra = `${skipped.size ? ` · ${skipped.size} skipped` : ""}${recentNote}`;
    const together = mates.length ? " you all play" : "";
    count.textContent = settings.mode === "hard"
      ? `Hard mode: ${number(onWheel.length)} of your worst${together} (${number(ranked.length)} rated tanks)${extra}`
      : settings.mode === "marks"
        ? `Mark hunt: ${number(onWheel.length)} best bets${together} (of ${number(ranked.length)} tanks)${extra}`
        : `${number(onWheel.length)} of ${number(garage.length)} tanks on the wheel${together ? `, ones you all play` : ""}${extra}`;
    drawWheel();
    spinButton.disabled = onWheel.length < 1;
  }

  /** The slices in random order, so the same tiers and types don't all sit together. */
  function shuffle(list) {
    const out = [...list];
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
  }

  // --- Sound --------------------------------------------------------------------------------------------

  let audio = null;
  let lastTick = 0;
  function sound() {
    if (!settings.sound) return null;
    try {
      audio ??= new (window.AudioContext || window.webkitAudioContext)();
      if (audio.state === "suspended") audio.resume();
      return audio;
    } catch {
      return null;
    }
  }
  function beep(ctx, { frequency, start = 0, length = 0.03, volume = 0.05, type = "triangle" }) {
    const at = ctx.currentTime + start;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(frequency, at);
    gain.gain.setValueAtTime(volume, at);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
    osc.connect(gain).connect(ctx.destination);
    osc.start(at);
    osc.stop(at + length + 0.02);
  }
  /** A slice passing the pointer: a short click (not more than one every 35 ms). */
  function tick() {
    const ctx = sound();
    const now = performance.now();
    if (!ctx || now - lastTick < 35) return;
    lastTick = now;
    beep(ctx, { frequency: 1500, length: 0.025, volume: 0.04 });
  }
  /** Landed: three rising notes (lower and darker in hard mode). */
  function chime() {
    const ctx = sound();
    if (!ctx) return;
    const notes = settings.mode === "hard" ? [330, 392, 466] : [523, 659, 784];
    notes.forEach((frequency, i) => beep(ctx, { frequency, start: i * 0.09, length: 0.35, volume: 0.06, type: "sine" }));
  }

  // --- The wheel ----------------------------------------------------------------------------------------

  const wheelBox = make("div", "wheel");
  const canvas = make("canvas", "wheel-canvas");
  canvas.setAttribute("role", "img");
  const pointer = make("div", "wheel-pointer");
  pointer.setAttribute("aria-hidden", "true");
  const spinButton = make("button", "wheel-spin", "Spin");
  spinButton.type = "button";
  // Spin; while it spins, the same button skips to the end.
  spinButton.addEventListener("click", () => (spinning ? finish() : spin()));
  const tip = make("div", "wheel-tip");
  tip.hidden = true;
  wheelBox.append(canvas, pointer, spinButton, tip);
  // Above the wheel: the tank under the pointer.
  const readout = make("div", "wheel-readout");
  readout.setAttribute("aria-live", "off");
  const readoutTier = make("span", "wheel-readout-tier");
  const readoutName = make("span", "wheel-readout-name");
  readout.append(readoutTier, readoutName);
  const result = make("div", "spin-result");
  result.setAttribute("aria-live", "polite");
  const legend = make("ul", "wheel-legend");
  for (const [, name, colour] of TYPES) {
    const item = make("li", "", name);
    item.style.setProperty("--chip", colour);
    legend.appendChild(item);
  }
  // Under the legend: the sound switch and the keys.
  const tools = make("div", "spin-tools");
  const soundButton = make("button", "spin-sound");
  soundButton.type = "button";
  const syncSound = () => {
    soundButton.setAttribute("aria-pressed", String(settings.sound));
    soundButton.textContent = settings.sound ? "Sound on" : "Sound off";
  };
  const toggleSound = () => {
    settings.sound = !settings.sound;
    syncSound();
    save();
    const ctx = sound();
    if (ctx) beep(ctx, { frequency: 880, length: 0.08, volume: 0.04, type: "sine" });
  };
  soundButton.addEventListener("click", toggleSound);
  syncSound();
  const keys = make("p", "spin-keys");
  keys.innerHTML = "<kbd>Space</kbd> spin / skip · <kbd>H</kbd> mode · <kbd>M</kbd> sound";
  tools.append(soundButton, keys);
  stage.append(readout, wheelBox, legend, tools, result);

  // Keys: not while typing, and Space not on a focused control (it presses that instead).
  document.addEventListener("keydown", (event) => {
    if (body.hidden || event.ctrlKey || event.metaKey || event.altKey) return;
    const target = event.target;
    if (target.closest?.("input, select, textarea, [contenteditable]")) return;
    if (event.key === "Escape" && spinning) { finish(); return; }
    if (event.key === " " && !target.closest?.("button, a")) {
      event.preventDefault();
      if (spinning) finish(); else spin();
      return;
    }
    const key = event.key.toLowerCase();
    if (key === "h") {
      const ids = Object.keys(MODES);
      setMode(ids[(ids.indexOf(settings.mode) + 1) % ids.length]);
    } else if (key === "m") {
      toggleSound();
    }
  });

  /** The wheel's turn now, in degrees, mid-spin included (read from the browser's animation). */
  function turnNow() {
    const matrix = new DOMMatrixReadOnly(getComputedStyle(canvas).transform === "none" ? undefined : getComputedStyle(canvas).transform);
    return (Math.atan2(matrix.b, matrix.a) * 180) / Math.PI;
  }
  /** The tank at an angle measured clockwise from the top of the screen, with the wheel turned `turn`. */
  function tankAt(screenAngle, turn) {
    if (!onWheel.length) return null;
    const onWheelAngle = (((screenAngle - turn) % 360) + 360) % 360;
    return onWheel[Math.floor(onWheelAngle / (360 / onWheel.length)) % onWheel.length];
  }
  function label(tank) {
    return `${ROMAN[tank.tier] ?? ""} ${tank.name}`.trim();
  }
  let shown = null;
  function updateReadout(turn = turnNow()) {
    const tank = tankAt(0, turn);
    if (tank === shown) return;
    shown = tank;
    if (spinning) tick();
    readout.hidden = !tank;
    if (!tank) return;
    readoutTier.textContent = ROMAN[tank.tier] ?? "";
    readoutName.textContent = tank.name;
    readout.style.setProperty("--chip", typeOf(tank.type)[2]);
    readout.classList.toggle("wheel-readout--premium", Boolean(tank.premium));
  }
  // While it spins: follow it every frame.
  function follow() {
    if (!spinning) return;   // once it stops, the result has the last word (updateReadout(rotation))
    updateReadout();
    requestAnimationFrame(follow);
  }

  // Hovering a slice: its name by the cursor.
  canvas.addEventListener("pointermove", (event) => {
    const rect = canvas.getBoundingClientRect();
    const dx = event.clientX - (rect.left + rect.width / 2);
    const dy = event.clientY - (rect.top + rect.height / 2);
    const distance = Math.hypot(dx, dy) / (rect.width / 2);
    const tank = distance > 0.24 && distance < 1 ? tankAt((Math.atan2(dx, -dy) * 180) / Math.PI, turnNow()) : null;
    tip.hidden = !tank;
    if (!tank) return;
    tip.textContent = label(tank);
    const box = wheelBox.getBoundingClientRect();
    tip.style.left = `${event.clientX - box.left}px`;
    tip.style.top = `${event.clientY - box.top}px`;
  });
  canvas.addEventListener("pointerleave", () => { tip.hidden = true; });

  function emptyText() {
    if (!garage.length) return "";
    if (mates.length && !garage.some((tank) => mates.every((mate) => mate.tanks.has(tank.id)))) return "No tank you all play";
    if (settings.mode === "hard") return `No tanks with ${MODES.hard.battles}+ battles match`;
    if (settings.mode === "marks") return "No mark hunt tanks match";
    return "No tanks match the filters";
  }

  function drawWheel() {
    const size = wheelBox.clientWidth || 520;
    const ratio = window.devicePixelRatio || 1;
    canvas.width = Math.round(size * ratio);
    canvas.height = Math.round(size * ratio);
    const ctx = canvas.getContext("2d");
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, size, size);
    const centre = size / 2;
    const radius = centre - 6;
    canvas.setAttribute("aria-label", `A wheel of ${onWheel.length} tanks`);
    shown = null;
    updateReadout(rotation);

    if (!onWheel.length) {
      ctx.beginPath();
      ctx.arc(centre, centre, radius, 0, Math.PI * 2);
      ctx.fillStyle = "#111";
      ctx.fill();
      ctx.fillStyle = "#777";
      ctx.font = `500 ${Math.round(size / 30)}px Geist, system-ui, sans-serif`;
      ctx.textAlign = "center";
      ctx.fillText(emptyText(), centre, centre + size / 6);
      return;
    }

    const slice = (Math.PI * 2) / onWheel.length;
    // A name sits around 80% of the way out: there, how wide is a slice?
    const width = radius * 0.8 * slice;
    const labels = width >= MIN_LABEL_PX;
    const fontSize = Math.max(8, Math.min(17, Math.floor(width * 0.75)));
    onWheel.forEach((tank, i) => {
      // Slice i starts at the top (−90°) and goes clockwise.
      const start = -Math.PI / 2 + i * slice;
      const [, , colour, other, ink] = typeOf(tank.type);
      ctx.beginPath();
      ctx.moveTo(centre, centre);
      ctx.arc(centre, centre, radius, start, start + slice);
      ctx.closePath();
      ctx.fillStyle = i % 2 ? other : colour;
      ctx.fill();
      if (onWheel.length <= 160) {
        ctx.strokeStyle = "rgba(0, 0, 0, 0.35)";
        ctx.lineWidth = 1;
        ctx.stroke();
      }
      if (!labels) return;
      ctx.save();
      ctx.translate(centre, centre);
      ctx.rotate(start + slice / 2);
      ctx.textAlign = "right";
      ctx.textBaseline = "middle";
      ctx.fillStyle = ink;
      ctx.font = `600 ${fontSize}px Geist, system-ui, sans-serif`;
      const room = radius * 0.62;
      let text = `${ROMAN[tank.tier] ?? ""} ${tank.short || tank.name}`;
      while (text.length > 3 && ctx.measureText(text).width > room) text = `${text.slice(0, -2)}…`;
      ctx.fillText(text, radius - 14, 0);
      ctx.restore();
    });
    // The rim.
    ctx.beginPath();
    ctx.arc(centre, centre, radius, 0, Math.PI * 2);
    ctx.lineWidth = 4;
    ctx.strokeStyle = settings.mode === "hard" ? "rgba(217, 83, 79, 0.95)" : "rgba(230, 180, 80, 0.85)";
    ctx.stroke();
  }

  let landing = null;   // while it spins: the timer and the tank it will land on

  function spin() {
    if (spinning) return;
    if (outdated) changed();   // the last result comes off, when recent ones are left off
    if (!onWheel.length) return;
    sound();   // the sound may only start on a click or key: get it ready now
    spinning = true;
    spinButton.textContent = "Skip";
    spinButton.title = "Skip to the result (Space or Esc)";
    filters.classList.add("spin-filters--locked");
    result.replaceChildren();
    const n = onWheel.length;
    const winner = Math.floor(Math.random() * n);
    const slice = 360 / n;
    // Where in the slice the pointer stops: anywhere but right on an edge.
    const into = (0.15 + Math.random() * 0.7) * slice;
    // The wheel turns clockwise by `rotation`; the pointer (at the top) then points at the wheel's
    // angle −rotation. So it must end at −(winner's start + into), plus whole turns, at least six more.
    const target = -(winner * slice + into);
    let next = rotation - (((rotation % 360) + 360) % 360) + 360 * 6 + (((target % 360) + 360) % 360);
    if (next - rotation < 360 * 5) next += 360;
    rotation = next;
    canvas.style.transition = `transform ${SPIN_MS}ms cubic-bezier(0.12, 0.6, 0.08, 1)`;
    canvas.style.transform = `rotate(${rotation}deg)`;
    wheelBox.classList.add("wheel--spinning");
    tip.hidden = true;
    requestAnimationFrame(follow);
    landing = { tank: onWheel[winner], timer: setTimeout(finish, SPIN_MS + 100) };
  }

  /** The wheel stops where it was going to (the end of a spin, or another garage was loaded meanwhile). */
  function stop() {
    clearTimeout(landing?.timer);
    landing = null;
    spinning = false;
    canvas.style.transition = "none";
    canvas.style.transform = `rotate(${rotation}deg)`;
    wheelBox.classList.remove("wheel--spinning");
    filters.classList.remove("spin-filters--locked");
    spinButton.textContent = "Spin";
    spinButton.title = "";
    updateReadout(rotation);
  }

  /** The end of a spin: on time, or straight away when skipped (the wheel jumps to where it stops). */
  function finish() {
    if (!spinning || !landing) return;
    const { tank } = landing;
    stop();
    chime();
    remember(tank);
    if (settings.avoid) outdated = true;
    showResult(tank);
  }

  // --- The result ---------------------------------------------------------------------------------------

  /** Hard mode and mark hunt: a damage target, from the player's average in the tank. */
  function goalFor(tank) {
    const average = per(tank.damage, tank.battles);
    if (settings.mode === "hard") return { average, target: Math.ceil((average * 1.1) / 50) * 50 };
    if (settings.mode === "marks") return { average, target: Math.ceil((average * 1.3) / 50) * 50 };
    return null;
  }
  function ordinal(n) {
    const end = n % 100 >= 11 && n % 100 <= 13 ? "th" : ({ 1: "st", 2: "nd", 3: "rd" })[n % 10] ?? "th";
    return `${n}${end}`;
  }

  function goalBox(tank) {
    const goal = goalFor(tank);
    const box = make("div", `spin-goal spin-goal--${settings.mode}`);
    const rank = ranked.indexOf(tank) + 1;
    const line = make("p", "spin-goal-line");
    if (settings.mode === "hard") {
      box.appendChild(make("p", "spin-goal-rank", rank ? `Your ${rank === 1 ? "" : `${ordinal(rank)} `}worst tank of ${number(ranked.length)}.` : "One of your worst tanks."));
      line.append("Your challenge: deal ", make("strong", "", `${number(goal.target)} damage`), ` (your average is ${number(goal.average)}) and win.`);
    } else {
      const next = Math.min(3, tank.marks + 1);
      box.appendChild(make("p", "spin-goal-rank", rank ? `Your ${rank === 1 ? "" : `${ordinal(rank)} `}best bet of ${number(ranked.length)}: going for mark ${next}.` : `Going for mark ${next}.`));
      line.append("Aim for ", make("strong", "", `${number(goal.target)}+ damage`), ` a battle, spotting and tracking help too (your average is ${number(goal.average)}).`);
    }
    box.appendChild(line);
    return box;
  }

  /** Everyone in the platoon's numbers in the tank. */
  function platoonTable(tank) {
    const table = make("table", "spin-platoon-table");
    table.innerHTML = "<thead><tr><th>Player</th><th>Battles</th><th>Win rate</th><th>WN8</th><th>Avg. damage</th></tr></thead>";
    const tbody = make("tbody");
    for (const [nickname, numbers] of [[settings.player, tank], ...mates.map((mate) => [mate.nickname, mate.tanks.get(tank.id)])]) {
      if (!numbers) continue;
      const row = make("tr");
      const winRate = per(numbers.wins, numbers.battles) * 100;
      const win = make("td", "", `${winRate.toFixed(1)}%`);
      win.style.color = S.winColour(winRate);
      const wn8 = make("td", "", numbers.wn8 == null ? "–" : number(numbers.wn8));
      wn8.style.color = S.wn8Colour(numbers.wn8);
      row.append(make("th", "", nickname), make("td", "", number(numbers.battles)), win, wn8, make("td", "", number(per(numbers.damage, numbers.battles))));
      tbody.appendChild(row);
    }
    table.appendChild(tbody);
    return table;
  }

  /** One line to paste anywhere: what it landed on, for whom, the mode's target, the platoon. */
  function shareText(tank) {
    const goal = goalFor(tank);
    const who = mates.length ? `${settings.player} with ${mates.map((mate) => mate.nickname).join(" and ")}` : settings.player;
    let text = `Spotted Spin picked the ${tank.name} (tier ${ROMAN[tank.tier] ?? tank.tier} ${typeOf(tank.type)[1].toLowerCase()}) for ${who}.`;
    if (settings.mode === "hard") text += ` Hard mode: deal ${number(goal.target)} damage and win.`;
    if (settings.mode === "marks") text += ` Mark hunt: aim for ${number(goal.target)}+ damage.`;
    const page = location.protocol === "file:" ? "https://spotted.sylent.eu/spin/" : `${location.origin}${location.pathname.replace(/index\.html$/, "")}`;
    return `${text}\n${page}`;
  }

  function showResult(tank) {
    const card = make("article", `spin-card${mates.length ? " spin-card--platoon" : ""}`);
    const art = make("div", "spin-card-art");
    const src = safeImage(tank.image);
    if (src) {
      const image = make("img", "spin-card-image");
      image.src = src;
      image.alt = "";
      art.appendChild(image);
    }
    const info = make("div", "spin-card-info");
    const kicker = { any: "The wheel says", hard: "Hard mode · the wheel says", marks: "Mark hunt · the wheel says" }[settings.mode];
    info.appendChild(make("p", "spin-card-kicker", mates.length ? `${kicker} · platoon of ${mates.length + 1}` : kicker));
    const name = make("h2", "spin-card-name", tank.name);
    if (tank.premium) name.classList.add("spin-card-name--premium");
    info.appendChild(name);
    info.appendChild(make("p", "spin-card-meta", [`Tier ${ROMAN[tank.tier] ?? tank.tier}`, typeOf(tank.type)[1],
      NATIONS[tank.nation] ?? tank.nation, tank.premium ? "Premium" : ""].filter(Boolean).join(" · ")));

    if (mates.length) {
      info.appendChild(platoonTable(tank));
    } else {
      const numbers = make("dl", "spin-card-numbers");
      const pair = (label, value, colour) => {
        const item = make("div");
        const dd = make("dd", "", value);
        if (colour) dd.style.color = colour;
        item.append(make("dt", "", label), dd);
        numbers.appendChild(item);
      };
      const winRate = per(tank.wins, tank.battles) * 100;
      pair("Battles", number(tank.battles));
      pair("Win rate", tank.battles ? `${winRate.toFixed(1)}%` : "–", tank.battles ? S.winColour(winRate) : "");
      pair("WN8", tank.wn8 == null ? "–" : number(tank.wn8), tank.wn8 == null ? "" : S.wn8Colour(tank.wn8));
      pair("Avg. damage", tank.battles ? number(per(tank.damage, tank.battles)) : "–");
      if (tank.marks) pair("Marks", "★".repeat(tank.marks), "var(--accent)");
      if (MASTERY[tank.mastery]) pair("Mastery", MASTERY[tank.mastery]);
      info.appendChild(numbers);
    }
    if (settings.mode !== "any") info.appendChild(goalBox(tank));

    const actions = make("div", "spin-card-actions");
    const again = make("button", "finder-button", "Spin again");
    again.type = "button";
    again.addEventListener("click", spin);
    const skip = make("button", "spin-skip", "Not this one");
    skip.type = "button";
    skip.title = "Take it off the wheel until the page is reloaded";
    skip.addEventListener("click", () => {
      skipped.add(tank.id);
      result.replaceChildren();
      changed();
    });
    const copy = make("button", "spin-skip", "Copy result");
    copy.type = "button";
    copy.addEventListener("click", async () => {
      try { await navigator.clipboard.writeText(shareText(tank)); copy.textContent = "Copied"; } catch { copy.textContent = "Couldn't copy"; }
      setTimeout(() => { copy.textContent = "Copy result"; }, 2000);
    });
    actions.append(again, skip, copy);
    info.appendChild(actions);
    card.append(art, info);
    result.replaceChildren(card);
  }

  // --- Loading a garage ---------------------------------------------------------------------------------

  let loads = 0;
  let shownGarage = null;   // the garage answer on the wheel now (kept or fresh)
  async function load(name) {
    const load = ++loads;
    loadButton.disabled = true;
    // What was kept from last time goes on the wheel at once; the fresh answer replaces it only if
    // something changed (so the wheel doesn't reshuffle for nothing).
    const keptPlayer = S.peek("/player", { name });
    const keptGarage = keptPlayer && S.peek("/garage", { account: keptPlayer.accountId });
    if (keptGarage) await apply(keptPlayer, keptGarage, load);
    else status.textContent = `Loading ${name}'s garage…`;
    try {
      const player = await ask("/player", { name });
      const fresh = await ask("/garage", { account: player.accountId });
      if (load !== loads) return;
      if (!keptGarage || keptPlayer.accountId !== player.accountId || !S.same(keptGarage, fresh)) {
        // Newer numbers for the garage on the wheel don't stop a spin; another player's garage does.
        if (!spinning || accountId !== player.accountId) await apply(player, fresh, load);
      } else {
        shownGarage = fresh;
        sayGarage(player);
      }
    } catch (error) {
      if (load === loads && !keptGarage) status.textContent = error.message;
    } finally {
      if (load === loads) loadButton.disabled = false;
    }
  }

  /** "Sylentxd's garage: 241 tanks played. Updated 3 minutes ago" */
  function sayGarage(player) {
    status.replaceChildren(`${player.nickname}'s garage: ${number(garage.length)} tanks played · `, S.makeFreshness(shownGarage, () => load(player.nickname), 600));
  }

  async function apply(player, answer, load) {
    if (spinning) stop();
    accountId = player.accountId;
    shownGarage = answer;
    garage = (answer.tanks ?? []).filter((tank) => tank.battles > 0);
    settings.player = player.nickname;
    S.remember(player);
    input.value = player.nickname;
    skipped = new Set();
    document.title = `${player.nickname} − Spin | Spotted`;
    sayGarage(player);
    // The platoon from last time (minus the player, if they were in it).
    const wanted = settings.platoon.filter((mate) => mate.toLowerCase() !== player.nickname.toLowerCase());
    const missing = wanted.filter((mate) => !mates.some((item) => item.nickname.toLowerCase() === mate.toLowerCase()));
    mates = mates.filter((mate) => mate.accountId !== accountId && wanted.some((item) => item.toLowerCase() === mate.nickname.toLowerCase()));
    const lost = [];
    const loaded = await Promise.all(missing.map((mate) => loadMate(mate).catch((error) => {
      if (error.status !== 404) lost.push(mate);   // 404: no such player any more
      return null;
    })));
    if (load !== loads) return;
    if (spinning) stop();
    mates.push(...loaded.filter(Boolean));
    absent = lost;
    syncPlatoon();
    platoonNote.dataset.error = lost.length ? "1" : "";
    if (lost.length) platoonNote.textContent = `Couldn't load ${lost.join(" and ")} right now. Still in your platoon next time.`;
    body.hidden = false;
    result.replaceChildren();
    drawFilters();
    changed();
  }

  // The wheel is drawn for its size: again when the window changes size.
  let resizeTimer = 0;
  window.addEventListener("resize", () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => { if (!body.hidden) drawWheel(); }, 150);
  });

  if (NICKNAME.test(settings.player)) load(settings.player);
  else {
    status.textContent = "Type your nickname to load your garage.";
    input.focus();
  }
})();
