const SUMMONERS_RIFT = 11;

function positiveId(value) {
  if (typeof value !== 'number' && (typeof value !== 'string' || !/^[1-9]\d*$/.test(value))) return null;
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

export function createItemSet({ championKey, title, items }) {
  const championId = positiveId(championKey);
  if (!championId) throw new TypeError('Choose a champion before exporting an item set.');

  const counts = new Map();
  for (const value of items ?? []) {
    const itemId = positiveId(value);
    if (!itemId) throw new TypeError('Item sets require valid League item IDs.');
    counts.set(itemId, (counts.get(itemId) ?? 0) + 1);
  }
  if (!counts.size) throw new TypeError('This build has no items available to export.');

  return {
    title: title?.trim() || 'Pekinpedia build',
    type: 'custom',
    map: 'SR',
    mode: 'CLASSIC',
    priority: false,
    sortrank: 0,
    associatedMaps: [SUMMONERS_RIFT],
    associatedChampions: [championId],
    blocks: [{
      type: 'Final build',
      items: Array.from(counts, ([id, count]) => ({ id: String(id), count })),
    }],
  };
}

function copyText(text) {
  if (!navigator.clipboard?.writeText) {
    return Promise.reject(new Error('Clipboard access is unavailable in this browser.'));
  }
  return navigator.clipboard.writeText(text);
}

export function copyItemSet(options) {
  return copyText(JSON.stringify(createItemSet(options)));
}

export function downloadItemSet(options) {
  const set = createItemSet(options);
  const blob = new Blob([JSON.stringify(set, null, 2) + '\n'], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const filename = set.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  link.href = url;
  link.download = `${filename || 'pekinpedia-build'}.json`;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1_000);
}

export function checkRunePage(runes, runePaths, shardSlots) {
  const primaryId = positiveId(runes?.primaryStyleId);
  const secondaryId = positiveId(runes?.subStyleId);
  const primarySlots = runePaths?.[primaryId]?.slots;
  const secondarySlots = runePaths?.[secondaryId]?.slots;
  const perks = runes?.selectedPerkIds;
  if (primaryId === secondaryId || primarySlots?.length !== 4 || secondarySlots?.length !== 4) return false;
  if (!Array.isArray(perks) || perks.length !== 9 || shardSlots?.length !== 3) return false;

  const inSlot = (slot, perk) => slot.some(id => Number(id) === positiveId(perk));
  if (!primarySlots.every((slot, index) => inSlot(slot, perks[index]))) return false;

  const secondaryRows = secondarySlots.slice(1);
  const firstSecondaryRow = secondaryRows.findIndex(slot => inSlot(slot, perks[4]));
  const secondSecondaryRow = secondaryRows.findIndex(slot => inSlot(slot, perks[5]));
  if (firstSecondaryRow < 0 || secondSecondaryRow < 0 || firstSecondaryRow === secondSecondaryRow) return false;

  return shardSlots.every((slot, index) => inSlot(slot, perks[6 + index]));
}

export function formatRunePage(runes, lookupRune, title = 'Pekinpedia rune page') {
  const ids = runes?.selectedPerkIds;
  if (!Array.isArray(ids) || ids.length !== 9) throw new TypeError('This rune page is incomplete.');

  const nameOf = id => lookupRune(id) || `ID ${id}`;
  return [
    title,
    `Primary (${nameOf(runes.primaryStyleId)}) — ${ids.slice(0, 4).map(nameOf).join(', ')}`,
    `Secondary (${nameOf(runes.subStyleId)}) — ${ids.slice(4, 6).map(nameOf).join(', ')}`,
    `Stat shards — ${ids.slice(6).map(nameOf).join(', ')}`,
  ].join('\n');
}

export function copyRunePage(runes, lookupRune, title) {
  return copyText(formatRunePage(runes, lookupRune, title));
}
