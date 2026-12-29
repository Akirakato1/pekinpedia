import { checkRunePage, copyItemSet, copyRunePage, createItemSet, downloadItemSet, formatRunePage } from './client-import.js';
import { installGameTooltips } from './game-tooltips.js';
import { copyMatchImage, tipTopics } from './match-share.js?v=match-tips';

const $ = selector => document.querySelector(selector);
const dialog = $('#detail-dialog');
const results = $('#results');
const toast = $('#toast');
const dismissGameTooltip = installGameTooltips(loadJson('data/game-tooltips.json').catch(() => null), comparePatch);
dialog.addEventListener('close', dismissGameTooltip);

let backdropPress;
let backdropRelease = false;

function isMatchBackdrop(event) {
  if (event.target !== dialog || !dialog.classList.contains('match-dialog')) return false;
  const { left, top, right, bottom } = dialog.getBoundingClientRect();
  return event.clientX < left || event.clientX >= right || event.clientY < top || event.clientY >= bottom;
}

function resetBackdropGesture() {
  backdropPress = undefined;
  backdropRelease = false;
}

dialog.addEventListener('pointerdown', event => {
  if (!event.isPrimary) return;
  resetBackdropGesture();
  if (event.button === 0 && isMatchBackdrop(event)) backdropPress = event.pointerId;
});

dialog.addEventListener('pointerup', event => {
  if (event.pointerId !== backdropPress) return;
  backdropPress = undefined;
  backdropRelease = isMatchBackdrop(event);
});

dialog.addEventListener('pointercancel', resetBackdropGesture);
dialog.addEventListener('close', resetBackdropGesture);
dialog.addEventListener('click', event => {
  const dismiss = backdropRelease && isMatchBackdrop(event);
  resetBackdropGesture();
  if (dismiss) dialog.close();
});


const pageSize = 12;
const favoritesStorageKey = 'pekinpedia:favorites';
const roles = { top: 'Top', jungle: 'Jungle', mid: 'Mid', bot: 'Bot carry', support: 'Support' };
const filterRoles = Object.keys(roles);
const firstArchiveYear = 2025;
const firstArchiveSeason = firstArchiveYear - 2010;
const filterSeasons = new Set([firstArchiveSeason, firstArchiveSeason + 1]);
const ranks = { unranked: 'Unranked', iron: 'Iron', bronze: 'Bronze', silver: 'Silver', gold: 'Gold', platinum: 'Platinum', emerald: 'Emerald', diamond: 'Diamond', master: 'Master', grandmaster: 'Grandmaster', challenger: 'Challenger' };
const divisions = ['I', 'II', 'III', 'IV'];
const actions = new Map();
let nextAction = 0;
let toastTimer;
let archive, assets;
let championIds = [];
let videoById = new Map();
const params = new URLSearchParams(location.search);
const requestedView = params.get('view');
const state = { champions: new Set(), opponents: new Set(), roles: new Set(), seasons: new Set(), view: ['videos', 'favorites'].includes(requestedView) ? requestedView : 'games', sort: 'newest', page: 1 };
const championFilters = { champion: state.champions, opponent: state.opponents };
const favorites = readFavorites();

if (state.view === 'favorites') {
  document.body.classList.add('favorites-view');
  document.title = 'Favorites · Pekinpedia';
  $('#archive-title').textContent = 'Favorites';
  $('#history-title').classList.add('sr-only');
  const link = $('#favorites-link');
  link?.setAttribute('aria-current', 'page');
}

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

function uploadSeason(video) {
  const date = new Date(video?.publishedTimestamp || video?.publishedAt || '');
  const year = Number.isNaN(date.getTime()) ? video?.publicationYear : date.getUTCFullYear();
  return Number.isInteger(year) ? year - 2010 : null;
}

function gameSeason(game) {
  const season = Number(game.patch?.split('.')[0]);
  return Number.isInteger(season) && season >= firstArchiveSeason ? season : uploadSeason(videoById.get(game.videoId));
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

function tooltipIcon(metadata, size, kind, patch, variant = '') {
  if (!metadata?.id) return icon(metadata, size, variant);
  return `<span class="tooltip-icon" role="img" aria-label="${escape(metadata.name)}" tabindex="0" data-tooltip-kind="${kind}" data-tooltip-id="${escape(metadata.id)}"${patch ? ` data-tooltip-patch="${escape(patch)}"` : ''}>${icon(metadata, size, variant, true)}</span>`;
}

function thumbnail(video, seconds) {
  const label = seconds == null ? video.title : `${video.title} at ${timeLabel(seconds)}`;
  return `<a class="thumbnail" href="${escape(youtube(video.id, seconds))}" ${external} aria-label="Watch ${escape(label)}"><img src="https://i.ytimg.com/vi/${encodeURIComponent(video.id)}/mqdefault.jpg" alt="" width="320" height="180" loading="lazy" decoding="async"><span class="thumbnail-play" aria-hidden="true"></span>${seconds == null ? '' : `<span class="timestamp" aria-hidden="true">${timeLabel(seconds)}</span>`}</a>`;
}

function gameRole({ role, lane }) {
  const position = role || lane;
  return position === 'adc' ? 'bot' : position;
}

function roleIcon(role, decorative = false) {
  if (!filterRoles.includes(role)) return '';
  return `<img class="role-icon" src="assets/roles/${role}.svg" alt="${decorative ? '' : roles[role]}" title="${roles[role]}" width="18" height="18">`;
}

function summonerSpellEntries({ summonerSpells }) {
  if (!Array.isArray(summonerSpells) || summonerSpells.length !== 2) return [];
  const spells = summonerSpells.map(id => assets.summonerSpells?.[id]);
  return spells.every(Boolean) ? spells : [];
}

function summonerSpellIcons(spells, size) {
  if (!spells.length) return '';
  const icons = spells.map(spell => icon(spell, size)).join('');
  return `<span class="match-spells" role="group" aria-label="Summoner spells">${icons}</span>`;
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

function hasItemCompletionOrder(game) {
  return game.items?.length > 0 && ['match-timeline', 'footage'].includes(game.evidence?.itemOrderSource);
}

function itemsRow(items, patch, size = 25, ordered = false) {
  return (items || []).map((id, index) => {
    const item = tooltipIcon(itemMeta(id, patch), size, 'items', patch);
    return ordered && index > 0
      ? `<span class="item-order-step"><span class="item-order-arrow" aria-hidden="true">→</span>${item}</span>`
      : item;
  }).join('');
}

function itemReviewLabel({ items, evidence }) {
  if (Array.isArray(items)) return 'No finished items or boots';
  return evidence?.unavailable?.items?.checked ? 'Items unavailable' : 'Items pending';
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

function runeBoardLayout(runes, patch) {
  const history = patch && assets.runeLayouts?.findLast(layout => comparePatch(layout.fromPatch, patch) <= 0);
  const shardSlots = history?.shardSlots || assets.shardSlots;
  const rowSlots = (row, selected, lookup) => {
    const selectedIds = selected.map(Number);
    return row.map(id => ({ metadata: lookup[id], active: selectedIds.includes(Number(id)) }));
  };
  const trees = [
    { id: runes.primaryStyle, selected: runes.primary || [], secondary: false },
    { id: runes.secondaryStyle, selected: runes.secondary || [], secondary: true },
  ];
  return {
    paths: trees.flatMap(({ id, selected, secondary }) => {
      const path = assets.runePaths[id];
      if (!path) return [];
      const slots = history?.runePaths[id] || path.slots;
      const rows = slots.slice(secondary ? 1 : 0).map(row => rowSlots(row, selected, assets.runes));
      return [{ path, secondary, rows }];
    }),
    shards: shardSlots.map((row, index) => rowSlots(row, [runes.shards?.[index]], assets.shards)),
  };
}

function runeBoard(layout, patch) {
  return `<div class="rune-board"><div class="rune-grid">
    ${layout.paths.map(({ path, rows, secondary }) => `<div class="rune-path"><h4 class="rune-heading">${icon(path, 22, 'round-icon rune-icon', true)}${escape(path.name)}</h4>
      ${rows.map((row, index) => {
        const keystone = !secondary && index === 0;
        return runeRow(row, keystone ? 38 : 33, 'runes', patch, keystone);
      }).join('')}</div>`).join('')}
    <section class="rune-shards"><h4 class="rune-heading">Stat shards</h4><div class="shard-rows">
      ${layout.shards.map(row => runeRow(row, 24, 'shards', patch)).join('')}
    </div></section>
  </div></div>`;
}

function runeRow(row, size, kind, patch, keystone = false) {
  return `<div class="rune-row${keystone ? ' rune-row-keystones' : ''}">${row.map(({ metadata, active }) =>
    `<span class="rune-slot${active ? ' active' : ''}">${tooltipIcon(metadata, size, kind, patch, 'round-icon rune-icon')}</span>`
  ).join('')}</div>`;
}

function notify(message) {
  (dialog.open ? $('#dialog-content') : document.body).append(toast);
  toast.textContent = message;
  toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toast.hidden = true; }, 3900);
}

function readFavorites() {
  try {
    const stored = JSON.parse(localStorage.getItem(favoritesStorageKey));
    return new Set(Array.isArray(stored) ? stored.filter(key => typeof key === 'string') : []);
  } catch {
    return new Set();
  }
}

function favoriteKey({ videoId, startSeconds }) {
  return `${videoId}:${startSeconds}`;
}

function favoriteButton(game) {
  const key = favoriteKey(game);
  const saved = favorites.has(key);
  const label = `Favorite ${championName(game.champion)} at ${timeLabel(game.startSeconds)}`;
  return `<button class="match-favorite" type="button" data-favorite="${escape(key)}" aria-label="${escape(label)}" aria-pressed="${saved}" title="${saved ? 'Remove from favorites' : 'Add to favorites'}"><span aria-hidden="true">${saved ? '★' : '☆'}</span></button>`;
}

function toggleFavorite(button) {
  const key = button.dataset.favorite;
  const saved = !favorites.has(key);
  if (saved) favorites.add(key);
  else favorites.delete(key);

  try {
    localStorage.setItem(favoritesStorageKey, JSON.stringify([...favorites]));
  } catch {
    notify('Favorites could only be saved for this visit.');
  }

  if (state.view === 'favorites') {
    const index = [...results.querySelectorAll('[data-favorite]')].indexOf(button);
    render({ keepFilters: true });
    if (index >= 0) {
      const remaining = results.querySelectorAll('[data-favorite]');
      const next = remaining[Math.min(index, remaining.length - 1)] || $('#archive-title');
      if (!remaining.length) next.tabIndex = -1;
      next.focus({ preventScroll: true });
    }
  }
  for (const star of document.querySelectorAll('[data-favorite]')) {
    if (star.dataset.favorite !== key) continue;
    star.setAttribute('aria-pressed', saved);
    star.title = saved ? 'Remove from favorites' : 'Add to favorites';
    star.firstElementChild.textContent = saved ? '★' : '☆';
  }
}

function openDialog(title, markup, game) {
  dismissGameTooltip();
  dialog.classList.toggle('match-dialog', Boolean(game));
  document.body.append(toast);
  toast.hidden = true;
  $('#dialog-title').textContent = title;
  $('#dialog-content').innerHTML = markup;
  const favorite = $('#dialog-favorite');
  if (favorite) {
    favorite.innerHTML = game ? favoriteButton(game) : '';
    favorite.hidden = !game;
  }
  if (!dialog.open) dialog.showModal();
  dialog.scrollTop = 0;
}

function copyFallback(title, text) {
  openDialog(title, '<div class="dialog-copy"><p>Select and copy the text below.</p><textarea class="copy-field" aria-label="Text to copy" readonly></textarea></div>');
  const field = $('.copy-field');
  field.value = text;
  field.select();
  field.focus();
}

function itemActions(items, champion, context = '', { showQuestUpgradeNote = true } = {}) {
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
  const replacements = showQuestUpgradeNote && mapped.some((id, index) => id && Number(id) !== Number(items[index]));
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

function rankBadge(game, detail = false) {
  const label = rankLabel(game, detail);
  return label ? `<img class="rank-icon" src="assets/ranks/${game.rank}.webp" alt="${escape(label)}" title="${escape(label)}" width="26" height="26" loading="lazy" decoding="async">` : '';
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

function matchTips({ videoId, tips }) {
  if (!tips?.length) return '';
  const rows = tips.map(({ topic, text, at }) => {
    const time = timeLabel(at);
    return `<li>
      <div><strong>${tipTopics[topic]}</strong> ${escape(text)}</div>
      <a href="${escape(youtube(videoId, at))}" ${external} aria-label="Watch PekinWoof explain this tip at ${time}"><span aria-hidden="true">▶</span>${time}</a>
    </li>`;
  });
  return `<section class="match-tips" aria-labelledby="tips-title">
    <h3 id="tips-title" tabindex="-1">PekinWoof’s tips</h3>
    <ul role="list">${rows.join('')}</ul>
  </section>`;
}

function matchDetails(game, video) {
  const { champion, opponent, kda, runes, items, patch, evidence } = game;
  const matchup = opponent ? ` vs. ${championName(opponent)}` : '';
  const role = roleIcon(gameRole(game));
  const spells = summonerSpellIcons(summonerSpellEntries(game), 20);
  const missingSpells = evidence?.unavailable?.summonerSpells;
  const details = [patch && `Patch ${patch}`, kda && `${kda.kills} / ${kda.deaths} / ${kda.assists} KDA`].filter(Boolean).join(' · ');
  const date = video.publishedAt || video.publishedTimestamp ? `Upload date · ${videoDate(video, true)}` : 'Upload date pending';
  const runeLayout = runes && runeBoardLayout(runes, patch);
  const runeNote = evidence?.unavailable?.runes?.reason ?? 'Rune selections are pending review.';
  const orderedItems = hasItemCompletionOrder(game);
  const itemNote = Array.isArray(items) ? 'The final inventory had no finished items or boots.'
    : evidence?.unavailable?.items?.reason ?? 'Finished items are pending review.';
  const title = `${championName(champion)}${matchup}`;
  const jumpToTips = game.tips?.length && register(() => {
    const heading = $('#tips-title');
    heading.focus({ preventScroll: true });
    heading.scrollIntoView({ block: 'start' });
  });
  const shareImage = register(async () => {
    const button = dialog.querySelector(`[data-action="${shareImage}"]`);
    if (!button || button.disabled) return;
    button.disabled = true;
    try {
      const position = gameRole(game);
      const rank = rankLabel(game, true);
      const outcome = await copyMatchImage({
        title, champion: assets.champions[champion], opponent: assets.champions[opponent],
        role: roles[position] && { name: roles[position], icon: `assets/roles/${position}.svg` },
        rank: rank && { name: rank, icon: `assets/ranks/${game.rank}.webp` },
        date, patch, kda, tips: game.tips,
        spells: summonerSpellEntries(game), runeBoard: runeLayout,
        items: (items || []).map(id => itemMeta(id, patch)),
        orderedItems,
        itemNote: itemReviewLabel(game),
        spellNote: missingSpells?.checked ? 'Summoner spells unavailable' : 'Summoner spells pending',
        runeNote: evidence?.unavailable?.runes?.checked ? 'Rune selections unavailable' : 'Rune selections pending',
        thumbnail: { icon: `https://i.ytimg.com/vi/${encodeURIComponent(video.id)}/mqdefault.jpg` },
        videoTitle: video.title, timestamp: timeLabel(game.startSeconds),
      });
      notify(outcome === 'copied' ? 'Match image copied.' : 'Match image downloaded.');
    } catch {
      notify('Could not export the match image. Try again.');
    } finally {
      button.disabled = false;
    }
  });
  openDialog(title, `<div class="dialog-copy">
    <div class="match-overview">
      ${thumbnail(video, game.startSeconds)}
      <div class="match-summary">
        ${role || details ? `<p class="match-context">${role}${details ? `<span>${escape(details)}</span>` : ''}</p>` : ''}
        ${spells ? `<p>${spells}</p>` : missingSpells?.checked ? `<p>${escape(missingSpells.reason || 'Summoner spells unavailable.')}</p>` : ''}
        <p class="match-meta">${escape(date)}${rankBadge(game, true)}</p>
        <div class="actions">
          <button type="button" class="action" data-action="${shareImage}">Copy image</button>
          ${jumpToTips ? `<button type="button" class="action" data-action="${jumpToTips}" aria-controls="tips-title">${countText(game.tips.length, 'tip')} ↓</button>` : ''}
        </div>
      </div>
    </div>
    <h3>Rune page</h3>${runes ? runeProvenance(game) + runeBoard(runeLayout, patch) + runeActions(runes, champion) : `<p>${escape(runeNote)}</p>`}
    <h3>Finished items and boots</h3>${items?.length ? `${orderedItems ? '<p class="build-caption">Completion order</p>' : ''}<div class="match-items" role="group" aria-label="${orderedItems ? 'Items in completion order' : 'Finished items and boots'}">${itemsRow(items, patch, 34, orderedItems)}</div>${itemActions(items, champion, timeLabel(game.startSeconds), { showQuestUpgradeNote: false })}` : `<p>${escape(itemNote)}</p>`}
    ${matchTips(game)}
  </div>`, game);
}

function matchRow(game) {
  const video = videoById.get(game.videoId);
  const { champion, opponent, kda, items, patch, result } = game;
  const date = videoDate(video);
  const position = gameRole(game);
  const spells = summonerSpellEntries(game);
  const detail = register(() => matchDetails(game, video));
  const resultClass = ['win', 'loss'].includes(result) ? result : '';
  const label = [`Details for ${championName(champion)} at ${timeLabel(game.startSeconds)}`, roles[position], opponent && `versus ${championName(opponent)}`, kda && `${kda.kills} kills, ${kda.deaths} deaths, ${kda.assists} assists`, rankLabel(game), date, ...spells.map(spell => spell.name)].filter(Boolean).join(', ');
  return `<article class="match ${resultClass}" data-action="${detail}">
    ${favoriteButton(game)}
    <button class="match-identity" type="button" aria-haspopup="dialog" aria-label="${escape(label)}">
      ${icon(assets.champions[champion], 41, '', true)}
      <strong class="match-name">${escape(championName(champion))}</strong>
      ${roleIcon(position, true)}
      <span class="match-meta"><small title="YouTube upload date">${escape(date)}${patch ? ` · ${escape(patch.split('.').slice(0, 2).join('.'))}` : ''}</small></span>
      ${rankBadge(game)}
    </button>
    <div class="match-middle">
      <span class="match-body">${opponent ? `<span class="matchup"><span class="matchup-prefix">VS</span>${icon(assets.champions[opponent], 19, '', true)}<span>${escape(championName(opponent))}</span></span>` : '<span class="stat-label">Matchup pending</span>'}
        ${kda ? `<span class="stat-main">${kda.kills} / <span class="death">${kda.deaths}</span> / ${kda.assists}</span>` : '<small>KDA pending</small>'}</span>
      <span class="match-summoners">${summonerSpellIcons(spells, 18)}</span>
    </div>
    <span class="match-items" role="group" aria-label="${hasItemCompletionOrder(game) ? 'Items in completion order' : 'Finished items and boots'}">${items?.length ? itemsRow(items, patch, 22) : `<span class="stat-label">${itemReviewLabel(game)}</span>`}</span>
    ${thumbnail(video, game.startSeconds)}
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

function compareArchiveOrder(a, b) {
  const direction = state.sort === 'oldest' ? -1 : 1;
  const aOrder = videoById.get(a.videoId || a.id).order;
  const bOrder = videoById.get(b.videoId || b.id).order;
  return direction * (aOrder - bOrder) || (a.startSeconds || 0) - (b.startSeconds || 0);
}

function championBuilds(champion, games) {
  const eligible = games.filter(game => game.runes || game.items?.length);
  if (!games.length) return '<p class="empty">No games match these filters.</p>';
  if (!eligible.length) return '<p class="empty">Build details are pending review. Open a game for its footage.</p>';
  const buildGroups = groupBy(eligible, ({ runes, evidence }) => {
    if (!runes) return evidence?.unavailable?.runes?.checked ? 'unavailable' : 'pending';
    return JSON.stringify([runes.primaryStyle, runes.secondaryStyle, runes.primary, [...(runes.secondary || [])].sort((a, b) => a - b)]);
  });
  const header = `<p class="build-caption">${countText(eligible.length, 'game')} with build details out of ${games.length.toLocaleString()} indexed.</p>`;
  return header + buildGroups.map((group, index) => {
    const pagesWithShards = group.filter(({ runes }) => runes?.shards?.length === 3 && runes.shards.every(id => Number.isInteger(id) && id > 0));
    const [mostUsedShards] = groupBy(pagesWithShards.toSorted(compareArchiveOrder), game => JSON.stringify(game.runes.shards));
    const representative = mostUsedShards?.[0] ?? group[0];
    const { runes, patch, evidence } = representative;
    const byItemSet = groupBy(group.filter(game => game.items?.length), game => JSON.stringify([...game.items].sort((a, b) => a - b)));
    const variants = byItemSet.map(games => {
      const verified = games.filter(hasItemCompletionOrder).toSorted(compareArchiveOrder);
      const [mostUsedOrder] = groupBy(verified, game => JSON.stringify(game.items));
      const example = mostUsedOrder?.[0] ?? games[0];
      const orderLabel = mostUsedOrder ? ` · Completion order verified in ${countText(mostUsedOrder.length, 'game')}` : '';
      return `<div class="build-variant"><p class="build-caption">${countText(games.length, 'game')}${orderLabel}</p><div class="match-items" role="group" aria-label="${mostUsedOrder ? 'Items in completion order' : 'Finished items and boots'}">${itemsRow(example.items, example.patch, 25, Boolean(mostUsedOrder))}</div>${itemActions(example.items, champion, runeName(runes?.primary?.[0]))}</div>`;
    }).join('');
    const missingItemGroups = groupBy(group.filter(game => !game.items?.length), itemReviewLabel);
    const itemNotes = missingItemGroups.map(games => `<p class="build-caption">${itemReviewLabel(games[0])} · ${countText(games.length, 'game')}</p>`).join('');
    const missingRuneLabel = evidence?.unavailable?.runes?.checked ? 'Rune page unavailable' : 'Rune page pending';
    const label = runeName(runes?.primary?.[0]) || (runes ? 'Partial rune page' : missingRuneLabel);
    const inheritedCount = group.filter(game => game.evidence?.runeSource === 'same-video').length;
    return `<details class="build-summary" ${index === 0 ? 'open' : ''}><summary>${runes?.primary?.[0] ? tooltipIcon(assets.runes[runes.primary[0]], 23, 'runes', patch, 'round-icon rune-icon') : ''}<strong>${escape(label)}</strong><span>${countText(group.length, 'game')} ▾</span></summary>
      ${runes ? runeBoard(runeBoardLayout(runes, patch), patch) + runeActions(runes, champion) + (inheritedCount === group.length ? runeProvenance(representative) : inheritedCount ? `<p class="build-caption">${countText(inheritedCount, 'game')} ${inheritedCount === 1 ? 'uses' : 'use'} the first rune page from the same upload.</p>` : runeProvenance(representative)) : ''}
      <p class="build-caption">Finished items and boots</p><div class="build-variants">${variants}${itemNotes}</div></details>`;
  }).join('');
}

let activeBuildChampion;
let activeFrequency = 'champion';
const frequencyShare = new Intl.NumberFormat('en', { style: 'percent', maximumFractionDigits: 2 });

function frequencyList(games, field, expanded) {
  const counts = new Map();
  let total = 0;
  for (const game of games) {
    const champion = game[field];
    if (!Object.hasOwn(assets.champions, champion)) continue;
    counts.set(champion, (counts.get(champion) ?? 0) + 1);
    total += 1;
  }
  if (!total) return `<p class="empty">No games with a known ${field} match these filters.</p>`;

  const ranked = [...counts].sort(([a, aCount], [b, bCount]) => bCount - aCount || championName(a).localeCompare(championName(b)));
  const maxCount = ranked[0][1];
  const visibleCount = 20;
  const list = entries => `<ol class="champion-frequency" role="list">${entries.map(([champion, count]) => `<li>
    ${icon(assets.champions[champion], 23, '', true)}
    <span class="champion-frequency-name">${escape(championName(champion))}</span>
    <span class="champion-frequency-values">${countText(count, 'game')} <span>${frequencyShare.format(count / total)}</span></span>
    <span class="champion-frequency-track" aria-hidden="true"><span style="width:${count / maxCount * 100}%"></span></span>
  </li>`).join('')}</ol>`;
  const remainder = ranked.slice(visibleCount);
  const more = remainder.length ? `<details class="champion-frequency-more" data-frequency="${field}" ${expanded ? 'open' : ''}>
    <summary><span>Show ${remainder.length} more</span><span>Show fewer ${field}s</span></summary>${list(remainder)}</details>` : '';
  return list(ranked.slice(0, visibleCount)) + more;
}

function renderPanelTabs(panel, { label, entries, activeKey, onSelect }) {
  panel.innerHTML = `<div class="build-champion-tabs" role="tablist" aria-label="${label}">${entries.map(({ title }, index) => `
    <button type="button" class="build-champion-tab" role="tab" id="build-tab-${index}" aria-controls="build-panel-${index}" aria-selected="false" tabindex="-1">
      ${title}</button>`).join('')}</div>
    ${entries.map((_, index) => `<div class="build-champion-panel" id="build-panel-${index}" role="tabpanel" aria-labelledby="build-tab-${index}" tabindex="0" hidden></div>`).join('')}`;
  const tabList = panel.querySelector('.build-champion-tabs');
  const tabs = [...tabList.querySelectorAll('[role="tab"]')];
  const panels = [...panel.querySelectorAll('[role="tabpanel"]')];

  function activate(index, focus = false) {
    const entry = entries[index];
    onSelect(entry.key);
    for (const [tabIndex, tab] of tabs.entries()) {
      const selected = tabIndex === index;
      tab.setAttribute('aria-selected', selected);
      tab.tabIndex = selected ? 0 : -1;
      panels[tabIndex].hidden = !selected;
    }
    const active = panels[index];
    if (!active.hasChildNodes()) active.innerHTML = entry.content();
    if (focus) tabs[index].focus();
  }

  tabList.addEventListener('click', event => {
    const index = tabs.indexOf(event.target.closest('[role="tab"]'));
    if (index >= 0) activate(index, true);
  });
  tabList.addEventListener('keydown', event => {
    const index = tabs.indexOf(event.target);
    if (index === -1) return;
    const next = new Map([
      ['ArrowLeft', (index + tabs.length - 1) % tabs.length], ['ArrowRight', (index + 1) % tabs.length],
      ['Home', 0], ['End', tabs.length - 1]
    ]).get(event.key);
    if (next === undefined) return;
    event.preventDefault();
    activate(next, true);
  });
  activate(Math.max(0, entries.findIndex(entry => entry.key === activeKey)));
}

function renderFrequencyTabs(panel, games) {
  const labels = { champion: 'Champions', opponent: 'Lane opponents' };
  const expanded = new Set([...panel.querySelectorAll('details[data-frequency][open]')].map(section => section.dataset.frequency));
  renderPanelTabs(panel, {
    label: 'Frequency',
    activeKey: activeFrequency,
    entries: Object.entries(labels).map(([key, title]) => ({
      key, title, content: () => frequencyList(games, key, expanded.has(key))
    })),
    onSelect(field) {
      activeFrequency = field;
      $('#builds-title').textContent = field === 'champion' ? 'Champion frequency' : 'Opponent frequency';
      $('.build-heading p').textContent = `Share of games with a known ${field}`;
    }
  });
}

function renderBuilds(games) {
  const panel = $('#build-results');
  const champions = [...state.champions];
  panel.classList.toggle('frequency-view', !champions.length);
  if (!champions.length) {
    activeBuildChampion = undefined;
    return renderFrequencyTabs(panel, games);
  }
  $('#builds-title').textContent = 'Build overview';
  $('.build-heading p').textContent = 'Rune pages and finished items';
  if (champions.length === 1) {
    [activeBuildChampion] = champions;
    panel.innerHTML = championBuilds(activeBuildChampion, games);
  } else {
    renderPanelTabs(panel, {
      label: 'Champion builds',
      activeKey: activeBuildChampion,
      entries: champions.map(champion => ({
        key: champion,
        title: icon(assets.champions[champion], 19, '', true) + escape(championName(champion)),
        content: () => championBuilds(champion, games.filter(game => game.champion === champion))
      })),
      onSelect(champion) { activeBuildChampion = champion; }
    });
  }
}

function renderFilters() {
  for (const button of document.querySelectorAll('[data-season]')) button.setAttribute('aria-pressed', state.seasons.has(Number(button.dataset.season)));
  for (const button of document.querySelectorAll('[data-role]')) button.setAttribute('aria-pressed', state.roles.has(button.dataset.role));
  $('#champion-filters').hidden = !state.champions.size;
  for (const [field, selected] of Object.entries(championFilters)) {
    const prefix = field === 'opponent' ? 'vs ' : '';
    $(`#${field}-strip`).innerHTML = [...selected].map(id => `<button type="button" class="filter-chip champion-chip" data-${field}="${escape(id)}" aria-label="Remove ${prefix}${escape(championName(id))} filter">${icon(assets.champions[id], 23, '', true)}${prefix}${escape(championName(id))}<span class="chip-remove" aria-hidden="true">×</span></button>`).join('');
  }
}

function matchingGames(ignoreField) {
  return archive.games.filter(game =>
    (!state.seasons.size || state.seasons.has(gameSeason(game))) &&
    (ignoreField === 'champion' || !state.champions.size || state.champions.has(game.champion)) &&
    (ignoreField === 'opponent' || !state.opponents.size || state.opponents.has(game.opponent)) &&
    (!state.roles.size || state.roles.has(gameRole(game)))
  );
}

function matchingVideos(games) {
  const withGames = new Set(games.map(game => game.videoId));
  return archive.videos.filter(video => {
    if (video.status === 'excluded') return false;
    if (withGames.has(video.id)) return true;
    if (state.roles.size || state.opponents.size) return false;
    if (state.seasons.size && (video.status === 'reviewed' || !state.seasons.has(uploadSeason(video)))) return false;
    return !state.champions.size || video.champions?.some(id => state.champions.has(id));
  });
}

function render({ keepFilters = false } = {}) {
  dismissGameTooltip();
  const retainedActions = new Set(dialog.open ? [...dialog.querySelectorAll('[data-action]')].map(button => Number(button.dataset.action)) : []);
  for (const id of actions.keys()) if (!retainedActions.has(id)) actions.delete(id);
  const favoritesView = state.view === 'favorites';
  if (!keepFilters && !favoritesView) renderFilters();
  const games = favoritesView ? archive.games.filter(game => favorites.has(favoriteKey(game))) : matchingGames();
  const videos = favoritesView ? [] : matchingVideos(games);
  const showGames = state.view !== 'videos';
  const total = showGames ? games.length : videos.length;
  const pages = Math.max(1, Math.ceil(total / pageSize));
  state.page = Math.min(state.page, pages);
  const pageStart = (state.page - 1) * pageSize;
  const rows = showGames ? games : videos;
  const ordered = rows.toSorted(compareArchiveOrder);
  const display = ordered.slice(pageStart, pageStart + pageSize);
  const champion = !favoritesView && state.champions.size === 1 ? state.champions.values().next().value : null;
  $('#history-title').textContent = favoritesView ? 'Saved games' : champion ? `${championName(champion)} history` : 'Game history';
  $('#game-count').textContent = games.length.toLocaleString();
  $('#video-count').textContent = videos.length.toLocaleString();
  for (const button of document.querySelectorAll('[data-view]')) button.setAttribute('aria-pressed', button.dataset.view === state.view);
  const empty = favoritesView ? 'No favorite games yet. <a href="./">Browse the archive</a> and use a game’s star to save it.'
    : showGames ? (videos.length ? 'No timestamped games match these filters. Check the Guide videos tab.' : 'No games match these filters.')
    : 'No uploads match these filters.';
  results.innerHTML = display.length ? `<div class="rows">${display.map(showGames ? matchRow : videoRow).join('')}</div>` : `<p class="empty">${empty}</p>`;
  results.setAttribute('aria-busy', 'false');
  const pagination = $('#pagination');
  pagination.hidden = pages < 2;
  pagination.innerHTML = `<button type="button" class="action" data-page="-1" ${state.page <= 1 ? 'disabled' : ''}>← Previous</button><span>Page ${state.page} of ${pages}</span><button type="button" class="action" data-page="1" ${state.page >= pages ? 'disabled' : ''}>Next →</button>`;
  if (!favoritesView) renderBuilds(games);
  $('#announcement').textContent = `${countText(total, favoritesView ? 'favorite game' : showGames ? 'game' : 'guide video')}${champion ? ` for ${championName(champion)}` : ''}. Page ${state.page} of ${pages}.`;
}

function syncUrl() {
  const url = new URL(location.href);
  for (const [key, values] of Object.entries({ ...championFilters, role: state.roles, season: state.seasons })) {
    url.searchParams.delete(key);
    for (const value of values) url.searchParams.append(key, value);
  }
  if (state.view === 'games') url.searchParams.delete('view');
  else url.searchParams.set('view', state.view);
  history.replaceState(null, '', url);
}

function applyFilters() {
  state.page = 1;
  syncUrl();
  render();
}

function exactChampion(query) {
  return championIds.find(id => normalize(id) === query || normalize(championName(id)) === query);
}

function searchMatches(query) {
  if (!query) return [];
  return championIds.filter(id => [id, championName(id)].some(text => normalize(text).includes(query)))
    .sort((a, b) => Number(normalize(championName(b)).startsWith(query)) - Number(normalize(championName(a)).startsWith(query))).slice(0, 8);
}

function setupChampionSearch(field, selected) {
  const input = $(`#${field}-input`);
  const suggestions = document.getElementById(input.getAttribute('aria-controls'));
  const strip = $(`#${field}-strip`);
  let matches = [];
  let highlight = -1;

  function closeSuggestions() {
    suggestions.hidden = true;
    input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant');
    matches = [];
    highlight = -1;
  }

  function selectChampion(id) {
    selected.add(id);
    if (field === 'champion') {
      const games = matchingGames();
      state.view = !games.length && matchingVideos(games).length ? 'videos' : 'games';
    }
    input.value = '';
    input.setCustomValidity('');
    closeSuggestions();
    applyFilters();
    input.focus({ preventScroll: true });
  }

  function suggest() {
    if (!archive) return;
    matches = searchMatches(normalize(input.value));
    if (!matches.length) return closeSuggestions();
    highlight = -1;
    input.removeAttribute('aria-activedescendant');
    // Count each option with the other filters applied, including the other side of the matchup.
    const availableGames = matchingGames(field);
    suggestions.innerHTML = matches.map((id, index) => {
      const count = selected.has(id) ? 'Selected' : countText(availableGames.filter(game => game[field] === id).length, 'game');
      return `<li role="option" id="${field}-suggestion-${index}" data-suggestion="${escape(id)}" aria-selected="false">${icon(assets.champions[id], 23, '', true)}${escape(championName(id))}<span>${count}</span></li>`;
    }).join('');
    suggestions.scrollTop = 0;
    suggestions.hidden = false;
    input.setAttribute('aria-expanded', 'true');
  }

  input.form.addEventListener('submit', event => {
    event.preventDefault();
    if (!archive) return;
    const query = normalize(input.value);
    if (!query) return closeSuggestions();
    const id = matches[highlight] || exactChampion(query) || searchMatches(query)[0];
    if (id) return selectChampion(id);
    input.setCustomValidity('Choose a League champion by name.');
    input.reportValidity();
  });

  input.addEventListener('input', () => {
    input.setCustomValidity('');
    suggest();
  });
  input.addEventListener('focus', suggest);
  input.addEventListener('blur', closeSuggestions);
  input.addEventListener('keydown', event => {
    if (event.key === 'Escape') return closeSuggestions();
    if (!['ArrowUp', 'ArrowDown'].includes(event.key) || suggestions.hidden) return;
    event.preventDefault();
    highlight = (highlight === -1 && event.key === 'ArrowUp') ? matches.length - 1 : (highlight + (event.key === 'ArrowDown' ? 1 : -1) + matches.length) % matches.length;
    [...suggestions.children].forEach((option, index) => option.setAttribute('aria-selected', index === highlight));
    const active = suggestions.children[highlight];
    input.setAttribute('aria-activedescendant', active.id);
    active.scrollIntoView({ block: 'nearest' });
  });
  // Keep the highlighted option until the suggestion or submit button handles the click.
  input.form.addEventListener('mousedown', event => {
    if (document.activeElement === input && event.target.closest('button, [data-suggestion]')) event.preventDefault();
  });
  suggestions.addEventListener('click', event => {
    const option = event.target.closest('[data-suggestion]');
    if (option) selectChampion(option.dataset.suggestion);
  });
  strip.addEventListener('click', event => {
    const chip = event.target.closest(`[data-${field}]`);
    if (!chip) return;
    const index = [...strip.children].indexOf(chip);
    selected.delete(chip.dataset[field]);
    applyFilters();
    const next = strip.children[index] || strip.lastElementChild || input;
    next.focus({ preventScroll: true });
  });
}

for (const [field, selected] of Object.entries(championFilters)) setupChampionSearch(field, selected);

document.addEventListener('click', event => {
  if (!archive) return;
  if (event.target.closest('a[href]')) return;
  const favorite = event.target.closest('[data-favorite]');
  if (favorite) return toggleFavorite(favorite);
  const action = event.target.closest('[data-action]');
  if (action) {
    if (action.classList.contains('match')) action.querySelector('.match-identity').focus({ preventScroll: true });
    return actions.get(Number(action.dataset.action))?.();
  }
  const season = Number(event.target.closest('[data-season]')?.dataset.season);
  if (filterSeasons.has(season)) {
    if (state.seasons.has(season)) state.seasons.delete(season);
    else state.seasons.add(season);
    return applyFilters();
  }
  const role = event.target.closest('[data-role]')?.dataset.role;
  if (role) {
    if (state.roles.has(role)) state.roles.delete(role);
    else state.roles.add(role);
    return applyFilters();
  }
  const tab = event.target.closest('[data-view]');
  if (tab) {
    state.view = tab.dataset.view;
    state.page = 1;
    syncUrl();
    return render({ keepFilters: true });
  }
  const page = event.target.closest('[data-page]');
  if (page) {
    state.page += Number(page.dataset.page);
    render({ keepFilters: true });
    const heading = state.view === 'favorites' ? $('#archive-title') : $('#history-title');
    heading.setAttribute('tabindex', '-1');
    heading.focus();
  }
});

$('#sort').addEventListener('change', event => {
  if (!archive) return;
  state.sort = event.target.value;
  state.page = 1;
  render({ keepFilters: true });
});

document.addEventListener('keydown', event => {
  if (event.key !== '/' || event.altKey || event.ctrlKey || event.metaKey || dialog.open || state.view === 'favorites' || event.target.closest('input, textarea, select, [contenteditable]')) return;
  event.preventDefault();
  $('#champion-input').focus();
});

async function loadJson(path, cache = 'default') {
  const response = await fetch(path, { cache });
  if (!response.ok) throw new Error(`${path} returned ${response.status}`);
  return response.json();
}

try {
  [archive, assets] = await Promise.all([loadJson('data/archive.json', 'no-cache'), loadJson('data/game-assets.json')]);
  championIds = Object.keys(assets.champions).sort((a, b) => championName(a).localeCompare(championName(b)));
  archive.videos = archive.videos.filter(video => {
    const season = uploadSeason(video);
    return season === null ? archive.from >= String(firstArchiveYear) : season >= firstArchiveSeason;
  });
  videoById = new Map(archive.videos.map((video, order) => [video.id, { ...video, order }]));
  archive.games = archive.games.filter(game => videoById.has(game.videoId));

  for (const season of [...archive.videos.map(uploadSeason), ...archive.games.map(gameSeason)]) {
    if (season !== null && season >= firstArchiveSeason) filterSeasons.add(season);
  }
  $('#season-strip').innerHTML = [...filterSeasons].sort((a, b) => a - b)
    .map(season => `<button class="filter-chip season-filter" type="button" data-season="${season}" aria-pressed="false">Season ${season}</button>`).join('');
  for (const value of params.getAll('season')) {
    const season = Number(value);
    if (filterSeasons.has(season)) state.seasons.add(season);
  }

  for (const [field, selected] of Object.entries(championFilters)) {
    for (const value of params.getAll(field)) {
      const id = exactChampion(normalize(value));
      if (id) selected.add(id);
    }
  }
  for (const role of params.getAll('role')) if (filterRoles.includes(role)) state.roles.add(role);
  render();
} catch (error) {
  results.setAttribute('aria-busy', 'false');
  results.innerHTML = '<p class="empty">The archive could not load. Refresh the page to try again.</p>';
  console.error(error);
}
