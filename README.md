# Pekinpedia

A static archive of Summoner’s Rift games from [PekinWoof’s main YouTube channel](https://www.youtube.com/@PekinWoof/videos), starting in 2025. Search by champion and filter by season or role to find timestamped games, indexed uploads, recorded rune pages, and finished items and boots. The archive labels the footage behind each review and marks details the footage could not establish.

The archive covers uploads from January 1, 2025 UTC onward. Where available, match details include timestamped tips from PekinWoof’s commentary. Copy image adds the same advice to the build card.

## Run locally

Serve the repository over HTTP, then open `http://localhost:8000`.

```sh
python -m http.server 8000
```

## Sync and publish

In [Settings → Pages](https://github.com/Akirakato1/pekinpedia/settings/pages), select **GitHub Actions** as the publishing source. The workflow checks [the official YouTube uploads feed](https://www.youtube.com/feeds/videos.xml?channel_id=UCP9q8DRbsTDPhU4E0R3-1rA) twice an hour, commits changes to `data/archive.json`, and deploys the same snapshot to [GitHub Pages](https://akirakato1.github.io/pekinpedia/). New uploads appear in Guide videos automatically. Their individual match rows are added after a footage review. The Actions tab also offers an on-demand refresh. GitHub can delay scheduled runs, and the feed covers recent uploads.

Use Node.js 24 or newer to refresh the feed manually. Set `YOUTUBE_API_KEY` locally to use the official YouTube Data API for an uploads inventory from the archive start date and exact metadata. Keep the key out of this repository. Refreshing preserves manually reviewed game rows.

```sh
node scripts/sync-youtube.mjs
node scripts/sync-game-assets.mjs
```

[`data/archive.json`](data/archive.json) contains the upload index and per-game evidence. Games use the publication time of their upload. Historical rows can have a date without an exact time. A confirmed publication year can be recorded as `publicationYear` while the exact UTC upload day is pending. Each reviewed game uses the YouTube ID and start time as its identity. Include the game patch when known so older rune and item records use the appropriate metadata. Rank and rune pages carried over from other games in an upload retain their source, and the Master fallback is labeled as assumed.

The [game review guide](docs/reviewing-games.md) explains how to capture evidence from the video, [review transcript tips](docs/reviewing-games.md#tips-from-the-commentary) and update the archive with `node scripts/review-game.mjs`.

Run `node scripts/audit-archive.mjs` to check game boundaries, patch-specific builds, and source provenance and report the remaining review coverage. The Pages workflow runs this check before publishing.

## League client

For an item set, use **Collection → Items → Import Item Sets** and paste the copied set or open the downloaded JSON. Exports include client-available finished items and boots. For runes, use **Collection → Runes** to recreate the page from the on-site board or copied selections.

Champion portraits and game metadata come from [Riot Data Dragon](https://developer.riotgames.com/docs/lol#data-dragon). The creator avatar and thumbnails are sourced from his YouTube channel. Sprite sheets contain Riot game icons. Pekinpedia is a fan project and is unaffiliated with Riot Games and PekinWoof.
