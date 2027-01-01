/**
 * Yorin Bot. Slash commands, release announcements and help-forum care for the Yorin Discord.
 * Run: DISCORD_TOKEN=… node src/index.ts (Node 24+, no build step).
 */
import { ActivityType, ChannelType, Client, Events, GatewayIntentBits, MessageFlags, Partials, type ForumChannel, type Guild, type TextChannel } from 'discord.js';
import { parsePlatformRoles, platformRoleIds } from './platform-roles.ts';
import { definitions, downloadCard, onAutocomplete, onCommand, onModal } from './commands.ts';
import { onHelpdeskButton, onHelpdeskModal, syncHelpdeskPanel } from './helpdesk.ts';
import { onMessage, syncIntros } from './community.ts';
import { config } from './config.ts';
import { label, latest, pick, repos, type App, type Release } from './releases.ts';
import { watchServices } from './monitor.ts';
import { isModCommand, mirrorStaff, modDefinitions, onAppealButton, onAppealModal, onMainMemberUpdate, onModCommand, syncAppealsServer } from './moderation.ts';
import { onSuggestionVote } from './suggestions.ts';
import { asksAboutSources } from './sources.ts';
import { sourcesHub } from './content.ts';
import { onJoin, onLeave } from './joins.ts';
import { checkNightly, onBetaButton, syncBeta } from './nightly.ts';
import { giveawayDefinitions, onGiveawayAutocomplete, onGiveawayButton, onGiveawayCommand, syncGiveaways } from './giveaways.ts';
import { onPollAutocomplete, onPollCommand, onPollComponent, pollDefinitions, syncPolls } from './polls.ts';
import { kv } from './store.ts';
import { bytes, card, color, linkRow, links, platforms, tidyNotes, useAvatar, type PlatformKey } from './ui.ts';

const client = new Client({
  // GuildMembers (privileged, switched on in the Developer Portal): staff roles are mirrored to the appeals server.
  intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMembers, GatewayIntentBits.GuildMessages, GatewayIntentBits.GuildMessageReactions],
  // Votes on older forum posts arrive for messages the bot has not cached.
  partials: [Partials.Message, Partials.Reaction, Partials.GuildMember],
});

const log = (...args: unknown[]) => console.log(new Date().toISOString(), ...args);

// ---------- release announcements ----------

const appInfo: Record<App, { title: string; color: number }> = {
  ios: { title: 'Yorin for iPhone & iPad', color: platforms.ios.color },
  android: { title: 'Yorin for Android & TV', color: platforms.android.color },
  desktop: { title: 'Yorin for Mac, Windows & Linux', color: platforms.desktop.color },
};

function releaseMessage(r: Release) {
  const info = appInfo[r.app];
  const files = pick(r);
  const embed = card({ title: `${info.title} ${label(r)}`, url: r.url, color: info.color })
    .setDescription(tidyNotes(r.notes) || '*Fixes and improvements.*')
    .addFields(
      { name: 'Version', value: `**${label(r)}**`, inline: true },
      { name: 'Released', value: `<t:${Math.floor(r.published.getTime() / 1000)}:R>`, inline: true },
      { name: 'Update', value: r.app === 'ios' ? 'In SideStore' : 'In the app, or below', inline: true },
    );
  const buttons: { label: string; url: string; emoji?: string }[] = [{ label: 'Release notes', url: r.url }];
  const add = (name: string, asset?: { url: string; size: number }, emoji?: string) =>
    asset && buttons.push({ label: `${name} · ${bytes(asset.size)}`, url: asset.url, emoji });
  if (r.app === 'ios') add('Yorin.ipa', files.ipa);
  if (r.app === 'android') add('Phone APK', files.apk64), add('TV APK', files.apk32);
  if (r.app === 'desktop') add('Mac', files.macArm), add('Windows', files.windows), add('Linux', files.appImage);
  buttons.push({ label: 'All downloads', url: links.download });
  return { embeds: [embed], components: [linkRow(buttons)] };
}

const platformRoles = parsePlatformRoles(process.env.PLATFORM_ROLES);

const byName = <T>(guild: Guild, name: string) => guild.channels.cache.find((c) => c.name === name) as T | undefined;

async function checkReleases(guild: Guild) {
  let announced = false;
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
    announced = true;
    const message = releaseMessage(release);
    // Releases go to #releases only (#announcements is kept for the maintainer's own posts), pinging just the
    // roles of that platform: an iOS release pings iOS, an Android release Android and Android TV.
    const releases = byName<TextChannel>(guild, config.names.releases);
    const pings = platformRoleIds(app, [...guild.roles.cache.values()], platformRoles);
    if (pings.length === 0) log(`releases ${app}: no platform role found, posting without a ping`);
    await releases
      ?.send({
        ...(pings.length ? { content: `${pings.map((id) => `<@&${id}>`).join(' ')} **${appInfo[app].title} ${label(release)} is out.**` } : {}),
        ...message,
        allowedMentions: { roles: pings },
      })
      .catch((e) => log('post #releases', e.message));
  }
  if (announced) await syncInstallGuide(guild).catch((e) => log('install guide', e.message));
}

// ---------- #install-guide (owned by the bot, refreshed on start and after every release) ----------

async function syncInstallGuide(guild: Guild) {
  const channel = byName<TextChannel>(guild, 'install-guide');
  if (!channel || !client.user) return;
  const intro = {
    embeds: [
      card({
        title: 'How to install Yorin',
        url: links.download,
        description: [
          'Pick your device below. The buttons always point at the newest version.',
          '',
          '› Every app **updates itself** after the first install.',
          '› Optional: sign in to a **Yorin account** (Settings › Yorin account) to sync your library and progress across devices.',
          '› Stuck? Ask in the **help** forum or use **/faq**.',
        ].join('\n'),
      }),
    ],
    components: [linkRow([{ label: 'yorin.app/download', url: links.download }, { label: 'FAQ', url: links.faq }])],
  };
  const parts = [intro, ...(await Promise.all((['ios', 'android', 'tv', 'desktop'] as PlatformKey[]).map(downloadCard)))];
  const mine = [...(await channel.messages.fetch({ limit: 50 })).values()]
    .filter((m) => m.author.id === client.user!.id)
    .sort((a, b) => a.createdTimestamp - b.createdTimestamp);
  if (mine.length === parts.length) {
    for (const [n, m] of mine.entries()) await m.edit({ content: null, ...parts[n]! });
  } else {
    for (const m of mine) await m.delete().catch(() => {});
    for (const part of parts) await channel.send({ ...part, allowedMentions: { parse: [] } });
  }
  log(`install guide: ${mine.length === parts.length ? 'updated' : 'reposted'} ${parts.length} cards`);
}

// ---------- help forum ----------

async function greetHelpPost(thread: { id: string; name: string; parent: ForumChannel | null; ownerId: string | null; send: Function }) {
  if (asksAboutSources(thread.name ?? '')) {
    const hint = card({
      title: 'Looking for sources?',
      url: sourcesHub,
      color: color.gold,
      description: [
        `Every repository on the **[wotaku wiki](${sourcesHub})** works in Yorin: copy its link, open **Sources** in the app and paste it into **Search, or paste any link**. Yorin recognises the format and offers to add the repo and install its sources.`,
        '',
        'Type **/sources** for the full guide.',
      ].join('\n'),
    });
    await thread.send({ embeds: [hint], components: [linkRow([{ label: 'Open the wotaku wiki', url: sourcesHub }])] });
  }
  const embed = card({
    title: 'Thanks for asking!',
    color: color.indigo,
    description: [
      'Someone will help soon. To make it quicker, add:',
      '› **Platform** (iPhone, Android, TV, Mac, Windows, Linux)',
      '› **App version** (Settings › About)',
      '› What you tried, and a **screenshot** if you can',
      '',
      'Fixed? Type **/solved** to close the post. ',
    ].join('\n'),
  });
  await thread.send({ embeds: [embed], components: [linkRow([{ label: 'FAQ', url: links.faq }])] });
}

// ---------- wiring ----------

client.once(Events.ClientReady, async (c) => {
  log(`Signed in as ${c.user.tag}`);
  useAvatar(c.user.displayAvatarURL({ extension: 'png', size: 128 }));
  c.user.setPresence({ activities: [{ name: 'yorin.app · /latest', type: ActivityType.Watching }], status: 'online' });
  const guild = await c.guilds.fetch(config.guildId);
  await guild.channels.fetch();
  await guild.roles.fetch();
  const all = [...definitions, ...modDefinitions, ...giveawayDefinitions, ...pollDefinitions];
  await guild.commands.set(all);
  log(`Registered ${all.length} commands in ${guild.name}`);
  await syncBeta(guild, c.user.id).catch((e) => log('beta setup', e.message));
  await syncInstallGuide(guild).catch((e) => log('install guide', e.message));
  await syncHelpdeskPanel(guild, c.user.id).catch((e) => log('help desk', e.message));
  await syncIntros(guild).catch((e) => log('intros', e.message));
  await syncAppealsServer(c).catch((e) => log('appeals server', e.message));
  await syncGiveaways(guild, c).catch((e) => log('giveaways', e.message));
  await syncPolls(guild, c).catch((e) => log('polls', e.message));
  const tick = async () => {
    await checkReleases(guild).catch((e) => log('releases', e));
    await checkNightly(guild).catch((e) => log('nightly', e));
  };
  await tick();
  setInterval(tick, config.releaseInterval * 60_000);
  setInterval(() => watchServices(guild).catch((e) => log('monitor', e.message)), 5 * 60_000);
});

client.on(Events.ThreadCreate, async (thread, newlyCreated) => {
  if (!newlyCreated || thread.guildId !== config.guildId) return;
  if (thread.parent?.type === ChannelType.GuildForum && thread.parent.name === config.names.help) {
    // Give the starter message a moment so the greeting lands under it.
    setTimeout(() => greetHelpPost(thread as never).catch((e) => log('greet', e.message)), 1500);
  }
});

// Inviting the bot to the appeals server sets it up right away.
client.on(Events.GuildCreate, () => void syncAppealsServer(client).catch((e) => log('appeals server', e.message)));
client.on(Events.GuildMemberAdd, (m) => {
  void mirrorStaff(m).catch((e) => log('appeals roles', e.message));
  void onJoin(m).catch((e) => log('joins', e.message));
});
client.on(Events.GuildMemberRemove, (m) => void onLeave(m).catch((e) => log('joins', e.message)));
client.on(Events.GuildMemberUpdate, (_, m) => void onMainMemberUpdate(m).catch((e) => log('appeals roles', e.message)));
client.on(Events.MessageCreate, (m) => void onMessage(m).catch((e) => log('achievements', e.message)));
client.on(Events.MessageReactionAdd, (r) => void onSuggestionVote(r).catch((e) => log('top suggestions', e.message)));
client.on(Events.MessageReactionRemove, (r) => void onSuggestionVote(r).catch((e) => log('top suggestions', e.message)));

client.on(Events.InteractionCreate, async (i) => {
  try {
    if (i.isChatInputCommand() && i.commandName === 'giveaway') await onGiveawayCommand(i);
    else if (i.isChatInputCommand() && i.commandName === 'poll') await onPollCommand(i);
    else if (i.isChatInputCommand()) await (isModCommand(i.commandName) ? onModCommand(i) : onCommand(i));
    else if (i.isAutocomplete() && i.commandName === 'giveaway') await onGiveawayAutocomplete(i);
    else if (i.isAutocomplete() && i.commandName === 'poll') await onPollAutocomplete(i);
    else if (i.isAutocomplete()) await onAutocomplete(i);
    else if (i.isButton() && i.customId.startsWith('gw:')) await onGiveawayButton(i);
    else if ((i.isButton() || i.isStringSelectMenu()) && i.customId.startsWith('poll:')) await onPollComponent(i);
    else if (i.isButton() && i.customId.startsWith('appeal:')) await onAppealButton(i);
    else if (i.isModalSubmit() && i.customId.startsWith('appeal:')) await onAppealModal(i);
    else if (i.isButton() && i.customId.startsWith('beta:')) await onBetaButton(i);
    else if (i.isButton() && /^(ticket|apply):/.test(i.customId)) await onHelpdeskButton(i);
    else if (i.isModalSubmit() && /^(ticket|apply):/.test(i.customId)) await onHelpdeskModal(i);
    else if (i.isModalSubmit()) await onModal(i);
  } catch (e) {
    log('interaction', e);
    if (i.isRepliable()) {
      const payload = { embeds: [card({ title: 'Something went wrong', description: 'Please try again in a moment.', color: color.red })], flags: MessageFlags.Ephemeral as const };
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
