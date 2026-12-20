/**
 * Pure helpers for giveaways and polls: durations, fair winner draws, vote tallies and text bars.
 * No Discord, no storage: everything here is unit-tested (test/draw.test.ts).
 */

const units: Record<string, number> = {
  s: 1_000,
  sec: 1_000,
  secs: 1_000,
  second: 1_000,
  seconds: 1_000,
  m: 60_000,
  min: 60_000,
  mins: 60_000,
  minute: 60_000,
  minutes: 60_000,
  h: 3_600_000,
  hr: 3_600_000,
  hrs: 3_600_000,
  hour: 3_600_000,
  hours: 3_600_000,
  d: 86_400_000,
  day: 86_400_000,
  days: 86_400_000,
  w: 604_800_000,
  wk: 604_800_000,
  week: 604_800_000,
  weeks: 604_800_000,
};

/** "1d", "12h", "30m", "1d 12h", "2 weeks", "1h30m" → milliseconds; null when it does not read as a duration. */
export function parseDuration(input: string): number | null {
  const text = input.trim().toLowerCase().replace(/,|\band\b/g, ' ');
  if (!text) return null;
  const re = /(\d+(?:\.\d+)?)\s*([a-z]+)/g;
  let total = 0;
  let consumed = '';
  for (const m of text.matchAll(re)) {
    const unit = units[m[2]!];
    if (!unit) return null;
    total += Number(m[1]) * unit;
    consumed += m[0];
  }
  // Everything except spaces must have been read, so "5 apples" or "soon" are rejected.
  if (consumed.replace(/\s/g, '') !== text.replace(/\s/g, '')) return null;
  return total > 0 ? Math.round(total) : null;
}

/** 90_000_000 → "1d 1h". Largest two units, for confirmations. */
export function formatDuration(ms: number): string {
  const parts: string[] = [];
  let rest = Math.max(0, Math.round(ms / 60_000));
  for (const [label, size] of [['d', 1440], ['h', 60], ['m', 1]] as const) {
    const n = Math.floor(rest / size);
    rest -= n * size;
    if (n) parts.push(`${n}${label}`);
  }
  return parts.slice(0, 2).join(' ') || 'under a minute';
}

/** A Fisher-Yates shuffle of the unique ids in `pool`, minus `exclude`. `rng` returns [0, 1). */
export function shuffled(pool: Iterable<string>, exclude: Iterable<string> = [], rng: () => number = Math.random): string[] {
  const skip = new Set(exclude);
  const ids = [...new Set(pool)].filter((id) => !skip.has(id));
  for (let n = ids.length - 1; n > 0; n--) {
    const k = Math.floor(rng() * (n + 1));
    [ids[n], ids[k]] = [ids[k]!, ids[n]!];
  }
  return ids;
}

/** Up to `count` unique random winners from the entrants (duplicates and excluded ids never win). */
export function drawWinners(pool: Iterable<string>, count: number, options: { exclude?: Iterable<string>; eligible?: (id: string) => boolean; rng?: () => number } = {}): string[] {
  const order = shuffled(pool, options.exclude, options.rng);
  const ok = options.eligible ?? (() => true);
  const out: string[] = [];
  for (const id of order) {
    if (out.length >= count) break;
    if (ok(id)) out.push(id);
  }
  return out;
}

/** "a | b | c" (or one per line) plus single fields → the trimmed, non-empty options in order. */
export function parseOptions(joined: string | null | undefined, single: (string | null | undefined)[] = []): string[] {
  const fromJoined = (joined ?? '').split(/\s*\|\s*|\n/);
  return [...fromJoined, ...single].map((o) => (o ?? '').trim()).filter(Boolean);
}

export type Tally = { counts: number[]; voters: number; votes: number; winners: number[] };

/** Votes per option from `{ user: [option indexes] }`. Invalid indexes and repeats are ignored. Ties share the win. */
export function tally(votes: Record<string, number[]>, optionCount: number): Tally {
  const counts = Array.from({ length: optionCount }, () => 0);
  let voters = 0;
  for (const picks of Object.values(votes)) {
    const valid = [...new Set(picks)].filter((n) => Number.isInteger(n) && n >= 0 && n < optionCount);
    if (!valid.length) continue;
    voters++;
    for (const n of valid) counts[n]!++;
  }
  const votes_ = counts.reduce((a, b) => a + b, 0);
  const top = Math.max(0, ...counts);
  const winners = top > 0 ? counts.flatMap((c, n) => (c === top ? [n] : [])) : [];
  return { counts, voters, votes: votes_, winners };
}

/** A user's new picks after pressing option `n`: single choice toggles between "n" and nothing, multi adds or removes n. */
export function toggleVote(current: number[] | undefined, n: number, multi: boolean): number[] {
  const has = current?.includes(n) ?? false;
  if (!multi) return has ? [] : [n];
  return has ? current!.filter((x) => x !== n) : [...(current ?? []), n].sort((a, b) => a - b);
}

/** Share of `total` as a whole percentage (0 when nobody voted). */
export const percent = (count: number, total: number) => (total > 0 ? Math.round((count / total) * 100) : 0);

/** A fixed-width text bar, e.g. "▰▰▰▰▱▱▱▱▱▱" for 40%. */
export function bar(count: number, total: number, width = 12): string {
  const filled = total > 0 ? Math.round((count / total) * width) : 0;
  return '▰'.repeat(filled) + '▱'.repeat(width - filled);
}

/** Cuts text to `max` characters with an ellipsis. */
export const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text);

/** Keycap emoji for 1–10. */
export const keycap = (n: number) => ['1️⃣', '2️⃣', '3️⃣', '4️⃣', '5️⃣', '6️⃣', '7️⃣', '8️⃣', '9️⃣', '🔟'][n] ?? `${n + 1}`;

/**
 * An edit payload that keeps every attachment already on the message (`attachments: [...]`, no `files`). Used for
 * polls, whose option images are plain attachments: the embed never points at them with attachment://.
 */
export const keepAttachments = <A, T extends object>(existing: Iterable<A>, payload: T) => ({ ...payload, attachments: [...existing] });

/** The winning options that have their own image, in option order, at most `max` (ties share the win). */
export const winnerImages = (winners: number[], optionImages: (string | undefined | null)[] | undefined, max = 4) =>
  winners.filter((n) => !!optionImages?.[n]).slice(0, max);
