/**
 * Uptime checks behind /status, and a watcher that tells staff in #mod-log when a service goes down
 * (two failed checks in a row, so one slow answer is not an alert) and when it is back.
 */
import type { Guild, TextChannel } from 'discord.js';
import { config } from './config.ts';
import { card, color, links } from './ui.ts';

export type Probe = { ok: boolean; ms: number; code: number };

async function probe(url: string, init?: RequestInit): Promise<Probe> {
  const start = performance.now();
  try {
    const res = await fetch(url, { ...init, signal: AbortSignal.timeout(8000) });
    return { ok: res.ok, ms: Math.round(performance.now() - start), code: res.status };
  } catch {
    return { ok: false, ms: Math.round(performance.now() - start), code: 0 };
  }
}

export async function checkServices() {
  const [site, auth, gh] = await Promise.all([
    probe(links.site),
    probe(`${config.supabase.url}/auth/v1/health`, { headers: { apikey: config.supabase.publishableKey } }),
    probe('https://api.github.com/repos/yorinapp/yorin-ios/releases/latest', { headers: { 'User-Agent': 'yorin-bot' } }),
  ]);
  return [
    { name: 'Website', result: site },
    { name: 'Yorin accounts (sync, sign-in)', result: auth },
    { name: 'Downloads and updates', result: gh },
  ];
}

export const statusLine = (name: string, r: Probe) =>
  `\`${r.ok ? 'UP  ' : 'DOWN'}\` **${name}** · ${r.ok ? `${r.ms} ms` : r.code ? `HTTP ${r.code}` : 'no answer'}`;

const failures = new Map<string, number>();
const down = new Map<string, number>();

export async function watchServices(guild: Guild) {
  const modLog = guild.channels.cache.find((c) => c.name === config.names.modLog) as TextChannel | undefined;
  for (const { name, result } of await checkServices()) {
    if (!result.ok) {
      const n = (failures.get(name) ?? 0) + 1;
      failures.set(name, n);
      if (n === 2 && !down.has(name)) {
        down.set(name, Date.now());
        await modLog
          ?.send({ embeds: [card({ title: `Down: ${name}`, description: statusLine(name, result), color: color.red })] })
          .catch(() => {});
      }
      continue;
    }
    failures.delete(name);
    const since = down.get(name);
    if (since !== undefined) {
      down.delete(name);
      const minutes = Math.max(1, Math.round((Date.now() - since) / 60_000));
      await modLog
        ?.send({
          embeds: [card({ title: `Back up: ${name}`, description: `${statusLine(name, result)}\nDown for about ${minutes} min.`, color: color.green })],
        })
        .catch(() => {});
    }
  }
}
