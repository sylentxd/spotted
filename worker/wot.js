/* Spotted (spotted.sylent.eu): the World of Tanks helper (a Cloudflare Worker)

   The page can't ask Wargaming's API itself without showing the application ID to everyone, so this
   Worker asks it (EU server) and hands the page the answers, with WN8 worked out.

     GET /player?name=Sylentxd
       200 { "accountId", "nickname", "created", "lastBattle", "rating",
             "stats": { "battles", "wins", "losses", "draws", "damage", "frags", "spotted", "defended",
                        "xp", "survived", "hits", "shots", "maxDamage", "maxFrags", "maxXp", "blocked" },
             "wn8", "clan", "at" }
           The player's totals over all random battles (Wargaming's "all"), their personal rating
           ("rating", Wargaming's own) and WN8 (null when the expected values couldn't be had).
           "clan" is { "id", "tag", "name", "color", "emblem", "role" }, or null (in no clan).
           Kept for PLAYER_SECONDS.

     GET /clan?tag=D4ME
       200 { "id", "tag", "name", "motto", "color", "emblem", "created", "leader", "count",
             "members": [{ "accountId", "nickname", "role", "roleName", "joined",
                           "battles", "wins", "damage", "survived", "rating", "lastBattle" }, …], "at" }
           The clan and everyone in it (highest role first), with each member's totals (random
           battles) and personal rating. No WN8 per member: that needs every member's tanks, one
           request each. Kept for CLAN_SECONDS.

     GET /garage?account=<account id>
       200 { "score": { "score", "base", "multiplier", "rank" },
             "tanks": [{ "id", "name", "short", "tier", "nation", "type", "premium", "image",
                         "battles", "wins", "damage", "frags", "spotted", "xp", "survived",
                         "mastery", "marks", "wn8" }, …], "at" }
           Every tank the player has played: the tank (from Wargaming's encyclopedia), the player's
           totals in it, the mastery badge (0 none, 4 Ace Tanker, 3/2/1 first/second/third class)
           and marks of excellence (0–3). Kept for GARAGE_SECONDS.

     GET /search?q=Syl
       200 { "players": [{ "accountId", "nickname" }, …] }
           Up to 10 EU players whose nickname starts with q (3–24 letters, digits, _ or -), for the
           page's search box. Kept for SEARCH_SECONDS.

     GET /medals?account=<account id>
       200 { "medals": [{ "id", "name", "section", "type", "count", "image", "description" }, …], "at" }
           The player's medals and badges (Wargaming's account/achievements, with names and pictures
           from the encyclopedia). "count" is how many times; for class medals ("type": "class") it's
           the class, 1 the best. Kept for GARAGE_SECONDS.

     GET /roster?tag=D4ME
       200 { "tanks": [{ "id", "name", "short", "tier", "nation", "type", "premium", "image",
                         "players": [{ "accountId", "nickname", "battles", "wins", "mastery" }, …] }, …], "at" }
           Every tank of tier VI or above that someone in the clan has played, with who and how much
           (Wargaming's account/tanks: the whole clan in one request). Kept for ROSTER_SECONDS.

     GET /clanlog?tag=D4ME
       200 { "tag", "at", "since", "members": [{ "accountId", "nickname", "wn8", "score", "base", "multiplier",
                                                 "rank", "marks": [one, two, three], "aces", "detailAt",
                                                 "week": { "battles", "wins", "damage", "frags", "spotted",
                                                           "wn8", "score" } | null,
                                                 "today" / "yesterday": { "battles", "wins", "damage", "frags",
                                                 "spotted" } | null }, …], "today": "2026-12-07" (UTC),
             "feed": [{ "at", "type", "name", … }, …], "history": [{ "d", "members", "wn8", "wr", "score", "active" }, …] }
           What the scheduled job (below) has gathered about a clan in TRACKED_CLANS: each member's WN8 and
           Spotted score, how each changed since a week ago ("since": the day compared with), the clan's
           feed (newest first) and one point a day for the trends. 404 for a clan that isn't tracked.

     GET /scoreboard?limit=100
       200 { "players": [{ "accountId", "nickname", "clanTag", "clanColor", "score", "multiplier", "wn8",
                           "battles", "marks", "aces", "counted" }, …], "total" }
           Everyone looked up on Spotted (and every member of a clan in TRACKED_CLANS), by Spotted score,
           highest first; "total": how many players are on it and "latest": when the last was counted (sylent.eu shows both). Kept for a minute.

     GET /scoreboard/hide?account=<account id>[&undo=1]      (only for EXEMPT_IPS: the owner)
       200 a small page with one button, which POSTs to the same address
     POST (from that page only)
       200 a page saying it's done;  502 when it couldn't be
           Take a player off the scoreboard for good (they asked to be), or put them back.

     404 { "error" }  no player with that name;  502 { "error" }  Wargaming didn't answer

   The scoreboard: the Worker counts each score itself, so a page can't send a made-up one. /player
   notes the player's nickname and clan in the Scoreboard Durable Object (binding SCOREBOARD); /garage,
   which has everything the score needs (each tank's numbers, marks, mastery and tier), scores them.
   No extra requests to Wargaming. The clan log adds its clans' members as it looks at them.

   The scheduled job (every 10 minutes, wrangler.toml's [triggers]) keeps the clan log in KV (binding LOG):
   the clan's members, each looked at closely (tanks, marks, WN8, score) LOG_MEMBERS_PER_RUN at a time,
   so a run stays well inside a Worker's 50 requests; "joined", "left", new third marks, battle
   milestones, a better WN8 bracket and new ranks go in the feed; one snapshot a day for the trends.

   The Spotted score: points for everything done in random battles, times a WN8 multiplier.
     battle 1 · win 2 · every 500 damage 1 · kill 2 · tank spotted 1
     marks of excellence: 250 / 750 / 2,000 for 1 / 2 / 3 marks, times the tier / 10
     mastery: Ace Tanker 500 · 1st class 200 · 2nd 100 · 3rd 50
     × (1 + (WN8 − 900) / 2,000), from ×0.5 to ×2.5 (×1 without WN8)
   Ranks: RANKS below (the pages have the same list, keep them in step).

   WN8: the community rating, from each tank's "expected values" (the table XVM publishes, kept for a
   day): a player's damage, kills, spots, defence and wins next to what's expected in the same tanks.
   WNX: tomato.gg's newer rating (tomato.gg/wnx): damage with assisted damage (×0.67), kills and spots
   against tomato.gg's own expected values (from players around average), no wins. Its expected values
   are read from that page once a day (there's no file to download); without them WNX is null.

   Setup: see worker/README.md. Secret WOT_APPLICATION_ID; ALLOWED_ORIGINS lists the sites that may
   read the answers; the EXEMPT_IPS secret (addresses, comma separated: the owner's) may open /scoreboard
   and /scoreboard/hide straight in the browser, and has no Refresh cooldown: /player, /clan, /garage
   and /medals say "free": true to them, and &fresh=1 skips the kept answer and asks Wargaming again. */

import { DurableObject } from "cloudflare:workers";

const API = "https://api.worldoftanks.eu/wot";
const EXPECTED_URL = "https://static.modxvm.com/wn8-data-exp/json/wn8exp.json";
const WNX_URL = "https://tomato.gg/wnx";
const PLAYER_SECONDS = 5 * 60;
const GARAGE_SECONDS = 10 * 60;
const CLAN_SECONDS = 10 * 60;
const SEARCH_SECONDS = 60 * 60;
const ROSTER_SECONDS = 30 * 60;
const DAY = 24 * 3600;
const MISSING_SECONDS = 5 * 60;   // "no such player / clan": asked again soon, they may be brand new

export default {
  async fetch(request, env, ctx) {
    const cors = corsHeaders(request, env);
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    const hiding = request.method === "POST" && new URL(request.url).pathname === "/scoreboard/hide";
    if (request.method !== "GET" && !hiding) return reply({ error: "Only GET is supported." }, 405, cors);
    const url = new URL(request.url);
    const visitor = request.headers.get("CF-Connecting-IP") ?? "";
    const owner = String(env.EXEMPT_IPS ?? "").split(",").map((ip) => ip.trim()).filter(Boolean).includes(visitor);
    // The owner may open /scoreboard and /scoreboard/hide straight in the browser (no Spotted page around it).
    const ownerReading = owner && url.pathname.startsWith("/scoreboard");
    // The owner has no Refresh cooldown on the pages: &fresh=1 asks Wargaming again past the kept answer.
    const fresh = owner && url.searchParams.has("fresh");
    const you = { free: owner, fresh };
    if (!cors["Access-Control-Allow-Origin"] && !ownerReading) return reply({ error: "This helper only answers spotted.sylent.eu." }, 403, cors);
    if (!env.WOT_APPLICATION_ID) return reply({ error: "The helper has no Wargaming application ID." }, 502, cors);
    try {
      if (url.pathname === "/player") return await player(url, env, ctx, cors, you);
      if (url.pathname === "/clan") return await clan(url, env, ctx, cors, you);
      if (url.pathname === "/search") return await search(url, env, ctx, cors);
      if (url.pathname === "/garage") return await garage(url, env, ctx, cors, you);
      if (url.pathname === "/medals") return await medals(url, env, ctx, cors, you);
      if (url.pathname === "/roster") return await roster(url, env, ctx, cors);
      if (url.pathname === "/clanlog") return await clanLog(url, env, cors);
      if (url.pathname === "/scoreboard") return await scoreboard(url, env, ctx, cors);
      if (url.pathname === "/scoreboard/hide") return await hidePlayer(request, url, env, cors, owner);
      return reply({ error: "Not found." }, 404, cors);
    } catch (error) {
      console.error(error);
      return reply({ error: "Wargaming didn't answer. Try again in a minute." }, 502, cors);
    }
  },

  /** Every 10 minutes: the clan log of each clan in TRACKED_CLANS. */
  async scheduled(event, env, ctx) {
    if (!env.LOG || !env.WOT_APPLICATION_ID) return;
    for (const tag of trackedClans(env)) {
      try {
        await updateLog(tag, env, ctx);
      } catch (error) {
        console.error(`clan log [${tag}]:`, error);
      }
    }
  },
};

// --- /player ----------------------------------------------------------------------------------------

async function player(url, env, ctx, cors, { free = false, fresh = false } = {}) {
  const name = String(url.searchParams.get("name") ?? "").trim();
  if (!/^[\w-]{3,24}$/.test(name)) return reply({ error: "Give ?name= (a World of Tanks nickname)." }, 400, cors);
  const accountId = await cached(ctx, `account/${name.toLowerCase()}`, async () => {
    const found = await wg("account/list", { search: name, type: "exact" }, env);
    return found?.[0]?.account_id ?? 0;
  }, (id) => (id ? DAY : MISSING_SECONDS));
  if (!accountId) return reply({ error: `No player called ${name} on the EU server.` }, 404, cors);

  const answer = await cached(ctx, `player/${accountId}`, async () => {
    const [info, tanks, expected, wnxExpected, membership] = await Promise.all([
      wg("account/info", { account_id: accountId }, env).then((data) => data?.[accountId]),
      tankStats(accountId, env),
      expectedValues(ctx),
      wnxExpectedValues(ctx),
      // No clan shown if Wargaming's clan service doesn't answer: the rest still shows.
      wg("clans/accountinfo", { account_id: accountId }, env).then((data) => data?.[accountId]).catch(() => null),
    ]);
    if (!info) return null;
    const all = info.statistics?.all ?? {};
    ctx.waitUntil(board(env, (it) => it.seen(accountId, {
      nickname: String(info.nickname ?? name), clanTag: String(membership?.clan?.tag ?? ""), clanColor: String(membership?.clan?.color ?? ""),
    })));
    return {
      accountId,
      nickname: String(info.nickname ?? name),
      created: Number(info.created_at) || 0,
      lastBattle: Number(info.last_battle_time) || 0,
      rating: Number(info.global_rating) || 0,
      stats: {
        battles: num(all.battles), wins: num(all.wins), losses: num(all.losses), draws: num(all.draws),
        damage: num(all.damage_dealt), frags: num(all.frags), spotted: num(all.spotted),
        defended: num(all.dropped_capture_points), xp: num(all.xp), survived: num(all.survived_battles),
        hits: num(all.hits), shots: num(all.shots), maxDamage: num(all.max_damage), maxFrags: num(all.max_frags),
        maxXp: num(all.max_xp), blocked: num(all.avg_damage_blocked), assisted: num(all.avg_damage_assisted),
      },
      wn8: expected ? accountWn8(tanks, expected) : null,
      wnx: wnxExpected ? accountWnx(tanks, wnxExpected) : null,
      clan: membership?.clan ? {
        id: num(membership.clan.clan_id),
        tag: String(membership.clan.tag ?? ""),
        name: String(membership.clan.name ?? ""),
        color: String(membership.clan.color ?? ""),
        emblem: emblem(membership.clan.emblems),
        role: String(membership.role_i18n ?? membership.role ?? ""),
      } : null,
      at: Math.floor(Date.now() / 1000),
    };
  }, PLAYER_SECONDS, fresh);
  if (!answer) return reply({ error: `No player called ${name} on the EU server.` }, 404, cors);
  return reply({ ...answer, free }, 200, { ...cors, "Cache-Control": "no-store" });
}

// --- /clan -----------------------------------------------------------------------------------------

// Highest first: the order members are listed in.
const ROLES = ["commander", "executive_officer", "personnel_officer", "combat_officer", "intelligence_officer",
  "quartermaster", "recruitment_officer", "junior_officer", "private", "recruit", "reservist"];
const rank = (role) => (ROLES.indexOf(role) + 1) || ROLES.length + 1;

/** A clan's id from its tag (0: no such clan). */
function clanIdOf(tag, env, ctx) {
  return cached(ctx, `clan-tag/${tag.toLowerCase()}`, async () => {
    const found = await wg("clans/list", { search: tag, limit: 100, fields: "clan_id,tag" }, env);
    return (found ?? []).find((row) => String(row.tag).toLowerCase() === tag.toLowerCase())?.clan_id ?? 0;
  }, (id) => (id ? DAY : MISSING_SECONDS));
}

async function clan(url, env, ctx, cors, { free = false, fresh = false } = {}) {
  const tag = String(url.searchParams.get("tag") ?? "").trim();
  if (!/^[\w-]{2,5}$/.test(tag)) return reply({ error: "Give ?tag= (a clan tag)." }, 400, cors);
  const clanId = await clanIdOf(tag, env, ctx);
  if (!clanId) return reply({ error: `No clan [${tag}] on the EU server.` }, 404, cors);

  const answer = await cached(ctx, `clan/${clanId}`, async () => {
    const info = (await wg("clans/info", { clan_id: clanId }, env))?.[clanId];
    if (!info) return null;
    const members = (info.members ?? []).map((member) => ({
      accountId: num(member.account_id),
      nickname: String(member.account_name ?? ""),
      role: String(member.role ?? ""),
      roleName: String(member.role_i18n ?? member.role ?? ""),
      joined: num(member.joined_at),
    }));
    // Everyone's totals in one request (account/info takes up to 100 ids; a clan has at most 100).
    const stats = members.length ? await wg("account/info", {
      account_id: members.map((member) => member.accountId).join(","),
      fields: "global_rating,last_battle_time,statistics.all.battles,statistics.all.wins,statistics.all.damage_dealt,statistics.all.survived_battles",
    }, env) : {};
    return {
      id: clanId,
      tag: String(info.tag ?? tag),
      name: String(info.name ?? ""),
      motto: String(info.motto ?? ""),
      color: String(info.color ?? ""),
      emblem: emblem(info.emblems),
      created: num(info.created_at),
      leader: String(info.leader_name ?? ""),
      count: num(info.members_count) || members.length,
      members: members.map((member) => {
        const account = stats?.[member.accountId] ?? {};
        const all = account.statistics?.all ?? {};
        return {
          ...member,
          battles: num(all.battles), wins: num(all.wins), damage: num(all.damage_dealt), survived: num(all.survived_battles),
          rating: num(account.global_rating), lastBattle: num(account.last_battle_time),
        };
      }).sort((a, b) => rank(a.role) - rank(b.role) || a.nickname.localeCompare(b.nickname)),
      at: Math.floor(Date.now() / 1000),
    };
  }, CLAN_SECONDS, fresh);
  if (!answer) return reply({ error: `No clan [${tag}] on the EU server.` }, 404, cors);
  return reply({ ...answer, free }, 200, { ...cors, "Cache-Control": "no-store" });
}

/** A clan's emblem (64 px, else 32), over https. */
function emblem(emblems) {
  const src = emblems?.x64?.portal ?? emblems?.x64?.wot ?? emblems?.x32?.portal ?? "";
  return String(src).replace(/^http:\/\//, "https://");
}

// --- /medals ---------------------------------------------------------------------------------------

async function medals(url, env, ctx, cors, { free = false, fresh = false } = {}) {
  const accountId = Number(url.searchParams.get("account"));
  if (!Number.isInteger(accountId) || accountId <= 0) return reply({ error: "Give ?account= (the account id)." }, 400, cors);
  const answer = await cached(ctx, `medals/${accountId}`, async () => {
    const [mine, book] = await Promise.all([
      wg("account/achievements", { account_id: accountId, fields: "achievements" }, env).then((data) => data?.[accountId]?.achievements ?? {}),
      cached(ctx, "medal-book", () => wg("encyclopedia/achievements", {
        fields: "name,name_i18n,section,type,image,image_big,description,options",
      }, env), DAY),
    ]);
    const list = [];
    for (const [id, value] of Object.entries(mine)) {
      const count = num(value);
      const medal = book?.[id];
      if (!count || !medal) continue;
      // Medals with steps (a picture and name for each) show the step reached.
      const options = Array.isArray(medal.options) ? medal.options : [];
      const step = options.length ? options[Math.min(count, options.length) - 1] : null;
      const image = String(step?.image_big ?? step?.image ?? medal.image_big ?? medal.image ?? "").replace(/^http:\/\//, "https://");
      list.push({
        id,
        name: String(step?.name_i18n ?? medal.name_i18n ?? id),
        section: String(medal.section ?? ""),
        type: String(medal.type ?? ""),
        count,
        image,
        description: String(medal.description ?? "").replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim(),
      });
    }
    return { medals: list, at: Math.floor(Date.now() / 1000) };
  }, GARAGE_SECONDS, fresh);
  return reply({ ...answer, free }, 200, { ...cors, "Cache-Control": "no-store" });
}


// --- /roster ---------------------------------------------------------------------------------------

const ROSTER_MIN_TIER = 6;

async function roster(url, env, ctx, cors) {
  const tag = String(url.searchParams.get("tag") ?? "").trim();
  if (!/^[\w-]{2,5}$/.test(tag)) return reply({ error: "Give ?tag= (a clan tag)." }, 400, cors);
  const clanId = await clanIdOf(tag, env, ctx);
  if (!clanId) return reply({ error: `No clan [${tag}] on the EU server.` }, 404, cors);
  const answer = await cached(ctx, `roster/${clanId}`, async () => {
    const info = (await wg("clans/info", { clan_id: clanId, fields: "members.account_id,members.account_name" }, env))?.[clanId];
    const members = (info?.members ?? []).map((member) => ({ accountId: num(member.account_id), nickname: String(member.account_name ?? "") }));
    if (!members.length) return { tanks: [], at: Math.floor(Date.now() / 1000) };
    // The whole clan's tanks in one request (account/tanks takes up to 100 ids).
    const played = await wg("account/tanks", {
      account_id: members.map((member) => member.accountId).join(","),
      fields: "tank_id,mark_of_mastery,statistics.battles,statistics.wins",
    }, env);
    const book = await tankBook(env, ctx);
    const byTank = new Map();
    for (const member of members) {
      for (const tank of played?.[member.accountId] ?? []) {
        const id = num(tank.tank_id);
        const battles = num(tank.statistics?.battles);
        const vehicle = book[id];
        if (!battles || !vehicle || vehicle[2] < ROSTER_MIN_TIER) continue;
        if (!byTank.has(id)) byTank.set(id, { ...bookEntry(id, vehicle), players: [] });
        byTank.get(id).players.push({ ...member, battles, wins: num(tank.statistics?.wins), mastery: num(tank.mark_of_mastery) });
      }
    }
    const tanks = [...byTank.values()];
    for (const tank of tanks) tank.players.sort((a, b) => b.battles - a.battles);
    tanks.sort((a, b) => b.tier - a.tier || b.players.length - a.players.length || a.name.localeCompare(b.name));
    return { tanks, at: Math.floor(Date.now() / 1000) };
  }, ROSTER_SECONDS);
  return reply(answer, 200, { ...cors, "Cache-Control": "no-store" });
}

/** Every tank in the game, compactly: { id: [name, short name, tier, type, nation, premium (0/1), image] }.
    Kept in KV (LOG) for a day when there is one, so the clan log and the roster cost one read. */
async function tankBook(env, ctx) {
  if (env.LOG) {
    const kept = await env.LOG.get("tank-book", "json").catch(() => null);
    if (kept?.tanks && Date.now() / 1000 - kept.at < DAY) return kept.tanks;
  }
  return cached(ctx, "tank-book", async () => {
    const tanks = {};
    for (let page = 1; page <= 20; page++) {
      const response = await fetch(`${API}/encyclopedia/vehicles/?${new URLSearchParams({
        application_id: env.WOT_APPLICATION_ID, limit: 100, page_no: page,
        fields: "tank_id,name,short_name,tier,nation,type,is_premium,images.big_icon",
      })}`);
      const body = await response.json();
      if (body?.status !== "ok") throw new Error(`encyclopedia/vehicles: ${body?.error?.message ?? "error"}`);
      for (const vehicle of Object.values(body.data ?? {})) {
        if (!vehicle) continue;
        tanks[num(vehicle.tank_id)] = [String(vehicle.name ?? ""), String(vehicle.short_name ?? vehicle.name ?? ""), num(vehicle.tier),
          String(vehicle.type ?? ""), String(vehicle.nation ?? ""), vehicle.is_premium ? 1 : 0,
          String(vehicle.images?.big_icon ?? "").replace(/^http:\/\//, "https://")];
      }
      if (page >= num(body.meta?.page_total)) break;
    }
    if (env.LOG) ctx.waitUntil(env.LOG.put("tank-book", JSON.stringify({ at: Math.floor(Date.now() / 1000), tanks })));
    return tanks;
  }, DAY);
}
const bookEntry = (id, [name, short, tier, type, nation, premium, image]) => ({ id, name, short, tier, type, nation, premium: Boolean(premium), image });

// --- The clan log (Dopamine): the scheduled job and /clanlog ----------------------------------------

const LOG_MEMBERS_PER_RUN = 8;    // members looked at closely per run (2–3 requests each)
const LOG_DETAIL_SECONDS = 6 * 3600;   // how long a member's close look counts as fresh
const LOG_FEED_MAX = 100;
const LOG_HISTORY_DAYS = 400;
const LOG_SNAPSHOT_DAYS = 8;       // daily member snapshots kept, for "this week"
const BATTLE_MILESTONES = [1000, 2500, 5000, 7500, 10000];   // then every 5,000
const WN8_BRACKETS = [[0, "Very bad"], [300, "Bad"], [450, "Below average"], [650, "Average"], [900, "Good"],
  [1200, "Very good"], [1600, "Great"], [2000, "Unicum"], [2450, "Super unicum"]];
const RANKS = [[0, "Recruit"], [10000, "Private"], [25000, "Corporal"], [50000, "Sergeant"], [85000, "Lieutenant"],
  [130000, "Captain"], [200000, "Major"], [300000, "Colonel"], [500000, "General"], [1000000, "Field Marshal"]];
const SCORE = {
  battle: 1, win: 2, damagePer: 500, kill: 2, spot: 1,
  marks: [0, 250, 750, 2000],              // × tier / 10
  mastery: [0, 50, 100, 200, 500],         // Wargaming's 1 = 3rd class … 4 = Ace Tanker
  wn8Even: 900, wn8Step: 2000, lowest: 0.5, highest: 2.5,
};

const trackedClans = (env) => String(env.TRACKED_CLANS ?? "").split(",").map((tag) => tag.trim().toUpperCase()).filter(Boolean);
const logKey = (tag) => `clanlog/${tag.toUpperCase()}`;
const stepOf = (list, value) => list.filter((step) => value >= step[0]).length - 1;
const rankName = (score) => RANKS[Math.max(0, stepOf(RANKS, score))][1];
const multiplier = (wn8) => (wn8 == null ? 1 : Math.min(SCORE.highest, Math.max(SCORE.lowest, 1 + (wn8 - SCORE.wn8Even) / SCORE.wn8Step)));
const dayKey = (seconds) => new Date(seconds * 1000).toISOString().slice(0, 10);
const milestoneCrossed = (before, after) => {
  const steps = [...BATTLE_MILESTONES];
  for (let next = 15000; next <= after; next += 5000) steps.push(next);
  return steps.filter((step) => before < step && after >= step).at(-1) ?? 0;
};

/** The points a player's tanks bring (marks × tier, mastery badges), with the marks and Ace Tankers counted. */
function tankPoints(tanks, marks, tierOf) {
  const counts = [0, 0, 0];
  const threeMarks = [];
  let points = 0;
  let aces = 0;
  for (const tank of tanks) {
    const mark = marks[tank.id] ?? 0;
    if (mark) { counts[mark - 1]++; points += SCORE.marks[mark] * tierOf(tank.id) / 10; }
    if (mark === 3) threeMarks.push(tank.id);
    if (tank.battles) points += SCORE.mastery[tank.mastery] ?? 0;
    if (tank.mastery === 4) aces++;
  }
  return { points: Math.round(points), counts, threeMarks, aces };
}

/** The score: the totals plus the points from the tanks, times the WN8 multiplier. */
function scoreOf(member) {
  const base = member.battles * SCORE.battle + member.wins * SCORE.win + member.damage / SCORE.damagePer
    + member.frags * SCORE.kill + member.spotted * SCORE.spot + (member.tankPoints ?? 0);
  const times = multiplier(member.wn8);
  return { base: Math.round(base), multiplier: Math.round(times * 100) / 100, score: Math.round(base * times) };
}

/** One run for one clan: the member list and totals, a close look at the members due, the feed, the day's point. */
async function updateLog(tag, env, ctx) {
  const now = Math.floor(Date.now() / 1000);
  const state = (await env.LOG.get(logKey(tag), "json")) ?? { tag, members: {}, feed: [], history: [], snapshots: {} };
  const events = [];
  const say = (event) => events.push({ at: now, ...event });

  state.clanId ||= await clanIdOf(tag, env, ctx);
  if (!state.clanId) return;
  const info = (await wg("clans/info", { clan_id: state.clanId }, env))?.[state.clanId];
  if (!info) return;
  const listed = (info.members ?? []).map((member) => ({
    accountId: num(member.account_id), nickname: String(member.account_name ?? ""),
    role: String(member.role ?? ""), roleName: String(member.role_i18n ?? member.role ?? ""), joined: num(member.joined_at),
  }));
  const ids = listed.map((member) => member.accountId);
  const totals = ids.length ? await wg("account/info", {
    account_id: ids.join(","),
    fields: "nickname,global_rating,last_battle_time,statistics.all.battles,statistics.all.wins,statistics.all.damage_dealt,statistics.all.frags,statistics.all.spotted",
  }, env) : {};

  // Who joined and who left (not on the very first run: everyone would have "joined").
  const seeded = Object.keys(state.members).length > 0;
  const before = state.members;
  const members = {};
  for (const entry of listed) {
    const old = before[entry.accountId];
    const account = totals?.[entry.accountId] ?? {};
    const all = account.statistics?.all ?? {};
    const member = {
      ...old, ...entry,
      battles: num(all.battles), wins: num(all.wins), damage: num(all.damage_dealt), frags: num(all.frags), spotted: num(all.spotted),
      rating: num(account.global_rating), lastBattle: num(account.last_battle_time),
    };
    if (seeded && !old) say({ type: "joined", name: member.nickname });
    if (old && old.nickname !== member.nickname) say({ type: "renamed", name: member.nickname, before: old.nickname });
    if (old?.battles) {
      const crossed = milestoneCrossed(old.battles, member.battles);
      if (crossed) say({ type: "battles", name: member.nickname, value: crossed });
    }
    members[entry.accountId] = member;
  }
  if (seeded) for (const [id, old] of Object.entries(before)) if (!members[id]) say({ type: "left", name: old.nickname });

  // A close look at the members whose last one is oldest: WN8, marks, mastery.
  const due = Object.values(members)
    .filter((member) => member.battles && now - (member.detailAt ?? 0) > LOG_DETAIL_SECONDS && now >= (member.retryAt ?? 0))
    .sort((a, b) => (a.detailAt ?? 0) - (b.detailAt ?? 0)).slice(0, LOG_MEMBERS_PER_RUN);
  if (due.length) {
    const [expected, book] = await Promise.all([expectedValues(ctx), tankBook(env, ctx)]);
    for (let i = 0; i < due.length; i += 5) {
      await Promise.all(due.slice(i, i + 5).map(async (member) => {
        try {
          const [tanks, marks] = await Promise.all([tankStats(member.accountId, env), tankMarks(member.accountId, env)]);
          const { points, counts, threeMarks, aces } = tankPoints(tanks, marks, (id) => book?.[id]?.[2] ?? 0);
          const wn8 = expected ? accountWn8(tanks, expected) : member.wn8 ?? null;
          if (member.detailAt) {
            // New third marks since the last look.
            const had = new Set(member.threeMarks ?? []);
            for (const id of threeMarks) {
              if (!had.has(id)) say({ type: "mark", name: member.nickname, tank: book?.[id]?.[0] ?? `Tank ${id}`, tier: book?.[id]?.[2] ?? 0 });
            }
            // A better WN8 bracket (Good and up).
            if (wn8 != null && member.wn8 != null) {
              const was = stepOf(WN8_BRACKETS, member.wn8);
              const is = stepOf(WN8_BRACKETS, wn8);
              if (is > was && wn8 >= 900) say({ type: "wn8", name: member.nickname, label: WN8_BRACKETS[is][1], value: wn8 });
            }
          }
          Object.assign(member, { wn8, marks: counts, threeMarks, aces, tankPoints: points, detailAt: now, retryAt: 0 });
        } catch (error) {
          console.error(`clan log: ${member.nickname}:`, error);
          member.retryAt = now + 1800;   // try again in half an hour (meanwhile what was there stays)
        }
      }));
    }
  }

  // Scores, and new ranks (only once a member has had a close look, so a rank isn't missing its tanks).
  for (const member of Object.values(members)) {
    Object.assign(member, scoreOf(member));
    if (!member.detailAt) continue;
    const rank = rankName(member.score);
    if (member.rank && member.rank !== rank && stepOf(RANKS, member.score) > RANKS.findIndex(([, name]) => name === member.rank)) {
      say({ type: "rank", name: member.nickname, rank });
    }
    member.rank = rank;
  }

  // The day's snapshot (the first run of the day) and the day's point (every run: the latest).
  // (A snapshot from before damage, kills and spots were kept is taken again: the day then counts from now.)
  const today = dayKey(now);
  const oldSnapshot = state.snapshots[today] && Object.values(state.snapshots[today]).some((item) => item.d == null);
  if (!state.snapshots[today] || oldSnapshot) {
    state.snapshots[today] = Object.fromEntries(Object.values(members).map((member) =>
      [member.accountId, {
        b: member.battles, w: member.wins, d: member.damage, f: member.frags, sp: member.spotted,
        wn8: member.wn8 ?? null, s: member.detailAt ? member.score : null,
      }]));
    const keep = Object.keys(state.snapshots).sort().slice(-LOG_SNAPSHOT_DAYS);
    state.snapshots = Object.fromEntries(keep.map((day) => [day, state.snapshots[day]]));
  }
  const list = Object.values(members);
  const rated = list.filter((member) => member.wn8 != null && member.battles);
  const battles = list.reduce((sum, member) => sum + member.battles, 0);
  const point = {
    d: today,
    members: list.length,
    wn8: rated.length ? Math.round(rated.reduce((sum, member) => sum + member.wn8, 0) / rated.length) : null,
    wr: battles ? Math.round(list.reduce((sum, member) => sum + member.wins, 0) / battles * 10000) / 100 : null,
    score: list.reduce((sum, member) => sum + (member.score ?? 0), 0),
    active: list.filter((member) => member.lastBattle > now - 7 * DAY).length,
  };
  state.history = [...state.history.filter((item) => item.d !== today), point].slice(-LOG_HISTORY_DAYS);

  // The members looked at this run go on Spotted's scoreboard too.
  const clanTag = String(info.tag ?? tag);
  const clanColor = String(info.color ?? "");
  await board(env, (it) => it.recordMany(due.filter((member) => member.detailAt === now).map((member) => ({
    accountId: member.accountId, nickname: member.nickname, clanTag, clanColor,
    score: member.score, base: member.base, multiplier: member.multiplier, wn8: member.wn8, battles: member.battles,
    marks: member.marks[0] + member.marks[1] * 2 + member.marks[2] * 3, aces: member.aces,
  }))));

  state.members = members;
  state.feed = [...events.reverse(), ...state.feed].slice(0, LOG_FEED_MAX);
  state.tag = String(info.tag ?? tag);
  state.at = now;
  await env.LOG.put(logKey(tag), JSON.stringify(state));
}

async function clanLog(url, env, cors) {
  const tag = String(url.searchParams.get("tag") ?? "").trim().toUpperCase();
  if (!trackedClans(env).includes(tag) || !env.LOG) return reply({ error: `[${tag}] isn't followed by the clan log.` }, 404, cors);
  const state = await env.LOG.get(logKey(tag), "json");
  if (!state?.at) return reply({ tag, at: 0, since: null, members: [], feed: [], history: [] }, 200, { ...cors, "Cache-Control": "no-store" });
  // "This week": against the snapshot from 7 days ago, or the oldest there is.
  const days = Object.keys(state.snapshots ?? {}).sort();
  const weekAgo = dayKey(state.at - 7 * DAY);
  const since = days.filter((day) => day <= weekAgo).at(-1) ?? days[0] ?? null;
  const then = since ? state.snapshots[since] : {};
  // Today (since the day's first snapshot, just after midnight UTC) and yesterday (snapshot to snapshot):
  // battles, wins, damage, kills and spots, for the MVP of the day. null without both ends.
  const today = dayKey(state.at);
  const yesterday = dayKey(state.at - DAY);
  const dayOf = (from, to) => (from?.d != null && to?.d != null ? {
    battles: to.b - from.b, wins: to.w - from.w, damage: to.d - from.d, frags: to.f - from.f, spotted: to.sp - from.sp,
  } : null);
  const members = Object.values(state.members).map((member) => {
    const old = then[member.accountId];
    const now = { b: member.battles, w: member.wins, d: member.damage, f: member.frags, sp: member.spotted };
    return {
      accountId: member.accountId, nickname: member.nickname, wn8: member.wn8 ?? null,
      score: member.detailAt ? member.score : null, base: member.base, multiplier: member.multiplier,
      rank: member.detailAt ? member.rank : null, marks: member.marks ?? null, aces: member.aces ?? null, detailAt: member.detailAt ?? 0,
      week: old ? {
        battles: member.battles - old.b, wins: member.wins - old.w,
        // damage, kills and spots: for the member of the week (null with an older snapshot that lacks them)
        damage: old.d != null ? member.damage - old.d : null,
        frags: old.f != null ? member.frags - old.f : null,
        spotted: old.sp != null ? member.spotted - old.sp : null,
        wn8: member.wn8 != null && old.wn8 != null ? member.wn8 - old.wn8 : null,
        score: member.detailAt && old.s != null ? member.score - old.s : null,
      } : null,
      today: dayOf(state.snapshots?.[today]?.[member.accountId], now),
      yesterday: dayOf(state.snapshots?.[yesterday]?.[member.accountId], state.snapshots?.[today]?.[member.accountId]),
    };
  });
  return reply({ tag: state.tag, at: state.at, since, today, members, feed: state.feed, history: state.history }, 200, { ...cors, "Cache-Control": "no-store" });
}


// --- The scoreboard ----------------------------------------------------------------------------------

const SCORE_RULES = 1;    // bump when SCORE changes: older scores leave the board until counted again
const BOARD_SECONDS = 60;

/** Run `work` on the one Scoreboard; a failure is logged and never breaks the answer to the page. */
async function board(env, work) {
  if (!env.SCOREBOARD) return null;
  try {
    return await work(env.SCOREBOARD.get(env.SCOREBOARD.idFromName("global")));
  } catch (error) {
    console.error("scoreboard:", error);
    return null;
  }
}

async function scoreboard(url, env, ctx, cors) {
  const limit = Math.min(500, Math.max(1, Number(url.searchParams.get("limit")) || 100));
  if (!env.SCOREBOARD) return reply({ error: "The scoreboard isn't set up yet." }, 502, cors);
  try {
    const it = () => env.SCOREBOARD.get(env.SCOREBOARD.idFromName("global"));
    const [players, total] = await Promise.all([
      cached(ctx, `scoreboard/${SCORE_RULES}/${limit}`, () => it().top(limit), BOARD_SECONDS),
      cached(ctx, `total/${SCORE_RULES}`, () => it().total(), BOARD_SECONDS),
    ]);
    return reply({ players, total: total?.players ?? null, latest: total?.latest ?? null }, 200, { ...cors, "Cache-Control": "no-store" });
  } catch (error) {
    console.error("scoreboard:", error);
    return reply({ error: "The scoreboard didn't answer. Try again in a minute." }, 502, cors);
  }
}

/** The owner takes a player off the scoreboard for good (they asked to be), or puts them back (&undo=1). */
async function hidePlayer(request, url, env, cors, owner) {
  if (!owner) return reply({ error: "Not found." }, 404, cors);
  const accountId = Number(url.searchParams.get("account"));
  if (!Number.isInteger(accountId) || accountId <= 0) return reply({ error: "Give ?account= (the account id)." }, 400, cors);
  const undo = url.searchParams.has("undo");
  const what = undo ? `Put player ${accountId} back on the scoreboard` : `Take player ${accountId} off the scoreboard`;
  // Opening the link only asks: another site could open it in the owner's browser unseen.
  if (request.method === "GET") return ownerPage(`${what}?`, `<form method="post"><button>${undo ? "Put back" : "Take off"}</button></form>`);
  if (request.headers.get("Origin") !== url.origin) return reply({ error: "Only from this helper's own page." }, 403, cors);
  try {
    await env.SCOREBOARD.get(env.SCOREBOARD.idFromName("global")).hide(accountId, !undo);
  } catch (error) {
    console.error("scoreboard:", error);
    return ownerPage("That may not have worked. Try again in a minute.", "", 502);
  }
  return ownerPage(undo ? `Done: player ${accountId} can be on the scoreboard again (once they're looked up).` : `Done: player ${accountId} is off the scoreboard.`);
}

/** A tiny page for the owner. No other site can put it in a frame. (The words are ours, the id is a number.) */
function ownerPage(text, body = "", status = 200) {
  return new Response(`<!DOCTYPE html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Spotted scoreboard</title>
<style>body{margin:4rem auto;max-width:30rem;padding:0 1rem;background:#141517;color:#f3f4f5;font:1.1rem system-ui}button{padding:.6rem 1.2rem;border:0;border-radius:.5rem;font:inherit;font-weight:600;cursor:pointer}</style>
<p>${text}</p>${body}</html>`, { status, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store",
    "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'", "X-Frame-Options": "DENY" } });
}

/** Everyone's score, in one Durable Object with SQLite storage (Cloudflare's free plan has them). */
export class Scoreboard extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(`CREATE TABLE IF NOT EXISTS players (
      account_id INTEGER PRIMARY KEY, nickname TEXT, clan_tag TEXT, clan_color TEXT,
      score INTEGER, base INTEGER, multiplier REAL, wn8 INTEGER, battles INTEGER, marks INTEGER, aces INTEGER,
      counted INTEGER, rules INTEGER)`);
    this.sql.exec("CREATE INDEX IF NOT EXISTS players_by_score ON players (rules, score)");
    this.sql.exec("CREATE TABLE IF NOT EXISTS hidden (account_id INTEGER PRIMARY KEY)");
  }

  hidden(accountId) {
    return this.sql.exec("SELECT 1 FROM hidden WHERE account_id = ?", accountId).toArray().length > 0;
  }

  /** A player was looked up: their nickname and clan (their score stays until it's counted again). */
  seen(accountId, { nickname, clanTag, clanColor }) {
    if (this.hidden(accountId)) return;
    this.sql.exec(`INSERT INTO players (account_id, nickname, clan_tag, clan_color) VALUES (?, ?, ?, ?)
      ON CONFLICT (account_id) DO UPDATE SET nickname = excluded.nickname, clan_tag = excluded.clan_tag, clan_color = excluded.clan_color`,
      accountId, nickname, clanTag || null, clanColor || null);
  }

  /** A player's score, just counted (with their nickname and clan when the caller knows them). */
  record(accountId, entry) {
    if (this.hidden(accountId)) return;
    this.sql.exec(`INSERT INTO players (account_id, nickname, clan_tag, clan_color, score, base, multiplier, wn8, battles, marks, aces, counted, rules)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (account_id) DO UPDATE SET
        nickname = COALESCE(excluded.nickname, nickname), clan_tag = COALESCE(excluded.clan_tag, clan_tag),
        clan_color = COALESCE(excluded.clan_color, clan_color), score = excluded.score, base = excluded.base,
        multiplier = excluded.multiplier, wn8 = excluded.wn8, battles = excluded.battles, marks = excluded.marks,
        aces = excluded.aces, counted = excluded.counted, rules = excluded.rules`,
      accountId, entry.nickname ?? null, entry.clanTag ?? null, entry.clanColor ?? null,
      Math.round(entry.score), Math.round(entry.base), entry.multiplier, entry.wn8 ?? null, entry.battles ?? null,
      entry.marks ?? null, entry.aces ?? null, Math.floor(Date.now() / 1000), SCORE_RULES);
  }

  /** Several at once (the clan log's members). */
  recordMany(entries) {
    for (const entry of entries) this.record(entry.accountId, entry);
  }

  /** Off the scoreboard for good, with everything kept about them deleted (or back on, when `hide` is false). */
  hide(accountId, hide) {
    if (!hide) return void this.sql.exec("DELETE FROM hidden WHERE account_id = ?", accountId);
    this.sql.exec("INSERT OR IGNORE INTO hidden (account_id) VALUES (?)", accountId);
    this.sql.exec("DELETE FROM players WHERE account_id = ?", accountId);
  }

  /** The highest scores (counted with the current rules), highest first. */
  /** How many players are on the scoreboard, and when the last was counted: { players, latest } (for sylent.eu). */
  total() {
    return this.sql.exec("SELECT COUNT(*) AS players, MAX(counted) AS latest FROM players WHERE rules = ? AND score IS NOT NULL AND nickname IS NOT NULL",
      SCORE_RULES).one();
  }

  top(limit) {
    return this.sql.exec(`SELECT account_id AS accountId, nickname, clan_tag AS clanTag, clan_color AS clanColor, score,
      multiplier, wn8, battles, marks, aces, counted FROM players
      WHERE rules = ? AND score IS NOT NULL AND nickname IS NOT NULL ORDER BY score DESC LIMIT ?`, SCORE_RULES, limit).toArray();
  }
}

// --- /search ---------------------------------------------------------------------------------------

async function search(url, env, ctx, cors) {
  const q = String(url.searchParams.get("q") ?? "").trim();
  if (!/^[\w-]{3,24}$/.test(q)) return reply({ players: [] }, 200, cors);
  const players = await cached(ctx, `search/${q.toLowerCase()}`, async () => {
    const found = await wg("account/list", { search: q, type: "startswith", limit: 10 }, env);
    return (found ?? []).map((row) => ({ accountId: num(row.account_id), nickname: String(row.nickname ?? "") }));
  }, SEARCH_SECONDS);
  return reply({ players }, 200, { ...cors, "Cache-Control": "no-store" });
}

// --- /garage ----------------------------------------------------------------------------------------

async function garage(url, env, ctx, cors, { free = false, fresh = false } = {}) {
  const accountId = Number(url.searchParams.get("account"));
  if (!Number.isInteger(accountId) || accountId <= 0) return reply({ error: "Give ?account= (the account id)." }, 400, cors);

  const answer = await cached(ctx, `garage/${accountId}`, async () => {
    const [tanks, marks, expected, wnxExpected] = await Promise.all([
      tankStats(accountId, env),
      tankMarks(accountId, env),
      expectedValues(ctx),
      wnxExpectedValues(ctx),
    ]);
    const info = await vehicles(tanks.map((tank) => tank.id), env, ctx);
    // The Spotted score, from the same numbers (the totals are the tanks' added up).
    const sum = (key) => tanks.reduce((total, tank) => total + tank[key], 0);
    const points = tankPoints(tanks, marks, (id) => num(info[id]?.tier));
    const wn8 = expected ? accountWn8(tanks, expected) : null;
    const scored = scoreOf({ battles: sum("battles"), wins: sum("wins"), damage: sum("damage"), frags: sum("frags"),
      spotted: sum("spotted"), tankPoints: points.points, wn8 });
    if (scored.base > 0) {
      ctx.waitUntil(board(env, (it) => it.record(accountId, {
        ...scored, wn8, battles: sum("battles"), marks: points.counts[0] + points.counts[1] * 2 + points.counts[2] * 3, aces: points.aces,
      })));
    }
    return {
      score: { ...scored, rank: rankName(scored.score) },
      tanks: tanks.filter((tank) => tank.battles > 0).map((tank) => {
        const vehicle = info[tank.id] ?? {};
        return {
          id: tank.id,
          name: String(vehicle.name ?? `Tank ${tank.id}`),
          short: String(vehicle.short_name ?? vehicle.name ?? ""),
          tier: num(vehicle.tier),
          nation: String(vehicle.nation ?? ""),
          type: String(vehicle.type ?? ""),
          premium: Boolean(vehicle.is_premium),
          // Wargaming gives these as http:// addresses; the same pictures are there over https.
          image: String(vehicle.images?.big_icon ?? vehicle.images?.small_icon ?? "").replace(/^http:\/\//, "https://"),
          battles: tank.battles, wins: tank.wins, damage: tank.damage, frags: tank.frags,
          spotted: tank.spotted, xp: tank.xp, survived: tank.survived, assisted: tank.assisted,
          mastery: tank.mastery,
          marks: marks[tank.id] ?? 0,
          wn8: expected?.[tank.id] ? tankWn8(tank, expected[tank.id]) : null,
          wnx: wnxExpected?.[tank.id] ? tankWnx(tank, wnxExpected[tank.id]) : null,
        };
      }),
      at: Math.floor(Date.now() / 1000),
    };
  }, GARAGE_SECONDS, fresh);
  return reply({ ...answer, free }, 200, { ...cors, "Cache-Control": "no-store" });
}

/** The player's totals in each tank (random battles): [{ id, battles, wins, damage, … }]. */
async function tankStats(accountId, env) {
  const data = await wg("tanks/stats", { account_id: accountId }, env);
  return (data?.[accountId] ?? []).map((tank) => ({
    id: num(tank.tank_id),
    battles: num(tank.all?.battles), wins: num(tank.all?.wins), damage: num(tank.all?.damage_dealt),
    frags: num(tank.all?.frags), spotted: num(tank.all?.spotted), defended: num(tank.all?.dropped_capture_points),
    xp: num(tank.all?.xp), survived: num(tank.all?.survived_battles),
    // Assisted damage (spotting and tracking), given per battle: null if Wargaming leaves it out.
    assisted: tank.all?.avg_damage_assisted == null ? null : num(tank.all.avg_damage_assisted) * num(tank.all?.battles),
    mastery: num(tank.mark_of_mastery),
  }));
}

/** Marks of excellence per tank: { tankId: 0–3 }. */
async function tankMarks(accountId, env) {
  let data;
  try {
    data = await wg("tanks/achievements", { account_id: accountId, fields: "tank_id,achievements.marksOnGun" }, env);
  } catch {
    data = await wg("tanks/achievements", { account_id: accountId }, env);   // without the field filter
  }
  return Object.fromEntries((data?.[accountId] ?? []).map((tank) =>
    [num(tank.tank_id), num(tank.achievements?.marksOnGun)]));
}

/** Names, tiers, nations, types and pictures of tanks, from the encyclopedia (kept a day, 100 at a time). */
async function vehicles(ids, env, ctx) {
  const unique = [...new Set(ids)].sort((a, b) => a - b);
  const batches = [];
  for (let i = 0; i < unique.length; i += 100) batches.push(unique.slice(i, i + 100));
  const parts = await Promise.all(batches.map((batch) => cached(ctx, `vehicles/${batch.join(",")}`, () =>
    wg("encyclopedia/vehicles", {
      tank_id: batch.join(","),
      fields: "tank_id,name,short_name,tier,nation,type,is_premium,images",
    }, env), DAY)));
  return Object.assign({}, ...parts.map((part) => part ?? {}));
}

// --- WN8 ---------------------------------------------------------------------------------------------

/** XVM's expected values: { tankId: { damage, frags, spotted, defended, winRate } }; null if unavailable. */
async function expectedValues(ctx) {
  try {
    return await cached(ctx, "wn8-expected", async () => {
      const response = await fetch(EXPECTED_URL);
      if (!response.ok) throw new Error(`expected values: HTTP ${response.status}`);
      const rows = (await response.json())?.data ?? [];
      return Object.fromEntries(rows.map((row) => [num(row.IDNum), {
        damage: Number(row.expDamage), frags: Number(row.expFrag), spotted: Number(row.expSpot),
        defended: Number(row.expDef), winRate: Number(row.expWinRate),
      }]));
    }, DAY);
  } catch (error) {
    console.error(error);
    return null;
  }
}

/** WN8 from actual and expected totals (the expected ones already multiplied by battles). */
function wn8(actual, expected) {
  if (!expected.damage || !expected.frags || !expected.spotted || !expected.defended || !expected.winRate) return null;
  const rDamage = actual.damage / expected.damage;
  const rSpot = actual.spotted / expected.spotted;
  const rFrag = actual.frags / expected.frags;
  const rDef = actual.defended / expected.defended;
  const rWin = actual.winRate / expected.winRate;
  const cWin = Math.max(0, (rWin - 0.71) / (1 - 0.71));
  const cDamage = Math.max(0, (rDamage - 0.22) / (1 - 0.22));
  const cFrag = Math.max(0, Math.min(cDamage + 0.2, (rFrag - 0.12) / (1 - 0.12)));
  const cSpot = Math.max(0, Math.min(cDamage + 0.1, (rSpot - 0.38) / (1 - 0.38)));
  const cDef = Math.max(0, Math.min(cDamage + 0.1, (rDef - 0.10) / (1 - 0.10)));
  return Math.round(980 * cDamage + 210 * cDamage * cFrag + 155 * cFrag * cSpot + 75 * cDef * cFrag + 145 * Math.min(1.8, cWin));
}

/** One tank's WN8. */
function tankWn8(tank, expected) {
  if (!tank.battles) return null;
  const b = tank.battles;
  return wn8(
    { damage: tank.damage, spotted: tank.spotted, frags: tank.frags, defended: tank.defended, winRate: (tank.wins / b) * 100 },
    { damage: expected.damage * b, spotted: expected.spotted * b, frags: expected.frags * b, defended: expected.defended * b, winRate: expected.winRate * b / b },
  );
}

/** The whole account's WN8: every tank with expected values, weighted by its battles. */
function accountWn8(tanks, expected) {
  const actual = { damage: 0, spotted: 0, frags: 0, defended: 0, wins: 0, battles: 0 };
  const want = { damage: 0, spotted: 0, frags: 0, defended: 0, winRate: 0 };
  for (const tank of tanks) {
    const exp = expected[tank.id];
    if (!exp || !tank.battles) continue;
    const b = tank.battles;
    actual.damage += tank.damage; actual.spotted += tank.spotted; actual.frags += tank.frags;
    actual.defended += tank.defended; actual.wins += tank.wins; actual.battles += b;
    want.damage += exp.damage * b; want.spotted += exp.spotted * b; want.frags += exp.frags * b;
    want.defended += exp.defended * b; want.winRate += exp.winRate * b;
  }
  if (!actual.battles) return null;
  return wn8(
    { ...actual, winRate: (actual.wins / actual.battles) * 100 },
    { ...want, winRate: want.winRate / actual.battles },
  );
}

/** tomato.gg's WNX expected values, a battle: { tankId: { damage, frags, spots, assist } }; null if
    unavailable. Read from the tanks in tomato.gg/wnx's page (written into it as tank_id:…,
    expected_damage:…, expected_frags:…, expected_spots:…, expected_assistance:…). */
async function wnxExpectedValues(ctx) {
  try {
    return await cached(ctx, "wnx-expected", async () => {
      const response = await fetch(WNX_URL, { headers: { "User-Agent": "Spotted (spotted.sylent.eu)" } });
      if (!response.ok) throw new Error(`WNX expected values: HTTP ${response.status}`);
      const page = await response.text();
      const values = {};
      const row = /tank_id:(\d+),[^{}]*?expected_damage:([\d.]+),expected_frags:([\d.]+),expected_spots:([\d.]+),expected_assistance:([\d.]+)/g;
      for (const [, id, damage, frags, spots, assist] of page.matchAll(row)) {
        values[id] = { damage: Number(damage), frags: Number(frags), spots: Number(spots), assist: Number(assist) };
      }
      if (Object.keys(values).length < 100) throw new Error("WNX expected values: the page has changed");
      return values;
    }, DAY);
  } catch (error) {
    console.error(error);
    return null;
  }
}

/** WNX from actual and expected totals (tomato.gg's formula, tomato.gg/wnx → Implementation). */
function wnx(actual, expected) {
  if (!expected.damage || !expected.frags || !expected.spots) return null;
  const rDamage = (actual.damage + actual.assist * 0.67) / (expected.damage + expected.assist * 0.67);
  const cDamage = Math.max(0, Math.min(rDamage - 0.22, (rDamage - 0.22) / (1 - 0.22)));
  const cFrag = Math.max(0, Math.min(cDamage + 0.4, (actual.frags / expected.frags - 0.12) / (1 - 0.12)));
  const cSpot = Math.max(0, Math.min(cDamage + 0.2, (actual.spots / expected.spots - 0.38) / (1 - 0.38)));
  const raw = 750 * cDamage + 200 * cFrag + 50 * cSpot;
  return Math.round(raw * (raw / 1000) ** 0.45 * 1.65);
}

/** One tank's WNX (null without its assisted damage). */
function tankWnx(tank, expected) {
  if (!tank.battles || tank.assisted == null) return null;
  const b = tank.battles;
  return wnx(
    { damage: tank.damage, frags: tank.frags, spots: tank.spotted, assist: tank.assisted },
    { damage: expected.damage * b, frags: expected.frags * b, spots: expected.spots * b, assist: expected.assist * b },
  );
}

/** The whole account's WNX: every tank with expected values, its battles added up (as tomato.gg does). */
function accountWnx(tanks, expected) {
  const actual = { damage: 0, frags: 0, spots: 0, assist: 0 };
  const want = { damage: 0, frags: 0, spots: 0, assist: 0 };
  let battles = 0;
  for (const tank of tanks) {
    const exp = expected[tank.id];
    if (!exp || !tank.battles) continue;
    if (tank.assisted == null) return null;   // Wargaming left out assisted damage: no honest WNX
    const b = tank.battles;
    actual.damage += tank.damage; actual.frags += tank.frags; actual.spots += tank.spotted; actual.assist += tank.assisted;
    want.damage += exp.damage * b; want.frags += exp.frags * b; want.spots += exp.spots * b; want.assist += exp.assist * b;
    battles += b;
  }
  return battles ? wnx(actual, want) : null;
}

// --- Shared -----------------------------------------------------------------------------------------

/** A Wargaming API method's "data"; throws when Wargaming answers with an error. */
async function wg(method, params, env) {
  const response = await fetch(`${API}/${method}/?${new URLSearchParams({ application_id: env.WOT_APPLICATION_ID, ...params })}`);
  if (!response.ok) throw new Error(`${method}: HTTP ${response.status}`);
  const body = await response.json();
  if (body?.status !== "ok") throw new Error(`${method}: ${body?.error?.message ?? "error"}`);
  return body.data;
}

/** A value from the Worker's cache, or made by `make` and kept for `seconds` (a number, or worked out from the value) (`fresh`: made anew either way). */
async function cached(ctx, key, make, seconds, fresh = false) {
  const cache = caches.default;
  const cacheKey = new Request(`https://wot.cache/${encodeURIComponent(key)}`);
  const hit = fresh ? null : await cache.match(cacheKey);
  if (hit) return hit.json();
  const value = await make();
  if (value != null) {
    ctx.waitUntil(cache.put(cacheKey, new Response(JSON.stringify(value), {
      headers: { "Cache-Control": `max-age=${typeof seconds === "function" ? seconds(value) : seconds}` },
    })));
  }
  return value;
}

const num = (value) => Number(value) || 0;

/** Only the sites in ALLOWED_ORIGINS may read the answers. */
function corsHeaders(request, env) {
  const origin = request.headers.get("Origin") ?? "";
  const allowed = String(env.ALLOWED_ORIGINS ?? "").split(",").map((item) => item.trim()).filter(Boolean);
  const headers = { "Access-Control-Allow-Methods": "GET, OPTIONS", Vary: "Origin" };
  if (allowed.includes(origin)) headers["Access-Control-Allow-Origin"] = origin;
  return headers;
}

function reply(body, status, headers) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...headers, "Content-Type": "application/json; charset=utf-8" },
  });
}
