import { test } from 'node:test';
import assert from 'node:assert/strict';
import { asksAboutSources, sourcesMessage } from '../src/sources.ts';

test('a help post asking about sources gets the wiki hint', () => {
  for (const t of ['Where are the sources?', 'repo link not working', 'How to add extensions', 'Stremio addon help', 'Source repositories?']) assert.ok(asksAboutSources(t), t);
  for (const t of ['App crashes on launch', 'Resources usage high', 'Login problem']) assert.ok(!asksAboutSources(t), t);
});

test('the sources guide points to the wotaku wiki', () => {
  const m = sourcesMessage();
  assert.match(JSON.stringify(m.embeds[0].toJSON()), /wotaku\.wiki\/ext/);
});
