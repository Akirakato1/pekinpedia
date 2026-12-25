const topics = new Set(['laning', 'gameplan', 'mechanics']);
const unrelatedSegment = /\b(?:arena|aram|outro|spoiler|preview|sponsor(?:ed|ship)?|promo(?:tion)?|ad break)\b/i;

// The final gameplay frame is included. Stop before a new game or unrelated segment.
export function tipEndSeconds(game, video, games) {
  const { finalHudAt, scoreboardAt } = game.evidence ?? {};
  let end = Math.min(video?.durationSeconds ?? Infinity, (finalHudAt ?? scoreboardAt ?? Infinity) + 1);
  for (const other of games) {
    if (other.videoId === game.videoId && other.startSeconds > game.startSeconds) end = Math.min(end, other.startSeconds);
  }
  // Replays, time skips and phases can be chapters within the same game.
  for (const chapter of video?.chapters ?? []) {
    const verified = video.verifiedChapterStarts?.[chapter.label];
    const start = verified ?? chapter.seconds;
    // An unverified game label may trail its own opening by a few seconds.
    const nextMatch = /^(?:game|match)\s+\d+\b/i.test(chapter.label) && start > game.startSeconds + 5;
    if (verified === undefined && !nextMatch && !unrelatedSegment.test(chapter.label)) continue;
    if (start > game.startSeconds) end = Math.min(end, start);
  }
  return end;
}

export function gameTipsError(game, video, games) {
  if (game.tips === undefined) return null;
  if (!['video', 'scoreboard', 'final-hud'].includes(game.evidence?.kind)) return 'Tips need a reviewed game.';
  if (!Array.isArray(game.tips) || game.tips.length < 1 || game.tips.length > 4) return 'Provide one to four tips.';
  const end = tipEndSeconds(game, video, games);
  if (!Number.isFinite(end)) return 'Confirm the end of the game before adding tips.';
  const seen = new Set();
  for (const tip of game.tips) {
    if (!topics.has(tip?.topic) || Object.keys(tip).some(key => !['topic', 'text', 'at'].includes(key))) {
      return 'Use only topic (laning, mechanics or gameplan), text and at for each tip.';
    }
    if (typeof tip.text !== 'string' || !tip.text || tip.text.trim() !== tip.text || [...tip.text].length > 150 ||
        /[\p{Cc}\p{Zl}\p{Zp}]|<[^>]+>/u.test(tip.text)) {
      return 'Each tip needs one line of plain text up to 150 characters.';
    }
    if (!Number.isSafeInteger(tip.at) || tip.at < game.startSeconds || tip.at >= end) {
      return `Tip timestamps must be whole upload seconds from ${game.startSeconds} through ${end - 1}.`;
    }
    const text = tip.text.toLowerCase();
    if (seen.has(text)) return 'Do not repeat the same tip within a game.';
    seen.add(text);
  }
  return null;
}
