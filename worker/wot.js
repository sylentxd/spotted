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
                           "battles", "wins", "damage", "rating", "lastBattle" }, …], "at" }
           The clan and everyone in it (highest role first), with each member's totals (random
           battles) and personal rating. No WN8 per member: that needs every member's tanks, one
           request each. Kept for CLAN_SECONDS.

     GET /garage?account=<account id>
       200 { "tanks": [{ "id", "name", "short", "tier", "nation", "type", "premium", "image",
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

     404 { "error" }  no player with that name;  502 { "error" }  Wargaming didn't answer

   WN8: the community rating, from each tank's "expected values" (the table XVM publishes, kept for a
   day): a player's damage, kills, spots, defence and wins next to what's expected in the same tanks.

   Setup: see worker/README.md. Secret WOT_APPLICATION_ID; ALLOWED_ORIGINS lists the sites that may
   read the answers. */

const API = "https://api.worldoftanks.eu/wot";
const EXPECTED_URL = "https://static.modxvm.com/wn8-data-exp/json/wn8exp.json";
const PLAYER_SECONDS = 5 * 60;
const GARAGE_SECONDS = 10 * 60;
const CLAN_SECONDS = 10 * 60;
const SEARCH_SECONDS = 60 * 60;
const DAY = 24 * 3600;

export default {
  async fetch(request, env, ctx) {
    const cors = corsHeaders(request, env);
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    if (request.method !== "GET") return reply({ error: "Only GET is supported." }, 405, cors);
    if (!cors["Access-Control-Allow-Origin"]) return reply({ error: "This helper only answers spotted.sylent.eu." }, 403, cors);
    if (!env.WOT_APPLICATION_ID) return reply({ error: "The helper has no Wargaming application ID." }, 502, cors);
    const url = new URL(request.url);
    try {
      if (url.pathname === "/player") return await player(url, env, ctx, cors);
      if (url.pathname === "/clan") return await clan(url, env, ctx, cors);
      if (url.pathname === "/search") return await search(url, env, ctx, cors);
      if (url.pathname === "/garage") return await garage(url, env, ctx, cors);
      if (url.pathname === "/medals") return await medals(url, env, ctx, cors);
      return reply({ error: "Not found." }, 404, cors);
    } catch (error) {
      console.error(error);
      return reply({ error: "Wargaming didn't answer. Try again in a minute." }, 502, cors);
    }
  },
};

// --- /player ----------------------------------------------------------------------------------------

async function player(url, env, ctx, cors) {
  const name = String(url.searchParams.get("name") ?? "").trim();
  if (!/^[\w-]{3,24}$/.test(name)) return reply({ error: "Give ?name= (a World of Tanks nickname)." }, 400, cors);
  const accountId = await cached(ctx, `account/${name.toLowerCase()}`, async () => {
    const found = await wg("account/list", { search: name, type: "exact" }, env);
    return found?.[0]?.account_id ?? 0;
  }, DAY);
  if (!accountId) return reply({ error: `No player called ${name} on the EU server.` }, 404, cors);

  const answer = await cached(ctx, `player/${accountId}`, async () => {
    const [info, tanks, expected, membership] = await Promise.all([
      wg("account/info", { account_id: accountId }, env).then((data) => data?.[accountId]),
      tankStats(accountId, env),
      expectedValues(ctx),
      // No clan shown if Wargaming's clan service doesn't answer: the rest still shows.
      wg("clans/accountinfo", { account_id: accountId }, env).then((data) => data?.[accountId]).catch(() => null),
    ]);
    if (!info) return null;
    const all = info.statistics?.all ?? {};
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
        maxXp: num(all.max_xp), blocked: num(all.avg_damage_blocked),
      },
      wn8: expected ? accountWn8(tanks, expected) : null,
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
  }, PLAYER_SECONDS);
  if (!answer) return reply({ error: `No player called ${name} on the EU server.` }, 404, cors);
  return reply(answer, 200, { ...cors, "Cache-Control": "no-store" });
}

// --- /clan -----------------------------------------------------------------------------------------

// Highest first: the order members are listed in.
const ROLES = ["commander", "executive_officer", "personnel_officer", "combat_officer", "intelligence_officer",
  "quartermaster", "recruitment_officer", "junior_officer", "private", "recruit", "reservist"];
const rank = (role) => (ROLES.indexOf(role) + 1) || ROLES.length + 1;

async function clan(url, env, ctx, cors) {
  const tag = String(url.searchParams.get("tag") ?? "").trim();
  if (!/^[\w-]{2,5}$/.test(tag)) return reply({ error: "Give ?tag= (a clan tag)." }, 400, cors);
  const clanId = await cached(ctx, `clan-tag/${tag.toLowerCase()}`, async () => {
    const found = await wg("clans/list", { search: tag, limit: 100, fields: "clan_id,tag" }, env);
    return (found ?? []).find((row) => String(row.tag).toLowerCase() === tag.toLowerCase())?.clan_id ?? 0;
  }, DAY);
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
      fields: "global_rating,last_battle_time,statistics.all.battles,statistics.all.wins,statistics.all.damage_dealt",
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
          battles: num(all.battles), wins: num(all.wins), damage: num(all.damage_dealt),
          rating: num(account.global_rating), lastBattle: num(account.last_battle_time),
        };
      }).sort((a, b) => rank(a.role) - rank(b.role) || a.nickname.localeCompare(b.nickname)),
      at: Math.floor(Date.now() / 1000),
    };
  }, CLAN_SECONDS);
  if (!answer) return reply({ error: `No clan [${tag}] on the EU server.` }, 404, cors);
  return reply(answer, 200, { ...cors, "Cache-Control": "no-store" });
}

/** A clan's emblem (64 px, else 32), over https. */
function emblem(emblems) {
  const src = emblems?.x64?.portal ?? emblems?.x64?.wot ?? emblems?.x32?.portal ?? "";
  return String(src).replace(/^http:\/\//, "https://");
}

// --- /medals ---------------------------------------------------------------------------------------

async function medals(url, env, ctx, cors) {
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
  }, GARAGE_SECONDS);
  return reply(answer, 200, { ...cors, "Cache-Control": "no-store" });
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

async function garage(url, env, ctx, cors) {
  const accountId = Number(url.searchParams.get("account"));
  if (!Number.isInteger(accountId) || accountId <= 0) return reply({ error: "Give ?account= (the account id)." }, 400, cors);

  const answer = await cached(ctx, `garage/${accountId}`, async () => {
    const [tanks, marks, expected] = await Promise.all([
      tankStats(accountId, env),
      tankMarks(accountId, env),
      expectedValues(ctx),
    ]);
    const info = await vehicles(tanks.map((tank) => tank.id), env, ctx);
    return {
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
          spotted: tank.spotted, xp: tank.xp, survived: tank.survived,
          mastery: tank.mastery,
          marks: marks[tank.id] ?? 0,
          wn8: expected?.[tank.id] ? tankWn8(tank, expected[tank.id]) : null,
        };
      }),
      at: Math.floor(Date.now() / 1000),
    };
  }, GARAGE_SECONDS);
  return reply(answer, 200, { ...cors, "Cache-Control": "no-store" });
}

/** The player's totals in each tank (random battles): [{ id, battles, wins, damage, … }]. */
async function tankStats(accountId, env) {
  const data = await wg("tanks/stats", { account_id: accountId }, env);
  return (data?.[accountId] ?? []).map((tank) => ({
    id: num(tank.tank_id),
    battles: num(tank.all?.battles), wins: num(tank.all?.wins), damage: num(tank.all?.damage_dealt),
    frags: num(tank.all?.frags), spotted: num(tank.all?.spotted), defended: num(tank.all?.dropped_capture_points),
    xp: num(tank.all?.xp), survived: num(tank.all?.survived_battles),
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

// --- Shared -----------------------------------------------------------------------------------------

/** A Wargaming API method's "data"; throws when Wargaming answers with an error. */
async function wg(method, params, env) {
  const response = await fetch(`${API}/${method}/?${new URLSearchParams({ application_id: env.WOT_APPLICATION_ID, ...params })}`);
  if (!response.ok) throw new Error(`${method}: HTTP ${response.status}`);
  const body = await response.json();
  if (body?.status !== "ok") throw new Error(`${method}: ${body?.error?.message ?? "error"}`);
  return body.data;
}

/** A value from the Worker's cache, or made by `make` and kept for `seconds`. */
async function cached(ctx, key, make, seconds) {
  const cache = caches.default;
  const cacheKey = new Request(`https://wot.cache/${encodeURIComponent(key)}`);
  const hit = await cache.match(cacheKey);
  if (hit) return hit.json();
  const value = await make();
  if (value != null) {
    ctx.waitUntil(cache.put(cacheKey, new Response(JSON.stringify(value), {
      headers: { "Cache-Control": `max-age=${seconds}` },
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
