import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { gameTipsError, tipEndSeconds } from '../scripts/game-tips.mjs';
import { splitTranscript } from '../scripts/read-transcript.mjs';

const game = { videoId: 'abcdefghijk', startSeconds: 30, evidence: { kind: 'scoreboard', scoreboardAt: 180 } };
const tip = { topic: 'laning', text: 'Check the wave before trading.', at: 35 };

test('transcript offsets stay absolute and exclude intermissions, other games and Arena', () => {
  const second = { ...game, startSeconds: 3660, evidence: { scoreboardAt: 4090 } };
  const video = { id: game.videoId, durationSeconds: 5000, chapters: [{ label: 'Arena', seconds: 4000 }] };
  const rows = [['0:29', 'Intro'], ['0:30', 'First game'], ['3:01', 'Lobby'], ['1:01:00', 'Second game'],
    ['1:06:39', 'Last tip'], ['1:06:40', 'Arena']];
  const sections = splitTranscript(rows, video, [second, game, { ...game, videoId: 'other' }]);
  assert.deepEqual(sections.map(s => s.cues), [[[30, 'First game']], [[3660, 'Second game'], [3999, 'Last tip']]]);
  assert.throws(() => splitTranscript(rows.toReversed(), video, [game]), /order/);
  assert.throws(() => splitTranscript([['0:70', 'bad time']], video, [game]), /row/);
});

test('only the current match can supply tips', () => {
  const video = {
    durationSeconds: 200,
    chapters: [
      { label: 'Game 1', seconds: 32 }, { label: 'Mid game', seconds: 90 },
      { label: 'Late game', seconds: 120 }, { label: 'Arena', seconds: 145 },
    ],
    verifiedChapterStarts: { Arena: 150 },
  };
  const end = (record, upload, games = []) => tipEndSeconds(record, upload, games);
  assert.equal(end(game, video), 150);
  assert.equal(end(game, video, [{ ...game, startSeconds: 100 }]), 100);
  assert.equal(end(game, video, [{ ...game, videoId: 'other', startSeconds: 100 }]), 150);
  assert.equal(end(game, { durationSeconds: 160 }), 160);
  assert.equal(end(game, { chapters: [{ label: 'Sponsor', seconds: 60 }] }), 60);
  assert.equal(end(game, {}), 181);
  assert.equal(end({ ...game, evidence: { ...game.evidence, finalHudAt: 135 } }, video), 136);
  const check = at => gameTipsError({ ...game, tips: [{ ...tip, at }] }, video, []);
  for (const at of [30, 149]) assert.equal(check(at), null);
  for (const at of [29, 35.5, '35', 150, 200]) assert.match(check(at), /timestamp/);
});

test('optional tips have bounded, nonduplicated, plain text and a known topic', () => {
  const check = tips => gameTipsError({ ...game, tips }, {}, []);
  assert.equal(check(undefined), null);
  assert.equal(check([tip, { ...tip, topic: 'mechanics', text: 'x'.repeat(150) }]), null);
  for (const invalid of [null, [], [null], [tip, tip], Array(5).fill(tip), [{ ...tip, topic: 'purchase' }],
    ...['', '  ', 'x'.repeat(151), 'bad\nline', '<b>bold</b>'].map(text => [{ ...tip, text }])]) {
    assert.ok(check(invalid));
  }
});

test('tips-only reviews are atomic and independent of footage updates', t => {
  const root = mkdtempSync(join(tmpdir(), 'pekinpedia-tips-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, 'scripts'));
  mkdirSync(join(root, 'data'));
  for (const file of ['scripts/review-game.mjs', 'scripts/archive-write.mjs', 'scripts/item-order.mjs',
    'scripts/game-tips.mjs', 'scripts/audit-archive.mjs', 'data/game-assets.json']) {
    copyFileSync(new URL('../' + file, import.meta.url), join(root, file));
  }
  const archive = JSON.parse(readFileSync(new URL('../data/archive.json', import.meta.url), 'utf8'));
  const video = archive.videos.find(v => v.status === 'reviewed' && v.reviewedGameStarts?.length === 2);
  const games = archive.games.filter(g => g.videoId === video.id);
  for (const match of games) delete match.tips;
  const file = join(root, 'data/archive.json');
  const read = () => JSON.parse(readFileSync(file, 'utf8'));
  writeFileSync(file, JSON.stringify({ ...archive, games, videos: [video] }));
  const run = record => {
    writeFileSync(join(root, 'input.json'), JSON.stringify(record));
    return spawnSync(process.execPath, ['scripts/review-game.mjs', 'input.json'], { cwd: root, encoding: 'utf8' });
  };
  const batch = games.map(({ videoId, startSeconds }) => ({ videoId, startSeconds, tips: [{ ...tip, at: startSeconds }] }));
  const [first, second] = batch;
  for (const invalid of [[first, first], [first, { ...second, tips: [] }], [first, { ...second, champion: 'Lux' }]]) {
    assert.equal(run(invalid).status, 1);
    assert.deepEqual(read().games, games);
  }
  assert.equal(run(batch).status, 0);
  const saved = read();
  assert.deepEqual(saved.videos, [video]);
  assert.deepEqual(saved.games, games.map((match, i) => ({ ...match, tips: batch[i].tips })));
  assert.equal(run(first).status, 0);
  assert.deepEqual(read(), saved);
  const { videoId, startSeconds } = first;
  assert.equal(run({ videoId, startSeconds, mode: 'summoners-rift', evidence: { gameplayAt: startSeconds } }).status, 0);
  assert.deepEqual(read().games[0].tips, first.tips);
  assert.equal(run({ ...first, tips: null }).status, 0);
  assert.equal(read().games[0].tips, undefined);
  assert.deepEqual(read().games[1].tips, second.tips);
  const audit = () => spawnSync(process.execPath, ['scripts/audit-archive.mjs'], { cwd: root, encoding: 'utf8' });
  assert.equal(audit().status, 0);
  saved.games[1].tips[0].at = -1;
  writeFileSync(file, JSON.stringify(saved));
  assert.match(audit().stderr, /Tip timestamps/);
});
