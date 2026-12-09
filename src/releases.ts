/** Latest releases of every Yorin app, read from the public GitHub release repos. */
import { config } from './config.ts';

export type App = 'ios' | 'android' | 'desktop';
export const repos: Record<App, string> = {
  ios: 'yorinapp/yorin-ios',
  android: 'yorinapp/yorin-android',
  desktop: 'yorinapp/yorin-desktop',
};

export type Asset = { name: string; size: number; url: string };
export type Release = {
  app: App;
  id: number;
  tag: string;
  /** "0.22.7" */
  version: string;
  /** "69" for mobile builds, null on desktop. */
  build: string | null;
  name: string;
  notes: string;
  url: string;
  published: Date;
  assets: Asset[];
  downloads: number;
};

export type GhRelease = {
  id: number;
  tag_name: string;
  name: string | null;
  body: string | null;
  html_url: string;
  published_at: string;
  draft: boolean;
  prerelease: boolean;
  assets: { name: string; size: number; download_count: number; browser_download_url: string }[];
};

export class GhError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export async function gh<T>(path: string): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/vnd.github+json', 'User-Agent': 'yorin-bot' };
  if (config.githubToken) headers.Authorization = `Bearer ${config.githubToken}`;
  const res = await fetch(`https://api.github.com${path}`, { headers, signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new GhError(`GitHub ${path}: HTTP ${res.status}`, res.status);
  return (await res.json()) as T;
}

function parse(app: App, r: GhRelease): Release {
  const m = /^v?(\d+\.\d+\.\d+)(?:-(\d+))?/.exec(r.tag_name);
  return {
    app,
    id: r.id,
    tag: r.tag_name,
    version: m?.[1] ?? r.tag_name,
    build: m?.[2] ?? null,
    name: r.name || r.tag_name,
    notes: r.body ?? '',
    url: r.html_url,
    published: new Date(r.published_at),
    assets: r.assets.map((a) => ({ name: a.name, size: a.size, url: a.browser_download_url })),
    downloads: r.assets.reduce((sum, a) => sum + a.download_count, 0),
  };
}

const cache = new Map<App, { at: number; release: Release }>();

/** The newest published release, cached for two minutes. */
export async function latest(app: App, fresh = false): Promise<Release> {
  const hit = cache.get(app);
  if (!fresh && hit && Date.now() - hit.at < 120_000) return hit.release;
  const release = parse(app, await gh<GhRelease>(`/repos/${repos[app]}/releases/latest`));
  cache.set(app, { at: Date.now(), release });
  return release;
}

/** Total downloads across every release of an app. */
export async function totalDownloads(app: App): Promise<number> {
  const list = await gh<GhRelease[]>(`/repos/${repos[app]}/releases?per_page=100`);
  return list.reduce((sum, r) => sum + r.assets.reduce((s, a) => s + a.download_count, 0), 0);
}

export const label = (r: Release) => (r.build ? `${r.version} (${r.build})` : r.version);

/** The plain (non-Friends) download for each kind of device, by asset name. */
export function pick(r: Release) {
  const find = (re: RegExp) => r.assets.find((a) => re.test(a.name) && !/Friends/i.test(a.name));
  return {
    ipa: find(/^Yorin\.ipa$/),
    apk64: find(/^(Yorin|Shiori)-arm64\.apk$/),
    apk32: find(/^(Yorin|Shiori)-armeabi-v7a\.apk$/),
    macArm: find(/_(macos_)?(arm64|aarch64)\.dmg$/),
    macIntel: find(/_(macos_)?(x64|x86_64)\.dmg$/),
    windows: find(/windows.*setup\.exe$|_x64-setup\.exe$/),
    appImage: find(/\.AppImage$/),
    deb: find(/\.deb$/),
  };
}
