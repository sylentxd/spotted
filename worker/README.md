# Spotted: the World of Tanks helper

Spotted (spotted.sylent.eu) shows a player's World of Tanks numbers and garage. The page can't ask Wargaming's API
without showing the application ID, so this small Cloudflare Worker (`wot.js`) asks it instead (EU
server), works out WN8, and hands the page the answers.

## Set it up

1. Get an **application ID** at https://developers.wargaming.net (log in, region EU →
   *My Applications* → *Add application*, a type **without** an IP address list). Keep it private.
2. In this folder (PowerShell):

   ```
   npx.cmd wrangler deploy
   npx.cmd wrangler secret put WOT_APPLICATION_ID
   ```

   Paste the ID when asked. It's a secret, so later deploys keep it.
3. The Worker's address (shown by the deploy, e.g. `https://spotted.<you>.workers.dev`) must match
   `WOT_API` in `js/config.js`.

`ALLOWED_ORIGINS` in `wrangler.toml` lists the sites that may read the answers.

### The scoreboard

Spotted's scoreboard (Stats → "See the scoreboard", `?board`) lives in a Durable Object (`SCOREBOARD`,
SQLite storage, on Cloudflare's free plan): `wrangler.toml` sets it up, the next deploy creates it.
Players get on it by being looked up (their garage scores them); the clan log adds its clans' members.

To take someone off (they asked to be), set your own IP address as a secret once:

```
npx.cmd wrangler secret put EXEMPT_IPS
```

then open `https://spotted.<you>.workers.dev/scoreboard/hide?account=<account id>` in your browser
(`&undo=1` puts them back) and press the button there.

### The clan log (Dopamine's feed, trends and scoreboard)

A scheduled job (every 10 minutes) follows the clans in `TRACKED_CLANS` and keeps what it learns in a
KV namespace. Once:

```
npx.cmd wrangler kv namespace create LOG
```

Put the `id` it prints in `wrangler.toml` (`[[kv_namespaces]]`, binding `LOG`), then deploy. The first
scores are in within minutes; everyone is counted in about two hours (8 members a run); the feed starts
with the second run, the weekly numbers after a day and the trends from the second day.

## Good to know

- Answers are kept for a while: a player's numbers 5 minutes, the garage 10, nickname searches an hour, tank names and pictures
  and WN8's expected values a day. However many people open the page, Wargaming is asked about as often.
- **WN8** isn't from Wargaming: it compares the player's damage, kills, spots, defence and wins with the
  "expected values" XVM publishes (https://static.modxvm.com/wn8-data-exp/json/wn8exp.json). If that file
  can't be had, WN8 shows "–" and everything else still works.
- Test it: `https://spotted.<you>.workers.dev/player?name=Sylentxd` answers only from the allowed sites,
  so open spotted.sylent.eu (or the page from a local server on port 8000) instead.
