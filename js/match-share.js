
const shareFont = 'Segoe UI, sans-serif';
const brand = { name: 'Pekinpedia', icon: 'assets/channel-avatar.webp' };
export const tipTopics = { laning: 'Laning', gameplan: 'Game plan', mechanics: 'Mechanics' };
const color = {
  text: '#f1efff', muted: '#b9b8d5', line: '#474467',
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

function wrapText(ctx, value, width) {
  const lines = [];
  let line = '';
  for (const word of value.trim().split(/\s+/u)) {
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
  const runeColumns = match.runeBoard ? [...match.runeBoard.paths, { rows: match.runeBoard.shards }] : [];
  const sources = new Set([
    brand, match.champion, match.opponent, match.role, match.rank, match.thumbnail,
    ...match.spells, ...match.items,
    ...runeColumns.flatMap(({ path, rows }) => [path, ...rows.flat().map(slot => slot.metadata)]),
  ].map(imageSource).filter(Boolean));
  const images = new Map(await Promise.all([...sources].map(async source => [source, await loadImage(source)])));

  const width = 768;
  const margin = 20;
  const panelGap = 10;
  const runePanelWidth = 448;
  const itemsX = margin + runePanelWidth + panelGap;
  const itemsPanelWidth = width - itemsX - margin;
  const frame = 3;
  const thumbnailWidth = 204;
  const thumbnailHeight = 115;
  const thumbnail = images.get(imageSource(match.thumbnail));
  const previewWidth = thumbnailWidth + 2 * frame;
  const previewHeight = thumbnail ? thumbnailHeight + 2 * frame : 42;
  const previewX = width - margin - previewWidth;
  const previewTitleWidth = 400;
  const previewTitleSize = 14;
  const previewTitleLine = 17;
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  ctx.font = `700 ${previewTitleSize}px ${shareFont}`;
  const videoTitle = wrapText(ctx, match.videoTitle || 'YouTube video', previewTitleWidth);
  const matchupOffset = Math.max(0, videoTitle.length - 2) * previewTitleLine;
  const previewY = margin + videoTitle.length * previewTitleLine + 7;
  const statsWidth = match.spells.length ? 202 : 322;
  const statsHeight = 34;
  const statsY = (match.rank ? 159 : 140) + matchupOffset;
  const buildY = statsY + statsHeight + 12;
  const itemsY = Math.max(buildY, previewY + previewHeight + 12);
  const runeRows = Math.max(0, ...runeColumns.map(column => column.rows.length));
  const runeStep = 31;
  const runeHeight = runeRows ? 59 + runeRows * runeStep : 62;
  const orderedItems = Boolean(match.orderedItems && match.items.length);
  const itemRows = orderedItems ? match.items.length : Math.ceil(match.items.length / 2);
  const itemStep = orderedItems ? 34 : 26;
  const itemsHeight = itemRows ? 43 + itemRows * itemStep : 62;
  const buildBottom = Math.max(buildY + runeHeight, itemsY + itemsHeight);
  const tipsY = buildBottom + panelGap;
  const tipSize = 14;
  const tipLine = 18;
  const tipGap = 6;
  const tipTextX = margin + 110;
  const tipTextWidth = width - margin - 12 - tipTextX;
  ctx.font = `500 ${tipSize}px ${shareFont}`;
  const tips = (match.tips ?? []).map(({ topic, text }) => ({
    label: tipTopics[topic], lines: wrapText(ctx, text, tipTextWidth),
  }));
  const tipRowsHeight = tips.reduce((sum, tip) => sum + tip.lines.length * tipLine + tipGap, 0);
  const tipsHeight = 36 + tipRowsHeight - tipGap + 12;
  const height = (tips.length ? tipsY + tipsHeight : buildBottom) + margin;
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

  function glyph(asset, x, y, size, round = false, background = '#292b48') {
    const image = images.get(imageSource(asset));
    const radius = round ? size / 2 : 6;
    box(x, y, size, size, background, radius);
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

  function runeRow(row, center, y, size) {
    const diameter = size + 4;
    const step = diameter + 4;
    const left = center - ((row.length - 1) * step + diameter) / 2;
    row.forEach(({ metadata, active }, index) => {
      const x = left + index * step;
      ctx.save();
      if (active) {
        box(x, y, diameter, diameter, '#50412b', diameter / 2, '#d3bd82');
      } else {
        ctx.globalAlpha = .53;
        ctx.filter = 'saturate(.5)';
      }
      glyph(metadata, x + 2, y + 2, size, true, '#121424');
      ctx.restore();
    });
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

  ctx.save();
  ctx.translate(0, matchupOffset);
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

  ctx.restore();

  ctx.save();
  ctx.textAlign = 'right';
  videoTitle.forEach((line, index) => {
    text(line, width - margin, margin + index * previewTitleLine, previewTitleSize, { weight: 700, max: previewTitleWidth });
  });
  ctx.restore();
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
    match.spells.forEach((spell, index) => glyph(spell, margin + 133 + index * 29, statsY + 6, 22));
  } else {
    text(match.spellNote, margin + 135, statsY + 10, 13, { ink: color.muted, max: statsWidth - 147 });
  }

  const runeBackground = ctx.createRadialGradient(margin + 85, buildY + 18, 4, margin + 85, buildY + 18, 306);
  runeBackground.addColorStop(0, '#363041');
  runeBackground.addColorStop(1, '#111423');
  box(margin, buildY, runePanelWidth, runeHeight, runeBackground, 10, '#40384b');
  text('Rune page', margin + 12, buildY + 11, 16, { weight: 700 });
  if (runeColumns.length) {
    const shares = runeColumns.map(({ path, secondary }) => path ? (secondary ? 1 : 1.16) : .88);
    const unit = (runePanelWidth - 24) / shares.reduce((sum, share) => sum + share, 0);
    let x = margin + 12;
    runeColumns.forEach(({ path, secondary, rows }, index) => {
      const columnWidth = shares[index] * unit;
      const headingX = x + (index ? 10 : 0);
      if (index) {
        ctx.fillStyle = '#454052';
        ctx.fillRect(x, buildY + 32, 1, runeHeight - 44);
      }
      if (path) glyph(path, headingX, buildY + 32, 17, true, '#121424');
      text(path?.name || 'Stat shards', headingX + (path ? 22 : 0), buildY + 34, 13, {
        ink: '#e4d8af', weight: 700, max: x + columnWidth - headingX - (path ? 25 : 3),
      });
      rows.forEach((row, rowIndex) => {
        const keystone = path && !secondary && rowIndex === 0;
        const size = path ? (keystone ? 26 : row.length > 3 ? 22 : 24) : 18;
        const y = buildY + 53 + rowIndex * runeStep + (runeStep - size - 4) / 2;
        runeRow(row, x + columnWidth / 2, y, size);
      });
      x += columnWidth;
    });
  } else {
    text(match.runeNote, margin + 12, buildY + 36, 13, { ink: color.muted, max: runePanelWidth - 24 });
  }

  box(itemsX, itemsY, itemsPanelWidth, itemsHeight, color.panel, 10, color.line);
  text(orderedItems ? 'Item completion order' : 'Finished items and boots', itemsX + 12, itemsY + 11, 16, { weight: 700 });
  if (orderedItems) {
    match.items.forEach((item, index) => {
      const x = itemsX + 12;
      const y = itemsY + 36 + index * itemStep;
      token(item, x, y, itemsPanelWidth - 24, 22);
      if (index < match.items.length - 1) {
        // Connect each completed item to the following one in the verified sequence.
        ctx.strokeStyle = color.muted;
        ctx.lineWidth = 1.3;
        ctx.beginPath();
        ctx.moveTo(x + 11, y + 23);
        ctx.lineTo(x + 11, y + 31);
        ctx.moveTo(x + 8, y + 28);
        ctx.lineTo(x + 11, y + 31);
        ctx.lineTo(x + 14, y + 28);
        ctx.stroke();
      }
    });
  } else if (itemRows) {
    const itemColumn = (itemsPanelWidth - 24) / 2;
    match.items.forEach((item, index) => {
      token(item, itemsX + 12 + index % 2 * itemColumn, itemsY + 36 + Math.floor(index / 2) * itemStep, itemColumn - 5, 22);
    });
  } else {
    text(match.itemNote, itemsX + 12, itemsY + 36, 13, { ink: color.muted, max: itemsPanelWidth - 24 });
  }

  if (tips.length) {
    ctx.lineWidth = 1;
    box(margin, tipsY, width - 2 * margin, tipsHeight, color.panel, 10, color.line);
    text('PekinWoof’s tips', margin + 12, tipsY + 11, 16, { weight: 700 });
    let y = tipsY + 36;
    for (const { label, lines } of tips) {
      box(margin + 13, y + 5, 6, 6, '#b59aff', 3);
      text(label, margin + 26, y, tipSize, { weight: 700, ink: '#e4d8af', max: 76 });
      for (const line of lines) {
        text(line, tipTextX, y, tipSize, { max: tipTextWidth });
        y += tipLine;
      }
      y += tipGap;
    }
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
