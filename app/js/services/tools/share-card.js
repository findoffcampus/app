/**
 * Render an aggregate result to a shareable image.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * An image, not a PDF. The destination is a WhatsApp group: an image previews
 * inline and gets looked at, a PDF becomes an attachment nobody opens. It is
 * also the cheaper thing to build — a canvas we already control, versus pulling
 * in a PDF library for a worse result.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * Drawn on a canvas rather than screenshotting the DOM, because html2canvas and
 * friends are a large dependency that renders our CSS approximately. This draws
 * exactly what we specify, at a fixed size, in about a millisecond.
 *
 * 1080 × 1350 is the 4:5 portrait that WhatsApp, Instagram and X all show
 * without cropping. A 1:1 square wastes the height this content wants.
 *
 * Nothing identifying goes in unless the student typed it. There is no name
 * field on the calculator and this must not become the reason to add one — a
 * screenshot of somebody's admission chances is not ours to label with a name.
 */

const W = 1080;

/* Height follows the content.
 *
 * A fixed 1080×1350 left a slab of dead black above the footer, and it got
 * worse the less there was to say — a course with no cut-off history on record
 * would have shown a third of an empty card. The layout is measured first and
 * the canvas is cut to fit, clamped so it stays inside the portrait range that
 * WhatsApp and Instagram show without cropping. */
const H_MIN = 940;    // roughly 8:7 — short cards stay tight rather than padded
const H_MAX = 1350;   // 4:5
const FOOTER_H = 168;

/* The Onyx palette, duplicated here as literals on purpose: a canvas cannot
   read CSS custom properties, and resolving them off a detached element at
   draw time is a layout thrash for values that have never changed. */
const C = {
  ground: '#000000',
  surface: '#0A0A0A',
  raised: '#141414',
  line: '#232323',
  text: '#FAFAFA',
  muted: '#8A8A8A',
  faint: '#5A5A5A',
  gold: '#E8D9A8',
  goldDim: '#B8AC84',
  success: '#5CC08D',
  warning: '#E0A93B',
  danger: '#F2635C',
};

const BAND_COLOUR = {
  Strong: C.success,
  Likely: C.success,
  Borderline: C.warning,
  Behind: C.danger,
  'Well behind': C.danger,
};

const font = (size, weight = 400) =>
  `${weight} ${size}px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`;

/** Wrap text to a width, returning the y the caller should continue from. */
function wrap(ctx, text, x, y, maxWidth, lineHeight) {
  const words = String(text).split(/\s+/);
  let line = '';
  let cursor = y;

  for (const word of words) {
    const attempt = line ? `${line} ${word}` : word;
    if (ctx.measureText(attempt).width > maxWidth && line) {
      ctx.fillText(line, x, cursor);
      cursor += lineHeight;
      line = word;
    } else {
      line = attempt;
    }
  }
  if (line) { ctx.fillText(line, x, cursor); cursor += lineHeight; }
  return cursor;
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/**
 * @param {{
 *   course: string, state: string,
 *   result: object,            // from computeAggregate()
 *   history: object|null,      // from historyFor()
 *   chance: object|null,       // from chanceOf()
 *   needed: object|null,       // from postUtmeNeededFor()
 *   tried: number|null         // the slider position, when there is no real score
 * }} data
 * @returns {HTMLCanvasElement}
 */
export function drawResultCard(data) {
  // Pass one measures, pass two draws at the height pass one asked for. The
  // body is identical either way, so the two can never drift apart.
  const probe = document.createElement('canvas');
  probe.width = W;
  probe.height = H_MAX;
  const contentEnd = renderBody(probe.getContext('2d'), data, H_MAX);

  const height = Math.min(H_MAX, Math.max(H_MIN, Math.round(contentEnd + FOOTER_H)));

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = height;
  renderBody(canvas.getContext('2d'), data, height);
  return canvas;
}

/**
 * Draw everything except the footer, and return the y the content ended at.
 * The footer is positioned off the canvas height, so it lands correctly at
 * whatever height pass two chose.
 */
function renderBody(ctx, data, H) {
  const { course, state, result, history, chance, needed, tried } = data;

  const PAD = 72;
  const INNER = W - PAD * 2;

  ctx.fillStyle = C.ground;
  ctx.fillRect(0, 0, W, H);
  ctx.textBaseline = 'top';
  ctx.textAlign = 'left';

  /* ---- masthead ---- */
  ctx.fillStyle = C.gold;
  ctx.font = font(30, 700);
  ctx.textBaseline = 'top';
  ctx.fillText('FindOffCampus', PAD, 64);

  ctx.fillStyle = C.faint;
  ctx.font = font(24, 500);
  ctx.textAlign = 'right';
  ctx.fillText('OAU aggregate', W - PAD, 68);
  ctx.textAlign = 'left';

  ctx.strokeStyle = C.line;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(PAD, 122);
  ctx.lineTo(W - PAD, 122);
  ctx.stroke();

  /* ---- course + state ---- */
  let y = 168;
  ctx.fillStyle = C.text;
  ctx.font = font(46, 700);
  y = wrap(ctx, course, PAD, y, INNER, 58);

  ctx.fillStyle = C.muted;
  ctx.font = font(26, 500);
  const trackLine = chance?.trackLabel ?? (state ? `${state} — merit` : 'Merit');
  ctx.fillText(trackLine, PAD, y + 6);
  y += 62;

  /* ---- hero ---- */
  const heroH = 230;
  const heroTop = y + 14;

  const heroIsScore = result.aggregate !== null;
  const heroAccent = heroIsScore && chance
    ? (BAND_COLOUR[chance.band] ?? C.gold)
    : C.gold;

  ctx.fillStyle = C.surface;
  roundRect(ctx, PAD, heroTop, INNER, heroH, 28);
  ctx.fill();
  ctx.strokeStyle = heroAccent;
  ctx.lineWidth = 2;
  roundRect(ctx, PAD, heroTop, INNER, heroH, 28);
  ctx.stroke();

  const hx = PAD + 44;
  let hy = heroTop + 40;

  if (heroIsScore) {
    ctx.fillStyle = heroAccent;
    ctx.font = font(112, 700);
    ctx.fillText(result.aggregate.toFixed(2), hx, hy);

    ctx.fillStyle = C.muted;
    ctx.font = font(26, 500);
    ctx.fillText('Aggregate, out of 100', hx, hy + 128);
  } else if (needed?.status === 'reachable') {
    ctx.fillStyle = C.gold;
    ctx.font = font(112, 700);
    const big = String(needed.needed);
    ctx.fillText(big, hx, hy);
    const bigW = ctx.measureText(big).width;
    ctx.fillStyle = C.goldDim;
    ctx.font = font(48, 700);
    ctx.fillText(' / 40', hx + bigW, hy + 56);

    ctx.fillStyle = C.muted;
    ctx.font = font(26, 500);
    wrap(ctx, 'What I need in Post-UTME to reach the cut-off',
         hx, hy + 128, INNER - 88, 34);
  } else if (needed?.status === 'already') {
    ctx.fillStyle = C.success;
    ctx.font = font(66, 700);
    ctx.fillText('Already above it', hx, hy + 20);
    ctx.fillStyle = C.muted;
    ctx.font = font(26, 500);
    wrap(ctx, 'UTME and O’level alone clear the cut-off', hx, hy + 110, INNER - 88, 34);
  } else {
    ctx.fillStyle = C.gold;
    ctx.font = font(112, 700);
    ctx.fillText(result.secured.toFixed(2), hx, hy);
    ctx.fillStyle = C.muted;
    ctx.font = font(26, 500);
    ctx.fillText('Banked so far, out of 60', hx, hy + 128);
  }

  y = heroTop + heroH + 46;

  /* ---- breakdown ---- */
  const shownPost = result.postUtme !== null
    ? result.postUtme
    : (typeof tried === 'number' ? tried : null);

  const rows = [
    ['UTME ÷ 8', result.jamb, 50],
    ['O’level ÷ 5', result.olevel, 10],
    ['Post-UTME', shownPost, 40],
  ];

  ctx.font = font(28, 500);
  for (const [label, value, max] of rows) {
    ctx.fillStyle = C.muted;
    ctx.fillText(label, PAD, y);

    ctx.textAlign = 'right';
    ctx.fillStyle = value === null ? C.faint : C.text;
    ctx.font = font(28, 700);
    const shown = value === null ? '—' : value.toFixed(2);
    ctx.fillText(shown, W - PAD - 74, y);

    ctx.fillStyle = C.faint;
    ctx.font = font(28, 400);
    ctx.fillText(`/ ${max}`, W - PAD, y);
    ctx.textAlign = 'left';
    ctx.font = font(28, 500);

    y += 30;
    ctx.strokeStyle = '#171717';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(PAD, y);
    ctx.lineTo(W - PAD, y);
    ctx.stroke();
    y += 26;
  }

  /* ---- cut-off comparison ---- */
  y += 20;
  if (history?.latest) {
    ctx.fillStyle = C.faint;
    ctx.font = font(24, 600);
    ctx.fillText('CUT-OFF HISTORY', PAD, y);
    y += 44;

    for (const row of history.rows.slice(0, 3)) {
      ctx.fillStyle = C.muted;
      ctx.font = font(28, 500);
      ctx.fillText(row.label, PAD, y);

      ctx.textAlign = 'right';
      ctx.fillStyle = row.target ? C.gold : C.faint;
      ctx.font = font(28, 700);
      ctx.fillText(row.target ? String(row.target.value) : 'no data', W - PAD, y);
      ctx.textAlign = 'left';
      y += 46;
    }
  }

  /* ---- chance ---- */
  if (chance) {
    y += 12;
    const boxH = 132;
    const accent = BAND_COLOUR[chance.band] ?? C.muted;

    ctx.fillStyle = C.raised;
    roundRect(ctx, PAD, y, INNER, boxH, 22);
    ctx.fill();

    // The band colour as a left edge, the same way the app carries it.
    ctx.fillStyle = accent;
    roundRect(ctx, PAD, y, 8, boxH, 4);
    ctx.fill();

    ctx.fillStyle = C.text;
    ctx.font = font(52, 700);
    ctx.fillText(`${chance.pct}%`, PAD + 40, y + 28);

    const pctW = ctx.measureText(`${chance.pct}%`).width;
    ctx.fillStyle = accent;
    ctx.font = font(28, 600);
    ctx.fillText(chance.band, PAD + 40 + pctW + 22, y + 46);

    ctx.fillStyle = C.muted;
    ctx.font = font(24, 400);
    const side = chance.margin >= 0 ? 'above' : 'below';
    ctx.fillText(
      `${Math.abs(chance.margin).toFixed(2)} ${side} the ${chance.sessionLabel} cut-off`,
      PAD + 40, y + 92,
    );

    y += boxH;
  }

  /* ---- footer ---- */
  ctx.strokeStyle = C.line;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(PAD, H - 118);
  ctx.lineTo(W - PAD, H - 118);
  ctx.stroke();

  ctx.fillStyle = C.gold;
  ctx.font = font(28, 700);
  ctx.fillText('Check yours free', PAD, H - 92);

  ctx.fillStyle = C.faint;
  ctx.font = font(24, 500);
  ctx.textAlign = 'right';
  ctx.fillText(location.host || 'findoffcampus', W - PAD, H - 90);
  ctx.textAlign = 'left';

  ctx.fillStyle = C.faint;
  ctx.font = font(19, 400);
  ctx.fillText(
    'Estimate from published OAU cut-offs. Not an admission decision.',
    PAD, H - 52,
  );

  return y;
}

const toBlob = (canvas) => new Promise((resolve) => {
  canvas.toBlob(resolve, 'image/png');
});

/**
 * Share the card, or save it when sharing is not available.
 *
 * The share sheet is tried first and only where the browser says it can
 * actually take THIS file — `canShare({ files })` is the check that matters,
 * since Chrome on desktop has `navigator.share` but refuses files, and calling
 * it anyway throws in front of the user.
 *
 * @returns {Promise<'shared'|'saved'|'cancelled'>}
 */
export async function shareResultCard(data, filename = 'oau-aggregate.png') {
  const canvas = drawResultCard(data);
  const blob = await toBlob(canvas);
  if (!blob) throw new Error('Could not render the image.');

  const file = new File([blob], filename, { type: 'image/png' });

  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      return 'shared';
    } catch (err) {
      // The user dismissing the sheet is not a failure and must not surface
      // as an error toast.
      if (err?.name === 'AbortError') return 'cancelled';
      // Anything else: fall through and save instead of dead-ending.
    }
  }

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return 'saved';
}
