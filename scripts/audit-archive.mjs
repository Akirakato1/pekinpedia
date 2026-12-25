import { readFile } from 'node:fs/promises';
import { isDeepStrictEqual } from 'node:util';
import { gameTipsError } from './game-tips.mjs';
import { itemOrderError } from './item-order.mjs';

const evidenceKinds = ['chapter', 'chapter-context', 'video', 'scoreboard', 'final-hud'];
const reviewKinds = new Set(['video', 'scoreboard', 'final-hud']);
const finalKinds = new Set(['scoreboard', 'final-hud']);
const lanes = ['top', 'jungle', 'mid', 'bot', 'support'];
const divisions = ['iron', 'bronze', 'silver', 'gold', 'platinum', 'emerald', 'diamond'];
const ranks = ['unranked', ...divisions, 'master', 'grandmaster', 'challenger'];
const finished = ['complete', 'boots'];
const requiredFields = ['lane', 'opponent', 'kda', 'runes', 'items'];
const reviewableFields = new Set([...requiredFields, 'result', 'summonerSpells']);
const segmentStart = /^(?:game\s+\d+\b|arena\b|aram\b|outro\b)/i;
const gameKey = (id, time) => `${id}:${time}`;
const whole = (number, min = 0) => Number.isSafeInteger(number) && number >= min;
const known = (entries, key) => Object.hasOwn(entries, key);
const validDate = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
const complete = game => finalKinds.has(game.evidence?.kind) && game.kda != null && game.runes != null &&
  game.items != null && Boolean(game.lane && game.opponent);
const unavailable = (game, field) => {
  const entry = game.evidence?.unavailable?.[field];
  return entry?.checked === true && whole(entry.at) && typeof entry.reason === 'string' && Boolean(entry.reason.trim()) &&
    sourceTime(entry.source, game.videoId) === entry.at;
};
const accounted = game => reviewKinds.has(game.evidence?.kind) && ((game.kda == null && game.items == null) || finalKinds.has(game.evidence.kind)) &&
  requiredFields.every(field => game[field] != null || unavailable(game, field));

function comparePatches(first, second) {
  const [a, b, c = 1] = first.split('.').map(Number);
  const [x, y, z = 1] = second.split('.').map(Number);
  return a - x || b - y || c - z;
}

function sourceTime(value, videoId) {
  if (typeof value !== 'string' || !URL.canParse(value)) return null;
  const url = new URL(value);
  const id = url.hostname === 'youtu.be' ? url.pathname.slice(1) :
    ['youtube.com', 'www.youtube.com'].includes(url.hostname) && url.pathname === '/watch' ? url.searchParams.get('v') : null;
  const time = url.searchParams.get('t')?.match(/^(\d+)s?$/)?.[1];
  return url.protocol === 'https:' && id === videoId && time !== undefined && whole(Number(time)) ? Number(time) : null;
}

function validateBuild(game, assets, check, warn) {
  const { patch, runes, items } = game;
  const validPatch = typeof patch === 'string' && /^\d+\.\d+(?:\.\d+)?$/.test(patch) &&
    comparePatches(patch, assets.runeLayouts[0].fromPatch) >= 0 && comparePatches(patch, assets.patch) <= 0;
  check(patch == null || validPatch, `invalid or unsupported patch ${patch}`);
  if (patch == null && (runes != null || items != null)) warn('build has no confirmed patch');

  if (runes != null) {
    const slots = (layout, style) => layout.runePaths[style];
    const fitsLayout = layout => {
      const primary = slots(layout, runes.primaryStyle);
      const secondary = slots(layout, runes.secondaryStyle);
      if (!primary || !secondary) return false;
      const rows = runes.secondary.map(id => secondary.findIndex(row => row.includes(id)));
      return runes.primary.every((id, row) => primary[row].includes(id)) && rows.every(row => row > 0) &&
        rows[0] !== rows[1] && runes.shards.every((id, row) => layout.shardSlots[row].includes(id));
    };
    const validShape = whole(runes.primaryStyle) && whole(runes.secondaryStyle) && runes.primaryStyle !== runes.secondaryStyle &&
      [[runes.primary, 4], [runes.secondary, 2], [runes.shards, 3]].every(([ids, length]) => Array.isArray(ids) && ids.length === length);
    const layouts = validPatch ? [assets.runeLayouts.findLast(entry => comparePatches(entry.fromPatch, patch) <= 0)] : assets.runeLayouts;
    check(validShape && layouts.some(fitsLayout), `invalid rune path, selection, or shard layout for ${patch ?? 'known patches'}`);
  }

  const hasQuestSlot = game.role === 'bot' && validPatch && comparePatches(patch, '16.1.1') >= 0;
  if (items == null || !check(Array.isArray(items) && items.length <= (hasQuestSlot ? 7 : 6), 'too many items for this role and patch')) return;
  let boots = 0;
  for (const id of items) {
    if (!check(whole(id, 1) && known(assets.items, id), `unknown item ID ${id}`)) continue;
    const item = assets.items[id];
    const history = assets.itemHistory[id] ?? [item];
    const isFinished = entry => entry && finished.includes(entry.kind) && entry.inRift !== false;
    const snapshot = validPatch && assets.itemHistory[id] ? history.findLast(entry => comparePatches(entry.fromPatch, patch) <= 0) : item;
    const fitsPatch = item.firstRiftPatch !== null && (validPatch ? isFinished(snapshot) && comparePatches(patch, item.patch) <= 0 &&
      (!item.firstRiftPatch || comparePatches(patch, item.firstRiftPatch) >= 0) : history.some(isFinished));
    check(fitsPatch, `${id} ${item.name} is not a finished Summoner’s Rift item or boots for ${patch ?? 'any recorded patch'}`);
    if (snapshot?.kind === 'boots') boots += 1;
  }
  check(boots <= 1, 'final build contains more than one pair of boots');
  check(items.length !== 7 || boots === 1, 'a seven-item final build must include exactly one pair of boots');
}

function checkUnavailable(game, pregameStart, nextStart, check) {
  const entries = game.evidence.unavailable;
  if (entries === undefined) return;
  if (!check(entries && typeof entries === 'object' && !Array.isArray(entries) && Object.keys(entries).length > 0, 'invalid or empty unavailable attestations')) return;
  check(reviewKinds.has(game.evidence.kind), 'chapter-only game cannot attest unavailable fields');
  for (const [field, entry] of Object.entries(entries)) {
    check(reviewableFields.has(field) && game[field] == null, `unavailable ${field} is unknown or already populated`);
    const earliest = field === 'runes' ? pregameStart : game.startSeconds;
    check(entry?.checked === true && whole(entry.at, earliest) && entry.at <= nextStart && typeof entry.reason === 'string' &&
      entry.reason.trim() && sourceTime(entry.source, game.videoId) === entry.at, `unavailable ${field} lacks an explicit check, in-game footage link, or reason`);
  }
}

function checkEvidence(game, getGame, firstGame, pregameStart, nextStart, check, warn) {
  const { evidence, videoId, startSeconds, rank, runes, kda, items, result, summonerSpells } = game;
  if (!check(evidence && evidenceKinds.includes(evidence.kind), 'missing or unrecognized evidence kind')) return;
  const time = sourceTime(evidence.source, videoId);
  check(time !== null, 'evidence needs a timestamped YouTube link to this video');
  if (finalKinds.has(evidence.kind) && time !== null) {
    check(whole(time, startSeconds), 'final evidence link precedes the game start');
    check(nextStart === undefined || time <= nextStart, 'final evidence extends past the next known chapter or game');
  }
  for (const key of ['gameplayAt', 'laneAt', 'summonerSpellsAt', 'scoreboardAt', 'finalHudAt', 'rankAt', 'runesAt']) {
    const minimum = ['gameplayAt', 'laneAt', 'summonerSpellsAt', 'scoreboardAt', 'finalHudAt'].includes(key) ? startSeconds : 0;
    const value = evidence[key];
    check(value === undefined || (whole(value, minimum) && value <= nextStart), `invalid or out-of-game ${key} timestamp`);
  }
  const { matchSource, inventorySource, summonerSpellsSource, summonerSpellsAt } = evidence;
  const matchRecordSpells = summonerSpellsSource === 'match-record';
  const matchProtocol = typeof matchSource === 'string' && URL.canParse(matchSource) ? new URL(matchSource).protocol : null;
  const hasMatchSource = matchProtocol === 'https:';
  check(matchSource === undefined || hasMatchSource, 'invalid matchSource link');
  check(inventorySource === undefined || (typeof inventorySource === 'string' && URL.canParse(inventorySource) &&
    new URL(inventorySource).protocol === 'https:'), 'invalid inventorySource link');
  if (evidence.kind === 'scoreboard' && evidence.scoreboardAt === undefined && time !== null) warn('legacy scoreboard link has no scoreboardAt field');
  if (evidence.kind === 'final-hud') check(whole(evidence.finalHudAt, startSeconds), 'final HUD requires finalHudAt');
  const finalTime = evidence.kind === 'scoreboard' ? evidence.scoreboardAt : evidence.kind === 'final-hud' ? evidence.finalHudAt : undefined;
  if (finalTime !== undefined) check(time === finalTime, 'primary evidence link disagrees with the final checkpoint');
  if (evidence.kind === 'video') check([evidence.gameplayAt, evidence.laneAt, summonerSpellsAt, evidence.runesAt, evidence.rankAt].some(checkpoint => checkpoint === time), 'gameplay evidence link has no matching visual checkpoint');
  if (matchRecordSpells) {
    const hasMatchId = typeof evidence.matchId === 'string' && /^[A-Z]{2,4}\d?_\d+$/.test(evidence.matchId);
    check(summonerSpells != null && summonerSpellsAt === undefined && (hasMatchSource || hasMatchId),
      'match-record summoner spells require selections and an exact match reference without a footage checkpoint');
  } else {
    check(summonerSpellsSource === undefined, 'unrecognized summoner spell evidence source');
    check(summonerSpells == null ? summonerSpellsAt === undefined :
      reviewKinds.has(evidence.kind) && summonerSpellsAt !== undefined, 'summoner spells require selections and a gameplay footage checkpoint');
  }
  if (kda != null || items != null || result != null) check(finalKinds.has(evidence.kind), 'final KDA, inventory, or result lacks final-game evidence');
  const orderProblem = itemOrderError(items, evidence, startSeconds, nextStart);
  check(orderProblem === null, orderProblem);
  checkUnavailable(game, pregameStart, nextStart, check);
  if (!reviewKinds.has(evidence.kind)) {
    check(time === startSeconds, 'chapter link differs from the game start');
    check(runes == null && rank == null && evidence.rankSource === undefined && evidence.runeSource === undefined, 'chapter-only game contains rank or rune claims without footage');
    return;
  }
  if ((game.lane || game.role || game.opponent) && evidence.laneAt === undefined) warn('legacy lane or matchup has no separate laneAt checkpoint');

  const { rankSource, rankAt, rankDivision, rankFromSeconds, runeSource, runeFromSeconds, runePageAbsent, runesAt } = evidence;
  if (rankDivision !== undefined) check(divisions.includes(rank) && whole(rankDivision, 1) && rankDivision <= 4, 'invalid rank division');
  if (rank != null) check(ranks.includes(rank), `unknown rank ${rank}`);
  if (rankSource === 'footage') check(rank != null && whole(rankAt) && rankFromSeconds === undefined, 'observed rank requires rankAt and no donor');
  else if (rankSource === 'same-video') {
    const donor = getGame(gameKey(videoId, rankFromSeconds));
    check(whole(rankFromSeconds) && donor !== game && donor?.rank === rank && donor?.evidence?.rankSource === 'footage' && donor.evidence.rankDivision === rankDivision && rankAt === undefined,
      'inherited rank does not match an observed same-video donor');
  } else if (rankSource === 'assumed-master') {
    check(rank === 'master' && rankAt === undefined && rankFromSeconds === undefined, 'assumed rank must be Master without a visual claim or donor');
  } else if (rank != null || rankSource !== undefined || rankAt !== undefined || rankFromSeconds !== undefined) {
    check(false, 'rank is missing recognized provenance');
  }

  check(runePageAbsent === undefined || typeof runePageAbsent === 'boolean', 'runePageAbsent must be a boolean');
  if (runeSource === 'footage') check(runes != null && whole(runesAt) && !runePageAbsent && runeFromSeconds === undefined, 'observed rune page requires runesAt and no fallback');
  else if (runeSource === 'same-video') {
    const donor = firstGame?.evidence;
    const observed = donor?.runeSource === 'footage' || (!donor?.runeSource && whole(donor?.runesAt));
    check(runes != null && firstGame !== game && firstGame?.startSeconds === runeFromSeconds && observed &&
      runePageAbsent === true && runesAt === undefined && isDeepStrictEqual(firstGame.runes, runes), 'inherited rune page lacks an explicitly absent page or matching first-game footage');
  } else if (runeSource === 'match-record') {
    check(runes != null && typeof evidence.matchSource === 'string' && runesAt === undefined && runeFromSeconds === undefined && !runePageAbsent,
      'match-record runes need a corroborating link and cannot claim footage or inheritance');
  } else if (runes != null && runeSource === undefined && (evidence.matchSource || whole(runesAt))) {
    warn('legacy rune page has corroboration without an explicit runeSource');
  } else check(runes == null && runeSource === undefined && runeFromSeconds === undefined && runesAt === undefined, 'rune page is missing recognized provenance');
}

function audit(archive, assets) {
  const errors = [];
  const warnings = [];
  const check = (valid, message) => { if (!valid) errors.push(message); return valid; };
  const scope = validDate(archive.from) ? archive.from : '2025-01-01';
  check(archive.schemaVersion === 1 && validDate(archive.from), 'unsupported archive schema or date range');
  const videos = new Map();
  const games = new Map();
  const byVideo = new Map();
  const channels = new Set(archive.channels.map(channel => channel.id));
  check(channels.size === archive.channels.length, 'duplicate channel ID');

  for (const video of archive.videos) {
    const { id, title, channelId, status, publishedAt, publicationYear } = video;
    check(typeof id === 'string' && /^[\w-]{11}$/.test(id) && !videos.has(id), `${id}: invalid or duplicate video ID`);
    check(typeof title === 'string' && title.trim().length && channels.has(channelId), `${id}: missing title or unknown channel`);
    check(publishedAt == null || (validDate(publishedAt) && publishedAt >= scope), `${id}: invalid publication date or outside archive scope`);
    check(publicationYear === undefined || (whole(publicationYear, Number(scope.slice(0, 4))) && publicationYear <= 9999 &&
      (publishedAt == null || (validDate(publishedAt) && Number(publishedAt.slice(0, 4)) === publicationYear))),
      `${id}: invalid or conflicting publication year`);
    check(video.durationSeconds === undefined || whole(video.durationSeconds, 1), `${id}: invalid upload duration`);
    check(['unreviewed', 'partial', 'reviewed', 'excluded'].includes(status), `${id}: invalid video status`);
    for (const champion of video.champions ?? []) check(known(assets.champions, champion), `${id}: unknown champion mention ${champion}`);
    const starts = (video.chapters ?? []).map(chapter => chapter.seconds);
    check(starts.every(seconds => whole(seconds)) && new Set(starts).size === starts.length, `${id}: invalid or duplicate chapter timestamp`);
    if (video.verifiedChapterStarts !== undefined) {
      const verified = video.verifiedChapterStarts;
      check(verified && typeof verified === 'object' && !Array.isArray(verified) && Object.entries(verified).every(([label, seconds]) =>
        (video.chapters ?? []).filter(chapter => chapter.label === label).length === 1 &&
        whole(seconds) && seconds < (video.durationSeconds ?? Infinity)), `${id}: invalid verified chapter start`);
    }
    videos.set(id, video);
  }
  for (const game of archive.games) {
    const key = gameKey(game.videoId, game.startSeconds);
    const video = videos.get(game.videoId);
    check(video && whole(game.startSeconds) && game.startSeconds < (video.durationSeconds ?? Infinity) && !games.has(key), `${key}: unknown video, invalid timestamp, or duplicate game`);
    check(known(assets.champions, game.champion) && video?.champions?.includes(game.champion), `${key}: unknown or unindexed champion`);
    games.set(key, game);
    const matches = byVideo.get(game.videoId) ?? [];
    matches.push(game);
    byVideo.set(game.videoId, matches);
  }

  for (const [id, matches] of byVideo) {
    const video = videos.get(id);
    const chapters = new Set(video?.chapters?.map(chapter => chapter.seconds));
    const ordered = matches.toSorted((a, b) => a.startSeconds - b.startSeconds);
    const first = ordered[0];
    const boundaries = [...(video?.chapters ?? []).filter(chapter => segmentStart.test(chapter.label))
      .map(chapter => video.verifiedChapterStarts?.[chapter.label] ?? chapter.seconds),
      ...matches.map(game => game.startSeconds), video?.durationSeconds ?? Infinity].sort((a, b) => a - b);
    for (const [index, game] of ordered.entries()) {
      const key = gameKey(id, game.startSeconds);
      const issue = (valid, message) => check(valid, `${key}: ${message}`);
      const note = message => warnings.push(`${key}: ${message}`);
      const tipProblem = gameTipsError(game, video, matches);
      issue(tipProblem === null, tipProblem);
      issue(game.opponent == null || known(assets.champions, game.opponent), 'unknown opponent');
      issue([game.lane, game.role].every(value => value == null || lanes.includes(value)), 'invalid lane or role');
      issue(game.kda == null || ['kills', 'deaths', 'assists'].every(field => whole(game.kda[field])), 'invalid KDA');
      issue(game.result == null || ['win', 'loss'].includes(game.result), 'invalid result');
      const spells = game.summonerSpells;
      issue(spells == null || (Array.isArray(spells) && spells.length === 2 && spells[0] !== spells[1] &&
        spells.every(id => whole(id, 1) && known(assets.summonerSpells ?? {}, id))), 'invalid summoner spell selections');
      if (chapters.size && ['chapter', 'chapter-context'].includes(game.evidence?.kind)) issue(chapters.has(game.startSeconds), 'chapter evidence does not match an indexed chapter timestamp');
      validateBuild(game, assets, issue, note);
      const prior = ordered[index - 1];
      const priorEnd = prior?.evidence?.finalHudAt ?? prior?.evidence?.scoreboardAt ?? prior?.startSeconds ?? 0;
      checkEvidence(game, key => games.get(key), first, Math.min(priorEnd, game.startSeconds), boundaries.find(seconds => seconds > game.startSeconds) ?? Infinity, issue, note);
    }
  }

  const years = new Map();
  const rowFor = (date, publicationYear) => {
    const year = validDate(date) ? date.slice(0, 4) : whole(publicationYear, 1) ? String(publicationYear) : 'Unknown';
    if (!years.has(year)) years.set(year, { Uploads: 0, Reviewed: 0, 'No Rift': 0, Games: 0, Chapter: 0, Context: 0, Gameplay: 0, Scoreboard: 0, 'Final HUD': 0, Complete: 0, Accounted: 0 });
    return years.get(year);
  };
  const columns = { chapter: 'Chapter', 'chapter-context': 'Context', video: 'Gameplay', scoreboard: 'Scoreboard', 'final-hud': 'Final HUD' };
  for (const video of videos.values()) {
    const matches = byVideo.get(video.id) ?? [];
    const row = rowFor(video.publishedAt, video.publicationYear);
    row.Uploads += 1;
    if (video.status === 'reviewed') {
      row.Reviewed += 1;
      check(matches.length && matches.every(accounted), `${video.id}: reviewed video contains missing or unresolved game reviews`);
    }
    if (video.status === 'partial') check(matches.length, `${video.id}: partial video has no games`);
    if (video.status === 'excluded') row['No Rift'] += 1;
    if (['unreviewed', 'excluded'].includes(video.status)) check(!matches.length, `${video.id}: ${video.status} video already contains games`);
    if (['reviewed', 'excluded'].includes(video.status)) {
      const starts = matches.map(game => game.startSeconds).sort((a, b) => a - b);
      if (video.reviewedGameStarts === undefined) warnings.push(`${video.id}: legacy ${video.status} video has no reviewedGameStarts declaration`);
      else check(isDeepStrictEqual(video.reviewedGameStarts, starts), `${video.id}: reviewedGameStarts must list every game start in order`);
    } else check(video.reviewedGameStarts === undefined, `${video.id}: reviewedGameStarts requires a review or exclusion decision`);
    for (const game of matches) {
      row.Games += 1;
      if (columns[game.evidence?.kind]) row[columns[game.evidence.kind]] += 1;
      if (complete(game)) row.Complete += 1;
      if (accounted(game)) row.Accounted += 1;
    }
  }
  return { years, errors, warnings };
}

async function main() {
  const [archivePath = new URL('../data/archive.json', import.meta.url), assetsPath = new URL('../data/game-assets.json', import.meta.url)] = process.argv.slice(2);
  const [archive, assets] = await Promise.all([archivePath, assetsPath].map(async path => JSON.parse(await readFile(path, 'utf8'))));
  const { years, errors, warnings } = audit(archive, assets);
  const breakdown = source => Object.groupBy(archive.games, game => {
    const field = source === 'rankSource' ? 'rank' : 'runes';
    return game.evidence?.[source] ?? (unavailable(game, field) ? 'unavailable' : game[field] == null ? 'pending' : 'legacy');
  });
  console.table(Object.fromEntries([...years].sort(([a], [b]) => a.localeCompare(b))));
  for (const field of ['rankSource', 'runeSource']) {
    console.log(`${field}: ${Object.entries(breakdown(field)).map(([source, entries]) => `${source}=${entries.length}`).join(', ')}`);
  }
  const orderedItems = Object.groupBy(archive.games.filter(game => game.evidence?.itemOrderSource), game => game.evidence.itemOrderSource);
  console.log(`Verified item completion orders: ${Object.entries(orderedItems).map(([source, games]) => `${source}=${games.length}`).join(', ') || 'none'}`);
  const populated = ['lane', 'opponent', 'kda', 'runes', 'items', 'rank', 'patch', 'result', 'summonerSpells', 'tips'];
  console.log(`Recorded fields: ${populated.map(field => `${field}=${archive.games.filter(game => game[field] != null).length}`).join(', ')}`);
  console.log(`Checked unavailable: ${[...reviewableFields].map(field => `${field}=${archive.games.filter(game => unavailable(game, field)).length}`).join(', ')}`);
  for (const warning of warnings) console.warn(`Warning: ${warning}`);
  for (const error of errors) console.error(`Error: ${error}`);
  console.log(`${archive.videos.length} uploads, ${archive.games.length} games, ${errors.length} errors, ${warnings.length} warnings.`);
  if (errors.length) process.exitCode = 1;
}

await main().catch(error => {
  console.error(`Archive audit failed: ${error.message}`);
  process.exitCode = 1;
});
