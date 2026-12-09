/** Offline self-check: command definitions are valid and the release parser reads every repo. No Discord login. */
process.env.DISCORD_TOKEN ??= 'check';
process.env.DATA_DIR ??= './data';
const { definitions } = await import('./commands.ts');
const { latest, label, pick } = await import('./releases.ts');
const { latestNightly, nightlyCard, nightlyMessage, parseNightly } = await import('./nightly.ts');
if (!definitions.some((d) => d.name === 'nightly')) throw new Error('/nightly is not registered');
console.log(`${definitions.length} commands: ${definitions.map((d) => '/' + d.name).join(' ')}`);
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
