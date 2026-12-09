/** Everything the bot needs from its environment. Secrets come only from env vars, never from the repo. */

function env(name: string, fallback?: string): string {
  const value = process.env[name] ?? fallback;
  if (value === undefined || value === '') throw new Error(`Missing environment variable ${name} (see .env.example)`);
  return value;
}

export const config = {
  token: env('DISCORD_TOKEN'),
  guildId: env('GUILD_ID', '1577816190506504325'),
  dataDir: env('DATA_DIR', './data'),
  /** Minutes between release checks. */
  releaseInterval: Number(env('RELEASE_INTERVAL_MINUTES', '10')),
  githubToken: process.env.GITHUB_TOKEN || undefined,
  supabase: {
    url: env('SUPABASE_URL', 'https://slbxukvxtlcyyhywrtjn.supabase.co'),
    publishableKey: env('SUPABASE_PUBLISHABLE_KEY', 'sb_publishable_gV0_ISOV6zH5qg1q1UhnAA_uij3aBfm'),
    /** Optional: enables /stats. Set it as a secret in Coolify. */
    serviceRoleKey: process.env.SUPABASE_SERVICE_ROLE_KEY || undefined,
  },
  /** The existing Beta Tester role (looked up by ID first, then by name). */
  betaRoleId: env('BETA_ROLE_ID', '1577817369886064791'),
  /** Channel and role names in the Yorin server (looked up by name, so IDs never need configuring). */
  names: {
    releases: 'releases',
    announcements: 'announcements',
    help: 'help',
    bugs: 'bug-reports',
    ideas: 'feature-requests',
    modLog: 'mod-log',
    pingRole: 'Announcements Ping',
    solvedTag: 'Solved',
    betaReleases: 'beta-releases',
    betaRole: 'Beta Tester',
  },
} as const;
