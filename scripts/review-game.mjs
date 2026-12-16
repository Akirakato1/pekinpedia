import { readFile, rename, rm, writeFile } from 'node:fs/promises';

const archivePath = new URL('../data/archive.json', import.meta.url);
const assetsPath = new URL('../data/game-assets.json', import.meta.url);
const lanes = ['top', 'jungle', 'mid', 'bot', 'support'];
const finished = ['complete', 'boots'];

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
  requireValue(typeof champion === 'string' && Object.hasOwn(assets.champions, champion), 'Use a valid Riot champion ID.');
  requireValue(opponent === null || (typeof opponent === 'string' && Object.hasOwn(assets.champions, opponent)), 'Use a valid Riot opponent ID or null.');
  requireValue(lane === null || lanes.includes(lane), `Use a lane from ${lanes.join(', ')} or null.`);
  requireValue(patch === null || (typeof patch === 'string' && /^\d+\.\d+(?:\.\d+)?$/.test(patch) &&
    comparePatches(patch, assets.runeLayouts[0].fromPatch) >= 0 && comparePatches(patch, assets.patch) <= 0), 'Use a Riot Data Dragon patch such as 16.23.1, or null if unknown.');
  requireValue(kda === null || ['kills', 'deaths', 'assists'].every(key => isTimestamp(kda[key])), 'KDA requires nonnegative whole numbers for kills, deaths and assists.');
  requireValue(result === null || ['win', 'loss'].includes(result), 'Use win, loss, or null for result.');
  if (items !== null) validateItems(items, assets, patch);
  const runes = fields.runes == null ? null : validateRunes(fields.runes, assets, patch);

  const incoming = review.evidence ?? {};
  const previous = original.evidence ?? {};
  const { laneAt, runesAt, scoreboardAt, notes, matchId, matchSource } = { ...previous, ...incoming };
  const checkpoints = [incoming.laneAt, incoming.runesAt, incoming.scoreboardAt].filter(time => time !== undefined);
  requireValue(checkpoints.length && checkpoints.every(time => isTimestamp(time, review.startSeconds)), 'Give at least one evidence timestamp at or after game start, in whole seconds.');
  requireValue(!review.runes || runesAt !== undefined, 'Give runesAt for the rune-page evidence.');
  requireValue(!(review.kda || review.items || review.result) || scoreboardAt !== undefined, 'Give scoreboardAt for KDA, items or result.');
  requireValue(!(review.lane || review.opponent) || laneAt !== undefined, 'Give laneAt for lane or matchup evidence.');
  requireValue(notes == null || typeof notes === 'string', 'Evidence notes must be text.');
  requireValue(matchId == null || typeof matchId === 'string', 'The optional match ID must be text.');
  requireValue(matchSource == null || (typeof matchSource === 'string' && URL.canParse(matchSource) && new URL(matchSource).protocol === 'https:'), 'Use an HTTPS URL for optional match corroboration.');

  const previousScoreboard = previous.kind === 'scoreboard' && scoreboardAt === undefined;
  const source = previousScoreboard ? previous.source : videoLink(review.videoId, scoreboardAt ?? runesAt ?? laneAt);
  return {
    ...original, videoId: review.videoId, startSeconds: review.startSeconds,
    champion, lane, opponent, patch, kda, runes, items, result,
    evidence: {
      ...previous, kind: scoreboardAt !== undefined || previousScoreboard ? 'scoreboard' : 'video', source,
      label: scoreboardAt !== undefined ? 'Final scoreboard' : previousScoreboard ? previous.label : 'Gameplay evidence',
      ...(laneAt !== undefined && { laneAt }), ...(runesAt !== undefined && { runesAt }),
      ...(scoreboardAt !== undefined && { scoreboardAt }), ...(notes && { notes }),
      ...(matchId && { matchId }), ...(matchSource && { matchSource }),
    },
  };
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
  const allReviewed = games.every(game => game.evidence.kind === 'scoreboard' && game.kda && game.runes && game.items && game.lane && game.opponent);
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
