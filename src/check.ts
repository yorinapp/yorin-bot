/** Offline self-check: command definitions are valid and the release parser reads every repo. No Discord login. */
process.env.DISCORD_TOKEN ??= 'check';
process.env.DATA_DIR ??= './data';
const { definitions } = await import('./commands.ts');
const { latest, label, pick } = await import('./releases.ts');
const { latestNightly, nightlyCard, nightlyMessage, parseNightly } = await import('./nightly.ts');
const { giveawayDefinitions, giveawayMessage, giveawayEdit, banner } = await import('./giveaways.ts');
const { pollDefinitions, pollMessage, pollEdit, winnerCards } = await import('./polls.ts');
const { tally } = await import('./draw.ts');
const { mediaDir } = await import('./store.ts');
const { renderPng } = await import('./art.ts');
const { writeFileSync, rmSync } = await import('node:fs');
const { join } = await import('node:path');
if (!definitions.some((d) => d.name === 'nightly')) throw new Error('/nightly is not registered');
const all = [...definitions, ...giveawayDefinitions, ...pollDefinitions];
console.log(`${all.length} commands: ${all.map((d) => '/' + d.name).join(' ')}`);

// Giveaways and polls: every card state builds (discord.js validates lengths and components) and the banner renders.
const g = { id: 1, guildId: '1', channelId: '2', messageId: '3', hostId: '4', prize: 'Discord Nitro · 1 month', winners: 2, endsAt: Date.now() + 86_400_000, style: 'nitro' as const, entrants: ['5', '6'], status: 'running' as const, winnerIds: [], createdAt: Date.now() };
for (const status of ['running', 'ended', 'cancelled'] as const) {
  const m = giveawayMessage({ ...g, status, winnerIds: status === 'ended' ? ['5'] : [] });
  m.embeds.map((e) => e.toJSON()), m.components.map((c) => c.toJSON());
}
// Edits re-upload the banner the embed points at (attachment:// only resolves against files in the same request).
const ge = giveawayEdit(g);
if (ge.files.length !== 1 || ge.files[0]!.name !== 'giveaway-1.png' || ge.attachments.length) throw new Error('giveaway edit must re-send its banner');
if (ge.embeds[0]!.toJSON().image?.url !== 'attachment://giveaway-1.png') throw new Error('giveaway embed must point at the re-sent banner');
console.log(`giveaway: cards build, banner ${banner(g).name} renders, edits re-send it`);
const p = { id: 1, guildId: '1', channelId: '2', messageId: '3', hostId: '4', question: 'Which navbar do you like?', multi: false, live: true, votes: { a: [0], b: [1], c: [0] }, status: 'running' as const, createdAt: Date.now() };
for (const options of [['Floating pill', 'Rounded tabs', 'Classic bar'], Array.from({ length: 10 }, (_, n) => `Option ${n + 1}`)]) {
  for (const status of ['running', 'ended'] as const) {
    const m = pollMessage({ ...p, options, status, live: status === 'ended' });
    m.embeds.map((e) => e.toJSON()), m.components.map((c) => c.toJSON());
  }
}
// Edits keep the option images: no files, every existing attachment listed, no attachment:// in the embed.
const existing = [{ id: 'a1', name: 'poll-1-1.png' }, { id: 'a2', name: 'poll-1-2.png' }];
const pe = pollEdit({ ...p, options: ['A', 'B'], images: 2 }, existing as never);
if ('files' in pe || pe.attachments.length !== 2) throw new Error('poll edit must keep its attachments');
if (JSON.stringify(pe.embeds.map((e) => e.toJSON())).includes('attachment://')) throw new Error('poll embed must not reference attachments');
// Winner cards: one per winning option with its own image (ties too), none for polls without images.
const tile = renderPng('<svg xmlns="http://www.w3.org/2000/svg" width="300" height="150"><rect width="300" height="150" fill="#7C83FF"/></svg>');
for (const n of [1, 2]) writeFileSync(join(mediaDir, `check-poll-${n}.png`), tile);
const wp = { ...p, options: ['A', 'B'], status: 'ended' as const, optionImages: ['check-poll-1.png', 'check-poll-2.png'] };
if (winnerCards(wp, tally({ a: [1], b: [1], c: [0] }, 2)).length !== 1) throw new Error('one winner card expected');
if (winnerCards(wp, tally({ a: [1], b: [0] }, 2)).length !== 2) throw new Error('a tie shows both winners');
if (winnerCards({ ...wp, optionImages: undefined }, tally({ a: [1] }, 2)).length) throw new Error('no images, no winner card');
for (const n of [1, 2]) rmSync(join(mediaDir, `check-poll-${n}.png`), { force: true });
console.log('poll: cards build (buttons and menu, live, hidden and final), edits keep the images, winner cards');
for (const app of ['ios', 'android', 'desktop'] as const) {
  try {
    const r = await latest(app);
    const files = Object.entries(pick(r)).filter(([, a]) => a).map(([k]) => k);
    console.log(`${app}: ${label(r)} · ${r.assets.length} assets · picked ${files.join(', ') || 'none'}`);
  } catch (e) {
    console.log(`${app}: ${(e as Error).message}`);
  }
}

// Nightly: the repo may not exist yet (404 is "nothing yet"). The builders run against a sample release either way.
try {
  const n = await latestNightly(true);
  console.log(n ? `nightly: ${n.name} · ${n.assets.length} assets` : 'nightly: nothing yet (no repo or no releases)');
} catch (e) {
  console.log(`nightly: ${(e as Error).message}`);
}
const sample = parseNightly({
  id: 1,
  tag_name: 'nightly-20261209-2',
  name: 'Yorin Nightly 20261209-2',
  body: '## Changes\n- Something fixed',
  html_url: 'https://github.com/yorinapp/yorin-nightly/releases/tag/nightly-20261209-2',
  published_at: '2026-12-09T03:00:00Z',
  draft: false,
  prerelease: true,
  assets: [
    'YorinNightly-universal.apk', 'YorinNightly-arm64.apk', 'YorinNightly.ipa', 'Yorin-Nightly_aarch64.dmg', 'Yorin-Nightly_x64.dmg',
    'Yorin-Nightly_x64-setup.exe', 'Yorin-Nightly.AppImage', 'Yorin-Nightly.deb', 'latest.json', 'Yorin-Nightly.AppImage.tar.gz', 'Yorin-Nightly.AppImage.sig',
  ].map((name) => ({ name, size: 5_000_000, download_count: 0, browser_download_url: `https://example.com/${name}` })),
});
const labels = nightlyMessage(sample).components.flatMap((r) => r.components.map((c) => (c.data as { label?: string }).label));
console.log(`nightly sample: ${labels.join(' | ')}`);
console.log(`nightly card: ${(await nightlyCard()).components.length} button rows`);
