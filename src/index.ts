/**
 * Yorin Bot. Slash commands, release announcements and help-forum care for the Yorin Discord.
 * Run: DISCORD_TOKEN=… node src/index.ts (Node 24+, no build step).
 */
import { ActivityType, ChannelType, Client, Events, GatewayIntentBits, MessageFlags, type ForumChannel, type Guild, type NewsChannel, type TextChannel } from 'discord.js';
import { definitions, onAutocomplete, onCommand, onModal } from './commands.ts';
import { config } from './config.ts';
import { label, latest, pick, repos, type App, type Release } from './releases.ts';
import { kv } from './store.ts';
import { bytes, card, color, linkRow, links, platforms, tidyNotes, useAvatar } from './ui.ts';

const client = new Client({ intents: [GatewayIntentBits.Guilds] });

const log = (...args: unknown[]) => console.log(new Date().toISOString(), ...args);

// ---------- release announcements ----------

const appInfo: Record<App, { title: string; emoji: string; color: number }> = {
  ios: { title: 'Yorin for iPhone & iPad', emoji: '📱', color: platforms.ios.color },
  android: { title: 'Yorin for Android & TV', emoji: '🤖', color: platforms.android.color },
  desktop: { title: 'Yorin for Mac, Windows & Linux', emoji: '💻', color: platforms.desktop.color },
};

function releaseMessage(r: Release) {
  const info = appInfo[r.app];
  const files = pick(r);
  const embed = card({ title: `${info.emoji} ${info.title} ${label(r)}`, url: r.url, color: info.color })
    .setDescription(tidyNotes(r.notes) || '*Fixes and improvements.*')
    .addFields(
      { name: 'Version', value: `**${label(r)}**`, inline: true },
      { name: 'Released', value: `<t:${Math.floor(r.published.getTime() / 1000)}:R>`, inline: true },
      { name: 'Update', value: r.app === 'ios' ? 'In SideStore' : 'In the app, or below', inline: true },
    );
  const buttons: { label: string; url: string; emoji?: string }[] = [{ label: 'Release notes', url: r.url, emoji: '📝' }];
  const add = (name: string, asset?: { url: string; size: number }, emoji?: string) =>
    asset && buttons.push({ label: `${name} · ${bytes(asset.size)}`, url: asset.url, emoji });
  if (r.app === 'ios') add('Yorin.ipa', files.ipa, '📦');
  if (r.app === 'android') add('Phone APK', files.apk64, '🤖'), add('TV APK', files.apk32, '📺');
  if (r.app === 'desktop') add('Mac', files.macArm, '🍎'), add('Windows', files.windows, '🪟'), add('Linux', files.appImage, '🐧');
  buttons.push({ label: 'All downloads', url: links.download, emoji: '⬇️' });
  return { embeds: [embed], components: [linkRow(buttons)] };
}

const byName = <T>(guild: Guild, name: string) => guild.channels.cache.find((c) => c.name === name) as T | undefined;

async function checkReleases(guild: Guild) {
  for (const app of Object.keys(repos) as App[]) {
    let release: Release;
    try {
      release = await latest(app, true);
    } catch (e) {
      log(`releases ${app}:`, (e as Error).message);
      continue;
    }
    const key = `release:${app}`;
    const seen = kv.get(key);
    if (seen === String(release.id)) continue;
    kv.set(key, String(release.id));
    // First run: remember what is out without announcing it again.
    if (seen === undefined) {
      log(`releases ${app}: remembering ${release.tag}`);
      continue;
    }
    log(`releases ${app}: announcing ${release.tag}`);
    const message = releaseMessage(release);
    const releases = byName<TextChannel>(guild, config.names.releases);
    await releases?.send({ ...message, allowedMentions: { parse: [] } }).catch((e) => log('post #releases', e.message));

    const news = byName<NewsChannel>(guild, config.names.announcements);
    const ping = guild.roles.cache.find((r) => r.name === config.names.pingRole);
    if (news) {
      const sent = await news
        .send({
          content: `${ping ?? ''} **${appInfo[release.app].title} ${label(release)} is out!** 🌙`,
          ...message,
          allowedMentions: { roles: ping ? [ping.id] : [] },
        })
        .catch((e) => log('post #announcements', e.message));
      if (sent && news.type === ChannelType.GuildAnnouncement) await sent.crosspost().catch(() => {});
    }
  }
}

// ---------- help forum ----------

async function greetHelpPost(thread: { id: string; parent: ForumChannel | null; ownerId: string | null; send: Function }) {
  const embed = card({
    title: '👋 Thanks for asking!',
    color: color.indigo,
    description: [
      'Someone will help soon. To make it quicker, add:',
      '› **Platform** (iPhone, Android, TV, Mac, Windows, Linux)',
      '› **App version** (Settings › About)',
      '› What you tried, and a **screenshot** if you can',
      '',
      'Fixed? Type **/solved** to close the post. 💛',
    ].join('\n'),
  });
  await thread.send({ embeds: [embed], components: [linkRow([{ label: 'FAQ', url: links.faq, emoji: '❓' }])] });
}

// ---------- wiring ----------

client.once(Events.ClientReady, async (c) => {
  log(`Signed in as ${c.user.tag}`);
  useAvatar(c.user.displayAvatarURL({ extension: 'png', size: 128 }));
  c.user.setPresence({ activities: [{ name: 'yorin.app · /latest', type: ActivityType.Watching }], status: 'online' });
  const guild = await c.guilds.fetch(config.guildId);
  await guild.channels.fetch();
  await guild.roles.fetch();
  await guild.commands.set(definitions);
  log(`Registered ${definitions.length} commands in ${guild.name}`);
  const tick = () => checkReleases(guild).catch((e) => log('releases', e));
  await tick();
  setInterval(tick, config.releaseInterval * 60_000);
});

client.on(Events.ThreadCreate, async (thread, newlyCreated) => {
  if (!newlyCreated || thread.guildId !== config.guildId) return;
  if (thread.parent?.type === ChannelType.GuildForum && thread.parent.name === config.names.help) {
    // Give the starter message a moment so the greeting lands under it.
    setTimeout(() => greetHelpPost(thread as never).catch((e) => log('greet', e.message)), 1500);
  }
});

client.on(Events.InteractionCreate, async (i) => {
  try {
    if (i.isChatInputCommand()) await onCommand(i);
    else if (i.isAutocomplete()) await onAutocomplete(i);
    else if (i.isModalSubmit()) await onModal(i);
  } catch (e) {
    log('interaction', e);
    if (i.isRepliable()) {
      const payload = { embeds: [card({ title: '😵 Something went wrong', description: 'Please try again in a moment.', color: color.red })], flags: MessageFlags.Ephemeral as const };
      await (i.deferred || i.replied ? i.followUp(payload) : i.reply(payload)).catch(() => {});
    }
  }
});

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    log(`${signal}, shutting down`);
    void client.destroy().finally(() => process.exit(0));
  });
}

await client.login(config.token);
