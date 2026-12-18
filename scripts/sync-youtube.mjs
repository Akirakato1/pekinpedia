import { pathToFileURL } from 'node:url';
import { readFile } from 'node:fs/promises';
import { withArchiveWrite } from './archive-write.mjs';

const API_BASE = 'https://www.googleapis.com/youtube/v3/';
const RSS_FEED = 'https://www.youtube.com/feeds/videos.xml';
const ARCHIVE = new URL('../data/archive.json', import.meta.url);
const ASSETS = new URL('../data/game-assets.json', import.meta.url);
const RETRYABLE_STATUS = new Set([408, 429, 500, 502, 503, 504]);
const VIDEO_ID = /^[\w-]{11}$/;
const PUBLISHED_DATE = /^\d{4}-\d{2}-\d{2}$/;
const PUBLISHED_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/i;
const XML_ENTITIES = { amp: '&', apos: "'", gt: '>', lt: '<', quot: '"' };

async function request(resource, query, apiKey) {
  const endpoint = new URL(resource, API_BASE);
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined) endpoint.searchParams.set(key, value);
  }

  const response = await fetchWithRetry(endpoint, { 'X-Goog-Api-Key': apiKey });
  if (response.ok) return response.json();

  const error = await response.json().catch(() => ({}));
  const reason = error.error?.errors?.[0]?.reason;
  throw new Error(`YouTube ${resource} returned HTTP ${response.status}${reason ? ` (${reason})` : ''}.`);
}

async function fetchWithRetry(url, headers = {}) {
  for (let attempt = 0; ; attempt += 1) {
    try {
      const response = await fetch(url, { headers, signal: AbortSignal.timeout(20_000) });
      if (!RETRYABLE_STATUS.has(response.status) || attempt === 2) return response;
      await response.body?.cancel();
    } catch (error) {
      if (attempt === 2) throw error;
    }
    await new Promise(resolve => setTimeout(resolve, 500 * 2 ** attempt));
  }
}

export function readChapters(description = '') {
  const chapters = new Map();
  for (const line of description.split(/\r?\n/)) {
    const prefix = line.match(/^\s*((?:\d{1,2}:)?\d{1,2}:\d{2})\s*(?:[–—:-]\s*)?(\S.*)$/);
    const suffix = line.match(/^\s*(\S.*?)\s*[:–—-]?\s+((?:\d{1,2}:)?\d{1,2}:\d{2})\s*$/);
    if (!prefix && !suffix) continue;

    const [timestamp, label] = prefix ? prefix.slice(1) : [suffix[2], suffix[1]];
    const parts = timestamp.split(':').map(Number);
    if (parts.slice(1).some(number => number >= 60)) continue;
    const seconds = parts.reduce((total, number) => total * 60 + number, 0);
    chapters.set(seconds, { seconds, label: label.trim().replace(/\s*[:–—-]$/, '') });
  }
  return [...chapters.values()].sort((a, b) => a.seconds - b.seconds);
}

function readXmlTag(xml, tag) {
  const match = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, 'u').exec(xml);
  if (!match) return undefined;
  const content = match[1].trim();
  if (content.startsWith('<![CDATA[') && content.endsWith(']]>')) return content.slice(9, -3);

  return content.replace(/&(#x[\da-fA-F]+|#\d+|amp|apos|gt|lt|quot);/g, (entity, name) => {
    if (!name.startsWith('#')) return XML_ENTITIES[name];
    const codePoint = name.startsWith('#x') ? Number.parseInt(name.slice(2), 16) : Number(name.slice(1));
    return codePoint <= 0x10ffff ? String.fromCodePoint(codePoint) : entity;
  });
}

function readPublication(value) {
  const publishedAt = typeof value === 'string' ? value.slice(0, 10) : '';
  if (!PUBLISHED_DATE.test(publishedAt)) return null;

  const timestamp = PUBLISHED_TIME.test(value) ? Date.parse(value) : NaN;
  return Number.isFinite(timestamp)
    ? { publishedAt, publishedTimestamp: new Date(timestamp).toISOString() }
    : { publishedAt };
}

export function readFeed(xml, channelId, cutoff) {
  if (!/<feed(?:\s[^>]*)?>[\s\S]*<\/feed>/u.test(xml)) throw new Error('YouTube returned an invalid Atom feed.');
  const videos = [];
  for (const [, entry] of xml.matchAll(/<entry(?:\s[^>]*)?>([\s\S]*?)<\/entry>/gu)) {
    const id = readXmlTag(entry, 'yt:videoId');
    const owner = readXmlTag(entry, 'yt:channelId');
    const title = readXmlTag(entry, 'title');
    const publication = readPublication(readXmlTag(entry, 'published'));
    const description = readXmlTag(entry, 'media:description');
    if (!VIDEO_ID.test(id) || owner !== channelId || !title || !publication) {
      throw new Error(`Invalid video metadata in the YouTube feed for ${channelId}.`);
    }
    if (publication.publishedAt < cutoff) continue;

    videos.push({ id, title, ...publication, channelId, ...(description !== undefined && { chapters: readChapters(description) }) });
  }
  return videos;
}

async function collectFeed(channel, cutoff) {
  const url = new URL(RSS_FEED);
  url.searchParams.set('channel_id', channel.id);
  const response = await fetchWithRetry(url);
  if (!response.ok) throw new Error(`YouTube's Atom feed for ${channel.name} returned HTTP ${response.status}.`);
  return readFeed(await response.text(), channel.id, cutoff);
}

function titleWords(value) {
  return value.toLowerCase().replace(/[’'.]/g, '').replace(/\bbrand new\b/g, '');
}

function championPatterns(champions) {
  return Object.entries(champions).map(([id, champion]) => {
    const name = titleWords(champion.name);
    const forms = new Set([name, name.replaceAll(' ', '')]);
    if (id === 'Nunu') forms.add('nunu');
    if (id === 'Renata') forms.add('renata');
    const names = [...forms].map(form => form.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
    return [id, new RegExp(`(?<![a-z0-9])(?:${names})s?(?![a-z0-9])`)];
  });
}

function readTitleChampions(title, patterns) {
  const text = titleWords(title);
  return patterns.filter(([, pattern]) => pattern.test(text)).map(([id]) => id);
}

async function getUploads(channelId, apiKey) {
  const channel = await request('channels', {
    part: 'contentDetails',
    id: channelId,
    fields: 'items(contentDetails(relatedPlaylists(uploads)))',
  }, apiKey);
  const uploads = channel.items?.[0]?.contentDetails?.relatedPlaylists?.uploads;
  if (!uploads) throw new Error(`No public uploads playlist found for ${channelId}.`);
  return uploads;
}

async function collectUploads(channel, cutoff, apiKey) {
  const uploads = await getUploads(channel.id, apiKey);
  const videos = new Map();
  const pageTokens = new Set();
  let pageToken;

  do {
    const page = await request('playlistItems', {
      part: 'snippet,contentDetails,status',
      fields: 'nextPageToken,items(snippet(title,description),contentDetails(videoId,videoPublishedAt),status(privacyStatus))',
      playlistId: uploads,
      maxResults: 50,
      pageToken,
    }, apiKey);

    for (const entry of page.items || []) {
      const { videoId, videoPublishedAt } = entry.contentDetails || {};
      const title = entry.snippet?.title;
      const publication = readPublication(videoPublishedAt);
      if (!videoId || !publication || publication.publishedAt < cutoff || !title || entry.status?.privacyStatus !== 'public') continue;

      videos.set(videoId, {
        id: videoId,
        title,
        ...publication,
        channelId: channel.id,
        chapters: readChapters(entry.snippet?.description),
      });
    }

    pageToken = page.nextPageToken;
    if (pageToken && pageTokens.has(pageToken)) throw new Error(`Repeated pagination token for ${channel.name}.`);
    pageTokens.add(pageToken);
  } while (pageToken);

  return [...videos.values()];
}

async function sync() {
  const apiKey = process.env.YOUTUBE_API_KEY?.trim();
  const [initialArchive, assets] = await Promise.all([ARCHIVE, ASSETS].map(async path => JSON.parse(await readFile(path, 'utf8'))));
  const patterns = championPatterns(assets.champions);
  const uploadsByChannel = new Map();
  for (const channel of initialArchive.channels) {
    const publicUploads = apiKey ? await collectUploads(channel, initialArchive.from, apiKey) : await collectFeed(channel, initialArchive.from);
    uploadsByChannel.set(channel.id, publicUploads);
    console.log(`${channel.name}: ${publicUploads.length} ${apiKey ? 'uploads in API backfill' : 'recent feed uploads'}`);
  }

  await withArchiveWrite(ARCHIVE, async (archive, save) => {
    if (archive.from < initialArchive.from || archive.channels.some(channel => !uploadsByChannel.has(channel.id))) {
      throw new Error('The archive channels or start date changed while fetching uploads. Run the sync again.');
    }
    const previous = new Map(archive.videos.map(video => [video.id, video]));
    const reviewedChampions = new Map();
    for (const game of archive.games) {
      const champions = reviewedChampions.get(game.videoId) ?? new Set();
      champions.add(game.champion);
      reviewedChampions.set(game.videoId, champions);
    }
    const updates = new Map();

    for (const channel of archive.channels) {
      for (const video of uploadsByChannel.get(channel.id)) {
        if (video.publishedAt < archive.from) continue;
        const existing = previous.get(video.id);
        const updated = { status: 'unreviewed', ...existing, ...video };
        delete updated.publishedLabel;
        delete updated.publicationYear;
        const matches = readTitleChampions(video.title, patterns);
        const remembered = existing?.title === video.title ? existing.champions || [] : [];
        const champions = [...new Set([...remembered, ...(reviewedChampions.get(video.id) ?? []), ...matches])];
        if (champions.length) updated.champions = champions;
        else delete updated.champions;
        if (updated.chapters?.length === 0) delete updated.chapters;
        updates.set(video.id, updated);
      }
    }

    const orderedUpdates = [...updates.values()].sort((a, b) => b.publishedAt.localeCompare(a.publishedAt)
      || (b.publishedTimestamp ?? '').localeCompare(a.publishedTimestamp ?? ''));
    const videos = [...orderedUpdates, ...archive.videos.filter(video => !updates.has(video.id))];
    if (JSON.stringify(videos) === JSON.stringify(archive.videos)) {
      console.log('The upload catalog is up to date.');
      return;
    }
    archive.videos = videos;
    archive.updatedAt = new Date().toISOString();
    await save();
    console.log(`Refreshed ${updates.size} videos and kept ${archive.games.length} game entries.`);
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await sync().catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
