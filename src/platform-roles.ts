/** Which server roles a release pings: the platform's own roles, matched by name (case and spacing ignored). */
import type { App } from './releases.ts';

/** Role names per app. Android releases also reach Android TV users (same APK). Override with PLATFORM_ROLES. */
export const defaultPlatformRoles: Record<App, string[]> = {
  ios: ['iOS', 'iPhone', 'iPad'],
  android: ['Android', 'Android TV'],
  desktop: ['Desktop', 'Windows', 'macOS', 'Mac', 'Linux'],
};

/** PLATFORM_ROLES="ios=iOS,iPad;android=Android,Android TV;desktop=Desktop" replaces the names of the apps it lists. */
export function parsePlatformRoles(raw: string | undefined): Record<App, string[]> {
  const out: Record<App, string[]> = { ...defaultPlatformRoles };
  for (const part of (raw ?? '').split(';')) {
    const [app, names] = part.split('=');
    const key = app?.trim().toLowerCase() as App;
    if (!names || !(key in out)) continue;
    out[key] = names.split(',').map((n) => n.trim()).filter(Boolean);
  }
  return out;
}

const norm = (s: string) => s.toLowerCase().replace(/[\s_-]+/g, '');

/** The ids of the server's roles that belong to `app`, in server order, without duplicates. */
export function platformRoleIds(app: App, roles: { id: string; name: string }[], names = defaultPlatformRoles): string[] {
  const wanted = new Set(names[app].map(norm));
  return [...new Set(roles.filter((r) => wanted.has(norm(r.name))).map((r) => r.id))];
}
