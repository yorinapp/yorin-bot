/** Pure giveaway and poll logic: durations, fair draws, tallies. Run with `npm test`. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bar, drawWinners, keepAttachments, winnerImages, formatDuration, parseDuration, parseOptions, percent, shuffled, tally, toggleVote } from '../src/draw.ts';

test('parseDuration reads short and long forms', () => {
  assert.equal(parseDuration('30m'), 30 * 60_000);
  assert.equal(parseDuration('12h'), 12 * 3_600_000);
  assert.equal(parseDuration('1d'), 86_400_000);
  assert.equal(parseDuration('1d 12h'), 36 * 3_600_000);
  assert.equal(parseDuration('1h30m'), 90 * 60_000);
  assert.equal(parseDuration('2 weeks'), 14 * 86_400_000);
  assert.equal(parseDuration('1 day, 6 hours'), 30 * 3_600_000);
  assert.equal(parseDuration(' 45 Min '), 45 * 60_000);
});

test('parseDuration rejects what is not a duration', () => {
  for (const bad of ['', 'soon', '12', '5 apples', '1d tomorrow', '0m', '-1h']) assert.equal(parseDuration(bad), null, bad);
});

test('formatDuration shows the two largest units', () => {
  assert.equal(formatDuration(90 * 60_000), '1h 30m');
  assert.equal(formatDuration(36 * 3_600_000 + 60_000), '1d 12h');
  assert.equal(formatDuration(1_000), 'under a minute');
});

const rng = (seed = 1) => () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;

test('drawWinners picks unique winners, never more than entrants', () => {
  const pool = ['a', 'b', 'c', 'd', 'a', 'b', 'e'];
  for (let s = 1; s < 200; s++) {
    const w = drawWinners(pool, 3, { rng: rng(s) });
    assert.equal(w.length, 3);
    assert.equal(new Set(w).size, 3);
    for (const id of w) assert.ok(pool.includes(id));
  }
  assert.deepEqual(drawWinners(['a', 'a', 'b'], 5, { rng: rng(3) }).sort(), ['a', 'b']);
  assert.deepEqual(drawWinners([], 2), []);
});

test('drawWinners honours exclusions and eligibility', () => {
  for (let s = 1; s < 100; s++) {
    const w = drawWinners(['a', 'b', 'c', 'd'], 2, { exclude: ['a'], eligible: (id) => id !== 'd', rng: rng(s) });
    assert.deepEqual([...w].sort(), ['b', 'c']);
  }
});

test('shuffled is a fair permutation (every id lands first about equally often)', () => {
  const first: Record<string, number> = {};
  const r = rng(42);
  for (let n = 0; n < 4000; n++) {
    const id = shuffled(['a', 'b', 'c', 'd'], [], r)[0]!;
    first[id] = (first[id] ?? 0) + 1;
  }
  for (const id of ['a', 'b', 'c', 'd']) assert.ok(first[id]! > 850 && first[id]! < 1150, `${id}: ${first[id]}`);
});

test('parseOptions splits "a | b | c" and merges single fields', () => {
  assert.deepEqual(parseOptions('Floating pill | Rounded tabs |  Classic bar '), ['Floating pill', 'Rounded tabs', 'Classic bar']);
  assert.deepEqual(parseOptions(null, ['1', null, ' 2 ', '']), ['1', '2']);
  assert.deepEqual(parseOptions('a|b', ['c']), ['a', 'b', 'c']);
});

test('tally counts votes, ignores bad indexes and finds ties', () => {
  const t = tally({ u1: [0], u2: [1], u3: [1], u4: [0, 2, 2], u5: [9], u6: [] }, 3);
  assert.deepEqual(t.counts, [2, 2, 1]);
  assert.equal(t.voters, 4);
  assert.equal(t.votes, 5);
  assert.deepEqual(t.winners, [0, 1]);
  assert.deepEqual(tally({}, 3).winners, []);
  assert.deepEqual(tally({ a: [2] }, 3).winners, [2]);
});

test('toggleVote: single choice switches or clears, multi adds and removes', () => {
  assert.deepEqual(toggleVote(undefined, 1, false), [1]);
  assert.deepEqual(toggleVote([1], 2, false), [2]);
  assert.deepEqual(toggleVote([2], 2, false), []);
  assert.deepEqual(toggleVote([2], 0, true), [0, 2]);
  assert.deepEqual(toggleVote([0, 2], 2, true), [0]);
});

test('bars and percentages', () => {
  assert.equal(percent(1, 3), 33);
  assert.equal(percent(0, 0), 0);
  assert.equal(bar(5, 10, 10), '▰▰▰▰▰▱▱▱▱▱');
  assert.equal(bar(0, 0, 4), '▱▱▱▱');
  assert.equal(bar(3, 3, 4), '▰▰▰▰');
});

test('keepAttachments lists every existing attachment and sends no files', () => {
  const payload = keepAttachments(new Map([['1', { id: '1' }], ['2', { id: '2' }]]).values(), { embeds: [], components: [] });
  assert.deepEqual(payload.attachments, [{ id: '1' }, { id: '2' }]);
  assert.ok(!('files' in payload));
});

test('winnerImages: the winner with an image, ties up to 4, nothing without images', () => {
  assert.deepEqual(winnerImages([1], ['a.png', 'b.png', 'c.png']), [1]);
  assert.deepEqual(winnerImages([0, 2], ['a.png', '', 'c.png']), [0, 2]);
  assert.deepEqual(winnerImages([0, 1], ['a.png', '']), [0]);
  assert.deepEqual(winnerImages([0, 1, 2, 3, 4], ['a', 'b', 'c', 'd', 'e']), [0, 1, 2, 3]);
  assert.deepEqual(winnerImages([1], undefined), []);
  assert.deepEqual(winnerImages([], ['a.png']), []);
});
