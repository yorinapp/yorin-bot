import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseWikiPage, wikiReposMessage } from '../src/wiki.ts';

const page = [
  '---',
  'title: Demo Extension Stores',
  '---',
  '## Demo',
  '::: extrepo {scheme=mihon,manual}',
  '== First Repo',
  '- url: https://example.invalid/first/',
  '- raw: https://example.invalid/first/index.pb',
  '- data: https://example.invalid/first/index.json',
  '',
  '== Second Repo',
  '- url: https://example.invalid/second',
  '- note: Focused on one language.',
  '- raw: https://example.invalid/second/index.min.json',
  ':::',
  '== Page Only',
  '- url: https://example.invalid/only',
].join('\r\n');

test('wiki blocks become repositories with a pasteable JSON link', () => {
  const repos = parseWikiPage(page);
  assert.deepEqual(repos.map((r) => [r.name, r.link]), [
    ['First Repo', 'https://example.invalid/first/index.json'],
    ['Second Repo', 'https://example.invalid/second/index.min.json'],
    ['Page Only', 'https://example.invalid/only'],
  ]);
  assert.equal(repos[1]!.note, 'Focused on one language.');
});

test('a long list stays within Discord limits', () => {
  const repos = Array.from({ length: 120 }, (_, n) => ({ name: `Repo ${n}`, link: `https://example.invalid/r${n}/index.min.json`, note: 'x'.repeat(150) }));
  const m = wikiReposMessage('mihon', repos);
  const json = m.embeds.map((e) => e.toJSON());
  const chars = json.reduce((n, e) => n + (e.title?.length ?? 0) + (e.description?.length ?? 0) + (e.footer?.text.length ?? 0) + (e.fields ?? []).reduce((a, f) => a + f.name.length + f.value.length, 0), 0);
  assert.ok(chars <= 6000, String(chars));
  assert.ok(json.every((e) => (e.fields?.length ?? 0) <= 25));
  assert.match(json.at(-1)!.footer!.text, /more on the wiki/);
});
