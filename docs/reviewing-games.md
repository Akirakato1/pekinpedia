# Reviewing a game from YouTube

The current backfill starts with 2026 uploads in UTC. In the newest-first catalog, work through [the January 1 LeBlanc upload](https://www.youtube.com/watch?v=q_7oY7Ju3F0) and leave earlier uploads for a later pass.

1. Open the upload using its timestamped link and work through its Summoner’s Rift games in order. Across a cut, look for a fresh game clock, a changed champion or team lineup, or a mode change to identify the next segment. Keep the existing game-start timestamp when the archive already has a chapter for that game. Pause on the earliest clear in-game HUD and read both starting summoner spells beside the champion abilities. Store their Riot IDs in `summonerSpells` in left-to-right order, the D and F slots by default, with `evidence.summonerSpellsAt` at the frame you checked. For Unsealed Spellbook, look before the first swap. Never carry summoner spells over from another game.
2. Pause on the edited rune-page overlay near the opening. Record the primary path and four selections, the secondary path and two selections, and all three stat shards at `runesAt`. Use the patch shown in the video when available. The overlay can appear before `startSeconds`.
3. Scan around **01:50–02:10 on the in-game clock**. The minimap’s white rectangle shows where the camera is aimed. Confirm that PekinWoof’s champion is on screen in that lane, then identify the enemy visibly laning against him. If he pans to another player or follows a roam, check another frame where his own champion is back in lane. In bot lane, check his starter item for a support quest item to distinguish support from carry. Use `lane: "bot"` for either, with `role: "support"` when the footage confirms that role. On a lane swap, keep the role and observed lane separately. Leave an ambiguous lane, role, or opponent unresolved.
4. Locate Victory or Defeat and pause just before it on the last readable game HUD. Record the visible KDA and final inventory at `finalHudAt`, and use the result screen to confirm the outcome. Use `scoreboardAt` if a final scoreboard is shown. Include completed items and boots in final inventory order. Use `[]` when the final inventory is visible and has no qualifying items. Use `null` when an edit hides the ending or the inventory is unreadable.
5. Check the postgame ranked lobby before the cut into the next game. Record the tier shown for PekinWoof with `rankAt` and include the division when visible. A new lineup or reset game clock signals that the previous game’s evidence window has ended.

Use the local champion, summoner spell, rune, and item identifiers in `data/game-assets.json`. Every stored timestamp is whole seconds from the start of the YouTube upload. For example, if the matchup at **02:00 in game** appears at **32:14 on YouTube**, enter `laneAt: 1934`. Footage is sufficient to review historical games. Optional match records can provide independent confirmation.

Open each game directly from its timestamped YouTube link. Keep one review record per game and check that each evidence timestamp belongs to that game before saving.

Give an observed rank with its evidence timestamp. Add `rankDivision` under `evidence` as `1` through `4` when the screen shows a division. When the footage does not show a rank, omit `rank`. For gameplay reviews, the command uses the most recent observed rank earlier in the upload, or the first observed rank later in the upload. If the upload has no observed rank, the game gets Master with `assumed-master` provenance. Chapter-only entries remain eligible for review.

On a later game, set `runePageAbsent` to `true` only after checking that its rune page is absent. The command copies the first Summoner’s Rift game’s rune page when that page is verified directly from footage and the later game has no verified rune data. Record every game start before relying on this fallback. Use omission when the footage has yet to be checked or the rune page is visible but unreadable.

## Record a checked-unavailable field

When the footage still leaves a field unreadable after checking the relevant part of the game, leave its value null and add an entry under `evidence.unavailable`. Use the time that lets another reviewer see the obstruction or edit, and say what you checked. A quick scan or an uninspected opening stays pending. This applies to `lane`, `opponent`, `kda`, `runes`, `items`, `summonerSpells`, and optionally `result`.

```json
{
  "gameplayAt": 42,
  "unavailable": {
    "runes": {
      "checked": true,
      "at": 42,
      "reason": "Checked the entire opening through the first wave. The edit starts in lane and never shows a rune page."
    }
  }
}
```

These are fields inside `evidence`. Add a `gameplayAt` checkpoint that shows the confirmed game when you have no other visual checkpoint to enter. The command links each unavailable claim to the supplied YouTube timestamp. To retract one and return that field to pending, submit `null` for its entry under `evidence.unavailable`. A verified value or eligible inherited rune page resolves the checked-unavailable entry automatically.

## Capture a batch from local footage

With FFmpeg on `PATH`, use the [frame extraction helper](../scripts/extract-review-frames.mjs) on an authorized local video. Supply the timestamps on that file’s timeline to capture the four checkpoints in one command.

```sh
node scripts/extract-review-frames.mjs video.mp4 review-frames runes=00:00:12 lane=00:02:41 final-hud=00:27:08 postgame=00:27:45
```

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
  "summonerSpells": [4, 12],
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
    "summonerSpellsAt": 8,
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

The command updates the game at that upload and start time, or adds it if it is missing. To correct a start, supply the old timestamp in `previousStartSeconds` and the corrected timestamp in `startSeconds`. Give `videoDurationSeconds` when the exact length is available. The command checks timestamps against known game boundaries and accepts the boundary second when it still shows the preceding scoreboard.

When YouTube supplies the exact publication time, include `videoPublishedTimestamp` as a UTC ISO timestamp such as `2026-01-01T02:45:35Z`. Convert any displayed offset to UTC first. The command records the UTC publication day, replaces the relative age label, and rejects a timestamp that conflicts with an existing exact time.

Existing observed ranks and verified rune data are retained when omitted or supplied as `null`. Set `runePageAbsent` to `false` to retract an inherited page. A later patch must still support the original rune selections before they can be carried over.

After checking the entire upload, set `videoComplete: true` and give `expectedGameStarts` as the list of every verified Summoner’s Rift start. Each game needs confirmed footage and a recorded or checked-unavailable value for its lane, opponent, final KDA, rune page, and finished items. For new reviews, also record both starting spells or document why they are unavailable. Existing reviewed games can be backfilled independently. Eligible inherited rune pages count as recorded. This marks the review complete even if one of the builds cannot be recreated. For an upload containing only other modes, submit `mode: "no-summoners-rift"`, `videoComplete: true`, `expectedGameStarts: []`, and a brief description under `evidence.notes`. Optional `evidence.matchId` and `evidence.matchSource` can record independent corroboration.

If a creator’s chapter marker cuts off the final evidence, add `verifiedChapterStart` with the exact chapter `label` and the first clean whole second under `seconds`. Describe the transition in `evidence.notes`. The archive retains the published chapter time and uses the footage-confirmed time to bound reviews.

For bot carries from patch 16.1.1 onward, check the role quest slot after the trinket for boots. A completed build can have six items plus those boots.

## Backfill starting summoner spells

Start with the existing reviewed games that have a start time and no `summonerSpells` or checked-unavailable spell evidence. Open the timestamped game link, read the opening HUD, and submit one review JSON per game with its existing `videoId` and `startSeconds`, `mode: "summoners-rift"`, `summonerSpells`, and `evidence.summonerSpellsAt`. The command preserves the other fields. If an exact public match record supplies the starting slots, use `evidence.summonerSpellsSource: "match-record"` and its verified `matchId` or `matchSource` instead of a footage timestamp. Confirm the game by champion, KDA, duration, and lineup before applying external evidence. Leave unchecked or uncertain games pending.

Run `node scripts/audit-archive.mjs` before publishing a batch. The audit reports review coverage and flags broken references, timestamp boundaries, invalid builds, and unsupported source labels. Review the original footage for any flagged rows.
