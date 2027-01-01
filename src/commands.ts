/** Slash commands: definitions (registered on startup) and their handlers. */
import {
  ActionRowBuilder,
  ChannelType,
  MessageFlags,
  ModalBuilder,
  PermissionFlagsBits,
  SlashCommandBuilder,
  TextInputBuilder,
  TextInputStyle,
  type AutocompleteInteraction,
  type ChatInputCommandInteraction,
  type ForumChannel,
  type Guild,
  type ModalSubmitInteraction,
} from 'discord.js';
import { config } from './config.ts';
import { faqs, install } from './content.ts';
import { label, latest, pick, totalDownloads, type App, type Release } from './releases.ts';
import { kv, tags } from './store.ts';
import { award } from './community.ts';
import { checkServices, statusLine } from './monitor.ts';
import { onCloseCommand, openCrashChat } from './helpdesk.ts';
import { nightlyCard } from './nightly.ts';
import { sourcesMessage } from './sources.ts';
import { wikiApps, wikiRepos, wikiReposMessage, type WikiApp } from './wiki.ts';
import { bullets, bytes, card, color, linkRow, links, platforms, type PlatformKey } from './ui.ts';

const platformChoices = (Object.keys(platforms) as PlatformKey[]).map((k) => ({ name: `${platforms[k].label}`, value: k }));
const forUser = (c: SlashCommandBuilder) => c.addUserOption((o) => o.setName('for').setDescription('Mention someone with the answer'));

export const definitions = [
  new SlashCommandBuilder().setName('latest').setDescription('The newest Yorin version on every platform'),
  forUser(
    new SlashCommandBuilder()
      .setName('download')
      .setDescription('How to install Yorin')
      .addStringOption((o) => o.setName('platform').setDescription('Your device').setRequired(true).addChoices(...platformChoices)),
  ),
  forUser(
    new SlashCommandBuilder()
      .setName('faq')
      .setDescription('Answers to common questions')
      .addStringOption((o) => o.setName('topic').setDescription('What do you want to know?').setRequired(true).setAutocomplete(true)),
  ),
  new SlashCommandBuilder()
    .setName('bug')
    .setDescription('Report a bug (opens a short form)')
    .addStringOption((o) => o.setName('platform').setDescription('Where does it happen?').setRequired(true).addChoices(...platformChoices)),
  new SlashCommandBuilder()
    .setName('crash')
    .setDescription('Report a crash privately (opens a chat with the team)')
    .addStringOption((o) => o.setName('platform').setDescription('Which app crashed?').setRequired(true).addChoices(...platformChoices)),
  new SlashCommandBuilder()
    .setName('suggest')
    .setDescription('Suggest a feature (opens a short form)')
    .addStringOption((o) =>
      o
        .setName('platform')
        .setDescription('Which app?')
        .setRequired(true)
        .addChoices({ name: 'Every platform', value: 'all' }, ...platformChoices),
    ),
  forUser(
    new SlashCommandBuilder()
      .setName('sources')
      .setDescription('Where sources come from; pick an app for its repository links from the wotaku wiki')
      .addStringOption((o) => o.setName('app').setDescription('Mihon, Aidoku, Seanime, Stremio, …').setAutocomplete(true)),
  ),
  new SlashCommandBuilder().setName('nightly').setDescription('Try the beta: how to install Yorin Nightly'),
  new SlashCommandBuilder().setName('solved').setDescription('Mark this help post as solved and close it'),
  new SlashCommandBuilder().setName('close').setDescription('Close this ticket or candidate chat'),
  new SlashCommandBuilder().setName('status').setDescription('Is everything up? Website, accounts and downloads'),
  new SlashCommandBuilder().setName('about').setDescription('What Yorin is, in one card'),
  forUser(new SlashCommandBuilder().setName('github').setDescription('The Yorin source code on GitHub, and how to contribute')),
  new SlashCommandBuilder()
    .setName('stats')
    .setDescription('Account and download numbers (staff)')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),
  new SlashCommandBuilder()
    .setName('tag')
    .setDescription('Saved answers anyone can post; staff can add their own')
    .addSubcommand((s) =>
      s
        .setName('show')
        .setDescription('Post a saved answer')
        .addStringOption((o) => o.setName('name').setDescription('Tag').setRequired(true).setAutocomplete(true))
        .addUserOption((o) => o.setName('for').setDescription('Mention someone with the answer')),
    )
    .addSubcommand((s) => s.setName('list').setDescription('Every saved answer'))
    .addSubcommand((s) =>
      s
        .setName('set')
        .setDescription('Create or edit a tag (staff)')
        .addStringOption((o) => o.setName('name').setDescription('Short name, e.g. vpn').setRequired(true).setMaxLength(32)),
    )
    .addSubcommand((s) =>
      s
        .setName('delete')
        .setDescription('Delete a tag (staff)')
        .addStringOption((o) => o.setName('name').setDescription('Tag').setRequired(true).setAutocomplete(true)),
    ),
].map((c) => c.toJSON());

const isStaff = (i: ChatInputCommandInteraction | ModalSubmitInteraction) =>
  i.memberPermissions?.has(PermissionFlagsBits.ManageMessages) ?? false;

const mention = (i: ChatInputCommandInteraction) => {
  const user = i.options.getUser('for');
  return user ? { content: `${user}`, allowedMentions: { users: [user.id] } } : { allowedMentions: { parse: [] as never[] } };
};

// ---------- /latest ----------

async function latestCard(): Promise<{ embeds: ReturnType<typeof card>[]; components: ReturnType<typeof linkRow>[] }> {
  const apps: App[] = ['ios', 'android', 'desktop'];
  const results = await Promise.allSettled(apps.map((a) => latest(a)));
  const embed = card({ title: 'Latest Yorin', description: 'Every app updates itself. Here is what is out right now.', url: links.download });
  results.forEach((r, n) => {
    const app = apps[n]!;
    const p = app === 'desktop' ? platforms.desktop : platforms[app];
    embed.addFields({
      name: `${app === 'android' ? 'Android & TV' : p.label}`,
      value:
        r.status === 'fulfilled'
          ? `**${label(r.value)}**\n<t:${Math.floor(r.value.published.getTime() / 1000)}:R>\n[Release notes](${r.value.url})`
          : '*GitHub is not answering*',
      inline: true,
    });
  });
  return {
    embeds: [embed],
    components: [
      linkRow([
        { label: 'Download', url: links.download },
        { label: 'iOS', url: 'https://github.com/yorinapp/yorin-ios/releases/latest' },
        { label: 'Android', url: 'https://github.com/yorinapp/yorin-android/releases/latest' },
        { label: 'Desktop', url: 'https://github.com/yorinapp/yorin-desktop/releases/latest' },
      ]),
    ],
  };
}

// ---------- /download ----------

export async function downloadCard(key: PlatformKey) {
  const p = platforms[key];
  const guide = install[key];
  const embed = card({ title: `${guide.title}`, color: p.color, url: `${links.download}` })
    .setDescription([guide.body, guide.extra].filter(Boolean).join('\n\n'))
    .addFields({ name: 'Needs', value: guide.needs, inline: true });
  const buttons: { label: string; url: string; emoji?: string }[] = [];
  try {
    const app: App = key === 'tv' ? 'android' : key;
    const release = await latest(app);
    const files = pick(release);
    embed.addFields({ name: 'Latest', value: `**${label(release)}** · <t:${Math.floor(release.published.getTime() / 1000)}:R>`, inline: true });
    const add = (name: string, asset?: { url: string; size: number }, emoji?: string) =>
      asset && buttons.push({ label: `${name} · ${bytes(asset.size)}`, url: asset.url, emoji });
    if (key === 'ios') {
      buttons.push({ label: 'Get SideStore', url: links.sidestoreHome }, { label: 'Setup guide', url: links.sidestore });
      add('Yorin.ipa', files.ipa);
    }
    if (key === 'android') add('Download for phones', files.apk64), add('Older phones (32-bit)', files.apk32);
    if (key === 'tv') add('Download for TV', files.apk32), add('Newer TVs (64-bit)', files.apk64);
    if (key === 'android' || key === 'tv') buttons.push({ label: 'Obtainium', url: links.obtainium });
    if (key === 'desktop') {
      add('Mac (Apple)', files.macArm);
      add('Mac (Intel)', files.macIntel);
      add('Windows', files.windows);
      add('AppImage', files.appImage);
      add('.deb', files.deb);
    }
  } catch {
    embed.addFields({ name: 'Latest', value: '*GitHub is not answering, use the website*', inline: true });
  }
  if (buttons.length < 5) buttons.push({ label: 'yorin.app/download', url: links.download });
  return { embeds: [embed], components: [linkRow(buttons)] };
}

// ---------- forms ----------

const input = (id: string, label: string, style: TextInputStyle, opts: { required?: boolean; placeholder?: string; max?: number } = {}) =>
  new ActionRowBuilder<TextInputBuilder>().addComponents(
    new TextInputBuilder()
      .setCustomId(id)
      .setLabel(label)
      .setStyle(style)
      .setRequired(opts.required ?? true)
      .setPlaceholder(opts.placeholder ?? '')
      .setMaxLength(opts.max ?? (style === TextInputStyle.Short ? 100 : 1500)),
  );

function bugModal(platform: string) {
  return new ModalBuilder()
    .setCustomId(`bug:${platform}`)
    .setTitle(`Bug report · ${platforms[platform as PlatformKey].label}`)
    .addComponents(
      input('title', 'Short title', TextInputStyle.Short, { placeholder: 'Reader jumps back a page after rotating', max: 90 }),
      input('version', 'App version', TextInputStyle.Short, { placeholder: 'Settings › About, e.g. 0.22.7 (69)', max: 40 }),
      input('steps', 'Steps to reproduce', TextInputStyle.Paragraph, { placeholder: '1. Open a chapter\n2. Rotate the phone\n3. …' }),
      input('expected', 'What should happen instead?', TextInputStyle.Paragraph, { required: false }),
      input('device', 'Device and system', TextInputStyle.Short, { placeholder: 'iPhone 15, iOS 26.1', required: false, max: 80 }),
    );
}

function ideaModal(platform: string) {
  const where = platform === 'all' ? 'every platform' : platforms[platform as PlatformKey].label;
  return new ModalBuilder()
    .setCustomId(`idea:${platform}`)
    .setTitle(`Feature idea · ${where}`)
    .addComponents(
      input('title', 'Short title', TextInputStyle.Short, { placeholder: 'Download a whole season at once', max: 90 }),
      input('idea', 'What would you like?', TextInputStyle.Paragraph),
      input('why', 'Why does it matter to you?', TextInputStyle.Paragraph, { required: false }),
    );
}

async function forumPost(guild: Guild, forumName: string, tagNames: string[], name: string, payload: Parameters<ForumChannel['threads']['create']>[0]['message']) {
  const forum = guild.channels.cache.find((c) => c.type === ChannelType.GuildForum && c.name === forumName) as ForumChannel | undefined;
  if (!forum) throw new Error(`#${forumName} is missing`);
  const appliedTags = forum.availableTags.filter((t) => tagNames.includes(t.name)).map((t) => t.id);
  return forum.threads.create({ name, appliedTags, message: payload });
}

export async function onModal(i: ModalSubmitInteraction) {
  const [kind, platform = 'all'] = i.customId.split(':');
  const field = (id: string) => i.fields.getTextInputValue(id).trim();
  await i.deferReply({ flags: MessageFlags.Ephemeral });
  if (!i.guild) return;
  const p = platform === 'all' ? null : platforms[platform as PlatformKey];
  const tagName = p ? (platform === 'tv' ? 'Android TV' : platform === 'desktop' ? 'Desktop' : p.short) : null;

  if (kind === 'bug') {
    const embed = card({ title: `${field('title')}`, color: color.red })
      .addFields(
        { name: 'Platform', value: `${p!.label}`, inline: true },
        { name: 'Version', value: `\`${field('version')}\``, inline: true },
        { name: 'Device', value: field('device') || '—', inline: true },
        { name: 'Steps to reproduce', value: field('steps') },
      )
      .setFooter({ text: `Reported by ${i.user.username} · add screenshots below` });
    if (field('expected')) embed.addFields({ name: 'Expected', value: field('expected') });
    const thread = await forumPost(i.guild, config.names.bugs, [tagName!], field('title'), {
      content: `Reported by ${i.user}`,
      embeds: [embed],
      allowedMentions: { users: [] },
    });
    await thread.members.add(i.user.id).catch(() => {});
    if (i.member && 'roles' in i.member && !Array.isArray(i.member.roles)) await award(i.member as never, 'bugHunter');
    await i.editReply({ embeds: [card({ title: 'Bug filed', description: `Thanks! Your report is here: ${thread}\nAdd screenshots or a screen recording in the post.`, color: color.green })] });
    return;
  }

  if (kind === 'idea') {
    const embed = card({ title: `${field('title')}`, color: color.indigo, description: field('idea') })
      .addFields({ name: 'Platform', value: p ? `${p.label}` : 'Every platform', inline: true })
      .setFooter({ text: `Suggested by ${i.user.username} · vote with ` });
    if (field('why')) embed.addFields({ name: 'Why it matters', value: field('why') });
    const thread = await forumPost(i.guild, config.names.ideas, tagName ? [tagName] : [], field('title'), {
      content: `Suggested by ${i.user}`,
      embeds: [embed],
      allowedMentions: { users: [] },
    });
    kv.set(`idea-owner:${thread.id}`, i.user.id);
    await thread.members.add(i.user.id).catch(() => {});
    if (i.member && 'roles' in i.member && !Array.isArray(i.member.roles)) await award(i.member as never, 'ideaSpark');
    await i.editReply({ embeds: [card({ title: 'Idea posted', description: `Thanks! Others can vote on it here: ${thread}`, color: color.green })] });
    return;
  }

  if (kind === 'tag') {
    if (!isStaff(i)) return void i.editReply('Only staff can edit tags.');
    const name = platform;
    tags.put(name, field('content'), i.user.username);
    await i.editReply({ embeds: [card({ title: `Saved /tag ${name}`, description: field('content'), color: color.green })] });
  }
}

// ---------- dispatcher ----------

export async function onCommand(i: ChatInputCommandInteraction) {
  switch (i.commandName) {
    case 'latest': {
      await i.deferReply();
      return void (await i.editReply(await latestCard()));
    }
    case 'download': {
      await i.deferReply();
      const result = await downloadCard(i.options.getString('platform', true) as PlatformKey);
      return void (await i.editReply({ ...result, ...mention(i) }));
    }
    case 'faq': {
      const key = i.options.getString('topic', true);
      const faq = faqs.find((f) => f.key === key) ?? faqs.find((f) => f.title.toLowerCase().includes(key.toLowerCase()));
      if (!faq) return void (await i.reply({ content: 'No answer for that yet. Try **/tag list** or ask in the help forum.', flags: MessageFlags.Ephemeral }));
      return void (await i.reply({
        ...mention(i),
        embeds: [card({ title: `${faq.title}`, description: faq.answer })],
        components: [linkRow([{ label: 'More answers', url: links.faq }])],
      }));
    }
    case 'nightly': {
      await i.deferReply();
      return void (await i.editReply(await nightlyCard()));
    }
    case 'sources': {
      const app = i.options.getString('app');
      if (!app) return void (await i.reply({ ...mention(i), ...sourcesMessage() }));
      if (!(app in wikiApps)) {
        return void (await i.reply({ content: 'Pick an app from the list (start typing its name).', flags: MessageFlags.Ephemeral }));
      }
      await i.deferReply();
      try {
        return void (await i.editReply({ ...mention(i), ...wikiReposMessage(app as WikiApp, await wikiRepos(app as WikiApp)) }));
      } catch {
        return void (await i.editReply({ ...mention(i), ...sourcesMessage() }));
      }
    }
    case 'bug':
      return void (await i.showModal(bugModal(i.options.getString('platform', true))));
    case 'suggest':
      return void (await i.showModal(ideaModal(i.options.getString('platform', true))));
    case 'solved': {
      const ch = i.channel;
      if (!ch?.isThread() || ch.parent?.type !== ChannelType.GuildForum || ch.parent.name !== config.names.help) {
        return void (await i.reply({ content: 'Use **/solved** inside your post in the **help** forum.', flags: MessageFlags.Ephemeral }));
      }
      if (ch.ownerId !== i.user.id && !isStaff(i)) {
        return void (await i.reply({ content: 'Only the person who asked (or staff) can mark this solved.', flags: MessageFlags.Ephemeral }));
      }
      const solved = ch.parent.availableTags.find((t) => t.name === config.names.solvedTag);
      await i.reply({ embeds: [card({ title: 'Solved', description: `Marked solved by ${i.user}. Glad it worked out!\nThe post is now closed; open a new one any time.`, color: color.green })] });
      if (solved) await ch.setAppliedTags([...new Set([...ch.appliedTags, solved.id])]).catch(() => {});
      return void (await ch.setArchived(true, 'Solved').catch(() => {}));
    }
    case 'close':
      return void (await onCloseCommand(i));
    case 'crash': {
      const platform = i.options.getString('platform', true) as PlatformKey;
      return void (await openCrashChat(i, platform, platforms[platform].label));
    }
    case 'status': {
      await i.deferReply();
      const services = await checkServices();
      const allOk = services.every((s) => s.result.ok);
      return void (await i.editReply({
        embeds: [
          card({
            title: allOk ? 'Everything is up' : 'Something is off',
            color: allOk ? color.green : color.amber,
            description: services.map((s) => statusLine(s.name, s.result)).join('\n'),
          }),
        ],
      }));
    }
    case 'github':
      return void (await i.reply({
        ...mention(i),
        embeds: [
          card({
            title: 'yorinapp/yorin on GitHub',
            url: links.github,
            description: [
              'Yorin is **open source** (Apache 2.0): the iPhone, Android, desktop and website code all live in one repo.',
              '',
              bullets([
                '**Contribute:** start with CONTRIBUTING.md, every app builds from a clean clone',
                '**First steps:** issues labelled **good first issue**',
                '**Bugs and ideas:** open an issue, or use **/bug**, **/crash** and **/suggest** here',
                '**Questions about the code:** ask in #dev-chat',
              ]),
            ].join('\n'),
          }),
        ],
        components: [
          linkRow([
            { label: 'Repository', url: links.github },
            { label: 'Good first issues', url: `${links.github}/labels/good%20first%20issue` },
            { label: 'Contributing', url: `${links.github}/blob/main/CONTRIBUTING.md` },
            { label: 'Downloads', url: links.download },
          ]),
        ],
      }));
    case 'about':
      return void (await i.reply({
        embeds: [
          card({
            title: 'Yorin 夜輪',
            url: links.site,
            description: [
              '**Manga, manhwa, anime, movies and TV in one free app.**',
              '',
              bullets([
                'iPhone & iPad · Android · Android TV · Mac, Windows & Linux',
                'Optional account: backup, sync and QR sign-in',
                'Friends and recommendations',
                'Open source, no ads',
              ]),
            ].join('\n'),
          }).setImage('https://raw.githubusercontent.com/yorinapp/yorin-bot/main/assets/banner.png'),
        ],
        components: [
          linkRow([
            { label: 'yorin.app', url: links.site },
            { label: 'Download', url: links.download },
            { label: 'GitHub', url: links.github },
          ]),
        ],
      }));
    case 'stats': {
      await i.deferReply({ flags: MessageFlags.Ephemeral });
      const embed = card({ title: 'Yorin in numbers', color: color.indigo });
      const downloads = await Promise.allSettled((['ios', 'android', 'desktop'] as App[]).map(totalDownloads));
      const fmt = (n: number) => n.toLocaleString('en');
      embed.addFields(
        ...(['iOS', 'Android', 'Desktop'] as const).map((name, n) => ({
          name: `${name} downloads`,
          value: downloads[n]!.status === 'fulfilled' ? `**${fmt((downloads[n] as PromiseFulfilledResult<number>).value)}**` : '—',
          inline: true,
        })),
      );
      if (config.supabase.serviceRoleKey) {
        const res = await fetch(`${config.supabase.url}/rest/v1/admin_totals?select=*`, {
          headers: { apikey: config.supabase.serviceRoleKey, Authorization: `Bearer ${config.supabase.serviceRoleKey}` },
        }).catch(() => null);
        const row = res?.ok ? ((await res.json()) as Record<string, number>[])[0] : undefined;
        if (row) {
          embed.addFields(
            { name: 'Accounts', value: `**${fmt(row.users ?? 0)}** · +${fmt(row.new_7d ?? 0)} this week`, inline: true },
            { name: 'Active', value: `**${fmt(row.active_1d ?? 0)}** today · ${fmt(row.active_30d ?? 0)} this month`, inline: true },
            { name: 'Devices', value: `**${fmt(row.devices ?? 0)}**`, inline: true },
            { name: 'Library', value: `**${fmt(row.library_items ?? 0)}** titles`, inline: true },
            { name: 'Progress', value: `**${fmt(row.progress_rows ?? 0)}** rows`, inline: true },
            { name: 'Friends', value: `**${fmt(row.friendships ?? 0)}** · ${fmt(row.recommendations ?? 0)} recs`, inline: true },
          );
        } else embed.setDescription('*Account numbers unavailable right now.*');
      } else embed.setDescription('*Set `SUPABASE_SERVICE_ROLE_KEY` to see account numbers.*');
      return void (await i.editReply({ embeds: [embed] }));
    }
    case 'tag':
      return onTag(i);
  }
}

async function onTag(i: ChatInputCommandInteraction) {
  const sub = i.options.getSubcommand();
  if (sub === 'list') {
    const all = tags.list();
    const description = all.length ? all.map((t) => `\`${t.name}\` · ${t.uses} uses`).join('\n') : '*No tags yet. Staff can add one with /tag set.*';
    return void (await i.reply({ embeds: [card({ title: 'Tags', description })], flags: MessageFlags.Ephemeral }));
  }
  const name = i.options.getString('name', true).toLowerCase().replace(/[^a-z0-9-]/g, '-');
  if (sub === 'show') {
    const tag = tags.get(name);
    if (!tag) return void (await i.reply({ content: `No tag called \`${name}\`. See **/tag list**.`, flags: MessageFlags.Ephemeral }));
    tags.used(name);
    return void (await i.reply({ ...mention(i), embeds: [card({ title: `${tag.name}`, description: tag.content })] }));
  }
  if (!isStaff(i)) return void (await i.reply({ content: 'Only staff can change tags.', flags: MessageFlags.Ephemeral }));
  if (sub === 'delete') {
    return void (await i.reply({ content: tags.remove(name) ? `Deleted \`${name}\`.` : `No tag called \`${name}\`.`, flags: MessageFlags.Ephemeral }));
  }
  if (sub === 'set') {
    const current = tags.get(name);
    const modal = new ModalBuilder()
      .setCustomId(`tag:${name}`)
      .setTitle(`/tag ${name}`)
      .addComponents(
        new ActionRowBuilder<TextInputBuilder>().addComponents(
          new TextInputBuilder()
            .setCustomId('content')
            .setLabel('Answer (Markdown works)')
            .setStyle(TextInputStyle.Paragraph)
            .setMaxLength(3500)
            .setValue(current?.content ?? ''),
        ),
      );
    return void (await i.showModal(modal));
  }
}

export async function onAutocomplete(i: AutocompleteInteraction) {
  const focused = i.options.getFocused().toLowerCase();
  if (i.commandName === 'faq') {
    return void (await i.respond(
      faqs
        .filter((f) => !focused || f.title.toLowerCase().includes(focused) || f.key.includes(focused))
        .slice(0, 25)
        .map((f) => ({ name: `${f.title}`, value: f.key })),
    ));
  }
  if (i.commandName === 'sources') {
    return void (await i.respond(
      (Object.keys(wikiApps) as WikiApp[])
        .filter((k) => !focused || k.includes(focused) || wikiApps[k].label.toLowerCase().includes(focused) || wikiApps[k].kind.toLowerCase().includes(focused))
        .slice(0, 25)
        .map((k) => ({ name: `${wikiApps[k].label} · ${wikiApps[k].kind}`, value: k })),
    ));
  }
  if (i.commandName === 'tag') return void (await i.respond(tags.search(focused).map((t) => ({ name: t.name, value: t.name }))));
}

export type { Release };
