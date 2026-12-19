import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const host = 'https://ddragon.leagueoflegends.com';
const source = process.argv[2] ?? join(tmpdir(), 'pekinpedia-data-dragon');
const root = new URL('../', import.meta.url);
const readJson = async (path) => JSON.parse(await readFile(path, 'utf8'));
const shardSlots = [[5008, 5005, 5007], [5008, 5010, 5001], [5011, 5013, 5001]];
const oldShardSlots = [[5008, 5005, 5007], [5008, 5002, 5003], [5001, 5002, 5003]];
const shardIconNames = {
  5001: 'HealthScaling', 5002: 'Armor', 5003: 'MagicRes', 5005: 'AttackSpeed',
  5007: 'CDRScaling', 5008: 'AdaptiveForce', 5010: 'MovementSpeed',
  5011: 'HealthPlus', 5013: 'Tenacity',
};

// Stat shard descriptions follow the archived client tooltips, including the 14.2 and 25.22 changes.
const statShardTooltips = {
  5001: [
    { fromPatch: '12.23.1', description: '+15-140 Health (based on level)' },
    { fromPatch: '14.2.1', description: '+10-180 Health (based on level)' },
  ],
  5002: [{ fromPatch: '12.23.1', description: '+6 Armor' }],
  5003: [{ fromPatch: '12.23.1', description: '+8 Magic Resist' }],
  5005: [{ fromPatch: '12.23.1', description: '+10% Attack Speed' }],
  5007: [{ fromPatch: '12.23.1', description: '+8 Ability Haste' }],
  5008: [{ fromPatch: '12.23.1', description: '+9 Adaptive Force' }],
  5010: [
    { fromPatch: '14.2.1', description: '+2% Move Speed' },
    { fromPatch: '15.22.1', description: '+2.5% Move Speed' },
  ],
  5011: [{ fromPatch: '14.2.1', description: '+65 Health' }],
  5013: [
    { fromPatch: '14.2.1', description: '+10% Tenacity and Slow Resist' },
    { fromPatch: '15.22.1', description: '+15% Tenacity and Slow Resist' },
  ],
};

const tooltipEntities = {
  amp: '&', apos: "'", gt: '>', lt: '<', nbsp: ' ', quot: '"', ndash: '–', mdash: '—',
};

function tooltipText(value = '') {
  return value
    .replace(/<br\s*\/?>|<\/(?:li|p)>/gi, '\n')
    .replace(/<hr\s*\/?>/gi, '\n\n')
    .replace(/<li\b[^>]*>/gi, '• ')
    .replace(/<\/?[a-z][^>]*>/gi, '')
    .replace(/&([a-z]+|#\d+|#x[a-f\d]+);/gi, (entity, code) => {
      const key = code.toLowerCase();
      if (key[0] !== '#') return Object.hasOwn(tooltipEntities, key) ? tooltipEntities[key] : entity;
      const point = Number(key.replace(/^#x/, '0x').replace(/^#/, ''));
      return point > 0 && point <= 0x10ffff ? String.fromCodePoint(point) : entity;
    })
    .replace(/[ \t]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function recordTooltip(catalog, id, fromPatch, details, summary) {
  const description = tooltipText(details) || tooltipText(summary);
  if (!description) return;
  const history = catalog[id] ??= [];
  if (history.at(-1)?.description !== description) history.push({ fromPatch, description });
}

async function fetchJson(url, file, refresh = false) {
  const local = join(source, file);
  if (!refresh) {
    try {
      return await readJson(local);
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  }

  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(25_000) });
      if (!response.ok) throw new Error(`${response.status} ${response.statusText}`);
      const content = await response.text();
      const data = JSON.parse(content);
      await writeFile(local, content);
      return data;
    } catch (error) {
      if (attempt === 2) throw new Error(`Unable to load ${url}`, { cause: error });
      await new Promise((resolve) => setTimeout(resolve, 750 * (attempt + 1)));
    }
  }
}

function fetchPatch(patch, dataName, cacheFile) {
  return fetchJson(`${host}/cdn/${patch}/data/en_US/${dataName}.json`, cacheFile);
}

function sprite(sheet, entry) {
  const { width, height, columns, rows, sprite: file } = sheet;
  return {
    path: `assets/sprites/${file}`, x: entry.x, y: entry.y,
    width, height, sheetWidth: width * columns, sheetHeight: height * rows,
  };
}

async function sheet(file, key) {
  const result = await readJson(new URL(`assets/sprites/${file}.json`, root));
  result.rows = Math.max(...Object.values(result[key]).map((entry) => entry.y)) / result.height + 1;
  return result;
}

async function loadPatch(patch) {
  const [items, runes] = await Promise.all([
    fetchPatch(patch, 'item', `items-${patch}.json`),
    fetchPatch(patch, 'runesReforged', `runes-${patch}.json`),
  ]);
  return { patch, items: items.data, runes };
}

function isPurchasable(item) {
  return Boolean(item?.maps?.[11] && item.gold.purchasable && item.inStore !== false &&
    item.gold.base > 0 && !item.requiredAlly);
}

function recipeId(item) {
  if (item.specialRecipe) return Number(item.specialRecipe);
  if ((item.requiredAlly === 'Ornn' || item.gold.base === 0) && item.from?.length === 1) {
    return Number(item.from[0]);
  }
  return null;
}

function purchaseRecipe(item, patchItems) {
  const seen = new Set();
  let recipe = recipeId(item);
  while (recipe && !seen.has(recipe) && patchItems[recipe]?.maps?.[11]) {
    if (isPurchasable(patchItems[recipe])) return recipe;
    seen.add(recipe);
    recipe = recipeId(patchItems[recipe]);
  }
  return null;
}

function itemName({ name }) {
  return name.split(/<br\s*\/?>/i)[0].replace(/<[^>]+>/g, '');
}

function classifyItem(item, id, patchItems, fullItemSheet) {
  // Zephyr and Gunmetal Greaves share ID 3172 and lack the Boots tag in some patch data.
  if (item.tags.includes('Boots') || id === 3172) return 'boots';
  const spriteEntry = fullItemSheet.items[id];
  if (spriteEntry?.name === itemName(item)) return 'complete';
  if (item.tags.includes('Consumable') || item.tags.includes('Trinket')) return 'other';
  if (item.into?.some((next) => isPurchasable(patchItems[next]))) return 'component';
  if (item.requiredAlly === 'Ornn' || (id >= 3869 && id <= 3877 && recipeId(item))) return 'complete';
  if (item.specialRecipe && patchItems[item.specialRecipe]?.from?.length) return 'complete';
  if (item.from?.length && item.gold.total >= 1800) return 'complete';
  return 'other';
}

function itemIcon(item, patch) {
  return `${host}/cdn/${patch}/img/item/${item.image.full}`;
}

function perkIcon(entry) {
  return `${host}/cdn/img/${entry.icon}`;
}

await mkdir(source, { recursive: true });
await mkdir(new URL('data/', root), { recursive: true });
const [versions, itemSheet, runeSheet, shardSheet] = await Promise.all([
  fetchJson(`${host}/api/versions.json`, 'versions.json', true),
  sheet('full_items', 'items'), sheet('runes', 'runes'), sheet('shards', 'shards'),
]);
const patches = versions.filter((version) => version === '12.23.1' ||
  (/^\d+\.\d+\.\d+$/.test(version) && Number(version.split('.')[0]) >= 13));
const currentPatch = patches[0];
const [championData, spellData] = await Promise.all([
  fetchPatch(currentPatch, 'champion', `champions-${currentPatch}.json`),
  fetchPatch(currentPatch, 'summoner', `summoner-${currentPatch}.json`),
]);
const champions = Object.fromEntries(Object.values(championData.data).map(({ id, key, name, image }) => [
  id, { id, key: Number(key), name, icon: `${host}/cdn/${currentPatch}/img/champion/${image.full}` },
]));
// Keep the archived client’s Classic artwork available after the mode rotates out.
const classicSpellPatch = '16.24.1';
const classicSpellData = currentPatch === classicSpellPatch
  ? spellData
  : await fetchPatch(classicSpellPatch, 'summoner', `summoner-${classicSpellPatch}.json`);
const summonerSpells = Object.fromEntries([
  [currentPatch, spellData, 'CLASSIC'],
  [classicSpellPatch, classicSpellData, 'JADE'],
].flatMap(([patch, { data }, mode]) => Object.values(data)
  .filter(({ modes }) => modes.includes(mode))
  .map(({ key, name, image }) => [key, { id: Number(key), name, icon: `${host}/cdn/${patch}/img/spell/${image.full}` }])));
const tooltips = { items: {}, runes: {}, shards: statShardTooltips };
const items = {};
const itemHistory = {};
const runePaths = {};
const runes = {};
const runeLayouts = [];
const shards = Object.fromEntries(Object.entries(shardSheet.shards).map(([id, entry]) => [
  id, {
    id: Number(id), name: entry.name, icon: perkIcon({ icon: `perk-images/StatMods/StatMods${shardIconNames[id]}Icon.png` }),
    available: shardSlots.flat().includes(Number(id)), sprite: sprite(shardSheet, entry),
  },
]));

function recordItems({ patch, items: patchItems }) {
  for (const [rawId, item] of Object.entries(patchItems)) {
    const id = Number(rawId);
    const previous = items[id];
    if (!item.maps?.[11] && !previous) continue;
    const name = itemName(item);
    const kind = classifyItem(item, id, patchItems, itemSheet);
    const entry = itemSheet.items[id];
    const eligible = id < 100_000 && ['boots', 'complete'].includes(kind);
    if (eligible && item.maps?.[11]) recordTooltip(tooltips.items, id, patch, item.description, item.plaintext);
    const exportable = eligible && isPurchasable(item);
    const purchaseId = item.maps?.[11] ? purchaseRecipe(item, patchItems) : null;
    const inRift = Boolean(item.maps?.[11] && ((item.gold.purchasable && item.inStore !== false) || purchaseId));
    const change = { fromPatch: patch, name, kind, inRift };
    const history = itemHistory[id] ??= [];
    const last = history.at(-1);
    if (!last || last.name !== name || last.kind !== kind || last.inRift !== inRift) history.push(change);

    const presentation = !inRift && previous ? previous : {
      id, name, icon: itemIcon(item, patch), patch, kind,
      ...(item.requiredChampion && { requiredChampion: item.requiredChampion }),
      ...(entry?.name === name && { sprite: sprite(itemSheet, entry) }),
    };
    items[id] = {
      ...presentation,
      firstRiftPatch: previous?.firstRiftPatch ?? (inRift ? patch : null),
      available: patch === currentPatch && inRift, exportable: patch === currentPatch && exportable,
      purchaseId: patch === currentPatch && eligible ? purchaseId : null,
    };
  }
}

function recordRunes({ patch, runes: paths }) {
  const layout = {};
  for (const { id: path, name, icon, slots } of paths) {
    const rows = slots.map(({ runes: rowRunes }) => rowRunes.map(({ id }) => id));
    const entry = runeSheet.runes[path];
    layout[path] = rows;
    runePaths[path] = {
      id: path, name, icon: perkIcon({ icon }), slots: rows,
      ...(entry?.name === name && { sprite: sprite(runeSheet, entry) }),
    };

    slots.forEach(({ runes: rowRunes }, row) => {
      for (const { id, name: runeName, icon: runeIcon, longDesc, shortDesc } of rowRunes) {
        recordTooltip(tooltips.runes, id, patch, longDesc, shortDesc);
        const runeEntry = runeSheet.runes[id];
        runes[id] = {
          id, name: runeName, icon: perkIcon({ icon: runeIcon }), path, row,
          available: patch === currentPatch,
          ...(runeEntry?.name === runeName && { sprite: sprite(runeSheet, runeEntry) }),
        };
      }
    });
  }

  const [major, minor] = patch.split('.').map(Number);
  const shardRows = major < 14 || (major === 14 && minor < 2) ? oldShardSlots : shardSlots;
  const signature = JSON.stringify([layout, shardRows]);
  if (signature !== runeLayouts.at(-1)?.signature) {
    runeLayouts.push({ fromPatch: patch, runePaths: layout, shardSlots: shardRows, signature });
  }
}

const ascending = patches.toReversed();
for (let start = 0; start < ascending.length; start += 3) {
  const batch = await Promise.all(ascending.slice(start, start + 3).map(loadPatch));
  for (const snapshot of batch) {
    recordItems(snapshot);
    recordRunes(snapshot);
  }
}

const gameAssets = {
  patch: currentPatch, champions, items, summonerSpells, runePaths, runes, shards, shardSlots,
  runeLayouts: runeLayouts.map(({ fromPatch, runePaths, shardSlots }) => ({ fromPatch, runePaths, shardSlots })),
  itemHistory: Object.fromEntries(Object.entries(itemHistory).filter(([, entries]) => entries.length > 1)),
};
await Promise.all([
  writeFile(new URL('data/game-assets.json', root), `${JSON.stringify(gameAssets)}\n`),
  writeFile(new URL('data/game-tooltips.json', root), `${JSON.stringify(tooltips)}\n`),
]);
console.log(`Wrote ${Object.keys(champions).length} champions, ${Object.keys(items).length} items and ${Object.keys(runes).length} runes across ${patches.length} Data Dragon versions.`);
