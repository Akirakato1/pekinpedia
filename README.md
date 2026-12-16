# Pekinpedia

A static archive of Summoner’s Rift games from [PekinWoof’s main YouTube channel](https://www.youtube.com/@PekinWoof/videos), starting in 2023. Search by champion to find timestamped games, indexed uploads, recorded rune pages, and finished items and boots. The archive labels chapter and scoreboard evidence and leaves unavailable details pending.

## Run locally

Serve the repository over HTTP, then open `http://localhost:8000`.

```sh
python -m http.server 8000
```

## Sync and publish

[GitHub Pages](https://akirakato1.github.io/pekinpedia/) uses **GitHub Actions** as its publishing source. The workflow checks [the official YouTube uploads feed](https://www.youtube.com/feeds/videos.xml?channel_id=UCP9q8DRbsTDPhU4E0R3-1rA) twice an hour, commits changes to `data/archive.json`, and deploys the same snapshot. The Actions tab also offers an on-demand refresh. GitHub can delay scheduled runs, and the feed covers recent uploads.

Use Node.js 24 or newer to refresh the feed manually. Set `YOUTUBE_API_KEY` locally to use the official YouTube Data API for a full uploads inventory and exact metadata. Keep the key out of this repository. Refreshing preserves manually reviewed game rows.

```sh
node scripts/sync-youtube.mjs
node scripts/sync-game-assets.mjs
```

[`data/archive.json`](data/archive.json) contains the upload index and per-game evidence. Uploads with only title metadata can have a null publication date. Each reviewed game uses the YouTube ID and start time as its identity. Add the exact opponent, role, final KDA, finished inventory and rune IDs only when supported by the linked video or independently matched game data. Use `null` for an unverified field. Include the game patch when known so older rune and item records can use the appropriate metadata.

## League client

For an item set, use **Collection → Items → Import Item Sets** and paste the copied set or open the downloaded JSON. Exports include client-available finished items and boots. For runes, use **Collection → Runes** to recreate the page from the on-site board or copied selections.

Champion portraits and game metadata come from [Riot Data Dragon](https://developer.riotgames.com/docs/lol#data-dragon). The creator avatar and thumbnails are sourced from his YouTube channel. Sprite sheets contain Riot game icons. Pekinpedia is a fan project and is unaffiliated with Riot Games and PekinWoof.
