import { readFile } from 'node:fs/promises';
import { isDeepStrictEqual } from 'node:util';
import { withArchiveWrite } from './archive-write.mjs';
import { gameTipsError } from './game-tips.mjs';
import { itemOrderError, sameItemSet } from './item-order.mjs';

const archivePath = new URL('../data/archive.json', import.meta.url);
const assetsPath = new URL('../data/game-assets.json', import.meta.url);
const lanes = ['top', 'jungle', 'mid', 'bot', 'support'];
const finished = ['complete', 'boots'];
const ranks = ['unranked', 'iron', 'bronze', 'silver', 'gold', 'platinum', 'emerald', 'diamond', 'master', 'grandmaster', 'challenger'];
const dividedRanks = new Set(['iron', 'bronze', 'silver', 'gold', 'platinum', 'emerald', 'diamond']);
const footageKinds = new Set(['video', 'scoreboard', 'final-hud']);
const finalKinds = new Set(['scoreboard', 'final-hud']);
const requiredFields = ['lane', 'opponent', 'kda', 'runes', 'items'];
const reviewableFields = new Set([...requiredFields, 'result', 'summonerSpells']);

function requireValue(condition, message) {
  if (!condition) throw new Error(message);
}

function comparePatches(first, second) {
  const [a, b, c = 1] = first.split('.').map(Number);
  const [x, y, z = 1] = second.split('.').map(Number);
  return a - x || b - y || c - z;
}

function validateRunes(runes, assets, patch) {
  const layout = patch ? assets.runeLayouts.findLast(entry => comparePatches(entry.fromPatch, patch) <= 0) : assets.runeLayouts.at(-1);
  const primary = layout?.runePaths[runes?.primaryStyle];
  const secondary = layout?.runePaths[runes?.secondaryStyle];
  requireValue(primary && secondary && Number.isInteger(runes.primaryStyle) && Number.isInteger(runes.secondaryStyle) && runes.primaryStyle !== runes.secondaryStyle, 'Use two different Riot rune paths available on the game patch.');
  requireValue(Array.isArray(runes.primary) && runes.primary.length === 4 && runes.primary.every((id, index) => primary[index].includes(id)), 'List one primary rune per row, starting with the keystone.');
  const secondaryRows = Array.isArray(runes.secondary) && runes.secondary.map(id => secondary.findIndex(row => row.includes(id)));
  requireValue(Array.isArray(secondaryRows) && secondaryRows.length === 2 && secondaryRows.every(row => row > 0) && new Set(secondaryRows).size === 2, 'List two secondary runes from different rows below the keystone.');
  requireValue(Array.isArray(runes.shards) && runes.shards.length === 3 && runes.shards.every((id, index) => layout.shardSlots[index].includes(id)), 'List one stat shard per row in the order shown in game.');
  return { ...runes, secondary: runes.secondary.toSorted((a, b) => secondary.findIndex(row => row.includes(a)) - secondary.findIndex(row => row.includes(b))) };
}

function validateItems(items, assets, patch, role) {
  const hasQuestSlot = role === 'bot' && patch && comparePatches(patch, '16.1.1') >= 0;
  requireValue(Array.isArray(items) && items.length <= (hasQuestSlot ? 7 : 6),
    'List up to six finished items and boots, with an extra boot slot for bot carries from patch 16.1.1.');
  let boots = 0;
  for (const id of items) {
    const item = Number.isInteger(id) && assets.items[id];
    requireValue(item, `Unknown Riot item ID ${id}.`);
    const firstPatch = item.firstRiftPatch;
    requireValue(firstPatch !== null && (!patch || !firstPatch || comparePatches(patch, firstPatch) >= 0), `${item.name} is unavailable on Summoner’s Rift for this game.`);
    const versions = assets.itemHistory[id];
    const snapshot = patch && versions ? versions.findLast(entry => comparePatches(entry.fromPatch, patch) <= 0) : item;
    requireValue(snapshot && finished.includes(snapshot.kind) && snapshot.inRift !== false, `${item.name} is not a finished Summoner’s Rift item or boots on this patch.`);
    if (snapshot.kind === 'boots') boots += 1;
  }
  requireValue(boots <= 1, 'A final build can contain at most one pair of boots.');
  requireValue(items.length !== 7 || boots === 1, 'A seven-item final build must include exactly one pair of boots.');
}

function isTimestamp(value, start = 0) {
  return Number.isSafeInteger(value) && value >= start;
}

function videoLink(id, seconds) {
  return `https://www.youtube.com/watch?v=${id}&t=${seconds}s`;
}

function utcPublication(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(value)) return null;
  const milliseconds = Date.parse(value);
  if (!Number.isFinite(milliseconds)) return null;
  const canonical = new Date(milliseconds).toISOString();
  return canonical === value || canonical.replace(/\.000Z$/, 'Z') === value ? canonical : null;
}

function recordPublication(video, timestamp, cutoff) {
  if (timestamp === undefined) return;
  const exact = utcPublication(timestamp);
  requireValue(exact, 'Use a valid UTC ISO publication timestamp such as 2026-01-01T02:45:35Z.');
  const day = exact.slice(0, 10);
  requireValue(day >= cutoff, 'The publication date is before the archive cutoff.');
  requireValue(video.publicationYear === undefined || video.publicationYear === Number(day.slice(0, 4)),
    `Publication timestamp conflicts with the confirmed publication year for ${video.id}.`);
  requireValue(video.publishedTimestamp == null || utcPublication(video.publishedTimestamp) === exact,
    `Publication timestamp conflicts with the existing exact timestamp for ${video.id}.`);
  video.publishedAt = day;
  video.publishedTimestamp = exact;
  delete video.publishedLabel;
  delete video.publicationYear;
}

function evidenceWindow(start, video, otherGames) {
  const previous = otherGames.filter(game => game.startSeconds < start).sort((a, b) => b.startSeconds - a.startSeconds)[0];
  const priorEnd = previous?.evidence?.finalHudAt ?? previous?.evidence?.scoreboardAt ?? previous?.startSeconds ?? 0;
  const laterGames = otherGames.map(game => game.startSeconds).filter(seconds => seconds > start);
  const laterChapters = (video.chapters ?? [])
    .filter(chapter => /^(?:game\s+\d+\b|arena\b|aram\b|outro\b)/i.test(chapter.label))
    .map(chapter => video.verifiedChapterStarts?.[chapter.label] ?? chapter.seconds)
    .filter(seconds => seconds > start);
  return { pregameStart: Math.min(priorEnd, start), end: Math.min(video.durationSeconds ?? Infinity, ...laterGames, ...laterChapters) };
}

function recordUnavailable(incoming, previous, game, window) {
  if (incoming !== undefined) {
    requireValue(incoming && typeof incoming === 'object' && !Array.isArray(incoming), 'Use an object of field attestations in evidence.unavailable.');
  }
  const unavailable = { ...previous };
  for (const [field, entry] of Object.entries(incoming ?? {})) {
    requireValue(reviewableFields.has(field), `Cannot attest unavailability for ${field}.`);
    if (entry === null) {
      delete unavailable[field];
      continue;
    }
    requireValue(game[field] == null, `${field} already has a recorded value.`);
    unavailable[field] = entry;
  }
  for (const [field, entry] of Object.entries(unavailable)) {
    if (game[field] != null) {
      delete unavailable[field];
      continue;
    }
    const earliest = field === 'runes' ? window.pregameStart : game.startSeconds;
    requireValue(entry?.checked === true && isTimestamp(entry.at, earliest) && entry.at <= window.end &&
      typeof entry.reason === 'string' && entry.reason.trim(), `Missing explicit checked: true, footage timestamp, or reason for unavailable ${field}.`);
    if (incoming?.[field]) unavailable[field] = { checked: true, at: entry.at, reason: entry.reason.trim(), source: videoLink(game.videoId, entry.at) };
  }
  if (Object.keys(unavailable).length) game.evidence.unavailable = unavailable;
  else delete game.evidence.unavailable;
}

function accounted(game) {
  return footageKinds.has(game.evidence.kind) && ((game.kda == null && game.items == null) || finalKinds.has(game.evidence.kind)) &&
    requiredFields.every(field => game[field] != null || game.evidence.unavailable?.[field]?.checked === true);
}

function asReviewedGame(review, original = {}, assets, window) {
  requireValue(review.mode === 'summoners-rift', 'Confirm Summoner’s Rift with "mode": "summoners-rift".');
  const fields = { ...original, ...review };
  const { champion, lane = null, opponent = null, patch = null, kda = null, result = null, summonerSpells } = fields;
  let { items = null } = fields;
  const incoming = review.evidence ?? {};
  const previous = original.evidence ?? {};
  const orderSupplied = Object.hasOwn(incoming, 'itemOrderSource');
  const inventoryMatches = sameItemSet(original.items, items);
  const changedMatchId = incoming.matchId && previous.matchId && incoming.matchId !== previous.matchId;
  const changedMatchSource = previous.itemOrderSource === 'match-timeline' && incoming.matchSource &&
    incoming.matchSource !== previous.matchSource && !(incoming.matchId && incoming.matchId === previous.matchId);
  const changedMatch = changedMatchId || changedMatchSource;
  if (!orderSupplied && previous.itemOrderSource && inventoryMatches && !changedMatch) items = original.items;
  const normalizedRole = typeof fields.role === 'string' ? fields.role.trim().toLowerCase() : fields.role;
  const role = normalizedRole === 'adc' ? 'bot' : normalizedRole;
  const observedRank = typeof review.rank === 'string' ? review.rank.toLowerCase().replace(/[\s-]+/g, '') : review.rank;
  requireValue(typeof champion === 'string' && Object.hasOwn(assets.champions, champion), 'Use a valid Riot champion ID.');
  requireValue(opponent === null || (typeof opponent === 'string' && Object.hasOwn(assets.champions, opponent)), 'Use a valid Riot opponent ID or null.');
  requireValue(lane === null || lanes.includes(lane), `Use a lane from ${lanes.join(', ')} or null.`);
  requireValue(role == null || lanes.includes(role), `Use a role from ${lanes.join(', ')} or null.`);
  requireValue(observedRank == null || ranks.includes(observedRank), 'Use a League tier, such as master or grandmaster, for an observed rank.');
  requireValue(patch === null || (typeof patch === 'string' && /^\d+\.\d+(?:\.\d+)?$/.test(patch) &&
    comparePatches(patch, assets.runeLayouts[0].fromPatch) >= 0 && comparePatches(patch, assets.patch) <= 0), 'Use a Riot Data Dragon patch such as 16.23.1, or null if unknown.');
  requireValue(kda === null || ['kills', 'deaths', 'assists'].every(key => isTimestamp(kda[key])), 'KDA requires nonnegative whole numbers for kills, deaths and assists.');
  requireValue(result === null || ['win', 'loss'].includes(result), 'Use win, loss, or null for result.');
  if (items !== null) validateItems(items, assets, patch, role);
  requireValue(summonerSpells == null || (Array.isArray(summonerSpells) && summonerSpells.length === 2 &&
    summonerSpells[0] !== summonerSpells[1] && summonerSpells.every(id => Number.isSafeInteger(id) && Object.hasOwn(assets.summonerSpells ?? {}, id))),
  'List two distinct Summoner’s Rift spell IDs in the displayed D/F order.');
  requireValue(review.runePageAbsent === undefined || typeof review.runePageAbsent === 'boolean', 'runePageAbsent must be true or false.');
  const recordedRunes = review.runes ?? (original.evidence?.runeSource === 'same-video' ? null : original.runes);
  const runes = recordedRunes == null ? null : validateRunes(recordedRunes, assets, patch);

  const { gameplayAt, laneAt, runesAt: observedRunesAt, scoreboardAt, finalHudAt, rankAt, notes, matchId, matchSource, summonerSpellsAt: observedSpellsAt } = { ...previous, ...incoming };
  const runesFromMatch = incoming.runeSource === 'match-record';
  const runesAt = runesFromMatch ? undefined : observedRunesAt;
  const spellsFromMatch = incoming.summonerSpellsSource === 'match-record';
  const summonerSpellsAt = summonerSpells == null || spellsFromMatch ? undefined : observedSpellsAt;
  const duringGame = [incoming.gameplayAt, incoming.laneAt, incoming.scoreboardAt, incoming.finalHudAt, incoming.summonerSpellsAt].filter(time => time !== undefined);
  const pregame = [incoming.runesAt, incoming.rankAt].filter(time => time !== undefined);
  const supplementingFootage = footageKinds.has(previous.kind) && (Object.keys(incoming.unavailable ?? {}).length > 0 || spellsFromMatch || runesFromMatch || orderSupplied);
  requireValue(duringGame.length + pregame.length > 0 || supplementingFootage, 'Give at least one evidence timestamp in whole seconds from the start of the upload.');
  const within = (time, earliest) => time === undefined || (isTimestamp(time, earliest) && time <= window.end);
  requireValue([gameplayAt, laneAt, scoreboardAt, finalHudAt, summonerSpellsAt].every(time => within(time, review.startSeconds)) &&
    [runesAt, rankAt].every(time => within(time, window.pregameStart)), 'Evidence falls outside this game’s timestamp window. Check the upload seconds and neighboring game starts.');
  requireValue(incoming.runeSource === undefined || incoming.runeSource === 'footage' || runesFromMatch, 'Use match-record for exact match rune selections or supply a footage timestamp.');
  requireValue((review.runes != null) === (incoming.runesAt !== undefined || runesFromMatch), 'Give the full rune page with runesAt or an exact match record.');
  requireValue(!runesFromMatch || (incoming.runesAt === undefined && typeof matchSource === 'string' && URL.canParse(matchSource) && new URL(matchSource).protocol === 'https:'),
    'Match-record runes require the exact match source link without a footage timestamp.');
  requireValue(incoming.summonerSpellsSource === undefined || spellsFromMatch, 'Use match-record for summonerSpellsSource, or supply a footage timestamp.');
  requireValue((review.summonerSpells != null) === (incoming.summonerSpellsAt !== undefined || spellsFromMatch),
    'Give the two starting summoner spells with summonerSpellsAt or exact match evidence.');
  const exactMatchId = typeof matchId === 'string' && /^[A-Z]{2,4}\d?_\d+$/.test(matchId);
  requireValue(!spellsFromMatch || (incoming.summonerSpellsAt === undefined && (exactMatchId || matchSource)),
    'Match-record spells require a match ID or source link and must not claim a footage timestamp.');
  requireValue(!review.runePageAbsent || (!review.runes && previous.runeSource !== 'footage'), 'An absent rune page cannot also be visible in footage.');
  requireValue((observedRank != null) === (incoming.rankAt !== undefined), 'Give rank and rankAt together when the rank is visible in footage.');
  requireValue(incoming.rankDivision === undefined || (dividedRanks.has(observedRank) && Number.isInteger(incoming.rankDivision) && incoming.rankDivision >= 1 && incoming.rankDivision <= 4), 'Give rankDivision as 1–4 with an observed tier from Iron through Diamond.');
  requireValue(!(review.kda || review.items || review.result) || scoreboardAt !== undefined || finalHudAt !== undefined, 'Give scoreboardAt or finalHudAt for KDA, items or result.');
  requireValue(!(review.lane || review.opponent || review.role) || laneAt !== undefined, 'Give laneAt for lane, role or matchup evidence.');
  requireValue(notes == null || typeof notes === 'string', 'Evidence notes must be text.');
  requireValue(matchId == null || typeof matchId === 'string', 'The optional match ID must be text.');
  requireValue(matchSource == null || (typeof matchSource === 'string' && URL.canParse(matchSource) && new URL(matchSource).protocol === 'https:'), 'Use an HTTPS URL for optional match corroboration.');

  requireValue(orderSupplied || (incoming.itemOrderSeconds === undefined && incoming.itemOrderAt === undefined), 'Item order checkpoints require an explicit itemOrderSource.');
  requireValue(!orderSupplied || incoming.itemOrderSource === null || Array.isArray(review.items), 'Supply the final items in verified completion order.');
  requireValue(incoming.itemOrderSource !== null || (incoming.itemOrderSeconds === undefined && incoming.itemOrderAt === undefined), 'Retracting item order also removes its checkpoints.');
  const evidence = { ...previous };
  if (orderSupplied || !inventoryMatches || changedMatch) {
    delete evidence.itemOrderSource;
    delete evidence.itemOrderSeconds;
    delete evidence.itemOrderAt;
  }
  if (orderSupplied && incoming.itemOrderSource !== null) {
    evidence.itemOrderSource = incoming.itemOrderSource;
    if (incoming.itemOrderSeconds !== undefined) evidence.itemOrderSeconds = incoming.itemOrderSeconds;
    if (incoming.itemOrderAt !== undefined) evidence.itemOrderAt = incoming.itemOrderAt;
  }
  const previousScoreboard = previous.kind === 'scoreboard' && scoreboardAt === undefined;
  const sourceAt = scoreboardAt ?? finalHudAt ?? runesAt ?? laneAt ?? gameplayAt ?? summonerSpellsAt ?? rankAt;
  const kind = scoreboardAt !== undefined || previousScoreboard ? 'scoreboard' : finalHudAt !== undefined ? 'final-hud' : 'video';
  const label = scoreboardAt !== undefined ? 'Final scoreboard' : previousScoreboard ? previous.label : finalHudAt !== undefined ? 'Final game HUD' : 'Gameplay evidence';
  Object.assign(evidence, {
    kind, label, source: previousScoreboard ? previous.source : videoLink(review.videoId, sourceAt),
    ...(gameplayAt !== undefined && { gameplayAt }), ...(laneAt !== undefined && { laneAt }), ...(scoreboardAt !== undefined && { scoreboardAt }),
    ...(finalHudAt !== undefined && { finalHudAt }), ...(notes && { notes }),
    ...(matchId && { matchId }), ...(matchSource && { matchSource }),
  });
  const orderProblem = itemOrderError(items, evidence, review.startSeconds, window.end);
  requireValue(orderProblem === null, orderProblem);
  if (summonerSpells == null || spellsFromMatch) delete evidence.summonerSpellsAt;
  else if (incoming.summonerSpellsAt !== undefined) evidence.summonerSpellsAt = summonerSpellsAt;
  if (spellsFromMatch) evidence.summonerSpellsSource = 'match-record';
  else if (summonerSpells == null || incoming.summonerSpellsAt !== undefined) delete evidence.summonerSpellsSource;
  if (observedRank != null) {
    evidence.rankSource = 'footage';
    evidence.rankAt = rankAt;
    if (incoming.rankDivision !== undefined) evidence.rankDivision = incoming.rankDivision;
    else if (observedRank !== original.rank) delete evidence.rankDivision;
    delete evidence.rankFromSeconds;
  }
  if (review.runes) {
    evidence.runeSource = runesFromMatch ? 'match-record' : 'footage';
    if (runesFromMatch) delete evidence.runesAt;
    else evidence.runesAt = runesAt;
    delete evidence.runePageAbsent;
    delete evidence.runeFromSeconds;
  } else if (review.runes === null && !runes) {
    delete evidence.runeSource;
    delete evidence.runesAt;
    delete evidence.runeFromSeconds;
  }
  if (review.runePageAbsent && !runes) evidence.runePageAbsent = true;
  if (review.runePageAbsent === false) delete evidence.runePageAbsent;
  const game = {
    ...original, videoId: review.videoId, startSeconds: review.startSeconds,
    champion, lane, ...(role !== undefined && { role }), opponent, patch, kda, runes, items, result,
    ...(summonerSpells !== undefined && { summonerSpells }),
    rank: observedRank ?? original.rank ?? null, evidence,
  };
  recordUnavailable(incoming.unavailable, previous.unavailable, game, window);
  return game;
}

function applyVideoFallbacks(games, assets) {
  const ordered = games.toSorted((a, b) => a.startSeconds - b.startSeconds);
  const first = ordered[0];
  const observedRanks = ordered.filter(game => footageKinds.has(game.evidence?.kind) && ranks.includes(game.rank) && game.evidence.rankSource === 'footage');
  const firstRunes = footageKinds.has(first?.evidence?.kind) && first.runes && (first.evidence.runeSource === 'footage' ||
    (!first.evidence.runeSource && isTimestamp(first.evidence.runesAt))) ? first.runes : null;
  for (const game of ordered) {
    const evidence = game.evidence;
    if (!footageKinds.has(evidence?.kind)) continue;

    if (game.rank == null || evidence.rankSource === 'same-video' || evidence.rankSource === 'assumed-master') {
      const donor = observedRanks.findLast(entry => entry.startSeconds <= game.startSeconds) ?? observedRanks[0];
      game.rank = donor?.rank ?? 'master';
      evidence.rankSource = donor ? 'same-video' : 'assumed-master';
      delete evidence.rankAt;
      if (donor?.evidence.rankDivision !== undefined) evidence.rankDivision = donor.evidence.rankDivision;
      else delete evidence.rankDivision;
      if (donor) evidence.rankFromSeconds = donor.startSeconds;
      else delete evidence.rankFromSeconds;
    }

    if (evidence.runeSource === 'same-video') {
      game.runes = null;
      delete evidence.runeSource;
      delete evidence.runeFromSeconds;
    }
    if (game !== first && !game.runes && evidence.runePageAbsent && firstRunes) {
      try {
        game.runes = validateRunes(firstRunes, assets, game.patch);
      } catch {
        continue;
      }
      evidence.runeSource = 'same-video';
      evidence.runeFromSeconds = first.startSeconds;
      if (evidence.unavailable?.runes) {
        delete evidence.unavailable.runes;
        if (!Object.keys(evidence.unavailable).length) delete evidence.unavailable;
      }
    }
  }
}

function reviewedStarts(review) {
  if (review.expectedGameStarts === undefined) return null;
  requireValue(Array.isArray(review.expectedGameStarts) && review.expectedGameStarts.every(time => isTimestamp(time)) &&
    new Set(review.expectedGameStarts).size === review.expectedGameStarts.length, 'List each audited Summoner’s Rift start once in expectedGameStarts.');
  return review.expectedGameStarts.toSorted((a, b) => a - b);
}

function tipsOnly(review) {
  return review?.tips !== undefined &&
    Object.keys(review).every(key => ['videoId', 'startSeconds', 'mode', 'tips'].includes(key));
}

function withTips(game, tips) {
  const updated = { ...game };
  if (tips === null) delete updated.tips;
  else if (tips !== undefined) updated.tips = tips;
  return updated;
}

// Update tips in one write without changing footage, fallbacks or upload status.
async function reviewTips(reviews) {
  requireValue(reviews.length && reviews.every(tipsOnly), 'A batch must contain only tips updates.');
  await withArchiveWrite(archivePath, async (archive, save) => {
    const videos = new Map(archive.videos.map(video => [video.id, video]));
    const games = Map.groupBy(archive.games, game => game.videoId);
    const seen = new Set();
    const updates = new Map();
    for (const review of reviews) {
      const { videoId, startSeconds, mode, tips } = review;
      const key = `${videoId}:${startSeconds}`;
      requireValue(mode === undefined || mode === 'summoners-rift', `${key}: Tips require a Summoner’s Rift game.`);
      const matches = games.get(videoId) ?? [];
      const originals = matches.filter(game => game.startSeconds === startSeconds);
      const original = originals[0];
      requireValue(videos.has(videoId) && isTimestamp(startSeconds) && originals.length === 1 && accounted(original),
        `${key}: Specify a single reviewed game before submitting tips alone.`);
      requireValue(!seen.has(original), `${key}: Duplicate tips update.`);
      seen.add(original);
      const updated = withTips(original, tips);
      const problem = gameTipsError(updated, videos.get(videoId), matches);
      requireValue(problem === null, `${key}: ${problem}`);
      if (!isDeepStrictEqual(original.tips, updated.tips)) updates.set(original, updated);
    }
    if (updates.size) {
      archive.games = archive.games.map(game => updates.get(game) ?? game);
      archive.updatedAt = new Date().toISOString();
      await save();
    }
    console.log(`Updated tips for ${updates.size} of ${reviews.length} games.`);
  });
}

async function main() {
  const reviewPath = process.argv[2];
  requireValue(reviewPath && process.argv.length === 3, 'Usage: node scripts/review-game.mjs <review.json>');
  const reviewJson = await readFile(reviewPath, 'utf8');
  const review = JSON.parse(reviewJson.replace(/^\uFEFF/, ''));
  if (Array.isArray(review)) return reviewTips(review);
  if (tipsOnly(review)) return reviewTips([review]);
  const assets = JSON.parse(await readFile(assetsPath, 'utf8'));
  requireValue(review && typeof review === 'object' && !Array.isArray(review), 'Review must be a JSON object.');
  requireValue(review.videoComplete === undefined || typeof review.videoComplete === 'boolean', 'videoComplete must be true or false.');
  const expected = reviewedStarts(review);
  requireValue(review.videoComplete ? expected !== null : expected === null, 'Supply expectedGameStarts together with videoComplete: true.');

  await withArchiveWrite(archivePath, async (archive, save) => {
    const video = archive.videos.find(entry => entry.id === review.videoId);
    requireValue(video, 'This YouTube video is missing from the upload archive.');
    recordPublication(video, review.videoPublishedTimestamp, archive.from);
    if (review.videoDurationSeconds !== undefined) {
      requireValue(isTimestamp(review.videoDurationSeconds, 1), 'Record the upload duration as a positive whole number of seconds.');
      video.durationSeconds = review.videoDurationSeconds;
    }
    if (review.verifiedChapterStart !== undefined) {
      const { label, seconds } = review.verifiedChapterStart ?? {};
      requireValue(typeof label === 'string' && (video.chapters ?? []).filter(chapter => chapter.label === label).length === 1,
        'Use a unique chapter label from the upload for verifiedChapterStart.');
      requireValue(isTimestamp(seconds) && seconds < (video.durationSeconds ?? Infinity),
        'Give the verified chapter start in whole seconds within the upload.');
      video.verifiedChapterStarts = { ...video.verifiedChapterStarts, [label]: seconds };
    }
    const games = archive.games.filter(game => game.videoId === video.id);
    if (review.mode === 'no-summoners-rift') {
      requireValue(review.tips === undefined, 'Tips can only be attached to Summoner’s Rift games.');
      requireValue(expected?.length === 0 && games.length === 0, 'Mark an upload with no Summoner’s Rift games using videoComplete: true and expectedGameStarts: []. Resolve any existing game entries first.');
      requireValue(typeof review.evidence?.notes === 'string' && review.evidence.notes.trim(), 'Record what was seen when excluding an upload.');
      video.status = 'excluded';
      video.reviewedGameStarts = [];
      video.reviewNotes = review.evidence.notes.trim();
      archive.updatedAt = new Date().toISOString();
      await save();
      console.log(`Cleared ${review.videoId} as containing no Summoner’s Rift games.`);
      return;
    }
    requireValue(isTimestamp(review.startSeconds), 'Game start must be a nonnegative whole number of seconds.');
    requireValue(!video.durationSeconds || review.startSeconds < video.durationSeconds, 'The game start must be before the end of the upload.');
    const previous = review.previousStartSeconds;
    requireValue(previous === undefined || isTimestamp(previous), 'Use an existing whole-second timestamp in previousStartSeconds.');
    const originalStart = previous ?? review.startSeconds;
    const originals = games.filter(game => game.startSeconds === originalStart);
    const original = originals[0];
    requireValue(originals.length <= 1, 'The archive already has duplicate entries for this timestamp.');
    requireValue(previous === undefined || original, 'The game at previousStartSeconds is missing.');
    const otherGames = games.filter(game => game !== original);
    requireValue(!otherGames.some(game => game.startSeconds === review.startSeconds), 'Another game already uses the corrected timestamp.');

    const verified = withTips(asReviewedGame(review, original, assets, evidenceWindow(review.startSeconds, video, otherGames)), review.tips);
    const updatedGames = [...otherGames, verified];
    // A corrected start or chapter can also shorten a neighboring game.
    for (const game of updatedGames) {
      const problem = gameTipsError(game, video, updatedGames);
      requireValue(problem === null, problem);
    }
    if (original) archive.games[archive.games.indexOf(original)] = verified;
    else archive.games.push(verified);
    video.champions = [...new Set([...(video.champions ?? []), verified.champion])];
    applyVideoFallbacks(updatedGames, assets);
    for (const game of otherGames.filter(game => game.evidence.unavailable)) {
      const neighbors = updatedGames.filter(other => game !== other);
      recordUnavailable(undefined, game.evidence.unavailable, game, evidenceWindow(game.startSeconds, video, neighbors));
    }
    const allReviewed = updatedGames.every(accounted);
    const actual = updatedGames.map(game => game.startSeconds).toSorted((a, b) => a - b);
    if (review.videoComplete) {
      requireValue(allReviewed && JSON.stringify(expected) === JSON.stringify(actual), 'Finish reviewing every game and list all verified starts before marking the upload complete.');
      if (video.status !== 'reviewed') {
        requireValue(updatedGames.every(game => game.summonerSpells != null || game.evidence.unavailable?.summonerSpells?.checked),
          'Check the starting D/F summoner spells for every game before marking a new review complete. Record a checked-unavailable field when the picks cannot be established.');
      }
      video.reviewedGameStarts = actual;
    } else if (previous !== undefined && video.reviewedGameStarts?.includes(previous)) {
      video.reviewedGameStarts = video.reviewedGameStarts.map(time => time === previous ? review.startSeconds : time).toSorted((a, b) => a - b);
    }
    video.status = allReviewed && (review.videoComplete ?? (video.status === 'reviewed' && original !== undefined)) ? 'reviewed' : 'partial';
    if (video.status === 'partial') delete video.reviewedGameStarts;
    delete video.reviewNotes;
    archive.updatedAt = new Date().toISOString();
    await save();
    console.log(`${original ? 'Updated' : 'Added'} ${verified.champion} at ${review.videoId} ${review.startSeconds}s.`);
  });
}

await main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
