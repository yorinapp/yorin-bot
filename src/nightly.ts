/**
 * Yorin Nightly: the beta channel. Owns the Beta Tester role and #beta-releases (created on start if missing),
 * the pinned opt-in card with its Join / Leave buttons, and the watcher for yorinapp/yorin-nightly releases.
 * Nightlies are announced only in #beta-releases, never in #releases or #announcements.
 */
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  MessageFlags,
  PermissionFlagsBits,
  type ButtonInteraction,
  type Guild,
  type GuildMember,
  type OverwriteResolvable,
  type Role,
  type TextChannel,
} from 'discord.js';
import { upsertPinned } from './community.ts';
import { config } from './config.ts';
import { GhError, gh, type Asset, type GhRelease } from './releases.ts';
import { kv } from './store.ts';
import { bullets, bytes, card, color, linkRow, links, steps, tidyNotes } from './ui.ts';

export const nightlyRepo = 'yorinapp/yorin-nightly';

export type Nightly = {
  id: number;
  tag: string;
  /** The release name, e.g. "Yorin Nightly 20261209". */
  name: string;
  notes: string;
  url: string;
  published: Date;
  assets: Asset[];
};

export function parseNightly(r: GhRelease): Nightly {
  return {
    id: r.id,
    tag: r.tag_name,
    name: r.name || r.tag_name,
    notes: r.body ?? '',
    url: r.html_url,
    published: new Date(r.published_at),
    assets: r.assets.map((a) => ({ name: a.name, size: a.size, url: a.browser_download_url })),
  };
}

/** Published nightlies, newest first. A missing repo or no releases is "nothing yet" (empty list), not an error. */
export async function nightlies(): Promise<Nightly[]> {
  try {
    const list = await gh<GhRelease[]>(`/repos/${nightlyRepo}/releases?per_page=10`);
    return list
      .filter((r) => !r.draft)
      .map(parseNightly)
      .sort((a, b) => b.published.getTime() - a.published.getTime());
  } catch (e) {
    if (e instanceof GhError && e.status === 404) return [];
    throw e;
  }
}

let cache: { at: number; release: Nightly | null } | undefined;
/** The newest nightly (null when there is none yet), cached for two minutes. */
export async function latestNightly(fresh = false): Promise<Nightly | null> {
  if (!fresh && cache && Date.now() - cache.at < 120_000) return cache.release;
  const release = (await nightlies())[0] ?? null;
  cache = { at: Date.now(), release };
  return release;
}

/** Download buttons by platform. Ignores latest.json, signatures and .tar.gz updater archives. */
export function nightlyButtons(r: Nightly) {
  const files = r.assets.filter((a) => !/\.(sig|tar\.gz|json|sha256)$/i.test(a.name) && !/Friends/i.test(a.name));
  const find = (re: RegExp) => files.filter((a) => re.test(a.name));
  const buttons: { label: string; url: string }[] = [];
  const add = (name: string, a?: Asset) => a && buttons.push({ label: `${name} · ${bytes(a.size)}`, url: a.url });

  const apks = find(/^YorinNightly.*\.apk$/i);
  add('Android & TV', apks.find((a) => /universal/i.test(a.name)) ?? apks.find((a) => !/(arm|x86|v7a|v8a)/i.test(a.name)) ?? apks[0]);
  add('iPhone IPA', find(/^YorinNightly\.ipa$/i)[0]);
  const dmgs = find(/\.dmg$/i);
  const arm = dmgs.find((a) => /arm64|aarch64/i.test(a.name));
  const intel = dmgs.find((a) => /x64|x86_64|intel/i.test(a.name));
  if (arm || intel) add('Mac (Apple)', arm), add('Mac (Intel)', intel);
  else add('Mac', dmgs[0]);
  const win = find(/\.exe$/i)[0] ?? find(/\.msi$/i)[0];
  add('Windows', win);
  add('AppImage', find(/\.AppImage$/i)[0]);
  add('.deb', find(/\.deb$/i)[0]);
  return buttons;
}

/** Link rows of at most five buttons each (Discord allows five rows). */
function rows(buttons: { label: string; url: string }[]) {
  const out: ReturnType<typeof linkRow>[] = [];
  for (let n = 0; n < buttons.length && out.length < 5; n += 5) out.push(linkRow(buttons.slice(n, n + 5)));
  return out;
}

const sidestoreButton = { label: 'Add to SideStore', url: links.nightlySidestoreSource };

/** The Beta Tester role: by ID, falling back to the name. */
export const betaRole = (guild: Guild): Role | undefined =>
  guild.roles.cache.get(config.betaRoleId) ?? guild.roles.cache.find((r) => r.name === config.names.betaRole);

export function nightlyMessage(r: Nightly, role?: Role) {
  const embed = card({ title: r.name, url: r.url, color: color.indigo, description: tidyNotes(r.notes) || '*Fixes and improvements.*' }).addFields(
    { name: 'Version', value: `**${r.name}**`, inline: true },
    { name: 'Released', value: `<t:${Math.floor(r.published.getTime() / 1000)}:D>`, inline: true },
    { name: 'Update', value: 'The app updates itself', inline: true },
  );
  const buttons = [{ label: 'Release notes', url: r.url }, ...nightlyButtons(r)];
  if (r.assets.some((a) => /^YorinNightly\.ipa$/i.test(a.name))) buttons.push(sidestoreButton);
  return {
    content: `${role ?? ''} **${r.name} is out.** Beta: expect bugs.`.trim(),
    embeds: [embed],
    components: rows(buttons),
    allowedMentions: { roles: role ? [role.id] : [] },
  };
}

// ---------- /nightly ----------

export async function nightlyCard() {
  let release: Nightly | null = null;
  let failed = false;
  try {
    release = await latestNightly();
  } catch {
    failed = true;
  }
  const embed = card({
    title: 'Yorin Nightly',
    url: links.nightlyRepo,
    color: color.indigo,
    description: [
      'Beta builds for testing. It is a **separate app** that installs next to the regular Yorin and keeps its own data. It updates itself and signs in to the same Yorin account. Expect bugs: report them with **/bug**.',
      '',
      '**iPhone & iPad**',
      steps(['Set up **SideStore** (see /download ios).', 'In SideStore, add the Yorin source (button below) if you have not, then install **Yorin Nightly** from it.']),
      '',
      '**Android & Android TV**',
      steps(['Download the APK below (the universal build; TV uses it too).', 'Open it and allow installs from your browser or files app.']),
      '',
      '**Mac, Windows & Linux**',
      bullets([
        '**Mac:** open the .dmg and drag Yorin Nightly to Applications. The build is not notarised, so the first time **right-click › Open**.',
        '**Windows:** run the installer.',
        '**Linux:** make the AppImage executable and run it, or install the .deb.',
      ]),
      '',
      `Want pings for new builds? Join the beta in **#${config.names.betaReleases}**.`,
    ].join('\n'),
  });
  if (!release) {
    embed.addFields({ name: 'Latest', value: failed ? '*GitHub is not answering, try again soon*' : '**No nightly yet.** The first build will be announced here.', inline: true });
    return { embeds: [embed], components: [linkRow([{ label: 'Nightly repository', url: links.nightlyRepo }, sidestoreButton])] };
  }
  embed.addFields({ name: 'Latest', value: `**${release.name}** · <t:${Math.floor(release.published.getTime() / 1000)}:R>`, inline: true });
  const buttons = [...nightlyButtons(release), sidestoreButton, { label: 'Release notes', url: release.url }];
  return { embeds: [embed], components: rows(buttons) };
}

// ---------- setup and opt-in card ----------

const log = (...args: unknown[]) => console.log(new Date().toISOString(), ...args);

async function logCreated(guild: Guild, what: string) {
  const modLog = guild.channels.cache.find((c) => c.name === config.names.modLog) as TextChannel | undefined;
  await modLog
    ?.send({ embeds: [card({ title: 'Nightly setup', description: what, color: color.green })], allowedMentions: { parse: [] } })
    .catch(() => {});
}

/** Creates the Beta Tester role and #beta-releases when missing. Never renames or deletes anything. */
export async function ensureBeta(guild: Guild, botId: string): Promise<{ role: Role | undefined; channel: TextChannel | undefined }> {
  let role = betaRole(guild);
  if (!role) {
    role = await guild.roles
      .create({ name: config.names.betaRole, mentionable: true, permissions: [], reason: 'Yorin Nightly opt-in role' })
      .catch((e) => (log('beta role', e.message), undefined));
    if (role) {
      log(`beta: created role ${role.name}`);
      await logCreated(guild, `Created the role **${role.name}** (mentionable, no permissions).`);
    }
  }

  let channel = guild.channels.cache.find((c) => c.name === config.names.betaReleases && c.type === ChannelType.GuildText) as TextChannel | undefined;
  if (!channel) {
    const releases = guild.channels.cache.find((c) => c.name === config.names.releases);
    // Mirror #releases: same overwrites (read for everyone, staff and bot post), plus the bot itself.
    const overwrites: OverwriteResolvable[] = releases && 'permissionOverwrites' in releases
      ? releases.permissionOverwrites.cache.map((o) => ({ id: o.id, type: o.type, allow: o.allow, deny: o.deny }))
      : [
          {
            id: guild.roles.everyone.id,
            allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.ReadMessageHistory],
            deny: [PermissionFlagsBits.SendMessages, PermissionFlagsBits.AddReactions, PermissionFlagsBits.CreatePublicThreads],
          },
        ];
    overwrites.push({
      id: botId,
      allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks, PermissionFlagsBits.ManageMessages, PermissionFlagsBits.ReadMessageHistory],
    });
    channel = await guild.channels
      .create({
        name: config.names.betaReleases,
        type: ChannelType.GuildText,
        parent: releases?.parentId ?? undefined,
        topic: 'Yorin Nightly: beta builds for testing. Expect bugs; report them in this channel\'s threads or with /bug.',
        permissionOverwrites: overwrites,
        reason: 'Yorin Nightly beta channel',
      })
      .catch((e) => (log('beta channel', e.message), undefined));
    if (channel) {
      log(`beta: created #${channel.name}`);
      await logCreated(guild, `Created ${channel} (same permissions as #${config.names.releases}).`);
    }
  }
  return { role, channel };
}

const betaCard = () => ({
  embeds: [
    card({
      title: 'Yorin Nightly',
      url: links.nightlyRepo,
      color: color.indigo,
      description: [
        'Want to try new things before everyone else? **Yorin Nightly** is the beta build, made for testing. Expect bugs.',
        '',
        bullets([
          'A **separate app**, "Yorin Nightly": it installs next to the regular Yorin and has its **own data**.',
          'It **updates itself**.',
          'It signs in to the **same Yorin account**.',
        ]),
        '',
        `Join the beta to get pinged for every new build here. Install steps: **/nightly**. Found a bug? Report it in this channel's threads or with **/bug**.`,
      ].join('\n'),
    }),
  ],
  components: [
    new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder().setCustomId('beta:join').setLabel('Join beta').setStyle(ButtonStyle.Success),
      new ButtonBuilder().setCustomId('beta:leave').setLabel('Leave beta').setStyle(ButtonStyle.Secondary),
    ),
  ],
});

/** Startup: role, channel and the pinned card (kept up to date). */
export async function syncBeta(guild: Guild, botId: string) {
  const { channel } = await ensureBeta(guild, botId);
  if (channel) await upsertPinned(channel, betaCard());
}

export async function onBetaButton(i: ButtonInteraction) {
  const reply = (description: string, c: number = color.green) =>
    i.reply({ embeds: [card({ title: 'Yorin Nightly', description, color: c })], flags: MessageFlags.Ephemeral });
  const role = i.guild ? betaRole(i.guild) : undefined;
  const member = i.member && 'roles' in i.member && !Array.isArray(i.member.roles) ? (i.member as never as GuildMember) : null;
  if (!role || !member) return void (await reply('The beta role is not set up yet. Please try again in a moment.', color.amber));
  const join = i.customId === 'beta:join';
  try {
    if (join) await member.roles.add(role, 'Joined the Yorin Nightly beta');
    else await member.roles.remove(role, 'Left the Yorin Nightly beta');
  } catch (e) {
    log('beta role', (e as Error).message);
    return void (await reply('I could not change your role. A moderator has been asked to check my permissions.', color.red));
  }
  await reply(join ? `You are in. You will be pinged for new builds. Install steps: **/nightly**.` : 'You left the beta. You will not be pinged any more.');
}

// ---------- watcher ----------

/** Announces new nightlies in #beta-releases only, pinging Beta Tester. Same store as the release announcer, own key. */
export async function checkNightly(guild: Guild) {
  let list: Nightly[];
  try {
    list = await nightlies();
  } catch (e) {
    log('nightly:', (e as Error).message);
    return;
  }
  cache = { at: Date.now(), release: list[0] ?? null };
  const key = 'release:nightly';
  const seen = kv.get(key);
  if (!list.length) {
    // Nothing yet: remember that, so the first build that ever appears is announced.
    if (seen === undefined) kv.set(key, '0');
    return;
  }
  const newest = list[0]!;
  if (seen === String(newest.id)) return;
  kv.set(key, String(newest.id));
  if (seen === undefined) {
    log(`nightly: remembering ${newest.tag}`);
    return;
  }
  const channel = guild.channels.cache.find((c) => c.name === config.names.betaReleases && c.type === ChannelType.GuildText) as TextChannel | undefined;
  const role = betaRole(guild);
  const lastId = Number(seen) || 0;
  // Oldest first, at most three, so a long outage does not flood the channel.
  const fresh = list.filter((r) => r.id > lastId).slice(0, 3).reverse();
  for (const r of fresh) {
    log(`nightly: announcing ${r.tag}`);
    await channel?.send(nightlyMessage(r, role)).catch((e) => log('post #beta-releases', e.message));
  }
}
