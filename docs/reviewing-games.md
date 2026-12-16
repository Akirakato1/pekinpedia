# Reviewing a game from YouTube

1. Open an upload in [the PekinWoof archive](https://www.youtube.com/@PekinWoof/videos) and identify each Summoner’s Rift game. Keep the existing game-start timestamp when the archive already has a chapter for that game. Review the games separately in multi-game uploads.
2. Pause when PekinWoof shows the rune page near the start. Record the primary path and four selections, the secondary path and two selections, and all three stat shards. Use the patch visible in the video when available.
3. Confirm lane and opposing champion from the opening matchup. Follow his position on the minimap, then check which enemy champion he actually lanes against. During a lane swap, record the opening matchup and explain the swap in the notes.
4. Pause on the final scoreboard. Read PekinWoof’s KDA and final inventory. Include completed items and boots, preserving the scoreboard order. Leave out components, consumables, and trinkets. Use `[]` when a visible scoreboard shows no qualifying items and `null` when the inventory is unreadable.

Use Riot IDs from `data/game-assets.json`. Times are whole seconds from the start of the YouTube upload. Video evidence is sufficient. A public match record can corroborate the review when the lineup and KDA agree.

## Add or update the archive

Create `review.json` using this template and replace the example values with your observations.

```json
{
  "videoId": "REPLACE_WITH_VIDEO_ID",
  "startSeconds": 0,
  "mode": "summoners-rift",
  "champion": "Sion",
  "lane": "mid",
  "opponent": "Lissandra",
  "patch": "16.23.1",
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
    "laneAt": 221,
    "scoreboardAt": 2282,
    "notes": "Rune selections, opening matchup, and final inventory are visible."
  }
}
```

```sh
node scripts/review-game.mjs review.json
```

The command updates the game at that upload and start time, or adds it if the archive has no entry. Omitted fields retain their existing values. Use `null` to clear a field that remains uncertain. Leave `runes` unset or null until the entire page is readable. Set `videoComplete` to `true` once every Summoner’s Rift game in the upload has been reviewed. Optional `evidence.matchId` and `evidence.matchSource` can capture an independent match record.
