
const shareFont = 'Segoe UI, sans-serif';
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

function wrapTitle(ctx, title, width) {
  const lines = [];
  let line = '';
  for (const word of title.trim().split(/\s+/u)) {
    const next = line ? `${line} ${word}` : word;
    if (line && ctx.measureText(next).width > width) {
      lines.push(line);
      line = word;
    } else {
      line = next;
    }
  }
  if (line) lines.push(line);
  return lines;
}

export async function renderMatchImage(match) {
  const runes = [...match.runePaths.flatMap(path => path.choices), ...match.shards];
  const sources = new Set([
    brand, match.champion, match.opponent, match.role, match.rank, match.thumbnail,
    ...match.spells, ...match.runePaths.map(path => path.path), ...runes, ...match.items,
  ].map(imageSource).filter(Boolean));
  const images = new Map(await Promise.all([...sources].map(async source => [source, await loadImage(source)])));

  const width = 768;
  const margin = 20;
  const panelGap = 10;
  const runePanelWidth = 406;
  const itemsX = margin + runePanelWidth + panelGap;
  const itemsPanelWidth = width - itemsX - margin;
  const frame = 3;
  const thumbnailWidth = 204;
  const thumbnailHeight = 115;
  const thumbnail = images.get(imageSource(match.thumbnail));
  const previewWidth = thumbnailWidth + 2 * frame;
  const previewHeight = thumbnail ? thumbnailHeight + 2 * frame : 42;
  const previewX = width - margin - previewWidth;
  const previewTitleSize = 14;
  const previewTitleLine = 17;
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  ctx.font = `700 ${previewTitleSize}px ${shareFont}`;
  const videoTitle = wrapTitle(ctx, match.videoTitle || 'YouTube video', previewWidth);
  const previewY = margin + videoTitle.length * previewTitleLine + 7;
  const statsWidth = previewX - margin - panelGap;
  const statsHeight = 34;
  const statsY = Math.max(match.rank ? 159 : 140, previewY + previewHeight - statsHeight);
  const buildY = statsY + statsHeight + 12;
  const runeRows = Math.max(0, ...match.runePaths.map(path => path.choices.length));
  const runeStep = 25;
  const runeHeight = match.runePaths.length ? 63 + runeRows * runeStep : 62;
  const itemRows = Math.ceil(match.items.length / 2);
  const itemStep = 26;
  const itemsHeight = itemRows ? 43 + itemRows * itemStep : 62;
  const shardsHeight = match.shards.length ? 63 : 0;
  const inventoryHeight = itemsHeight + (shardsHeight ? panelGap + shardsHeight : 0);
  const height = buildY + Math.max(runeHeight, inventoryHeight) + margin;
  canvas.width = width * 2;
  canvas.height = height * 2;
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

  function text(value, x, y, size = 15, { ink = color.text, weight = 500, max = width - x - margin } = {}) {
    ctx.font = `${weight} ${size}px ${shareFont}`;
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
  gradient.addColorStop(1, color.backdrop);
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = '#9b78fa';
  ctx.fillRect(0, 0, width, 4);
  glyph(brand, margin, margin, 28, true);
  text(brand.name, margin + 37, margin + 3, 21, { weight: 700 });

  glyph(match.champion, margin, 62, 48, true);
  if (match.opponent) {
    glyph(match.opponent, margin + 55, 68, 36, true);
    box(margin + 41, 78, 23, 17, '#383052', 5);
    text('VS', margin + 46, 81, 10, { weight: 700 });
  }
  const titleX = margin + (match.opponent ? 105 : 58);
  const detailsRight = previewX - panelGap;
  text(match.title, titleX, 57, 28, { weight: 750, max: detailsRight - titleX });
  let metaX = titleX;
  if (match.role) {
    glyph(match.role, metaX, 94, 17);
    metaX += 22;
  }
  text([match.role?.name, match.patch && `Patch ${match.patch}`].filter(Boolean).join('  ·  '), metaX, 95, 13, { ink: color.muted, max: detailsRight - metaX });
  if (match.rank) {
    glyph(match.rank, titleX, 113, 17);
    text(match.rank.name, titleX + 22, 115, 13, { ink: color.muted, max: detailsRight - titleX - 22 });
  }
  text(match.date, titleX, match.rank ? 135 : 115, 12, { ink: color.muted, max: detailsRight - titleX });

  videoTitle.forEach((line, index) => {
    text(line, previewX, margin + index * previewTitleLine, previewTitleSize, { weight: 700, max: previewWidth });
  });
  box(previewX, previewY, previewWidth, previewHeight, '#3b3352', 10, '#766593');
  if (thumbnail) {
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(previewX + frame, previewY + frame, thumbnailWidth, thumbnailHeight, 7);
    ctx.clip();
    ctx.drawImage(thumbnail, previewX + frame, previewY + frame, thumbnailWidth, thumbnailHeight);
    ctx.restore();
  } else {
    text('Thumbnail unavailable', previewX + 10, previewY + 13, 13, { ink: color.muted });
  }

  box(margin, statsY, statsWidth, statsHeight, color.panel, 8, color.line);
  text(match.kda ? `${match.kda.kills} / ${match.kda.deaths} / ${match.kda.assists} KDA` : 'KDA pending', margin + 12, statsY + 8, 16, { weight: 700, max: 116 });
  if (match.spells.length) {
    text('Summoner spells', margin + 135, statsY + 10, 13, { ink: color.muted });
    const spellWidth = (statsWidth - 252) / 2;
    match.spells.forEach((spell, index) => token(spell, margin + 240 + index * spellWidth, statsY + 6, spellWidth - 6, 22));
  } else {
    text(match.spellNote, margin + 135, statsY + 10, 13, { ink: color.muted });
  }

  box(margin, buildY, runePanelWidth, runeHeight, color.panel, 10, color.line);
  text('Rune page', margin + 12, buildY + 11, 16, { weight: 700 });
  if (match.runePaths.length) {
    const runeColumn = (runePanelWidth - 24) / match.runePaths.length;
    match.runePaths.forEach(({ path, choices }, index) => {
      const x = margin + 12 + index * runeColumn;
      token(path, x, buildY + 34, runeColumn - 8, 20);
      choices.forEach((choice, i) => token(choice, x, buildY + 59 + runeStep * i, runeColumn - 8, 22));
    });
  } else {
    text(match.runeNote, margin + 12, buildY + 36, 13, { ink: color.muted, max: runePanelWidth - 24 });
  }

  box(itemsX, buildY, itemsPanelWidth, itemsHeight, color.panel, 10, color.line);
  text('Finished items and boots', itemsX + 12, buildY + 11, 16, { weight: 700 });
  if (itemRows) {
    const itemColumn = (itemsPanelWidth - 24) / 2;
    match.items.forEach((item, index) => {
      token(item, itemsX + 12 + index % 2 * itemColumn, buildY + 36 + Math.floor(index / 2) * itemStep, itemColumn - 5, 22);
    });
  } else {
    text(match.itemNote, itemsX + 12, buildY + 36, 13, { ink: color.muted, max: itemsPanelWidth - 24 });
  }

  if (shardsHeight) {
    const y = buildY + itemsHeight + panelGap;
    box(itemsX, y, itemsPanelWidth, shardsHeight, color.panel, 10, color.line);
    text('Stat shards', itemsX + 12, y + 9, 15, { ink: color.violet, weight: 700 });
    const shardColumn = (itemsPanelWidth - 24) / match.shards.length;
    match.shards.forEach((shard, index) => token(shard, itemsX + 12 + index * shardColumn, y + 33, shardColumn - 4, 18));
  }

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
