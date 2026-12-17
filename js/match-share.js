
const siteUrl = 'https://akirakato1.github.io/pekinpedia/';
const brand = { name: 'Pekinpedia', icon: 'assets/channel-avatar.webp' };
const color = {
  text: '#f1efff', muted: '#b9b8d5', violet: '#b6a1ff', line: '#474467',
  panel: '#1b1d33', backdrop: '#101123',
};

const imageSource = asset => asset?.sprite?.path || asset?.icon;

function loadImage(source) {
  return new Promise(resolve => {
    const image = new Image();
    const timeout = setTimeout(() => finish(null), 5000);
    function finish(value) {
      clearTimeout(timeout);
      image.onload = image.onerror = null;
      resolve(value);
    }
    if (new URL(source, document.baseURI).origin !== location.origin) image.crossOrigin = 'anonymous';
    image.onload = () => finish(image);
    image.onerror = () => finish(null);
    image.src = source;
  });
}

export async function renderMatchImage(match) {
  const runes = [...match.runePaths.flatMap(path => path.choices), ...match.shards];
  const sources = new Set([
    brand, match.champion, match.opponent, match.role, match.rank, match.thumbnail,
    ...match.spells, ...match.runePaths.map(path => path.path), ...runes, ...match.items,
  ].map(imageSource).filter(Boolean));
  const images = new Map(await Promise.all([...sources].map(async source => [source, await loadImage(source)])));

  const width = 960;
  const margin = 30;
  const leftPanelWidth = 536;
  const panelGap = 16;
  const rightPanelWidth = width - margin * 2 - leftPanelWidth - panelGap;
  const buildY = 273;
  const runeRows = Math.max(0, ...match.runePaths.map(path => path.choices.length));
  const hasRunes = runeRows || match.shards.length;
  const runeHeight = hasRunes ? 80 + runeRows * 33 + (match.shards.length ? 66 : 0) : 88;
  const itemHeight = 54 + Math.max(1, Math.ceil(match.items.length / 2)) * 46;
  const buildHeight = Math.max(runeHeight, itemHeight);
  const footer = buildY + buildHeight + 24;
  const height = footer + 81;
  const canvas = document.createElement('canvas');
  canvas.width = width * 2;
  canvas.height = height * 2;
  const ctx = canvas.getContext('2d');
  ctx.scale(2, 2);
  ctx.textBaseline = 'top';

  function box(x, y, w, h, fill, radius = 10, border = '') {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, radius);
    ctx.fillStyle = fill;
    ctx.fill();
    if (border) {
      ctx.strokeStyle = border;
      ctx.stroke();
    }
  }

  function text(value, x, y, size = 15, { ink = color.text, weight = 500, max = width - x - margin, font = 'Segoe UI, sans-serif' } = {}) {
    ctx.font = `${weight} ${size}px ${font}`;
    ctx.fillStyle = ink;
    ctx.fillText(value ?? '', x, y, max);
  }

  function glyph(asset, x, y, size, round = false) {
    const image = images.get(imageSource(asset));
    const radius = round ? size / 2 : 6;
    box(x, y, size, size, '#292b48', radius);
    if (!image) {
      if (asset?.name) text(asset.name.slice(0, 1), x + size * .30, y + size * .18, size * .53, { weight: 650 });
      return;
    }
    ctx.save();
    ctx.clip();
    const s = asset.sprite;
    if (s) ctx.drawImage(image, s.x, s.y, s.width, s.height, x, y, size, size);
    else ctx.drawImage(image, x, y, size, size);
    ctx.restore();
  }

  function token(asset, x, y, max, size = 25) {
    glyph(asset, x, y, size);
    text(asset.name, x + size + 7, y + (size - 14) / 2, 13, { max: max - size - 7 });
  }

  const gradient = ctx.createLinearGradient(0, 0, width, height);
  gradient.addColorStop(0, '#211d39');
  gradient.addColorStop(.55, '#151629');
  gradient.addColorStop(1, '#101123');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = '#9b78fa';
  ctx.fillRect(0, 0, width, 4);
  glyph(brand, 30, 24, 36, true);
  text('Pekinpedia', 78, 27, 24, { weight: 700 });

  glyph(match.champion, 30, 89, 68, true);
  if (match.opponent) {
    glyph(match.opponent, 109, 100, 47, true);
    box(88, 115, 27, 20, '#383052', 5);
    text('VS', 94, 118, 11, { weight: 700 });
  }
  const titleX = match.opponent ? 170 : 114;
  text(match.title, titleX, 85, 34, { weight: 750, max: 665 - titleX });
  let metaX = titleX;
  if (match.role) {
    glyph(match.role, metaX, 129, 20);
    metaX += 25;
  }
  text([match.role?.name, match.patch && `Patch ${match.patch}`].filter(Boolean).join('  ·  '), metaX, 130, 14, { ink: color.muted, max: 670 - metaX });
  if (match.rank) {
    glyph(match.rank, titleX, 152, 19);
    text(match.rank.name, titleX + 25, 154, 14, { ink: color.muted, max: 665 - titleX - 25 });
  }
  text(match.date || '', titleX, match.rank ? 176 : 154, 13, { ink: color.muted, max: 665 - titleX });

  const previewX = width - margin - 242;
  const previewY = 24;
  box(previewX, previewY, 242, 136, '#282542', 10, color.line);
  const thumbnail = images.get(imageSource(match.thumbnail));
  if (thumbnail) {
    ctx.save();
    ctx.clip();
    ctx.drawImage(thumbnail, previewX, previewY, 242, 136);
    ctx.restore();
  } else {
    text('YouTube video', previewX + 14, previewY + 18, 22, { weight: 700 });
  }
  const timestamp = `▶  ${match.timestamp}`;
  box(previewX + 12, previewY + 101, 82, 24, '#121022', 5);
  text(timestamp, previewX + 20, previewY + 105, 13, { weight: 700, max: 67 });

  box(margin, 202, width - margin * 2, 54, color.panel, 9, color.line);
  const resultInk = match.result === 'Victory' ? '#90dec3' : match.result === 'Defeat' ? '#f3a5bb' : color.muted;
  text(match.kda ? `${match.kda.kills} / ${match.kda.deaths} / ${match.kda.assists} KDA` : 'KDA pending', 46, 219, 20, { weight: 700 });
  if (match.result) text(match.result, 224, 221, 16, { ink: resultInk, weight: 700 });
  if (match.spells.length) {
    text('Summoner spells', 396, 221, 15, { ink: color.muted });
    match.spells.forEach((spell, index) => token(spell, 538 + index * 164, 215, 156, 28));
  } else {
    text(match.spellNote, 396, 221, 15, { ink: color.muted });
  }

  box(margin, buildY, leftPanelWidth, buildHeight, color.panel, 12, color.line);
  text('Rune page', 47, buildY + 15, 19, { weight: 700 });
  if (hasRunes) {
    const treeY = buildY + 45;
    match.runePaths.forEach(({ path, choices }, index) => {
      const x = 48 + 253 * index;
      token(path, x, treeY, 238, 23);
      choices.forEach((choice, i) => token(choice, x, treeY + 34 + 33 * i, 238));
    });
    if (match.shards.length) {
      const y = treeY + 38 + runeRows * 33;
      ctx.fillStyle = color.line;
      ctx.fillRect(48, y, leftPanelWidth - 36, 1);
      text('Stat shards', 48, y + 12, 13, { ink: color.violet, weight: 700 });
      match.shards.forEach((shard, index) => token(shard, 48 + index * 166, y + 31, 156, 23));
    }
  } else {
    text(match.runeNote, 47, buildY + 49, 15, { ink: color.muted, max: leftPanelWidth - 34 });
  }

  const itemsX = margin + leftPanelWidth + panelGap;
  box(itemsX, buildY, rightPanelWidth, buildHeight, color.panel, 12, color.line);
  text('Finished items and boots', itemsX + 16, buildY + 15, 19, { weight: 700 });
  if (match.items.length) {
    const itemColumn = (rightPanelWidth - 30) / 2;
    match.items.forEach((item, index) => {
      token(item, itemsX + 16 + index % 2 * itemColumn, buildY + 48 + Math.floor(index / 2) * 46, itemColumn - 7, 30);
    });
  } else {
    text(match.itemNote, itemsX + 16, buildY + 49, 15, { ink: color.muted, max: rightPanelWidth - 30 });
  }

  ctx.fillStyle = color.line;
  ctx.fillRect(margin, footer, width - margin * 2, 1);
  text('Pekinpedia', margin, footer + 15, 15, { weight: 700 });
  text('Timestamped YouTube video', 417, footer + 15, 15, { weight: 700 });
  text(siteUrl, margin, footer + 38, 13, { ink: color.violet, font: 'Consolas, monospace', max: 375 });
  text(match.url, 417, footer + 38, 13, { ink: color.violet, font: 'Consolas, monospace' });
  return new Promise((resolve, reject) => {
    canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('PNG generation failed')), 'image/png');
  });
}

export async function copyMatchImage(match) {
  const png = renderMatchImage(match);
  if (navigator.clipboard?.write && typeof ClipboardItem === 'function') {
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]);
      return 'copied';
    } catch {
      // A PNG download is available when the browser blocks image clipboard access.
    }
  }
  const link = document.createElement('a');
  link.href = URL.createObjectURL(await png);
  const filename = match.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  link.download = `pekinpedia-${filename || 'match'}-${match.timestamp.replaceAll(':', '-')}.png`;
  const url = link.href;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return 'downloaded';
}
