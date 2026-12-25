// Local review helper. Print timestamped commentary to stdout, never to the static site.
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { tipEndSeconds } from './game-tips.mjs';

const channel = 'UCP9q8DRbsTDPhU4E0R3-1rA';

export function splitTranscript(rows, video, games) {
  let previous = -1;
  const cues = rows.map(([stamp, text]) => {
    if (!/^(?:\d+:[0-5]\d|\d+):[0-5]\d$/.test(stamp) || !text?.trim()) throw new Error('Unrecognized transcript row.');
    const at = stamp.split(':').reduce((n, part) => n * 60 + Number(part), 0);
    if (!Number.isSafeInteger(at) || at < previous) throw new Error('Invalid transcript order.');
    previous = at;
    return [at, text.replace(/\s+/g, ' ').trim()];
  });
  return games.filter(game => game.videoId === video.id).sort((a, b) => a.startSeconds - b.startSeconds)
    .map(game => {
      const { videoId, startSeconds, champion, opponent, role } = game;
      const end = tipEndSeconds(game, video, games);
      if (!Number.isFinite(end)) throw new Error('Verify the end of each game before reading its commentary.');
      return { videoId, startSeconds, champion, opponent, role, cues: cues.filter(([t]) => t >= startSeconds && t < end) };
    });
}

async function readPanel(page, videoId) {
  await page.addInitScript(() => {
    document.addEventListener('play', event => {
      if (event.target instanceof HTMLMediaElement) {
        event.target.muted = true;
        event.target.pause();
      }
    }, true);
  });
  const response = await page.goto(`https://www.youtube.com/watch?v=${videoId}&hl=en`, {
    waitUntil: 'commit', timeout: 30000,
  });
  if (!response?.ok()) throw new Error(`Watch page unavailable (HTTP ${response?.status()}).`);
  const accessCheck = async () => {
    const url = new URL(page.url());
    const error = page.locator('.ytp-error-content-wrap:visible, ytd-player-error-message-renderer:visible');
    if (url.hostname !== 'www.youtube.com' || url.searchParams.get('v') !== videoId || await error.count()) {
      throw new Error('Public watch page unavailable. Stop and check access before retrying.');
    }
  };
  await accessCheck();
  const expand = page.locator('#description-inline-expander #expand:visible, #description #expand:visible').first();
  await expand.click();
  await accessCheck();
  await page.getByRole('button', { name: 'Show transcript', exact: true }).first().click();
  const segments = page.locator('transcript-segment-view-model, ytd-transcript-segment-renderer');
  await segments.first().waitFor({ state: 'visible' });
  await accessCheck();
  return segments.evaluateAll(elements => elements.map(el => [
    el.querySelector('.ytwTranscriptSegmentViewModelTimestamp, .segment-timestamp')?.innerText.trim(),
    el.querySelector('[role="text"], .segment-text')?.innerText.trim(),
  ]));
}

async function main() {
  const id = process.argv[2];
  if (process.argv.length !== 3 || !/^[\w-]{11}$/.test(id)) throw new Error('Usage: node scripts/read-transcript.mjs VIDEO_ID');
  const archive = JSON.parse(await readFile(new URL('../data/archive.json', import.meta.url), 'utf8'));
  const video = archive.videos.find(v => v.id === id && v.channelId === channel);
  const games = archive.games.filter(game => game.videoId === id);
  if (!video || !games.length) throw new Error('Record this upload and its Rift games before reading the transcript.');

  // Optional desktop dependency. No browser or API key is needed by Pages or the archive audit.
  const { chromium } = createRequire(import.meta.url)('playwright-core');
  const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--mute-audio'] });
  try {
    const page = await browser.newPage({ locale: 'en-US' });
    page.setDefaultTimeout(15000);
    const rows = await readPanel(page, id);
    const sections = splitTranscript(rows, video, games);
    for (const { cues, ...game } of sections) {
      console.log(JSON.stringify(game));
      if (!cues.length) console.error(`No commentary found at ${game.startSeconds}s.`);
      for (const [at, text] of cues) console.log(`${at} ${text}`);
    }
  } finally {
    await browser.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
