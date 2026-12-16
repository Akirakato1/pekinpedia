import { readFile, rename, rm, writeFile } from 'node:fs/promises';

const archivePath = new URL('../data/archive.json', import.meta.url);
const assetsPath = new URL('../data/game-assets.json', import.meta.url);
const lanes = ['top', 'jungle', 'mid', 'bot', 'support'];
const finished = ['complete', 'boots'];
const ranks = ['unranked', 'iron', 'bronze', 'silver', 'gold', 'platinum', 'emerald', 'diamond', 'master', 'grandmaster', 'challenger'];
const dividedRanks = new Set(['iron', 'bronze', 'silver', 'gold', 'platinum', 'emerald', 'diamond']);
const footageKinds = new Set(['video', 'scoreboard', 'final-hud']);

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

function validateItems(items, assets, patch) {
  requireValue(Array.isArray(items) && items.length <= 6, 'List up to six finished items and boots.');
  for (const id of items) {
    const item = Number.isInteger(id) && assets.items[id];
    requireValue(item, `Unknown Riot item ID ${id}.`);
    const versions = assets.itemHistory[id];
    const snapshot = patch && versions ? versions.findLast(entry => comparePatches(entry.fromPatch, patch) <= 0) : item;
    requireValue(snapshot && finished.includes(snapshot.kind) && snapshot.inRift !== false, `${item.name} is not a finished Summoner’s Rift item or boots on this patch.`);
  }
}

function isTimestamp(value, start = 0) {
  return Number.isSafeInteger(value) && value >= start;
}

function videoLink(id, seconds) {
  return `https://www.youtube.com/watch?v=${id}&t=${seconds}s`;
}

function asReviewedGame(review, original = {}, assets) {
  requireValue(review.mode === 'summoners-rift', 'Confirm Summoner’s Rift with "mode": "summoners-rift".');
  const fields = { ...original, ...review };
  const { champion, lane = null, opponent = null, patch = null, kda = null, items = null, result = null } = fields;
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
  if (items !== null) validateItems(items, assets, patch);
  requireValue(review.runePageAbsent === undefined || typeof review.runePageAbsent === 'boolean', 'runePageAbsent must be true or false.');
  const recordedRunes = review.runes ?? (original.evidence?.runeSource === 'same-video' ? null : original.runes);
  const runes = recordedRunes == null ? null : validateRunes(recordedRunes, assets, patch);

  const incoming = review.evidence ?? {};
  const previous = original.evidence ?? {};
  const { laneAt, runesAt, scoreboardAt, finalHudAt, rankAt, notes, matchId, matchSource } = { ...previous, ...incoming };
  const duringGame = [incoming.laneAt, incoming.scoreboardAt, incoming.finalHudAt].filter(time => time !== undefined);
  const pregame = [incoming.runesAt, incoming.rankAt].filter(time => time !== undefined);
  requireValue(duringGame.length + pregame.length > 0 && duringGame.every(time => isTimestamp(time, review.startSeconds)) &&
    pregame.every(time => isTimestamp(time)), 'Give at least one valid evidence timestamp in whole seconds from the start of the upload.');
  requireValue(!review.runes || incoming.runesAt !== undefined, 'Give runesAt for the rune-page evidence.');
  requireValue(!review.runePageAbsent || (!review.runes && previous.runeSource !== 'footage'), 'An absent rune page cannot also be visible in footage.');
  requireValue((observedRank != null) === (incoming.rankAt !== undefined), 'Give rank and rankAt together when the rank is visible in footage.');
  requireValue(incoming.rankDivision === undefined || (dividedRanks.has(observedRank) && Number.isInteger(incoming.rankDivision) && incoming.rankDivision >= 1 && incoming.rankDivision <= 4), 'Give rankDivision as 1–4 with an observed tier from Iron through Diamond.');
  requireValue(!(review.kda || review.items || review.result) || scoreboardAt !== undefined || finalHudAt !== undefined, 'Give scoreboardAt or finalHudAt for KDA, items or result.');
  requireValue(!(review.lane || review.opponent || review.role) || laneAt !== undefined, 'Give laneAt for lane, role or matchup evidence.');
  requireValue(notes == null || typeof notes === 'string', 'Evidence notes must be text.');
  requireValue(matchId == null || typeof matchId === 'string', 'The optional match ID must be text.');
  requireValue(matchSource == null || (typeof matchSource === 'string' && URL.canParse(matchSource) && new URL(matchSource).protocol === 'https:'), 'Use an HTTPS URL for optional match corroboration.');

  const evidence = { ...previous };
  const previousScoreboard = previous.kind === 'scoreboard' && scoreboardAt === undefined;
  const sourceAt = scoreboardAt ?? finalHudAt ?? runesAt ?? laneAt ?? rankAt;
  const kind = scoreboardAt !== undefined || previousScoreboard ? 'scoreboard' : finalHudAt !== undefined ? 'final-hud' : 'video';
  const label = scoreboardAt !== undefined ? 'Final scoreboard' : previousScoreboard ? previous.label : finalHudAt !== undefined ? 'Final game HUD' : 'Gameplay evidence';
  Object.assign(evidence, {
    kind, label, source: previousScoreboard ? previous.source : videoLink(review.videoId, sourceAt),
    ...(laneAt !== undefined && { laneAt }), ...(scoreboardAt !== undefined && { scoreboardAt }),
    ...(finalHudAt !== undefined && { finalHudAt }), ...(notes && { notes }),
    ...(matchId && { matchId }), ...(matchSource && { matchSource }),
  });
  if (observedRank != null) {
    evidence.rankSource = 'footage';
    evidence.rankAt = rankAt;
    if (incoming.rankDivision !== undefined) evidence.rankDivision = incoming.rankDivision;
    else if (observedRank !== original.rank) delete evidence.rankDivision;
    delete evidence.rankFromSeconds;
  }
  if (review.runes) {
    evidence.runeSource = 'footage';
    evidence.runesAt = runesAt;
    delete evidence.runePageAbsent;
    delete evidence.runeFromSeconds;
  } else if (review.runes === null && !runes) {
    delete evidence.runeSource;
    delete evidence.runesAt;
    delete evidence.runeFromSeconds;
  }
  if (review.runePageAbsent) evidence.runePageAbsent = true;
  if (review.runePageAbsent === false) delete evidence.runePageAbsent;
  return {
    ...original, videoId: review.videoId, startSeconds: review.startSeconds,
    champion, lane, ...(role !== undefined && { role }), opponent, patch, kda, runes, items, result,
    rank: observedRank ?? original.rank ?? null, evidence,
  };
}

function applyVideoFallbacks(games) {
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
      game.runes = firstRunes;
      evidence.runeSource = 'same-video';
      evidence.runeFromSeconds = first.startSeconds;
    }
  }
}

async function main() {
  const reviewPath = process.argv[2];
  requireValue(reviewPath && process.argv.length === 3, 'Usage: node scripts/review-game.mjs <review.json>');
  const [before, assetsJson, reviewJson] = await Promise.all([
    readFile(archivePath, 'utf8'), readFile(assetsPath, 'utf8'), readFile(reviewPath, 'utf8'),
  ]);
  const archive = JSON.parse(before);
  const assets = JSON.parse(assetsJson);
  const review = JSON.parse(reviewJson.replace(/^\uFEFF/, ''));
  requireValue(review && typeof review === 'object' && !Array.isArray(review), 'Review must be a JSON object.');
  requireValue(isTimestamp(review.startSeconds), 'Game start must be a nonnegative whole number of seconds.');
  const video = archive.videos.find(entry => entry.id === review.videoId);
  requireValue(video, 'This YouTube video is missing from the upload archive.');
  requireValue(review.videoComplete === undefined || typeof review.videoComplete === 'boolean', 'videoComplete must be true or false.');
  const sameGame = game => game.videoId === review.videoId && game.startSeconds === review.startSeconds;
  requireValue(archive.games.filter(sameGame).length <= 1, 'The archive already has duplicate entries for this timestamp.');
  const index = archive.games.findIndex(sameGame);
  const verified = asReviewedGame(review, archive.games[index], assets);
  if (index < 0) archive.games.push(verified);
  else archive.games[index] = verified;

  video.champions = [...new Set([...(video.champions ?? []), verified.champion])];
  const games = archive.games.filter(game => game.videoId === video.id);
  applyVideoFallbacks(games);
  const allReviewed = games.every(game => ['scoreboard', 'final-hud'].includes(game.evidence.kind) && game.kda && game.runes && game.items && game.lane && game.opponent);
  if (review.videoComplete) {
    requireValue(allReviewed, 'Finish reviewing the build, KDA and matchup for every listed game before marking the video complete.');
  }
  video.status = allReviewed && (review.videoComplete ?? video.status === 'reviewed') ? 'reviewed' : 'partial';
  archive.updatedAt = new Date().toISOString();

  const temp = new URL(`../data/.review-${process.pid}.json`, import.meta.url);
  try {
    await writeFile(temp, `${JSON.stringify(archive, null, 2)}\n`, { flag: 'wx' });
    requireValue(await readFile(archivePath, 'utf8') === before, 'The archive changed during review. Run the command again.');
    await rename(temp, archivePath);
  } finally {
    await rm(temp, { force: true });
  }
  console.log(`${index < 0 ? 'Added' : 'Updated'} ${verified.champion} at ${review.videoId} ${review.startSeconds}s.`);
}

await main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
