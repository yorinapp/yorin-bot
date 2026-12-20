/**
 * Generated images: giveaway banners (Yorin and a Nitro-style preset), numbered poll option images and the final
 * poll results. Built as SVG (pure functions, unit-tested) and rendered to PNG with resvg and the bundled
 * fonts in fonts/ (Outfit and Inter, SIL OFL), so the output looks the same on every host, including Alpine.
 * All artwork is original: shapes, gradients and text only, no third-party logos.
 */
import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Resvg } from '@resvg/resvg-js';

const fontDir = fileURLToPath(new URL('../fonts/', import.meta.url));
const fontFiles = readdirSync(fontDir)
  .filter((f) => /\.(ttf|otf)$/i.test(f))
  .map((f) => fontDir + f);

/** SVG → PNG bytes. */
/** SVG → PNG bytes, optionally scaled to `width` px. */
export function renderPng(svg: string, width?: number): Buffer {
  const resvg = new Resvg(svg, { font: { fontFiles, loadSystemFonts: false, defaultFontFamily: 'Inter' }, fitTo: width ? { mode: 'width', value: width } : { mode: 'original' } });
  return resvg.render().asPng();
}

/** Discord's upload limit is 10 MB: renders smaller (down to half width) until the PNG fits under `maxBytes`. */
export function renderPngUnder(svg: string, width: number, maxBytes = 9_500_000): Buffer {
  let png = renderPng(svg, width);
  for (let w = Math.round(width * 0.8); png.byteLength > maxBytes && w >= width / 2; w = Math.round(w * 0.8)) png = renderPng(svg, w);
  return png;
}

// ---------- text helpers ----------

/** Removes what the fonts cannot draw (emoji, Discord custom emoji, Markdown marks) and escapes for SVG. */
export function clean(text: string): string {
  return text
    .replace(/<a?:\w+:\d+>/g, '')
    .replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}\u{20E3}]/gu, '')
    .replace(/[*_~`]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export const esc = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

/** Rough advance width in em for bold display type; good enough to wrap and size headlines. */
function charWidth(c: string): number {
  if (c === ' ') return 0.26;
  if (/[iljtfrI1.,:;'!|()[\]]/.test(c)) return 0.3;
  if (/[mwMW@]/.test(c)) return 0.86;
  if (/[A-Z]/.test(c)) return 0.66;
  if (/[0-9]/.test(c)) return 0.58;
  if (/[　-鿿가-힯]/.test(c)) return 1;
  return 0.55;
}
export const textWidth = (text: string, size: number) => [...text].reduce((w, c) => w + charWidth(c), 0) * size;

/** Splits text into lines no wider than `max` px at `size`. A single long word is kept whole (and cut later). */
export function wrap(text: string, size: number, max: number): string[] {
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(' ')) {
    // Lone separators ("·", "-", "+") stay at the end of the line before, never start one.
    if (line && /^[\p{P}\p{S}]+$/u.test(word)) {
      line = `${line} ${word}`;
      continue;
    }
    const next = line ? `${line} ${word}` : word;
    if (line && textWidth(next, size) > max) {
      lines.push(line);
      line = word;
    } else line = next;
  }
  if (line) lines.push(line);
  return lines;
}

/** Cuts one line to fit `max` px, with an ellipsis. */
export function fitLine(text: string, size: number, max: number): string {
  if (textWidth(text, size) <= max) return text;
  let out = text;
  while (out.length > 1 && textWidth(`${out}…`, size) > max) out = out.slice(0, -1);
  return `${out.trimEnd()}…`;
}

/** The biggest size (from `sizes`) at which the text fits in `maxLines` lines of `max` px; the last line is cut if needed. */
export function fitText(text: string, max: number, maxLines: number, sizes: number[]): { size: number; lines: string[] } {
  for (const size of sizes) {
    const lines = wrap(text, size, max);
    if (lines.length <= maxLines && lines.every((l) => textWidth(l, size) <= max)) return { size, lines };
  }
  const size = sizes[sizes.length - 1]!;
  const lines = wrap(text, size, max);
  const kept = lines.slice(0, maxLines);
  kept[kept.length - 1] = fitLine(lines.slice(maxLines - 1).join(' '), size, max);
  return { size, lines: kept };
}

/** A deterministic 0..1 generator from a string, so the same prize always gets the same star field. */
function seeded(seed: string) {
  let h = 2166136261;
  for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
}

const sparkle = (x: number, y: number, r: number, fill: string, opacity = 1) =>
  `<path d="M${x} ${y - r} Q${x} ${y} ${x + r} ${y} Q${x} ${y} ${x} ${y + r} Q${x} ${y} ${x - r} ${y} Q${x} ${y} ${x} ${y - r}Z" fill="${fill}" opacity="${opacity}"/>`;

function stars(seed: string, area: { x: number; y: number; w: number; h: number }, count: number, fill = '#FFFFFF') {
  const rnd = seeded(seed);
  let out = '';
  for (let n = 0; n < count; n++) {
    const x = (area.x + rnd() * area.w).toFixed(1);
    const y = (area.y + rnd() * area.h).toFixed(1);
    out += `<circle cx="${x}" cy="${y}" r="${(0.8 + rnd() * 1.8).toFixed(2)}" fill="${fill}" opacity="${(0.25 + rnd() * 0.55).toFixed(2)}"/>`;
  }
  return out;
}

const font = {
  display: `font-family="Outfit" font-weight="800"`,
  displaySemi: `font-family="Outfit" font-weight="600"`,
  body: `font-family="Inter" font-weight="500"`,
  bold: `font-family="Inter" font-weight="700"`,
};

// ---------- giveaway banner ----------

export type BannerStyle = 'yorin' | 'nitro';

export type BannerInput = {
  prize: string;
  winners: number;
  endsAt: number;
  style: BannerStyle;
  /** The staff's image as a data: URI with its size, shown framed on the right. */
  image?: { href: string; width: number; height: number };
  /** Nitro preset: the length shown in the emblem, e.g. { amount: '1', unit: 'MONTH' }. */
  length?: { amount: string; unit: string };
};

/** "Discord Nitro 3 months" → { amount: '3', unit: 'MONTHS' }; defaults to one month. */
export function nitroLength(prize: string): { amount: string; unit: string } {
  const m = /(\d+)\s*(month|mo|year|yr|week|day)s?\b/i.exec(prize);
  if (!m) return { amount: '1', unit: 'MONTH' };
  const unit = { month: 'MONTH', mo: 'MONTH', year: 'YEAR', yr: 'YEAR', week: 'WEEK', day: 'DAY' }[m[2]!.toLowerCase()]!;
  return { amount: m[1]!, unit: m[1] === '1' ? unit : `${unit}S` };
}

export const isNitro = (prize: string) => /\bnitro\b/i.test(prize);

const endDate = (at: number) =>
  new Date(at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).toUpperCase();

const palettes = {
  yorin: {
    bg: ['#0B0C26', '#1E1F55', '#2A1F4F'],
    glowA: '#7C83FF',
    glowB: '#FFC27A',
    pillFill: '#FFC27A',
    pillText: '#1A1433',
    title: '#FFF8EA',
    sub: '#F3EAD3',
    accent: '#FFC27A',
  },
  nitro: {
    bg: ['#2B1A8F', '#6C3BF0', '#2F6BFF'],
    glowA: '#FF7AE6',
    glowB: '#5CE1FF',
    pillFill: '#FFFFFF',
    pillText: '#4B2BD6',
    title: '#FFFFFF',
    sub: '#EDE7FF',
    accent: '#FF9BEF',
  },
} as const;

function giftBox(cx: number, cy: number) {
  const x = cx - 115;
  return `
  <ellipse cx="${cx}" cy="${cy + 168}" rx="150" ry="18" fill="#000" opacity="0.28"/>
  <rect x="${x + 15}" y="${cy - 10}" width="200" height="170" rx="18" fill="url(#boxBody)"/>
  <rect x="${x}" y="${cy - 68}" width="230" height="66" rx="16" fill="url(#boxLid)"/>
  <rect x="${cx - 17}" y="${cy - 68}" width="34" height="228" fill="url(#ribbon)"/>
  <rect x="${x + 15}" y="${cy - 2}" width="200" height="10" fill="#000" opacity="0.12"/>
  <path d="M${cx} ${cy - 70} C ${cx - 30} ${cy - 150}, ${cx - 120} ${cy - 120}, ${cx - 70} ${cy - 78} C ${cx - 48} ${cy - 62}, ${cx - 16} ${cy - 66}, ${cx} ${cy - 70}Z" fill="url(#ribbon)"/>
  <path d="M${cx} ${cy - 70} C ${cx + 30} ${cy - 150}, ${cx + 120} ${cy - 120}, ${cx + 70} ${cy - 78} C ${cx + 48} ${cy - 62}, ${cx + 16} ${cy - 66}, ${cx} ${cy - 70}Z" fill="url(#ribbon)"/>
  <circle cx="${cx}" cy="${cy - 70}" r="17" fill="#9AA0FF"/>
  ${sparkle(cx - 150, cy - 110, 18, '#FFE2B0')}
  ${sparkle(cx + 160, cy - 40, 12, '#FFFFFF', 0.85)}
  ${sparkle(cx + 120, cy + 150, 9, '#FFE2B0', 0.8)}`;
}

function nitroEmblem(cx: number, cy: number, length: { amount: string; unit: string }) {
  const amountSize = length.amount.length > 1 ? 120 : 150;
  return `
  <ellipse cx="${cx}" cy="${cy}" rx="205" ry="62" fill="none" stroke="#FFFFFF" stroke-opacity="0.35" stroke-width="3" transform="rotate(-18 ${cx} ${cy})"/>
  <circle cx="${cx}" cy="${cy}" r="150" fill="url(#orb)"/>
  <circle cx="${cx}" cy="${cy}" r="150" fill="none" stroke="url(#orbRing)" stroke-width="8"/>
  <circle cx="${cx}" cy="${cy}" r="124" fill="none" stroke="#FFFFFF" stroke-opacity="0.18" stroke-width="2"/>
  <path d="M ${cx - 205} ${cy} A 205 62 0 0 0 ${cx + 205} ${cy}" fill="none" stroke="#FFFFFF" stroke-opacity="0.75" stroke-width="4" transform="rotate(-18 ${cx} ${cy})"/>
  <circle cx="${cx + 188}" cy="${cy - 88}" r="13" fill="#5CE1FF"/>
  <text x="${cx}" y="${cy + 30}" text-anchor="middle" ${font.display} font-size="${amountSize}" fill="#FFFFFF">${esc(length.amount)}</text>
  <text x="${cx}" y="${cy + 78}" text-anchor="middle" ${font.bold} font-size="26" letter-spacing="8" fill="#FFFFFF" opacity="0.92">${esc(length.unit)}</text>
  ${sparkle(cx - 170, cy - 120, 22, '#FFFFFF')}
  ${sparkle(cx + 150, cy + 135, 14, '#FFD6F8', 0.9)}
  ${sparkle(cx - 130, cy + 150, 9, '#BDF3FF', 0.9)}`;
}

/** The staff's image in a rounded frame centred on (cx, cy), shaped to the image (at most 400×360). */
function framedImage(cx: number, cy: number, image: { href: string; width: number; height: number }, accent: string) {
  const aspect = image.width > 0 && image.height > 0 ? image.width / image.height : 1;
  const [w, h] = aspect >= 400 / 360 ? [400, Math.max(200, Math.round(400 / aspect))] : [Math.max(220, Math.round(360 * aspect)), 360];
  const x = Math.round(cx - w / 2);
  const y = Math.round(cy - h / 2);
  return `
  <rect x="${x - 6}" y="${y + 14}" width="${w + 12}" height="${h}" rx="34" fill="#000" opacity="0.3"/>
  <clipPath id="imgClip"><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="30"/></clipPath>
  <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="30" fill="#0B0C26"/>
  <image href="${esc(image.href)}" x="${x}" y="${y}" width="${w}" height="${h}" preserveAspectRatio="xMidYMid slice" clip-path="url(#imgClip)"/>
  <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="30" fill="none" stroke="${accent}" stroke-opacity="0.8" stroke-width="4"/>
  ${sparkle(x - 8, y + 14, 20, '#FFFFFF', 0.95)}
  ${sparkle(x + w + 4, y + h - 30, 13, accent, 0.9)}`;
}

/** The giveaway card: 1200×480, prize big on the left, art or the staff's image on the right. */
export function giveawayBannerSvg(input: BannerInput): string {
  const p = palettes[input.style];
  const W = 1200;
  const H = 480;
  const prize = clean(input.prize) || 'Giveaway';
  const length = input.length ?? nitroLength(prize);
  // The Nitro emblem shows the length, so the headline drops it ("Discord Nitro · 1 month" → "Discord Nitro").
  const headline = (input.style === 'nitro' && !input.image ? prize.replace(/[\s·|,:–—-]*\(?\d+\s*(months?|mo|years?|yr|weeks?|days?)\)?\s*$/i, '') : prize) || prize;
  const { size, lines } = fitText(headline, 610, 2, [92, 84, 76, 68, 60, 54, 48, 44]);
  const lineHeight = Math.round(size * 1.02);
  const blockTop = 248 - ((lines.length - 1) * lineHeight) / 2;
  const title = lines
    .map((l, n) => `<text x="72" y="${Math.round(blockTop + n * lineHeight)}" ${font.display} font-size="${size}" fill="${p.title}">${esc(l)}</text>`)
    .join('');
  const winners = `${input.winners} WINNER${input.winners === 1 ? '' : 'S'}`;
  const subY = Math.round(blockTop + (lines.length - 1) * lineHeight + 62);
  const right = input.image
    ? framedImage(960, 240, input.image, p.accent)
    : input.style === 'nitro'
      ? nitroEmblem(960, 236, length)
      : giftBox(960, 250);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="${p.bg[0]}"/><stop offset="0.55" stop-color="${p.bg[1]}"/><stop offset="1" stop-color="${p.bg[2]}"/>
    </linearGradient>
    <radialGradient id="glowA" cx="0.5" cy="0.5" r="0.5"><stop offset="0" stop-color="${p.glowA}" stop-opacity="0.55"/><stop offset="1" stop-color="${p.glowA}" stop-opacity="0"/></radialGradient>
    <radialGradient id="glowB" cx="0.5" cy="0.5" r="0.5"><stop offset="0" stop-color="${p.glowB}" stop-opacity="0.38"/><stop offset="1" stop-color="${p.glowB}" stop-opacity="0"/></radialGradient>
    <linearGradient id="boxBody" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FFC27A"/><stop offset="1" stop-color="#E9893F"/></linearGradient>
    <linearGradient id="boxLid" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FFE2B0"/><stop offset="1" stop-color="#FFB45E"/></linearGradient>
    <linearGradient id="ribbon" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#9AA0FF"/><stop offset="1" stop-color="#5B5FE0"/></linearGradient>
    <radialGradient id="orb" cx="0.35" cy="0.3" r="0.8"><stop offset="0" stop-color="#B78CFF"/><stop offset="0.6" stop-color="#6A3BF2"/><stop offset="1" stop-color="#3A1FB8"/></radialGradient>
    <linearGradient id="orbRing" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#FFFFFF"/><stop offset="0.5" stop-color="#FF9BEF"/><stop offset="1" stop-color="#5CE1FF"/></linearGradient>
    <linearGradient id="sheen" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FFFFFF" stop-opacity="0.08"/><stop offset="1" stop-color="#FFFFFF" stop-opacity="0"/></linearGradient>
  </defs>
  <rect width="${W}" height="${H}" fill="url(#bg)"/>
  <circle cx="1010" cy="120" r="360" fill="url(#glowA)"/>
  <circle cx="120" cy="470" r="330" fill="url(#glowB)"/>
  ${stars(prize, { x: 0, y: 0, w: W, h: H }, 70)}
  <rect width="${W}" height="${H / 2}" fill="url(#sheen)"/>
  <rect x="72" y="60" width="196" height="46" rx="23" fill="${p.pillFill}"/>
  ${sparkle(98, 83, 11, p.pillText)}
  <text x="118" y="91" ${font.bold} font-size="20" letter-spacing="4" fill="${p.pillText}">GIVEAWAY</text>
  ${title}
  <text x="72" y="${subY}" ${font.bold} font-size="24" letter-spacing="3" fill="${p.sub}" opacity="0.9">${winners}<tspan fill="${p.accent}" dx="14">•</tspan><tspan dx="14">ENDS ${endDate(input.endsAt)}</tspan></text>
  <text x="72" y="430" ${font.bold} font-size="18" letter-spacing="6" fill="${p.sub}" opacity="0.55">YORIN · PRESS JOIN TO ENTER</text>
  ${right}
</svg>`;
}

// ---------- poll images ----------

export type PollImage = { href: string; width: number; height: number };

/**
 * One option image at full size (at most 1600 px wide) with its number and option name in a badge in the top-left
 * corner, so a gallery of separate attachments still reads as 1, 2, 3.
 */
export function numberedImageSvg(img: PollImage, n: number, label: string): string {
  const w0 = img.width > 0 ? img.width : 1200;
  const h0 = img.height > 0 ? img.height : 800;
  const scale = Math.min(1, 1600 / w0);
  const W = Math.round(w0 * scale);
  const H = Math.round(h0 * scale);
  const u = Math.max(0.6, Math.min(1.6, Math.min(W, H * 2) / 1000));
  const r = Math.round(30 * u);
  const m = Math.round(22 * u);
  const fs = Math.round(28 * u);
  const text = fitLine(clean(label), fs, Math.max(0, W * 0.6 - r * 2));
  const pillW = text ? Math.round(r * 2 + 22 * u + textWidth(text, fs) + 26 * u) : r * 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <image href="${esc(img.href)}" x="0" y="0" width="${W}" height="${H}" preserveAspectRatio="xMidYMid meet"/>
  <rect x="${m}" y="${m}" width="${pillW}" height="${r * 2}" rx="${r}" fill="#0B0C26" fill-opacity="0.82" stroke="#FFC27A" stroke-opacity="0.9" stroke-width="${Math.max(2, Math.round(2 * u))}"/>
  <circle cx="${m + r}" cy="${m + r}" r="${r - Math.round(4 * u)}" fill="#FFC27A"/>
  <text x="${m + r}" y="${m + r + Math.round(fs * 0.36)}" text-anchor="middle" ${font.display} font-size="${fs}" fill="#1A1433">${n + 1}</text>
  ${text ? `<text x="${m + r * 2 + Math.round(12 * u)}" y="${m + r + Math.round(fs * 0.36)}" ${font.bold} font-size="${fs}" fill="#FFF8EA">${esc(text)}</text>` : ''}
</svg>`;
}

/**
 * The winner card posted when a poll ends: the winning option's own image, large (at most 1600 wide), under a gold
 * "WINNER · 2 · Compact dock" badge with its votes and share, on the Yorin night background.
 */
export function winnerCardSvg(img: PollImage, n: number, label: string, votes: number, pct: number): { svg: string; width: number } {
  const W = 1600;
  const pad = 40;
  const headH = 128;
  const iw = W - pad * 2;
  const aspect = img.width > 0 && img.height > 0 ? img.width / img.height : 1.5;
  const ih = Math.min(Math.round(iw / aspect), MAX_SIDE - headH - pad * 2);
  const H = headH + ih + pad;
  const name = fitLine(clean(label) || `Option ${n + 1}`, 44, W - pad * 2 - 560);
  const pillW = Math.round(244 + textWidth(`${n + 1} · ${name}`, 44) * 1.05 + 36);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#0B0C26"/><stop offset="1" stop-color="#1E1F55"/></linearGradient>
    <linearGradient id="gold" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#FFB45E"/><stop offset="1" stop-color="#FFE2B0"/></linearGradient>
    <radialGradient id="glow" cx="0.5" cy="0.5" r="0.5"><stop offset="0" stop-color="#FFC27A" stop-opacity="0.3"/><stop offset="1" stop-color="#FFC27A" stop-opacity="0"/></radialGradient>
    <clipPath id="ic"><rect x="${pad}" y="${headH}" width="${iw}" height="${ih}" rx="28"/></clipPath>
  </defs>
  <rect width="${W}" height="${H}" fill="url(#bg)"/>
  <circle cx="${pad + 120}" cy="${headH / 2}" r="320" fill="url(#glow)"/>
  ${stars(label, { x: 0, y: 0, w: W, h: headH }, 24)}
  <rect x="${pad}" y="28" width="${pillW}" height="72" rx="36" fill="url(#gold)"/>
  ${sparkle(pad + 44, 64, 18, '#1A1433')}
  <text x="${pad + 76}" y="76" ${font.bold} font-size="28" letter-spacing="5" fill="#1A1433">WINNER</text>
  <text x="${pad + 244}" y="78" ${font.display} font-size="44" fill="#1A1433">${n + 1} · ${esc(name)}</text>
  <text x="${W - pad}" y="80" text-anchor="end" ${font.display} font-size="52" fill="#FFC27A">${pct}%</text>
  <text x="${W - pad - textWidth(`${pct}%`, 52) - 24}" y="78" text-anchor="end" ${font.body} font-size="28" fill="#F3EAD3" opacity="0.8">${votes} vote${votes === 1 ? '' : 's'}</text>
  <rect x="${pad}" y="${headH}" width="${iw}" height="${ih}" rx="28" fill="#0B0C26"/>
  <image href="${esc(img.href)}" x="${pad}" y="${headH}" width="${iw}" height="${ih}" preserveAspectRatio="xMidYMid meet" clip-path="url(#ic)"/>
  <rect x="${pad}" y="${headH}" width="${iw}" height="${ih}" rx="28" fill="none" stroke="#FFC27A" stroke-width="5"/>
</svg>`;
  return { svg, width: W };
}

/** Longest side Discord shows comfortably; combined images stay under it. */
export const MAX_SIDE = 4000;

/**
 * Columns for the combined poll image: wide shots (aspect ≥ 1.6) stack in 1 column up to 3 (2 from 4 on),
 * squarish ones go 2 across (3 from 5 on), tall phone shots sit side by side (2 for 2 or 4, else 3).
 */
export function combinedColumns(images: { width: number; height: number }[]): number {
  const n = images.length;
  if (n <= 1) return 1;
  const aspects = images.map((i) => (i.width > 0 && i.height > 0 ? i.width / i.height : 1.5));
  const aspect = aspects.reduce((a, b) => a + b, 0) / n;
  if (aspect >= 1.6) return n <= 3 ? 1 : 2;
  if (aspect >= 0.8) return n <= 4 ? 2 : 3;
  return n === 2 || n === 4 ? 2 : 3;
}

/** Grid geometry at `width` px; the whole canvas is scaled down (narrower) when it would be taller than MAX_SIDE. */
export function combinedLayout(images: { width: number; height: number }[], width = 1800) {
  const n = images.length;
  const cols = combinedColumns(images);
  const rows = Math.ceil(n / cols);
  const aspects = images.map((i) => (i.width > 0 && i.height > 0 ? i.width / i.height : 1.5));
  const aspect = Math.min(4, Math.max(0.4, aspects.reduce((a, b) => a + b, 0) / Math.max(1, n)));
  const pad = 36;
  const labelH = 96;
  const cellW = (width - pad * (cols + 1)) / cols;
  const imageH = Math.round(cellW / aspect);
  const height = pad + rows * (imageH + labelH + pad);
  const scale = Math.min(1, MAX_SIDE / height, MAX_SIDE / width);
  return { cols, rows, pad, labelH, cellW, imageH, width, height, scale, outWidth: Math.floor(width * scale), outHeight: Math.floor(height * scale) };
}

/** All option images in one big numbered grid on the Yorin night background (render at `outWidth`). */
export function combinedImageSvg(images: PollImage[], labels: string[]): { svg: string; width: number } {
  const g = combinedLayout(images);
  let cells = '';
  images.forEach((img, n) => {
    const x = g.pad + (n % g.cols) * (g.cellW + g.pad);
    const y = g.pad + Math.floor(n / g.cols) * (g.imageH + g.labelH + g.pad);
    const label = fitLine(clean(labels[n] ?? '') || `Option ${n + 1}`, 40, g.cellW - 120);
    const by = y + g.imageH + g.labelH / 2;
    cells += `
  <clipPath id="c${n}"><rect x="${x}" y="${y}" width="${g.cellW}" height="${g.imageH}" rx="24"/></clipPath>
  <rect x="${x}" y="${y}" width="${g.cellW}" height="${g.imageH + g.labelH}" rx="24" fill="#1A1B4A"/>
  <rect x="${x}" y="${y}" width="${g.cellW}" height="${g.imageH}" rx="24" fill="#0B0C26"/>
  <image href="${esc(img.href)}" x="${x}" y="${y}" width="${g.cellW}" height="${g.imageH}" preserveAspectRatio="xMidYMid meet" clip-path="url(#c${n})"/>
  <rect x="${x}" y="${y}" width="${g.cellW}" height="${g.imageH + g.labelH}" rx="24" fill="none" stroke="#7C83FF" stroke-opacity="0.4" stroke-width="3"/>
  <circle cx="${x + 56}" cy="${by}" r="32" fill="#FFC27A"/>
  <text x="${x + 56}" y="${by + 14}" text-anchor="middle" ${font.display} font-size="38" fill="#1A1433">${n + 1}</text>
  <text x="${x + 106}" y="${by + 14}" ${font.bold} font-size="40" fill="#FFF8EA">${esc(label)}</text>`;
  });
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${g.width}" height="${g.height}" viewBox="0 0 ${g.width} ${g.height}">
  <defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#0B0C26"/><stop offset="1" stop-color="#1E1F55"/></linearGradient></defs>
  <rect width="${g.width}" height="${g.height}" fill="url(#bg)"/>${cells}
</svg>`;
  return { svg, width: g.outWidth };
}

/** Final results as a bar chart: the winner (or tied winners) in gold. */
export function pollResultsSvg(input: { question: string; options: string[]; counts: number[]; winners: number[]; voters: number; id: number }): string {
  const W = 1200;
  const total = input.counts.reduce((a, b) => a + b, 0);
  const q = fitText(clean(input.question) || 'Poll', W - 144, 2, [48, 44, 40, 36, 32]);
  const qLine = Math.round(q.size * 1.15);
  const top = 196 + (q.lines.length - 1) * qLine;
  const rowH = 92;
  const H = top + input.options.length * rowH + 70;
  const barX = 72;
  const barW = W - 72 - 230;
  const title = q.lines.map((l, n) => `<text x="72" y="${92 + n * qLine}" ${font.display} font-size="${q.size}" fill="#FFF8EA">${esc(l)}</text>`).join('');
  const rows = input.options
    .map((option, n) => {
      const y = top + n * rowH;
      const count = input.counts[n] ?? 0;
      const pct = total > 0 ? Math.round((count / total) * 100) : 0;
      const win = input.winners.includes(n);
      const fill = Math.max(count > 0 ? 22 : 0, Math.round((barW * pct) / 100));
      const label = fitLine(clean(option) || `Option ${n + 1}`, 26, barW - 60 - (win ? 140 : 0));
      return `
    <circle cx="${barX + 17}" cy="${y + 8}" r="17" fill="${win ? '#FFC27A' : '#2C2E73'}"/>
    <text x="${barX + 17}" y="${y + 16}" text-anchor="middle" ${font.display} font-size="20" fill="${win ? '#1A1433' : '#F3EAD3'}">${n + 1}</text>
    <text x="${barX + 48}" y="${y + 17}" ${font.bold} font-size="26" fill="${win ? '#FFF8EA' : '#D9D3C4'}">${esc(label)}</text>
    ${win ? `<rect x="${barX + barW - 118}" y="${y - 10}" width="118" height="32" rx="16" fill="#FFC27A"/><text x="${barX + barW - 59}" y="${y + 12}" text-anchor="middle" ${font.bold} font-size="16" letter-spacing="3" fill="#1A1433">WINNER</text>` : ''}
    <rect x="${barX}" y="${y + 36}" width="${barW}" height="22" rx="11" fill="#FFFFFF" fill-opacity="0.08"/>
    ${fill ? `<rect x="${barX}" y="${y + 36}" width="${fill}" height="22" rx="11" fill="${win ? 'url(#gold)' : 'url(#indigo)'}"/>` : ''}
    <text x="${W - 72}" y="${y + 36}" text-anchor="end" ${font.display} font-size="40" fill="${win ? '#FFC27A' : '#F3EAD3'}">${pct}%</text>
    <text x="${W - 72}" y="${y + 62}" text-anchor="end" ${font.body} font-size="18" fill="#F3EAD3" opacity="0.7">${count} vote${count === 1 ? '' : 's'}</text>`;
    })
    .join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#0B0C26"/><stop offset="1" stop-color="#1E1F55"/></linearGradient>
    <radialGradient id="glow" cx="0.5" cy="0.5" r="0.5"><stop offset="0" stop-color="#7C83FF" stop-opacity="0.35"/><stop offset="1" stop-color="#7C83FF" stop-opacity="0"/></radialGradient>
    <linearGradient id="gold" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#FFB45E"/><stop offset="1" stop-color="#FFE2B0"/></linearGradient>
    <linearGradient id="indigo" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#4E52C9"/><stop offset="1" stop-color="#9AA0FF"/></linearGradient>
  </defs>
  <rect width="${W}" height="${H}" fill="url(#bg)"/>
  <circle cx="${W - 80}" cy="40" r="300" fill="url(#glow)"/>
  ${stars(input.question, { x: 0, y: 0, w: W, h: H }, 40)}
  <text x="72" y="44" ${font.bold} font-size="16" letter-spacing="5" fill="#FFC27A">POLL RESULTS</text>
  ${title}
  <text x="72" y="${top - 52}" ${font.body} font-size="20" fill="#F3EAD3" opacity="0.7">${input.voters} voter${input.voters === 1 ? '' : 's'} · ${total} vote${total === 1 ? '' : 's'}</text>
  ${rows}
  <text x="72" y="${H - 30}" ${font.bold} font-size="14" letter-spacing="5" fill="#F3EAD3" opacity="0.45">YORIN · POLL #${input.id}</text>
</svg>`;
}

/** Width and height of a PNG, JPEG, GIF or WebP from its bytes (0×0 if unknown). */
export function imageSize(bytes: Uint8Array): { width: number; height: number } {
  const b = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (b.length > 24 && b.readUInt32BE(0) === 0x89504e47) return { width: b.readUInt32BE(16), height: b.readUInt32BE(20) };
  if (b.length > 10 && b.toString('ascii', 0, 3) === 'GIF') return { width: b.readUInt16LE(6), height: b.readUInt16LE(8) };
  if (b.length > 30 && b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') {
    const kind = b.toString('ascii', 12, 16);
    if (kind === 'VP8X') return { width: 1 + b.readUIntLE(24, 3), height: 1 + b.readUIntLE(27, 3) };
    if (kind === 'VP8 ') return { width: b.readUInt16LE(26) & 0x3fff, height: b.readUInt16LE(28) & 0x3fff };
    if (kind === 'VP8L') {
      const bits = b.readUInt32LE(21);
      return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
    }
  }
  if (b.length > 4 && b[0] === 0xff && b[1] === 0xd8) {
    let i = 2;
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) {
        i++;
        continue;
      }
      const marker = b[i + 1]!;
      const len = b.readUInt16BE(i + 2);
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return { width: b.readUInt16BE(i + 7), height: b.readUInt16BE(i + 5) };
      i += 2 + len;
    }
  }
  return { width: 0, height: 0 };
}

/** Bytes → data: URI for an <image> in the SVG. */
export function dataUri(bytes: Uint8Array, contentType?: string | null): string {
  const b = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const type =
    contentType && /^image\//.test(contentType)
      ? contentType.split(';')[0]
      : b[0] === 0x89
        ? 'image/png'
        : b[0] === 0xff
          ? 'image/jpeg'
          : b.toString('ascii', 0, 3) === 'GIF'
            ? 'image/gif'
            : 'image/webp';
  return `data:${type};base64,${b.toString('base64')}`;
}
