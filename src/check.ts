/** Offline self-check: command definitions are valid and the release parser reads every repo. No Discord login. */
process.env.DISCORD_TOKEN ??= 'check';
process.env.DATA_DIR ??= './data';
const { definitions } = await import('./commands.ts');
const { latest, label, pick } = await import('./releases.ts');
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
