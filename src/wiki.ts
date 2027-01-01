/**
 * Repository links from the wotaku wiki's extension pages, read from the wiki's public Markdown on GitHub
 * (`src/content/ext/<app>.md`, blocks of `== Name` followed by `- url:`, `- raw:`, `- data:`, `- note:` lines).
 * Only the links are read; nothing of the wiki's own code is used. Cached for 6 hours per app.
 */
import { EmbedBuilder } from 'discord.js';
import { sourcesHub } from './content.ts';
import { card, color, linkRow } from './ui.ts';

/** The wiki pages for formats Yorin reads, in the order the wiki lists them. */
export const wikiApps = {
  mihon: { label: 'Mihon / Tachiyomi', kind: 'Manga' },
  aniyomi: { label: 'Aniyomi', kind: 'Anime' },
  cloudstream: { label: 'CloudStream', kind: 'Anime & TV' },
  ireader: { label: 'IReader', kind: 'Novels' },
  kotatsu: { label: 'Kotatsu', kind: 'Manga' },
  lnreader: { label: 'LNReader', kind: 'Novels' },
  shosetsu: { label: 'Shosetsu', kind: 'Novels' },
  tsundoku: { label: 'Tsundoku', kind: 'Novels' },
  aidoku: { label: 'Aidoku', kind: 'Manga & novels' },
  mana: { label: 'Mana', kind: 'Manga & books' },
  paperback: { label: 'Paperback', kind: 'Manga' },
  sora: { label: 'Sora', kind: 'Anime & more' },
  suwatte: { label: 'Suwatte', kind: 'Manga' },
  hayase: { label: 'Hayase', kind: 'Anime torrents' },
  nuvio: { label: 'Nuvio', kind: 'Movies & TV' },
  seanime: { label: 'Seanime', kind: 'Anime & manga' },
  stremio: { label: 'Stremio', kind: 'Movies & TV' },
} as const;
export type WikiApp = keyof typeof wikiApps;

export interface WikiRepo {
  name: string;
  /** The link to paste into Yorin. */
  link: string;
  /** The repository's own page, when the wiki gives one. */
  page?: string;
  note?: string;
}

const rawBase = 'https://raw.githubusercontent.com/wotakumoe/Wotaku/HEAD/src/content/ext/';
const pageBase = 'https://wotaku.wiki/ext/';
const ttl = 6 * 60 * 60 * 1000;
const cache = new Map<WikiApp, { at: number; repos: WikiRepo[] }>();

/** The repositories of one wiki page. The list link prefers a JSON index (`data`, else a non-protobuf `raw`). */
export function parseWikiPage(markdown: string): WikiRepo[] {
  const repos: WikiRepo[] = [];
  let current: { name: string; fields: Record<string, string> } | null = null;
  const flush = () => {
    if (!current) return;
    const f = current.fields;
    const raw = f.raw && !/\.pb(\?|$)/i.test(f.raw) ? f.raw : undefined;
    const link = f.data ?? raw ?? f.raw ?? f.url;
    if (link) repos.push({ name: current.name, link, page: f.url && f.url !== link ? f.url : undefined, note: f.note });
    current = null;
  };
  for (const line of markdown.split(/\r?\n/)) {
    const heading = /^\s*==\s+(.+?)\s*$/.exec(line);
    if (heading) {
      flush();
      current = { name: heading[1]!, fields: {} };
      continue;
    }
    if (/^\s*:::/.test(line) || /^\s*#/.test(line)) {
      flush();
      continue;
    }
    const field = /^\s*-\s*(url|src|raw|data|note)\s*:\s*(.+?)\s*$/i.exec(line);
    if (current && field) current.fields[field[1]!.toLowerCase()] ??= field[2]!;
  }
  flush();
  return repos;
}

export async function wikiRepos(app: WikiApp): Promise<WikiRepo[]> {
  const hit = cache.get(app);
  if (hit && Date.now() - hit.at < ttl) return hit.repos;
  try {
    const res = await fetch(`${rawBase}${app}.md`, { signal: AbortSignal.timeout(10_000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const repos = parseWikiPage(await res.text());
    cache.set(app, { at: Date.now(), repos });
    return repos;
  } catch (e) {
    if (hit) return hit.repos;
    throw e;
  }
}

/** One app's repositories as embeds (Discord allows 25 fields and 6000 characters per message). */
export function wikiReposMessage(app: WikiApp, repos: WikiRepo[]) {
  const { label, kind } = wikiApps[app];
  const page = `${pageBase}${app}`;
  const embeds: EmbedBuilder[] = [];
  let embed = card({ title: `${label} repositories`, url: page, color: color.gold }).setDescription(
    `${kind} · from the [wotaku wiki](${page}). Copy a link, open **Sources** in Yorin and paste it into **Search, or paste any link**.`,
  );
  // Discord counts 6000 characters across every embed of one message, and 25 fields per embed.
  let total = 400;
  let fields = 0;
  let shown = 0;
  for (const r of repos) {
    const value = [`\`\`\`\n${r.link}\n\`\`\``, r.note?.slice(0, 160)].filter(Boolean).join('').slice(0, 1024);
    const name = r.name.slice(0, 250);
    if (total + value.length + name.length > 5600) break;
    if (fields === 25) {
      embeds.push(embed);
      embed = card({ title: `${label} repositories (more)`, color: color.gold });
      total += 40;
      fields = 0;
    }
    embed.addFields({ name, value });
    total += value.length + name.length;
    fields++;
    shown++;
  }
  if (shown < repos.length) embed.setFooter({ text: `${repos.length - shown} more on the wiki page.` });
  if (!repos.length) embed.setDescription(`The wiki lists no repository links for ${label} right now. See the [page](${page}) itself.`);
  embeds.push(embed);
  return { embeds, components: [linkRow([{ label: `Open the ${label} page`, url: page }, { label: 'All apps', url: sourcesHub }])] };
}
