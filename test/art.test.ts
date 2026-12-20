/** Generated images: the SVG is well-formed, escapes user text and renders to PNG with the bundled fonts. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { winnerCardSvg, MAX_SIDE, clean, combinedColumns, combinedImageSvg, combinedLayout, fitText, giveawayBannerSvg, imageSize, isNitro, nitroLength, numberedImageSvg, pollResultsSvg, renderPng, wrap } from '../src/art.ts';

const ends = Date.UTC(2026, 11, 27, 18);
const isPng = (b: Buffer) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));

test('Nitro prizes get the Nitro preset and its length', () => {
  assert.ok(isNitro('Discord Nitro · 1 month'));
  assert.ok(!isNitro('Nitrogen'));
  assert.deepEqual(nitroLength('Discord Nitro · 1 month'), { amount: '1', unit: 'MONTH' });
  assert.deepEqual(nitroLength('Nitro 3 months'), { amount: '3', unit: 'MONTHS' });
  assert.deepEqual(nitroLength('Nitro Basic'), { amount: '1', unit: 'MONTH' });
});

test('banner SVG: prize, winners and date, user text escaped, emoji dropped', () => {
  const svg = giveawayBannerSvg({ prize: 'Hoodie <b>&</b> 🎉 stickers', winners: 3, endsAt: ends, style: 'yorin' });
  assert.match(svg, /^<svg [^>]*width="1200" height="480"/);
  assert.match(svg, /3 WINNERS/);
  assert.match(svg, /ENDS 27 DEC 2026/);
  assert.match(svg, /&lt;b&gt;&amp;&lt;\/b&gt;/);
  assert.ok(!svg.includes('<b>'));
  assert.ok(!svg.includes('🎉'));
  const nitro = giveawayBannerSvg({ prize: 'Discord Nitro · 1 month', winners: 1, endsAt: ends, style: 'nitro' });
  assert.match(nitro, />Discord Nitro</);
  assert.match(nitro, />MONTH</);
  assert.match(nitro, /1 WINNER</);
});

test('headlines wrap into at most two lines and never start with a separator', () => {
  const { lines } = fitText('A very long prize name that keeps going and going and going forever', 610, 2, [92, 60, 44]);
  assert.ok(lines.length <= 2);
  assert.ok(lines.at(-1)!.endsWith('…'));
  for (const line of wrap('Nitro · 1 month', 92, 520)) assert.ok(!line.startsWith('·'));
  assert.equal(clean('**Nitro** <:yorin:123> 🎁'), 'Nitro');
});

test('numbered option image keeps the image size (capped at 1600 wide) and shows number and name', () => {
  const svg = numberedImageSvg({ href: 'data:image/png;base64,AA==', width: 1200, height: 620 }, 1, 'Compact <dock>');
  assert.match(svg, /^<svg [^>]*width="1200" height="620"/);
  assert.match(svg, />2</);
  assert.match(svg, /Compact &lt;dock&gt;/);
  assert.match(numberedImageSvg({ href: 'x', width: 3200, height: 1600 }, 0, ''), /width="1600" height="800"/);
});

test('combined poll image: columns follow the image shape', () => {
  const wide = { width: 1200, height: 620 };
  const square = { width: 1000, height: 1000 };
  const tall = { width: 1170, height: 2532 };
  const of = (img: { width: number; height: number }, n: number) => Array.from({ length: n }, () => img);
  assert.equal(combinedColumns(of(wide, 2)), 1);
  assert.equal(combinedColumns(of(wide, 3)), 1);
  assert.equal(combinedColumns(of(wide, 4)), 2);
  assert.equal(combinedColumns(of(square, 3)), 2);
  assert.equal(combinedColumns(of(square, 4)), 2);
  assert.equal(combinedColumns(of(square, 5)), 3);
  assert.equal(combinedColumns(of(tall, 2)), 2);
  assert.equal(combinedColumns(of(tall, 5)), 3);
});

test('combined poll image: big (1800 wide) but never past the size cap', () => {
  const three = combinedLayout(Array.from({ length: 3 }, () => ({ width: 1200, height: 620 })));
  assert.equal(three.outWidth, 1800);
  assert.ok(three.outHeight <= MAX_SIDE);
  const tallStack = combinedLayout(Array.from({ length: 10 }, () => ({ width: 1170, height: 2532 })));
  assert.ok(tallStack.outHeight <= MAX_SIDE && tallStack.outWidth <= MAX_SIDE);
  assert.ok(tallStack.scale < 1);
  const { svg, width } = combinedImageSvg([{ href: 'x', width: 1200, height: 620 }, { href: 'x', width: 1200, height: 620 }], ['Floating pill', 'Compact <dock>']);
  assert.equal(width, 1800);
  assert.match(svg, /Compact &lt;dock&gt;/);
  assert.match(svg, />2</);
});

test('winner card: badge with number and name, votes and share, image full width', () => {
  const { svg, width } = winnerCardSvg({ href: 'x', width: 1200, height: 620 }, 1, 'Compact dock', 13, 52);
  assert.equal(width, 1600);
  assert.match(svg, /WINNER/);
  assert.match(svg, />2 · Compact dock</);
  assert.match(svg, />52%</);
  assert.match(svg, />13 votes</);
  const tall = winnerCardSvg({ href: 'x', width: 1170, height: 9000 }, 0, 'A', 1, 100).svg;
  assert.ok(Number(/height="(\d+)"/.exec(tall)![1]) <= 4000);
});

test('renders the banners, a numbered option image and results to PNG', () => {
  const nitro = renderPng(giveawayBannerSvg({ prize: 'Discord Nitro · 1 month', winners: 1, endsAt: ends, style: 'nitro' }));
  assert.ok(isPng(nitro));
  assert.deepEqual(imageSize(nitro), { width: 1200, height: 480 });
  const tile = renderPng('<svg xmlns="http://www.w3.org/2000/svg" width="300" height="100"><rect width="300" height="100" fill="#FFC27A"/></svg>');
  const href = `data:image/png;base64,${tile.toString('base64')}`;
  const option = renderPng(numberedImageSvg({ href, width: 300, height: 100 }, 0, 'One'));
  assert.ok(isPng(option));
  assert.deepEqual(imageSize(option), { width: 300, height: 100 });
  const results = renderPng(pollResultsSvg({ id: 1, question: 'Which navbar?', options: ['A', 'B', 'C'], counts: [3, 1, 0], winners: [0], voters: 4 }));
  assert.ok(isPng(results));
});
