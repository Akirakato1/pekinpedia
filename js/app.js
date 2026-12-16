import { checkRunePage, copyItemSet, copyRunePage, createItemSet, downloadItemSet, formatRunePage } from './client-import.js';

const $ = selector => document.querySelector(selector);
const input = $('#champion-input');
const suggestions = $('#suggestions');
const dialog = $('#detail-dialog');
const results = $('#results');
const toast = $('#toast');
const pageSize = 12;
const lanes = { top: 'Top', jungle: 'Jungle', mid: 'Mid', bot: 'Bot', adc: 'Bot', support: 'Bot' };
const roles = { ...lanes, bot: 'Bot carry', adc: 'Bot carry', support: 'Support' };
const ranks = { unranked: 'Unranked', iron: 'Iron', bronze: 'Bronze', silver: 'Silver', gold: 'Gold', platinum: 'Platinum', emerald: 'Emerald', diamond: 'Diamond', master: 'Master', grandmaster: 'Grandmaster', challenger: 'Challenger' };
const divisions = ['I', 'II', 'III', 'IV'];
const evidenceLabel = { scoreboard: 'Scoreboard checked', 'final-hud': 'Final HUD checked', video: 'Footage checked' };
const actions = new Map();
let nextAction = 0;
let toastTimer;
let archive, assets;
let championIds = [];
let videoById = new Map();
let matches = [];
let highlight = -1;
let state = { champion: '', view: 'games', sort: 'newest', page: 1 };

const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const normalize = value => String(value).normalize('NFKD').toLowerCase().replace(/[^a-z\d]/g, '');
const championName = id => assets.champions[id]?.name || id;
const runeName = id => (assets.runes[id] || assets.shards[id] || assets.runePaths[id])?.name;
const countText = (count, noun) => `${count.toLocaleString()} ${noun}${count === 1 ? '' : 's'}`;
const youtube = (id, seconds) => `https://www.youtube.com/watch?v=${encodeURIComponent(id)}${seconds == null ? '' : `&t=${seconds}s`}`;
const external = 'target="_blank" rel="noopener noreferrer"';
const dateLabel = new Intl.DateTimeFormat('en', { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' });
const timestampLabel = new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' });
const leading = value => String(value).padStart(2, '0');

function timeLabel(seconds) {
  const mins = Math.floor(seconds / 60);
  return `${mins >= 60 ? `${Math.floor(mins / 60)}:${leading(mins % 60)}` : mins}:${leading(seconds % 60)}`;
}

function videoDate(video, includeTime = false) {
  const date = new Date(video.publishedTimestamp || video.publishedAt || '');
  if (Number.isNaN(date.getTime())) return 'Upload date pending';
  if (includeTime && video.publishedTimestamp) return `${timestampLabel.format(date)} UTC`;
  return dateLabel.format(date);
}

function safeLink(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' ? escape(url.href) : '';
  } catch {
    return '';
  }
}

function icon(metadata, size, variant = '', decorative = false) {
  const label = metadata?.name || 'Unknown';
  const classes = `game-icon ${variant}`;
  const style = `--size:${size}px`;
  const sprite = metadata?.sprite;
  if (sprite) {
    const { x, y, path, width, height, sheetWidth, sheetHeight } = sprite;
    const positionX = sheetWidth === width ? 0 : x / (sheetWidth - width) * 100;
    const positionY = sheetHeight === height ? 0 : y / (sheetHeight - height) * 100;
    const background = `background-image:url('${path}');background-size:${sheetWidth / width * 100}% ${sheetHeight / height * 100}%;background-position:${positionX}% ${positionY}%`;
    const semantics = decorative ? 'aria-hidden="true"' : `role="img" aria-label="${escape(label)}" title="${escape(label)}"`;
    return `<span class="${classes}" ${semantics} style="${escape(`${style};${background}`)}"></span>`;
  }
  if (!metadata?.icon) return `<span class="${classes}" title="${escape(label)}" style="${style}">${escape(label.slice(0, 1))}</span>`;
  return `<img class="${classes}" src="${escape(metadata.icon)}" alt="${decorative ? '' : escape(label)}" ${decorative ? '' : `title="${escape(label)}"`} style="${style}" width="${size}" height="${size}" decoding="async" loading="lazy">`;
}

function thumbnail(video, seconds) {
  const label = seconds == null ? video.title : `${video.title} at ${timeLabel(seconds)}`;
  return `<a class="thumbnail" href="${escape(youtube(video.id, seconds))}" ${external} aria-label="Watch ${escape(label)}"><img src="https://i.ytimg.com/vi/${encodeURIComponent(video.id)}/mqdefault.jpg" alt="" width="320" height="180" loading="lazy" decoding="async"><span class="timestamp">${seconds == null ? '▶' : `▶ ${timeLabel(seconds)}`}</span></a>`;
}

function register(action) {
  const id = ++nextAction;
  actions.set(id, action);
  return id;
}

function itemMeta(id, patch) {
  const latest = assets.items[id];
  const history = assets.itemHistory?.[id];
  if (!patch || !history?.length) return latest || { name: `Item ${id}` };
  const past = history.findLast(entry => comparePatch(entry.fromPatch, patch) <= 0);
  if (!past || !latest || past.name === latest.name) return latest || past || { name: `Item ${id}` };
  return { ...latest, name: past.name, icon: `https://ddragon.leagueoflegends.com/cdn/${patch.split('.').length === 2 ? `${patch}.1` : patch}/img/item/${id}.png`, sprite: null };
}

function itemsRow(items, patch, size = 25) {
  return (items || []).map(id => icon(itemMeta(id, patch), size)).join('');
}

function comparePatch(a, b) {
  const left = String(a).split('.').map(Number);
  const right = String(b).split('.').map(Number);
  return (left[0] - right[0]) || (left[1] - right[1]) || ((left[2] || 0) - (right[2] || 0));
}

function asClientRunes(runes) {
  if (runes?.primary?.length !== 4 || runes.secondary?.length !== 2 || runes.shards?.length !== 3) return null;
  return { primaryStyleId: runes.primaryStyle, subStyleId: runes.secondaryStyle, selectedPerkIds: [...runes.primary, ...runes.secondary, ...runes.shards] };
}

function runeBoard(runes, patch) {
  const history = patch && assets.runeLayouts?.findLast(layout => comparePatch(layout.fromPatch, patch) <= 0);
  const shardSlots = history?.shardSlots || assets.shardSlots;
  const pathBoard = (id, selected, secondary) => {
    const path = assets.runePaths[id];
    if (!path) return '';
    const slots = history?.runePaths[id] || path.slots;
    return `<div class="rune-path"><h5>${icon(path, 18, 'round-icon rune-icon', true)}${escape(path.name)}</h5>
      ${slots.slice(secondary ? 1 : 0).map((row, index) => runeRow(row, selected, assets.runes, !secondary && index === 0 ? 22 : 18)).join('')}
      ${secondary ? `<div class="shard-rows">${shardSlots.map((row, index) => runeRow(row, [runes.shards?.[index]], assets.shards, 14)).join('')}</div>` : ''}</div>`;
  };
  return `<div class="rune-board">${pathBoard(runes.primaryStyle, runes.primary || [], false)}${pathBoard(runes.secondaryStyle, runes.secondary || [], true)}</div>`;
}

function runeRow(row, selected, lookup, size) {
  return `<div class="rune-row">${row.map(id => {
    const active = selected.map(Number).includes(Number(id));
    return `<span class="rune-slot${active ? ' active' : ''}" ${active ? '' : 'aria-hidden="true"'}>${icon(lookup[id], size, 'round-icon rune-icon', !active)}</span>`;
  }).join('')}</div>`;
}

function notify(message) {
  (dialog.open ? $('#dialog-content') : document.body).append(toast);
  toast.textContent = message;
  toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toast.hidden = true; }, 3900);
}

function openDialog(title, markup) {
  document.body.append(toast);
  toast.hidden = true;
  $('#dialog-title').textContent = title;
  $('#dialog-content').innerHTML = markup;
  if (!dialog.open) dialog.showModal();
}

function copyFallback(title, text) {
  openDialog(title, '<div class="dialog-copy"><p>Select and copy the text below.</p><textarea class="copy-field" aria-label="Text to copy" readonly></textarea></div>');
  const field = $('.copy-field');
  field.value = text;
  field.select();
  field.focus();
}

function itemActions(items, champion, context = '') {
  const mapped = items.map(id => {
    const item = assets.items[id];
    if (item?.exportable) return id;
    return assets.items[item?.purchaseId]?.exportable ? item.purchaseId : null;
  });
  const exportable = mapped.filter(Boolean);
  if (!exportable.length) return '<p class="build-caption">These items are unavailable for a current item set.</p>';
  const options = { championKey: assets.champions[champion]?.key, title: `Pekinpedia · ${championName(champion)}${context ? ` · ${context}` : ''}`, items: exportable };
  const copy = register(async () => {
    try {
      await copyItemSet(options);
      notify('Item set copied. In League, open Collection → Items → Import Item Sets.');
    } catch {
      copyFallback('Copy League item set', JSON.stringify(createItemSet(options), null, 2));
    }
  });
  const download = register(() => { downloadItemSet(options); notify('Item set downloaded. Import the JSON from Collection → Items.'); });
  const replacements = mapped.some((id, index) => id && Number(id) !== Number(items[index]));
  const notes = [replacements && 'Quest upgrades export as their purchasable base items.', mapped.includes(null) && 'Unavailable items are omitted from the export.'].filter(Boolean);
  return `<div class="actions"><button type="button" class="action" data-action="${copy}">Copy item set</button><button type="button" class="action" data-action="${download}">Download JSON</button></div>${notes.length ? `<p class="build-caption">${notes.join(' ')}</p>` : ''}`;
}

function runeActions(runes, champion) {
  const payload = asClientRunes(runes);
  if (!payload) return '<p class="build-caption">Only the recorded selections are visible.</p>';
  const title = `Pekinpedia · ${championName(champion)}`;
  const compatible = checkRunePage(payload, assets.runePaths, assets.shardSlots);
  const copy = register(async () => {
    try {
      await copyRunePage(payload, runeName, title);
      notify('Rune selections copied. Recreate the page under Collection → Runes.');
    } catch {
      copyFallback('Copy rune selections', formatRunePage(payload, runeName, title));
    }
  });
  return `<div class="actions"><button type="button" class="action" data-action="${copy}">Copy rune selections</button></div>${compatible ? '' : '<p class="build-caption">Some selections may have changed since this match.</p>'}`;
}

function rankLabel(game, detail = false) {
  const tier = ranks[game.rank];
  if (!tier) return '';
  const division = divisions[game.evidence?.rankDivision - 1];
  const rank = division ? `${tier} ${division}` : tier;
  if (game.evidence?.rankSource === 'assumed-master') return `${rank} (assumed)`;
  if (detail && game.evidence?.rankSource === 'same-video') return `${rank} (from another game in this upload)`;
  return rank;
}

function runeProvenance(game) {
  const { evidence, videoId } = game;
  if (evidence?.runeSource === 'same-video') {
    const seconds = evidence.runeFromSeconds;
    const firstGame = Number.isInteger(seconds) ? `<a href="${escape(youtube(videoId, seconds))}" ${external}>first game at ${timeLabel(seconds)} ↗</a>` : 'first game';
    return `<p class="build-caption">Carried over from the ${firstGame} in this upload.</p>`;
  }
  if (evidence?.runeSource !== 'footage' && evidence?.matchSource) return '<p class="build-caption">Rune selections come from the matched game record.</p>';
  return '';
}

function matchDetails(game, video) {
  const { champion, opponent, lane, kda, runes, items, patch, evidence } = game;
  const matchup = opponent ? ` vs. ${championName(opponent)}` : '';
  const sourceLink = safeLink(evidence?.source);
  const corroboration = safeLink(evidence?.matchSource);
  const timestamps = [['Rune page', evidence?.runesAt], ['Lane footage', evidence?.laneAt], ['Final HUD', evidence?.finalHudAt], ['Final scoreboard', evidence?.scoreboardAt], ['Rank shown', evidence?.rankAt]]
    .filter(([, seconds]) => Number.isInteger(seconds) && seconds >= 0)
    .map(([label, seconds]) => `<a href="${escape(youtube(video.id, seconds))}" ${external}>${label} · ${timeLabel(seconds)} ↗</a>`);
  const origin = evidenceLabel[evidence?.kind] || 'Creator chapter';
  const role = roles[game.role || lane];
  const playedLane = lanes[lane];
  const position = playedLane && playedLane !== 'Jungle' ? `${playedLane} lane` : playedLane;
  const details = [role !== playedLane && role, position, patch && `Patch ${patch}`, kda && `${kda.kills} / ${kda.deaths} / ${kda.assists} KDA`].filter(Boolean).join(' · ');
  const rank = rankLabel(game, true);
  const date = video.publishedAt || video.publishedTimestamp ? `Upload date · ${videoDate(video, true)}` : 'Upload date pending';
  const runeNote = evidence?.unavailable?.runes?.reason ?? 'Rune selections are pending review.';
  const itemNote = Array.isArray(items) ? 'The final inventory had no finished items or boots.'
    : evidence?.unavailable?.items?.reason ?? 'Finished items are pending review.';
  openDialog(`${championName(champion)}${matchup}`, `<div class="dialog-copy">
    <p><a href="${escape(youtube(video.id, game.startSeconds))}" ${external}>Watch ${escape(video.title)} at ${timeLabel(game.startSeconds)} ↗</a></p>
    ${details ? `<p>${escape(details)}</p>` : ''}
    <p>${escape(date)}${rank ? ` · ${escape(rank)}` : ''}</p>
    <h3>Rune page</h3>${runes ? runeProvenance(game) + runeBoard(runes, patch) + runeActions(runes, champion) : `<p>${escape(runeNote)}</p>`}
    <h3>Finished items and boots</h3>${items?.length ? `<div class="match-items">${itemsRow(items, patch, 34)}</div>${itemActions(items, champion, timeLabel(game.startSeconds))}` : `<p>${escape(itemNote)}</p>`}
    <h3>${origin}</h3>${evidence?.notes ? `<p>${escape(evidence.notes)}</p>` : ''}
    ${timestamps.length ? `<p>${timestamps.join(' · ')}</p>` : sourceLink ? `<p><a href="${sourceLink}" ${external}>${escape(evidence.label || 'View video evidence')} ↗</a></p>` : ''}
    ${corroboration ? `<p><a href="${corroboration}" ${external}>View match history ↗</a></p>` : ''}
  </div>`);
}

function matchRow(game) {
  const video = videoById.get(game.videoId);
  const { champion, opponent, lane, kda, items, runes, patch, result } = game;
  const date = videoDate(video);
  const rank = rankLabel(game);
  const role = roles[game.role || lane];
  const keystone = runes?.primary?.[0];
  const detail = register(() => matchDetails(game, video));
  const proof = evidenceLabel[game.evidence?.kind] || 'Creator chapter';
  const resultClass = ['win', 'loss'].includes(result) ? result : '';
  return `<article class="match ${resultClass}">
    <div class="match-identity">${icon(assets.champions[champion], 41, '', true)}<div><strong>${escape(championName(champion))}${role ? ` · ${role}` : ''}</strong><small title="YouTube upload date">${escape(date)}${patch ? ` · ${escape(patch.split('.').slice(0, 2).join('.'))}` : ''}</small>${rank ? `<small>${escape(rank)}</small>` : ''}</div></div>
    <div class="match-body">${opponent ? `<span>${icon(assets.champions[opponent], 19, '', true)} vs. ${escape(championName(opponent))}</span>` : '<span class="stat-label">Matchup pending</span>'}
      ${kda ? `<span class="stat-main">${kda.kills} / <span class="death">${kda.deaths}</span> / ${kda.assists}</span>` : '<small>KDA pending</small>'}</div>
    <div class="match-items" aria-label="${items?.length ? 'Finished items' : keystone ? 'Keystone' : 'Review status'}">${items?.length ? itemsRow(items, patch, 22) : keystone ? icon(assets.runes[keystone], 22, 'round-icon rune-icon') : `<span class="stat-label">${proof}</span>`}</div>
    ${thumbnail(video, game.startSeconds)}
    <button class="icon-button" type="button" data-action="${detail}" aria-label="Details for ${escape(championName(champion))} at ${timeLabel(game.startSeconds)}">›</button>
  </article>`;
}

function videoRow(video) {
  const names = (video.champions || []).map(championName).join(', ');
  const status = { unreviewed: 'Upload indexed', partial: 'Games indexed', reviewed: 'Reviewed' }[video.status] || 'Metadata indexed';
  const href = escape(youtube(video.id));
  return `<article class="video-row">${thumbnail(video)}<div><h4><a href="${href}" ${external}>${escape(video.title)}</a></h4><small>${escape(videoDate(video))} · ${status}${names ? ` · <span class="video-tags">${escape(names)}</span>` : ''}</small></div><a href="${href}" ${external} aria-label="Watch ${escape(video.title)} on YouTube">↗</a></article>`;
}

function groupBy(values, getKey) {
  const groups = new Map();
  for (const value of values) {
    const key = getKey(value);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(value);
  }
  return [...groups.values()].sort((a, b) => b.length - a.length);
}

function renderBuilds(games) {
  if (!state.champion) {
    const example = archive.games.find(game => game.runes && game.items?.length);
    const openExample = example ? register(() => chooseChampion(example.champion, true)) : null;
    $('#build-results').innerHTML = `<p class="empty">Choose a champion to see the rune pages and finished builds recorded for their games.</p>${example ? `<div class="actions"><button type="button" class="action" data-action="${openExample}">View ${escape(championName(example.champion))} builds ↗</button></div>` : ''}`;
    return;
  }
  const eligible = games.filter(game => game.runes || game.items?.length);
  if (!eligible.length) {
    $('#build-results').innerHTML = `<p class="empty">Builds for ${escape(championName(state.champion))} are pending review. Check the game’s timestamp to see the original footage.</p>`;
    return;
  }
  const buildGroups = groupBy(eligible, ({ runes, evidence }) => {
    if (!runes) return evidence?.unavailable?.runes?.checked ? 'unavailable' : 'pending';
    return JSON.stringify([runes.primaryStyle, runes.secondaryStyle, runes.primary, [...(runes.secondary || [])].sort((a, b) => a - b), runes.shards]);
  });
  const header = `<p class="build-caption">${countText(eligible.length, 'game')} with build details out of ${games.length.toLocaleString()} indexed.</p>`;
  $('#build-results').innerHTML = header + buildGroups.map((group, index) => {
    const { runes, patch, evidence } = group[0];
    const byItemSet = groupBy(group.filter(game => game.items?.length), game => JSON.stringify([...game.items].sort((a, b) => a - b)));
    const variants = byItemSet.map(games => `<div class="build-variant"><p class="build-caption">${countText(games.length, 'game')}</p><div class="match-items">${itemsRow(games[0].items, games[0].patch, 25)}</div>${itemActions(games[0].items, state.champion, runeName(runes?.primary?.[0]))}</div>`).join('');
    const missingRuneLabel = evidence?.unavailable?.runes?.checked ? 'Rune page unavailable' : 'Rune page pending';
    const label = runeName(runes?.primary?.[0]) || (runes ? 'Partial rune page' : missingRuneLabel);
    const inheritedCount = group.filter(game => game.evidence?.runeSource === 'same-video').length;
    const observed = group.find(game => game.evidence?.runeSource !== 'same-video') ?? group[0];
    return `<details class="build-summary" ${index === 0 ? 'open' : ''}><summary>${runes?.primary?.[0] ? icon(assets.runes[runes.primary[0]], 23, 'round-icon rune-icon', true) : ''}<strong>${escape(label)}</strong><span>${countText(group.length, 'game')} ▾</span></summary>
      ${runes ? runeBoard(runes, patch) + runeActions(runes, state.champion) + (inheritedCount === group.length ? runeProvenance(observed) : inheritedCount ? `<p class="build-caption">${countText(inheritedCount, 'game')} ${inheritedCount === 1 ? 'uses' : 'use'} the first rune page from the same upload.</p>` : runeProvenance(observed)) : ''}
      <p class="build-caption">Finished items and boots</p><div class="build-variants">${variants || '<p class="empty">Finished items are pending review.</p>'}</div></details>`;
  }).join('');
}

function renderChips() {
  const featured = ['Sion', 'Zoe', 'Ezreal', 'Veigar', 'Neeko', 'Hwei', 'Lux'].filter(id => assets.champions[id]);
  if (state.champion && !featured.includes(state.champion)) featured.push(state.champion);
  const chip = id => `<button type="button" class="champion-chip" data-champion="${escape(id)}" aria-pressed="${id === state.champion}">${id ? icon(assets.champions[id], 24, '', true) + escape(championName(id)) : 'All champions'}</button>`;
  $('#champion-strip').innerHTML = ['', ...featured].map(chip).join('');
}

function render({ keepChips = false } = {}) {
  actions.clear();
  if (!keepChips) renderChips();
  const games = archive.games.filter(game => !state.champion || game.champion === state.champion);
  const withGames = new Set(games.map(game => game.videoId));
  const videos = archive.videos.filter(video => video.status !== 'excluded' && (!state.champion || withGames.has(video.id) || video.champions?.includes(state.champion)));
  const total = state.view === 'games' ? games.length : videos.length;
  const pages = Math.max(1, Math.ceil(total / pageSize));
  state.page = Math.min(state.page, pages);
  const pageStart = (state.page - 1) * pageSize;
  const direction = state.sort === 'oldest' ? -1 : 1;
  const rows = state.view === 'games' ? games : videos;
  const ordered = rows.toSorted((a, b) => {
    const aOrder = videoById.get(a.videoId || a.id).order;
    const bOrder = videoById.get(b.videoId || b.id).order;
    return direction * (aOrder - bOrder) || (a.startSeconds || 0) - (b.startSeconds || 0);
  });
  const display = ordered.slice(pageStart, pageStart + pageSize);
  $('#history-title').textContent = state.champion ? `${championName(state.champion)} history` : 'Game history';
  $('#game-count').textContent = games.length.toLocaleString();
  $('#video-count').textContent = videos.length.toLocaleString();
  for (const button of document.querySelectorAll('[data-view]')) button.setAttribute('aria-pressed', button.dataset.view === state.view);
  const empty = state.view === 'games' && videos.length ? 'No timestamped games have been indexed for this selection yet. Check the Guide videos tab.' : 'No uploads match this selection.';
  results.innerHTML = display.length ? `<div class="rows">${display.map(state.view === 'games' ? matchRow : videoRow).join('')}</div>` : `<p class="empty">${empty}</p>`;
  results.setAttribute('aria-busy', 'false');
  const pagination = $('#pagination');
  pagination.hidden = pages < 2;
  pagination.innerHTML = `<button type="button" class="action" data-page="-1" ${state.page <= 1 ? 'disabled' : ''}>← Previous</button><span>Page ${state.page} of ${pages}</span><button type="button" class="action" data-page="1" ${state.page >= pages ? 'disabled' : ''}>Next →</button>`;
  renderBuilds(games);
  $('#announcement').textContent = `${countText(total, state.view === 'games' ? 'game' : 'guide video')}${state.champion ? ` for ${championName(state.champion)}` : ''}. Page ${state.page} of ${pages}.`;
}

function syncUrl() {
  const url = new URL(location.href);
  if (state.champion) url.searchParams.set('champion', state.champion);
  else url.searchParams.delete('champion');
  if (state.view === 'videos') url.searchParams.set('view', 'videos');
  else url.searchParams.delete('view');
  history.replaceState(null, '', url);
}

function chooseChampion(champion, scroll = false) {
  state.champion = champion;
  state.page = 1;
  if (champion && !archive.games.some(game => game.champion === champion) && archive.videos.some(video => video.champions?.includes(champion))) state.view = 'videos';
  else state.view = 'games';
  input.value = champion ? championName(champion) : '';
  input.setCustomValidity('');
  closeSuggestions();
  syncUrl();
  render();
  if (scroll) $('#archive').scrollIntoView({ block: 'start' });
}

function closeSuggestions() {
  suggestions.hidden = true;
  input.setAttribute('aria-expanded', 'false');
  input.removeAttribute('aria-activedescendant');
  highlight = -1;
}

function suggest() {
  const query = normalize(input.value);
  matches = query ? championIds.filter(id => [id, championName(id)].some(text => normalize(text).includes(query))).sort((a, b) => Number(normalize(championName(b)).startsWith(query)) - Number(normalize(championName(a)).startsWith(query))).slice(0, 8) : [];
  if (!matches.length) return closeSuggestions();
  highlight = -1;
  input.removeAttribute('aria-activedescendant');
  suggestions.innerHTML = matches.map((id, index) => `<li role="option" id="suggestion-${index}" data-suggestion="${escape(id)}" aria-selected="false">${icon(assets.champions[id], 23, '', true)}${escape(championName(id))}<span>${countText(archive.games.filter(game => game.champion === id).length, 'game')}</span></li>`).join('');
  suggestions.hidden = false;
  input.setAttribute('aria-expanded', 'true');
}

function coverage() {
  if (!archive) return openDialog('Archive coverage', '<p>Archive data is loading.</p>');
  const reviewed = archive.games.filter(game => evidenceLabel[game.evidence?.kind]).length;
  const date = archive.updatedAt ? dateLabel.format(new Date(archive.updatedAt)) : '';
  openDialog('Archive coverage', `<div class="dialog-copy"><p>The public guide archive starts in 2023 and follows PekinWoof’s main YouTube channel. It currently indexes ${countText(archive.videos.length, 'upload')} and ${countText(archive.games.length, 'timestamped game')}${date ? `, updated ${escape(date)}` : ''}.</p>
  <ul><li><strong>Creator chapter.</strong> A timestamp listed by PekinWoof. The attached champion and lane may come from the title or description.</li><li><strong>Footage review.</strong> ${countText(reviewed, 'game')} with gameplay or final-score evidence. The details panel links to the footage and any corroboration.</li><li><strong>Guide videos.</strong> Indexed uploads. Champion suggestions use the title and known chapters. Some uploads include multiple game modes.</li></ul>
  <p>Game dates use the YouTube upload date. A later game can use the opening game’s rune page when a reviewer confirms it has no separate page. Rank comes from footage, another game in the same upload, or a labeled Master assumption.</p>
  <p>Build summaries include recorded finished items and boots. Missing selections, opponents, and KDA show as pending.</p>
  <h3>Using builds in League</h3><p>For items, open Collection → Items → Import Item Sets and paste the copied set or open the downloaded JSON. For runes, open Collection → Runes and recreate the page using the copied selections.</p>
  <p><a href="https://www.youtube.com/@PekinWoof/videos" ${external}>PekinWoof’s uploads ↗</a></p></div>`);
}

document.addEventListener('click', event => {
  const help = event.target.closest('[data-help]');
  if (help) return coverage();
  if (!archive) return;
  const action = event.target.closest('[data-action]');
  if (action) return actions.get(Number(action.dataset.action))?.();
  const chip = event.target.closest('[data-champion]');
  if (chip) {
    chooseChampion(chip.dataset.champion);
    [...document.querySelectorAll('[data-champion]')].find(button => button.dataset.champion === state.champion)?.focus();
    return;
  }
  const option = event.target.closest('[data-suggestion]');
  if (option) return chooseChampion(option.dataset.suggestion, true);
  const tab = event.target.closest('[data-view]');
  if (tab) {
    state.view = tab.dataset.view;
    state.page = 1;
    syncUrl();
    return render({ keepChips: true });
  }
  const page = event.target.closest('[data-page]');
  if (page) {
    state.page += Number(page.dataset.page);
    render({ keepChips: true });
    const heading = $('#history-title');
    heading.setAttribute('tabindex', '-1');
    heading.focus();
  }
  if (!event.target.closest('#search-form')) closeSuggestions();
});

$('#sort').addEventListener('change', event => {
  if (!archive) return;
  state.sort = event.target.value;
  state.page = 1;
  render({ keepChips: true });
});

$('#search-form').addEventListener('submit', event => {
  event.preventDefault();
  if (!archive) return;
  const query = normalize(input.value);
  const exact = championIds.find(id => normalize(id) === query || normalize(championName(id)) === query);
  const selected = matches[highlight] || exact || matches[0];
  if (!query || selected) return chooseChampion(query ? selected : '', true);
  input.setCustomValidity('Choose a League champion by name.');
  input.reportValidity();
});

input.addEventListener('input', () => {
  input.setCustomValidity('');
  if (archive) suggest();
});
input.addEventListener('focus', () => { if (archive) suggest(); });
input.addEventListener('keydown', event => {
  if (event.key === 'Escape') { closeSuggestions(); return; }
  if (!['ArrowUp', 'ArrowDown'].includes(event.key) || suggestions.hidden) return;
  event.preventDefault();
  highlight = (highlight === -1 && event.key === 'ArrowUp') ? matches.length - 1 : (highlight + (event.key === 'ArrowDown' ? 1 : -1) + matches.length) % matches.length;
  [...suggestions.children].forEach((option, index) => option.setAttribute('aria-selected', index === highlight));
  input.setAttribute('aria-activedescendant', `suggestion-${highlight}`);
  suggestions.children[highlight].scrollIntoView({ block: 'nearest' });
});
document.addEventListener('keydown', event => {
  if (event.key !== '/' || event.altKey || event.ctrlKey || event.metaKey || dialog.open || event.target.closest('input, textarea, select, [contenteditable]')) return;
  event.preventDefault();
  input.focus();
});

async function loadJson(path, cache = 'default') {
  const response = await fetch(path, { cache });
  if (!response.ok) throw new Error(`${path} returned ${response.status}`);
  return response.json();
}

try {
  [archive, assets] = await Promise.all([loadJson('data/archive.json', 'no-cache'), loadJson('data/game-assets.json')]);
  championIds = Object.keys(assets.champions).sort((a, b) => championName(a).localeCompare(championName(b)));
  videoById = new Map(archive.videos.map((video, order) => [video.id, { ...video, order }]));
  const params = new URLSearchParams(location.search);
  const requested = normalize(params.get('champion') || '');
  state.champion = championIds.find(id => normalize(id) === requested || normalize(championName(id)) === requested) || '';
  state.view = params.get('view') === 'videos' ? 'videos' : 'games';
  if (state.champion) input.value = championName(state.champion);
  render();
} catch (error) {
  results.setAttribute('aria-busy', 'false');
  results.innerHTML = '<p class="empty">The archive could not load. Refresh the page to try again.</p>';
  console.error(error);
}
