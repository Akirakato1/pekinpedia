# Reviewing a game from YouTube

1. Open an upload in [the PekinWoof archive](https://www.youtube.com/@PekinWoof/videos) and identify each Summoner’s Rift game. Keep the existing game-start timestamp when the archive already has a chapter for that game. Review the games separately in multi-game uploads.
2. Pause when PekinWoof shows the rune page near the start. Record the primary path and four selections, the secondary path and two selections, and all three stat shards. Use the patch and rank visible in the video when available. Record the timestamps in `runesAt` and `rankAt` respectively. Pregame footage can precede `startSeconds`.
3. Confirm lane and opposing champion from the opening matchup. Follow his position on the minimap, then check which enemy champion he actually lanes against. Add `role` if a lane swap or support assignment makes the intended role different from the observed lane. Use `bot` for the bottom lane and `support` for the support role.
4. Pause on the final scoreboard and record `scoreboardAt`. When only the game-end HUD is shown, use `finalHudAt` and record only the fields visible there. Include completed items and boots in final inventory order. Use `[]` when the final inventory is visible and has no qualifying items. Use `null` when the inventory is unreadable.

Use the local champion, rune, and item identifiers in `data/game-assets.json`. Times are whole seconds from the start of the YouTube upload. Footage is sufficient to review historical games. Optional match records can provide independent confirmation.

Give an observed rank with its evidence timestamp. Add `rankDivision` under `evidence` as `1` through `4` when the screen shows a division. When the footage does not show a rank, omit `rank`. For gameplay reviews, the command uses the most recent observed rank earlier in the upload, or the first observed rank later in the upload. If the upload has no observed rank, the game gets Master with `assumed-master` provenance. Chapter-only entries remain eligible for review.

On a later game, set `runePageAbsent` to `true` only after checking that its rune page is absent. The command copies the first Summoner’s Rift game’s rune page when that page is verified directly from footage and the later game has no verified rune data. Record every game start before relying on this fallback. Use omission when the footage has yet to be checked or the rune page is visible but unreadable.

## Add or update the archive

Create `review.json` using this template and replace the example values with your observations.

```json
{
  "videoId": "REPLACE_WITH_VIDEO_ID",
  "startSeconds": 0,
  "mode": "summoners-rift",
  "champion": "Sion",
  "lane": "mid",
  "role": "mid",
  "opponent": "Lissandra",
  "patch": "16.23.1",
  "rank": "master",
  "kda": { "kills": 4, "deaths": 10, "assists": 5 },
  "runes": {
    "primaryStyle": 8400,
    "secondaryStyle": 8300,
    "primary": [8437, 8446, 8473, 8451],
    "secondary": [8321, 8410],
    "shards": [5005, 5001, 5001]
  },
  "items": [3748, 3181, 3172, 3073, 2512, 3053],
  "result": "win",
  "evidence": {
    "runesAt": 12,
    "rankAt": 9,
    "laneAt": 221,
    "scoreboardAt": 2282,
    "notes": "Rune selections, opening matchup, and final inventory are visible."
  }
}
```

```sh
node scripts/review-game.mjs review.json
```

The command updates the game at that upload and start time, or adds it if it is missing. Existing observed ranks and verified rune data are retained when omitted or supplied as `null`. Set `runePageAbsent` to `false` to clear an inherited page when you find the fallback was applied incorrectly. Set `videoComplete` to `true` once every Summoner’s Rift game in the upload has been reviewed. Optional `evidence.matchId` and `evidence.matchSource` can record independent corroboration.
