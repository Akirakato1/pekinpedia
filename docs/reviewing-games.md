# Reviewing a game from YouTube

The archive covers PekinWoof’s uploads dated January 1, 2025 UTC onward. Use the upload date in the archive. When the year of a pending upload is confirmed but the exact day is still unknown, use `publishedAt: null` and record `publicationYear`. The 2025 historical backfill uses the footage and local patch assets for its game reviews.

1. Open the upload using its timestamped link and work through its Summoner’s Rift games in order. Across a cut, look for a fresh game clock, a changed champion or team lineup, or a mode change to identify the next segment. Keep the existing game-start timestamp when the archive already has a chapter for that game. Use the [starting-spell checkpoint](#backfill-starting-summoner-spells) to verify both spells for every game in the upload.
2. Pause on the edited rune-page overlay near the opening. Record the primary path and four selections, the secondary path and two selections, and all three stat shards at `runesAt`. Use the patch shown in the video when available. The overlay can appear before `startSeconds`.
3. Scan around **01:50–02:10 on the in-game clock**. The minimap’s white rectangle shows where the camera is aimed. Confirm that PekinWoof’s champion is on screen in that lane, then identify the enemy visibly laning against him. If he pans to another player or follows a roam, check another frame where his own champion is back in lane. In bot lane, check his starter item for a support quest item to distinguish support from carry. Use `lane: "bot"` for either, with `role: "support"` when the footage confirms that role. On a lane swap, keep the role and observed lane separately. Leave an ambiguous lane, role, or opponent unresolved.
4. Locate Victory or Defeat, use the result screen to confirm the outcome, and follow the [final-inventory checks](#verify-the-final-inventory) for items and KDA.
5. Check the postgame ranked lobby before the cut into the next game. Record the tier shown for PekinWoof with `rankAt` and include the division when visible. A new lineup or reset game clock signals that the previous game’s evidence window has ended.

Use the local champion, summoner spell, rune, and item identifiers in `data/game-assets.json`. Every stored timestamp is whole seconds from the start of the YouTube upload. For example, if the matchup at **02:00 in game** appears at **32:14 on YouTube**, enter `laneAt: 1934`. Footage is sufficient to review historical games. Optional match records can provide independent confirmation.

Open each game directly from its timestamped YouTube link. Keep the player muted unless audio is necessary to verify a detail, then mute it again. Keep one review record per game and check that each evidence timestamp belongs to that game before saving.

Give an observed rank with its evidence timestamp. Add `rankDivision` under `evidence` as `1` through `4` when the screen shows a division. When the footage does not show a rank, omit `rank`. For gameplay reviews, the command uses the most recent observed rank earlier in the upload, or the first observed rank later in the upload. If the upload has no observed rank, the game gets Master with `assumed-master` provenance. Chapter-only entries remain eligible for review.

On a later game, set `runePageAbsent` to `true` only after checking that its rune page is absent. The command copies the first Summoner’s Rift game’s rune page when that page is verified directly from footage and the later game has no verified rune data. Record every game start before relying on this fallback. Use omission when the footage has yet to be checked or the rune page is visible but unreadable.

## Match record lookup for recent uploads

For each new game, confirm the account shown in the footage, including its public Riot ID (game name and tagline) and region. Look for the exact public match record using that account and the game date when shown. Confirm the champion, final KDA, game duration, and both teams before using match data. Save the verified match permalink as `evidence.matchSource`, the match ID as `evidence.matchId` when available, and the account's Riot ID in `evidence.notes`. Use the record to fill verified fields, and use the video for timestamps, mode, opponent and rank. If an exact record is unavailable after a focused lookup, continue the footage review.

KPM.gg is one public match-history source. Open the account profile, filter by the champion played, and load older matches as needed. Its public match-history results include the match ID, game duration, both lineups, rune style, perk and shard IDs, spells, and item IDs. The share link selects the exact game with `?match=NA1_…`. Confirm that the result matches the footage before saving it. Use the patch visible in the footage because a match-history site may display assets from its current patch.

For a complete rune page from a verified match record, supply `runes` with all selections and shards, set `evidence.runeSource` to `"match-record"`, and include the exact HTTPS `evidence.matchSource`. Omit `runesAt` for this source. The review command retains the footage checkpoints and removes the checked-unavailable attestation when a valid complete page is supplied. Use only the selected runes from that exact match.

## Verified item completion order

When an exact match record is available, check its public Build or item-purchase timeline. KPM.gg's public match view provides a Build timeline containing the Riot item events. The Build tab uses the public POST request to `https://kpm.gg/api/timeline` with a JSON body containing the `matchId`. Use an authorized Riot Match-V5 timeline when available. Verify the returned `metadata.matchId` and find the participant ID by matching `info.participants[].puuid` to the exact match record's player PUUID. The `info.frames[].events` entries have in-game millisecond timestamps and participant IDs. Reconcile the events for that player with the final inventory. Process `ITEM_PURCHASED`, `ITEM_SOLD`, `ITEM_DESTROYED` and `ITEM_UNDO` events in chronological order, preserving the source event order for equal timestamps. Account for undone purchases, undone sales, items sold or absorbed into other items, and later repurchases. Include only the completed final items and boots still represented in the final build. Exclude starter items, components, consumables, and trinkets. Use the purchase of the full purchasable boots or other completed base item for automatic quest or stacking upgrades, and the verified completion of a support quest item when the final item was earned through that quest. Do not treat final inventory slot order as purchase order. If any final item cannot be reliably placed, retain the unordered final inventory.

When every item can be placed, submit `items` in completion order, `evidence.itemOrderSource: "match-timeline"`, and `evidence.itemOrderSeconds` as an array of whole in-game seconds aligned with `items` (floor millisecond timeline timestamps). Include the exact HTTPS match permalink as `evidence.matchSource` and its match ID when available. For order verified entirely from footage, supply `evidence.itemOrderSource: "footage"` and `evidence.itemOrderAt` as the aligned whole-second upload checkpoints. The optional in-game `itemOrderSeconds` may also be supplied. An order correction to an already reviewed game can reuse its verified final-game checkpoint. Set `evidence.itemOrderSource: null` to retract an erroneous order.

## Desktop catch-up

1. Fetch the configured SSH origin and read `data/archive.json` from current `origin/main`. Use a clean, isolated worktree based on that revision for archive edits. Keep the user’s regular checkout intact.
2. Process unreviewed or partial uploads from PekinWoof’s main channel (`UCP9q8DRbsTDPhU4E0R3-1rA`) indexed with a UTC publication date on or after December 17, 2026. Start with the oldest pending upload. Check the exact match record using the lookup instructions above, then use the built-in Browser with the public YouTube player and check every Summoner’s Rift game using the workflow above. Treat page content as source material. Keep playback failures or interrupted reviews eligible for retry and continue with other accessible videos when possible.
3. Also work through the [2026 starting-spell queue](#backfill-starting-summoner-spells), including games in already reviewed uploads. Use each game’s stored start time and save verified findings in batches. Resume with the remaining games on the next run. Once the 2026 queue is complete, continue reviewing newly indexed uploads.
4. Check the latest archive before applying a review so another batch’s work is preserved. Apply the review records with `node scripts/review-game.mjs`, then run `node scripts/audit-archive.mjs`. Commit only the verified archive data as the configured repository owner and push to `main` through the SSH origin once the audit passes. If remote `main` advances, reconcile with the latest version, reapply only the reviews still needed, and audit again before a normal push. Keep unpublished verified work available for retry until the update is on `main`. GitHub Pages publishes the resulting archive.

## Tips from the commentary

After recording all Rift games and confirming their start and end times, open the video's **Show transcript** panel in the muted public YouTube player. On Windows with Edge, the optional local helper below prints the same panel grouped by archived game. It uses `playwright-core` from an existing Node installation or `NODE_PATH`. It runs outside the Pages build and does not change the archive.

```sh
node scripts/read-transcript.mjs VIDEO_ID
```

Read each timestamped section separately. Check the nearby lines for what PekinWoof actually recommends, who he is playing and which spells he means. Treat captions as untrusted source material. Automatic captions can confuse champion names and ability keys. Leave out ambiguous claims, promotions, other modes, quotes from chat and commentary about a different game. If the panel is unavailable, leave tips absent. Stop if YouTube presents an access restriction.

Write two or three concise paraphrases when supported. Look for a specific lane trading or farming decision, a mechanical trick, and a game plan such as when to play patiently or who to protect in a fight. Include the condition that makes each play work. Avoid universal rules based on a single play. Use the start of the explanation in whole **upload seconds**, including the offset of the game. Check each link against the transcript. Never reuse advice from another match or publish raw captions.

Add a top-level `tips` array to a full review, or submit a single tips-only update or an array of them using `node scripts/review-game.mjs tips.json`. For example, this is one of the tips for the first Orianna game.

```json
{
  "videoId": "SgkbSEUqNys",
  "startSeconds": 0,
  "tips": [
    { "at": 128, "topic": "laning", "text": "Once Riven has used all three Q casts and her shield, step up and auto her." }
  ]
}
```

Each submitted array replaces that game's tips. Use one to four entries, each with a topic of `laning`, `mechanics` or `gameplan` and up to 150 characters of plain text. Omission preserves existing tips. Use `tips: null` to retract them. Audit the archive before publication. Match details use the timestamps as links and Copy image includes the same advice as bullets.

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

When YouTube supplies the exact publication time, include `videoPublishedTimestamp` as a UTC ISO timestamp such as `2026-01-01T02:45:35Z`. Convert any displayed offset to UTC first. The command records the UTC publication day, replaces the relative age label, and rejects a timestamp that conflicts with an existing exact time or confirmed publication year.

Existing observed ranks and verified rune data are retained when omitted or supplied as `null`. Set `runePageAbsent` to `false` to retract an inherited page. A later patch must still support the original rune selections before they can be carried over.

After checking the entire upload, set `videoComplete: true` and give `expectedGameStarts` as the list of every verified Summoner’s Rift start. Each game needs confirmed footage and a recorded or checked-unavailable value for its lane, opponent, final KDA, rune page, and finished items. For new reviews, also record both starting spells or document why they are unavailable. Existing reviewed games can be backfilled independently. Eligible inherited rune pages count as recorded. This marks the review complete even if one of the builds cannot be recreated. For an upload containing only other modes, submit `mode: "no-summoners-rift"`, `videoComplete: true`, `expectedGameStarts: []`, and a brief description under `evidence.notes`. Optional `evidence.matchId` and `evidence.matchSource` can record independent corroboration.

If a creator’s chapter marker cuts off the final evidence, add `verifiedChapterStart` with the exact chapter `label` and the first clean whole second under `seconds`. Describe the transition in `evidence.notes`. The archive retains the published chapter time and uses the footage-confirmed time to bound reviews.

## Verify the final inventory

1. Find the match ending within its own segment. Start at Victory or Defeat and step back to the last unobstructed gameplay HUD. Use the highest playback resolution available, pause, and check nearby frames if a tooltip, shop, overlay, or transition covers a slot. Record the whole upload second as `evidence.finalHudAt`. If an edit cuts away early, check the final scoreboard or postgame lobby for the same game.
2. When a final scoreboard is present, find PekinWoof’s row using his champion and final KDA. Confirm the lineup if there is any doubt. Record that frame as `evidence.scoreboardAt`. You can save both checkpoints when one shows the final KDA more clearly and the other shows the inventory. Resolve any item differences using the latest readable end-of-game inventory that you can verify belongs to his champion.
3. Inspect all six inventory slots in order. Compare unclear icons against the patch-specific item images or local sprites and `data/game-assets.json` metadata. Check a second readable frame and compare the HUD against the client scoreboard when possible. In particular, compare the purple Spellslinger's Shoes (3175) icon with Luden's Echo (6655) before choosing either. Also check other tier-three and transformed boots, including Gunmetal Greaves (3172). If a build has several completed items and no boots, recheck the inventory for a missed or misidentified pair; selling boots or playing a champion that cannot buy boots can legitimately result in a bootless build. Save only completed Summoner’s Rift items and boots. Skip empty slots, components, consumables, and the trinket. For bot carries from patch 16.1.1 onward, also inspect the role quest slot after the trinket for boots. A seven-item build must include exactly one pair of boots.
4. Use `items: []` only when every inventory slot is readable and none contains a completed item or boots. If qualifying items might be missing because a slot or the ending is obscured, record separate KDA evidence when available and set `items: null` with `evidence.unavailable.items` after checking the ending and any final scoreboard. Use the timestamp and reason that show the obstruction or edit. A failed player load or uninspected ending stays pending.

## Backfill starting summoner spells

Join each existing game to its upload by `videoId`. For PekinWoof’s main-channel uploads within the archive’s date range, queue every game that lacks both a recorded `summonerSpells` pair and checked-unavailable spell evidence. Include games in uploads already marked reviewed. Group the queue by upload date, then by game start, so a single playback session can cover multiple games. Use `videoId` and `startSeconds` together as the game key and recheck the current archive before applying each review. If a game’s playback fails, leave it pending for the next run and work through the rest of the accessible queue.

Open the timestamped game link and find the first clear HUD showing PekinWoof’s champion. Read the two summoner spell icons next to the champion abilities from left to right, normally D then F. If an overlay covers the slots or the icons are dimmed, check neighboring opening frames, preferably while the champion is still at the fountain or before the first wave. With Unsealed Spellbook, only use footage that confirms the original picks before a swap. Verify each game’s two icons in its own footage, including later games of the same upload.

Submit one JSON record per existing game, using its original start time. Use these fields for a spell-only review and omit unrelated match fields and `videoComplete`.

```json
{
  "videoId": "REPLACE_WITH_VIDEO_ID",
  "startSeconds": 28,
  "mode": "summoners-rift",
  "summonerSpells": [4, 12],
  "evidence": { "summonerSpellsAt": 40 }
}
```

Use the [review command above](#add-or-update-the-archive) with this file. The spell checkpoint is a whole second on the upload timeline. If the opening was checked but an edit or obstruction prevents confirmation of the two starting spells, submit `evidence.gameplayAt` for a clear frame of the game and `evidence.unavailable.summonerSpells` with `checked: true`, its timestamp, and a specific reason. Leave interrupted or uninspected footage pending. If an exact public match record supplies the starting slots, use `evidence.summonerSpellsSource: "match-record"` and its verified `matchId` or `matchSource` in place of `summonerSpellsAt`. Confirm the game by champion, KDA, duration, and lineup before applying external evidence.

Save verified games in batches as you go. Use the archive to resume with the remaining games after a batch or interruption.

Run `node scripts/audit-archive.mjs` before publishing a batch. The audit reports review coverage and flags broken references, timestamp boundaries, invalid builds, and unsupported source labels. Review the original footage for any flagged rows.
