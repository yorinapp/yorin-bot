/**
 * Moderation with appeals. /warn, /timeout, /kick and /ban DM the member first (a banned member shares no server
 * with the bot afterwards, so the DM has to go out before the ban), log a numbered case in #mod-log, and bans and
 * timeouts carry an Appeal button. Appeals land in the staff-only #appeals channel with Accept and Deny.
 *
 * Discord drops button clicks from a member who shares no server with the bot, so a banned member appeals from the
 * small "Yorin Appeals" server instead: the ban DM links to it, and its #appeal channel holds the Appeal button.
 */
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  GuildDefaultMessageNotifications,
  MessageFlags,
  ModalBuilder,
  PermissionFlagsBits,
  SlashCommandBuilder,
  TextInputBuilder,
  TextInputStyle,
  ThreadAutoArchiveDuration,
  type ButtonInteraction,
  type ChatInputCommandInteraction,
  type Client,
  type Guild,
  type GuildMember,
  type ModalMessageModalSubmitInteraction,
  type ModalSubmitInteraction,
  type TextChannel,
  type User,
} from 'discord.js';
import { config } from './config.ts';
import { kv } from './store.ts';
import { card, color, linkRow } from './ui.ts';

const INVITE = 'https://discord.gg/T8rUAeHfu2';
const STAFF_ROLES = ['Admin', 'Moderator'];
/** After a denied appeal, the member may appeal the same case again after this long. */
const REAPPEAL_MS = 30 * 24 * 60 * 60_000;

type Kind = 'warn' | 'timeout' | 'kick' | 'ban' | 'unban' | 'untimeout';
type Case = { id: number; kind: Kind; userId: string; userTag: string; modId: string; reason: string; at: number; until?: number };
type Appeal = { status: 'pending' | 'accepted' | 'denied'; at: number };

const durations: Record<string, { label: string; ms: number }> = {
  '10m': { label: '10 minutes', ms: 10 * 60_000 },
  '1h': { label: '1 hour', ms: 60 * 60_000 },
  '6h': { label: '6 hours', ms: 6 * 60 * 60_000 },
  '1d': { label: '1 day', ms: 24 * 60 * 60_000 },
  '3d': { label: '3 days', ms: 3 * 24 * 60 * 60_000 },
  '7d': { label: '7 days', ms: 7 * 24 * 60 * 60_000 },
  '28d': { label: '28 days', ms: 28 * 24 * 60 * 60_000 },
};
const purge: Record<string, number> = { none: 0, '1h': 3600, '1d': 86_400, '7d': 604_800 };

const reason = (o: SlashCommandBuilder) =>
  o.addStringOption((s) => s.setName('reason').setDescription('Shown to the member and in the log').setRequired(true).setMaxLength(500));

function unbanDefinition() {
  return reason(
    new SlashCommandBuilder().setName('unban').setDescription('Lift a ban (in an appeal thread: that member)').setDefaultMemberPermissions(PermissionFlagsBits.BanMembers),
  ).addUserOption((o) => o.setName('user').setDescription('Who (paste their user ID if they are not listed). Not needed in an appeal thread.'));
}

export const modDefinitions = [
  reason(
    new SlashCommandBuilder()
      .setName('warn')
      .setDescription('Warn a member (DM and a logged case)')
      .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
      .addUserOption((o) => o.setName('member').setDescription('Who').setRequired(true)) as SlashCommandBuilder,
  ),
  reason(
    new SlashCommandBuilder()
      .setName('timeout')
      .setDescription('Mute a member for a while (they can appeal)')
      .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
      .addUserOption((o) => o.setName('member').setDescription('Who').setRequired(true))
      .addStringOption((o) =>
        o
          .setName('duration')
          .setDescription('How long')
          .setRequired(true)
          .addChoices(...Object.entries(durations).map(([value, d]) => ({ name: d.label, value }))),
      ) as SlashCommandBuilder,
  ),
  reason(
    new SlashCommandBuilder()
      .setName('kick')
      .setDescription('Remove a member (they can rejoin)')
      .setDefaultMemberPermissions(PermissionFlagsBits.KickMembers)
      .addUserOption((o) => o.setName('member').setDescription('Who').setRequired(true)) as SlashCommandBuilder,
  ),
  reason(
    new SlashCommandBuilder()
      .setName('ban')
      .setDescription('Ban a member (they get a DM with an Appeal button)')
      .setDefaultMemberPermissions(PermissionFlagsBits.BanMembers)
      .addUserOption((o) => o.setName('member').setDescription('Who').setRequired(true)) as SlashCommandBuilder,
  ).addStringOption((o) =>
    o
      .setName('delete_messages')
      .setDescription('Also delete their recent messages')
      .addChoices({ name: 'Keep messages', value: 'none' }, { name: 'Last hour', value: '1h' }, { name: 'Last day', value: '1d' }, { name: 'Last 7 days', value: '7d' }),
  ),
  unbanDefinition(),
  new SlashCommandBuilder()
    .setName('cases')
    .setDescription("A member's moderation history")
    .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
    .addUserOption((o) => o.setName('user').setDescription('Who').setRequired(true)),
];
export const isModCommand = (name: string) => modDefinitions.some((d) => d.name === name);

// ---------- storage ----------

function cases(userId: string): Case[] {
  return JSON.parse(kv.get(`mod:cases:${userId}`) || '[]');
}
function findCase(id: number): Case | undefined {
  const userId = kv.get(`mod:case:${id}`);
  return userId ? cases(userId).find((c) => c.id === id) : undefined;
}
function addCase(c: Omit<Case, 'id' | 'at'>): Case {
  const id = Number(kv.get('mod:case-count') ?? '0') + 1;
  kv.set('mod:case-count', String(id));
  const full = { ...c, id, at: Date.now() };
  kv.set(`mod:cases:${c.userId}`, JSON.stringify([...cases(c.userId), full]));
  kv.set(`mod:case:${id}`, c.userId);
  return full;
}
const appeal = (caseId: number): Appeal | undefined => JSON.parse(kv.get(`mod:appeal:${caseId}`) || 'null') ?? undefined;
const setAppeal = (caseId: number, status: Appeal['status']) => kv.set(`mod:appeal:${caseId}`, JSON.stringify({ status, at: Date.now() }));

// ---------- helpers ----------

const isStaff = (m: GuildMember) => m.id === m.guild.ownerId || m.roles.cache.some((r) => STAFF_ROLES.includes(r.name));
const channel = (guild: Guild, name: string) => guild.channels.cache.find((c) => c.name === name) as TextChannel | undefined;
const row = (...b: ButtonBuilder[]) => new ActionRowBuilder<ButtonBuilder>().addComponents(b);
const ts = (ms: number, style = 'R') => `<t:${Math.floor(ms / 1000)}:${style}>`;

const titles: Record<Kind, string> = {
  warn: 'Warning',
  timeout: 'Timeout',
  kick: 'Kick',
  ban: 'Ban',
  unban: 'Unban',
  untimeout: 'Timeout lifted',
};
const tones: Record<Kind, number> = { warn: color.amber, timeout: color.amber, kick: color.red, ban: color.red, unban: color.green, untimeout: color.green };

async function log(guild: Guild, c: Case, extra: { name: string; value: string; inline?: boolean }[] = []) {
  const embed = card({ title: `Case ${c.id} · ${titles[c.kind]}`, color: tones[c.kind] }).addFields(
    { name: 'Member', value: `<@${c.userId}> (${c.userTag})`, inline: true },
    { name: 'By', value: `<@${c.modId}>`, inline: true },
    ...(c.until ? [{ name: 'Until', value: ts(c.until, 'f'), inline: true }] : []),
    { name: 'Reason', value: c.reason },
    ...extra,
  );
  await channel(guild, config.names.modLog)?.send({ embeds: [embed], allowedMentions: { parse: [] } }).catch(() => {});
}

/** The DM a member gets. Bans and timeouts carry the Appeal button. */
function notice(c: Case, guildName: string) {
  const what: Record<string, string> = {
    warn: `You received a warning in **${guildName}**.`,
    timeout: `You were timed out in **${guildName}** until ${ts(c.until!, 'f')}. You can read but not post until then.`,
    kick: `You were removed from **${guildName}**. You can rejoin any time: ${INVITE}`,
    ban: `You were banned from **${guildName}**.`,
  };
  const appealable = c.kind === 'ban' || c.kind === 'timeout';
  const embed = card({ title: `${titles[c.kind]} · ${guildName}`, description: what[c.kind], color: tones[c.kind] }).addFields(
    { name: 'Reason', value: c.reason },
    {
      name: appealable ? 'Think this was a mistake?' : 'Questions?',
      value: appealable
        ? c.kind === 'ban'
          ? appealsInvite()
            ? 'Press **Appeal** to join the small Yorin Appeals server, then press **Appeal** in #appeal. A private thread opens where you can explain, and staff reply there.'
            : 'Email contact@yorin.app with your Discord username and why we should lift it.'
          : 'Press **Appeal** below and tell us why. A staff member will look at it. You can appeal once per case.'
        : 'Please re-read the rules in #rules. You can open a ticket in the help desk to talk to staff.',
    },
  );
  embed.setFooter({ text: `Case ${c.id}` });
  return {
    embeds: [embed],
    components:
      c.kind === 'ban'
        ? appealsInvite()
          ? [row(new ButtonBuilder().setURL(appealsInvite()!).setLabel('Appeal').setStyle(ButtonStyle.Link))]
          : []
        : appealable
          ? [row(new ButtonBuilder().setCustomId(`appeal:open:${c.id}`).setLabel('Appeal').setStyle(ButtonStyle.Primary))]
          : [],
  };
}

async function dm(user: User, payload: ReturnType<typeof notice> | { embeds: ReturnType<typeof card>[] }) {
  return user.send(payload).then(
    () => true,
    () => false,
  );
}

// ---------- commands ----------

export async function onModCommand(i: ChatInputCommandInteraction) {
  if (!i.inCachedGuild()) return;
  await i.deferReply({ flags: MessageFlags.Ephemeral });
  const why = i.options.getString('reason') ?? '';
  const done = (title: string, description: string, tone: number = color.green) => i.editReply({ embeds: [card({ title, description, color: tone })] });

  if (i.commandName === 'cases') {
    const user = i.options.getUser('user', true);
    const list = cases(user.id);
    if (!list.length) return void (await done(`No cases for ${user.username}`, 'Clean record.'));
    const lines = list
      .slice(-15)
      .reverse()
      .map((c) => `**#${c.id}** ${titles[c.kind]} · ${ts(c.at)} · by <@${c.modId}>\n› ${c.reason}${appeal(c.id) ? ` *(appeal ${appeal(c.id)!.status})*` : ''}`);
    return void (await done(`${user.username}: ${list.length} case${list.length === 1 ? '' : 's'}`, lines.join('\n'), color.indigo));
  }

  if (i.commandName === 'unban') {
    if (!(await mainStaff(i.client, i.user.id, PermissionFlagsBits.BanMembers))) return void (await done('Staff only', 'You need ban rights on the Yorin server.', color.red));
    const inThread = i.channel?.isThread() ? kv.get(`appeal-thread-user:${i.channel.id}`) : undefined;
    const user = i.options.getUser('user') ?? (inThread ? await i.client.users.fetch(inThread).catch(() => null) : null);
    if (!user) return void (await done('Who?', 'Pick the member, or run /unban inside their appeal thread.', color.amber));
    const main = await mainGuild(i.client);
    const ban = await main.bans.fetch(user.id).catch(() => null);
    if (!ban) return void (await done('Not banned', `${user} is not banned.`, color.amber));
    await main.members.unban(user.id, `${i.user.username}: ${why}`);
    const c = addCase({ kind: 'unban', userId: user.id, userTag: user.username, modId: i.user.id, reason: why });
    await log(main, c);
    // An open appeal for this ban is closed as accepted: the member gets the news and the invite in the thread and by DM.
    const banCase = cases(user.id).filter((x) => x.kind === 'ban').at(-1);
    if (banCase && appeal(banCase.id)?.status === 'pending') {
      await finishAppeal(i.client, banCase, true, i.user.id, why);
      return void (await done(`Unbanned ${user.username}`, `Case ${c.id}. Their appeal is closed as accepted; they got the invite in the thread and by DM.`));
    }
    return void (await done(`Unbanned ${user.username}`, `Case ${c.id}. They can rejoin with ${INVITE}`));
  }

  const user = i.options.getUser('member', true);
  const member = await i.guild.members.fetch({ user: user.id, force: true }).catch(() => null);
  if (user.id === i.user.id) return void (await done('Not on yourself', 'Pick someone else.', color.amber));
  if (user.bot) return void (await done('Not on bots', 'Manage bots from Server Settings.', color.amber));
  if (member && isStaff(member)) return void (await done('Not on staff', 'Staff are handled by the Admins, not with bot commands.', color.amber));
  if (!member && i.commandName !== 'ban') return void (await done('Not in the server', `${user} is not a member right now.`, color.amber));

  const kind = i.commandName as 'warn' | 'timeout' | 'kick' | 'ban';
  const able = { warn: true, timeout: member?.moderatable, kick: member?.kickable, ban: member ? member.bannable : true }[kind];
  if (!able) return void (await done('Cannot do that', "Yorin Bot's role has to be above theirs in Server Settings › Roles.", color.red));

  const duration = kind === 'timeout' ? durations[i.options.getString('duration', true)]! : undefined;
  const c = addCase({
    kind,
    userId: user.id,
    userTag: user.username,
    modId: i.user.id,
    reason: why,
    until: duration ? Date.now() + duration.ms : undefined,
  });
  // DM first: after a kick or ban the member shares no server with the bot and can't be messaged.
  const delivered = await dm(user, notice(c, i.guild.name));
  const audit = `${i.user.username} · case ${c.id}: ${why}`.slice(0, 512);
  if (kind === 'timeout') await member!.timeout(duration!.ms, audit);
  if (kind === 'kick') await member!.kick(audit);
  if (kind === 'ban') await i.guild.members.ban(user.id, { reason: audit, deleteMessageSeconds: purge[i.options.getString('delete_messages') ?? 'none'] });
  await log(i.guild, c, [{ name: 'DM', value: delivered ? 'Delivered' : 'Not delivered (their DMs are closed)', inline: true }]);
  const warns = cases(user.id).filter((x) => x.kind === 'warn').length;
  await done(
    `${titles[kind]} · ${user.username}`,
    [
      `Case ${c.id} logged in #${config.names.modLog}.`,
      delivered ? 'They got a DM with the reason.' : '**Their DMs are closed**, so they did not get the reason.',
      kind === 'warn' && warns >= 3 ? `This is warning **${warns}**. Consider a timeout.` : '',
    ]
      .filter(Boolean)
      .join('\n'),
  );
}

// ---------- appeals server ----------

const APPEALS_NAME = 'Yorin Appeals';
const APPEALS_ID = process.env.APPEALS_GUILD_ID || '1578033286893015165';
const appealsGuild = (client: Client) =>
  client.guilds.cache.find((g) => g.id !== config.guildId && (g.id === APPEALS_ID || g.name === APPEALS_NAME));
export const appealsInvite = () => kv.get('appeals:invite') || undefined;
const mainGuild = (client: Client) => client.guilds.fetch(config.guildId);

/** True when the user holds the given permission on the main server (appeals-server roles don't count). */
async function mainStaff(client: Client, userId: string, need: bigint) {
  const guild = await mainGuild(client);
  const member = await guild.members.fetch({ user: userId, force: true }).catch(() => null);
  return !!member && (member.id === guild.ownerId || member.permissions.has(need));
}

/**
 * Keeps the appeals server to one #appeal channel: members only read it and press Appeal, which opens a private
 * thread for them and the staff. No other chatting anywhere. Also keeps a permanent invite for the ban DMs.
 */
export async function syncAppealsServer(client: Client) {
  const guild = appealsGuild(client);
  if (!guild) return;
  await guild.channels.fetch();
  await guild.roles.fetch();
  // The Yorin moon under a red ban sign (assets/appeals-icon.png). Bump the version to push a new icon.
  if (kv.get('appeals:icon') !== '1') {
    await guild.setIcon('https://raw.githubusercontent.com/yorinapp/yorin-bot/main/assets/appeals-icon.png').then(
      () => kv.set('appeals:icon', '1'),
      () => {},
    );
  }
  const everyone = guild.roles.everyone;
  // Reading, plus writing inside threads: the only threads a member can see are their own private appeal threads.
  await everyone
    .setPermissions(
      [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.SendMessagesInThreads, PermissionFlagsBits.AttachFiles],
      'Appeals only',
    )
    .catch(() => {});
  await guild.setDefaultMessageNotifications(GuildDefaultMessageNotifications.OnlyMentions).catch(() => {});
  const staffRoles = await ensureStaffRoles(guild);
  await guild.roles.cache.find((r) => r.name === 'Appeals Staff')?.delete('Replaced by mirrored Admin and Moderator roles').catch(() => {});
  let channel = guild.channels.cache.find((c) => c.name === 'appeal' && c.type === ChannelType.GuildText) as TextChannel | undefined;
  channel ??= await guild.channels.create({ name: 'appeal', type: ChannelType.GuildText, topic: 'Banned from the Yorin server? Appeal here.' });
  await channel.permissionOverwrites.edit(everyone, {
    ViewChannel: true,
    ReadMessageHistory: true,
    SendMessages: false,
    AddReactions: false,
    CreatePublicThreads: false,
    CreatePrivateThreads: false,
    SendMessagesInThreads: true,
    AttachFiles: true,
  });
  for (const role of staffRoles) {
    await channel.permissionOverwrites.edit(role, { SendMessages: true, SendMessagesInThreads: true, ManageThreads: true, ManageMessages: true });
  }
  for (const c of guild.channels.cache.values()) {
    if (c.id !== channel.id && 'permissionOverwrites' in c) await c.permissionOverwrites.edit(everyone, { ViewChannel: false }).catch(() => {});
  }

  const panel = {
    embeds: [
      card({
        title: 'Appeal a ban from Yorin',
        description: [
          'This server only exists so you can appeal.',
          '',
          '**1.** Press **Appeal**. A private thread opens that only you and the staff can see.',
          '**2.** Write there what happened and why you think the ban should be lifted.',
          '**3.** Staff reply in the thread. The decision is posted there and sent to you by DM.',
          '',
          '› One appeal per ban. If it is declined, you can try again after 30 days.',
          '› Be honest and respectful. Spam or abuse ends the appeal.',
        ].join('\n'),
      }),
    ],
    components: [row(new ButtonBuilder().setCustomId('appeal:start').setLabel('Appeal').setStyle(ButtonStyle.Primary))],
  };
  const known = kv.get('appeals:panel');
  const existing = known ? await channel.messages.fetch(known).catch(() => null) : null;
  if (existing) await existing.edit(panel);
  else kv.set('appeals:panel', (await channel.send(panel)).id);

  const invites = await guild.invites.fetch().catch(() => null);
  const saved = appealsInvite();
  if (!saved || !invites?.some((inv) => inv.url === saved)) {
    const invite = await channel.createInvite({ maxAge: 0, maxUses: 0, unique: false, reason: 'Ban DMs link here' });
    kv.set('appeals:invite', invite.url);
  }
  for (const member of (await guild.members.fetch()).values()) await mirrorStaff(member);
  await guild.commands.set([unbanDefinition()]);
}

/** Admin and Moderator exist on the appeals server too, so staff are recognised (and added to threads) there. */
async function ensureStaffRoles(guild: Guild) {
  const specs = [
    { name: 'Admin', color: color.gold, permissions: [PermissionFlagsBits.Administrator] },
    { name: 'Moderator', color: color.amber, permissions: [PermissionFlagsBits.ManageThreads, PermissionFlagsBits.ManageMessages, PermissionFlagsBits.KickMembers, PermissionFlagsBits.BanMembers] },
  ];
  const roles = [];
  for (const spec of specs) {
    const role =
      guild.roles.cache.find((r) => r.name === spec.name) ??
      (await guild.roles.create({ ...spec, hoist: true, reason: 'Mirrors the Yorin server staff roles' }));
    await role.setPermissions(spec.permissions, 'Yorin staff permissions').catch(() => {});
    roles.push(role);
  }
  return roles;
}

/** Gives an appeals-server member the staff roles they hold on the main server, and takes away the ones they don't. */
export async function mirrorStaff(member: GuildMember) {
  if (member.user.bot || member.guild.id === config.guildId) return;
  const guild = appealsGuild(member.client);
  if (!guild || member.guild.id !== guild.id) return;
  const main = await mainGuild(member.client);
  const onMain = await main.members.fetch({ user: member.id, force: true }).catch(() => null);
  for (const name of STAFF_ROLES) {
    const role = guild.roles.cache.find((r) => r.name === name);
    if (!role) continue;
    const should = !!onMain?.roles.cache.some((r) => r.name === name);
    if (should && !member.roles.cache.has(role.id)) await member.roles.add(role, 'Staff on the Yorin server').catch(() => {});
    if (!should && member.roles.cache.has(role.id)) await member.roles.remove(role, 'No longer staff on the Yorin server').catch(() => {});
  }
}

/** A role change on the main server is mirrored to the appeals server right away. */
export async function onMainMemberUpdate(member: GuildMember) {
  if (member.guild.id !== config.guildId) return;
  const there = await appealsGuild(member.client)?.members.fetch({ user: member.id, force: true }).catch(() => null);
  if (there) await mirrorStaff(there);
}

// ---------- appeals ----------

const declineModal = (id: number) =>
  new ModalBuilder()
    .setCustomId(`appeal:deny:${id}`)
    .setTitle('Decline appeal')
    .addComponents(
      new ActionRowBuilder<TextInputBuilder>().addComponents(
        new TextInputBuilder()
          .setCustomId('note')
          .setLabel('Message to them (optional)')
          .setPlaceholder('Posted with the decision. Leave empty for the standard message.')
          .setStyle(TextInputStyle.Paragraph)
          .setMaxLength(1000)
          .setRequired(false),
      ),
    );
const decisionRow = (c: Case) =>
  row(
    new ButtonBuilder().setCustomId(`appeal:accept:${c.id}`).setLabel(c.kind === 'ban' ? 'Accept and unban' : 'Accept and lift').setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId(`appeal:deny:${c.id}`).setLabel('Decline').setStyle(ButtonStyle.Secondary),
  );

export async function onAppealButton(i: ButtonInteraction) {
  const [, action, raw] = i.customId.split(':');
  const say = (content: string) => i.reply({ content, flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });

  if (action === 'start') {
    const main = await mainGuild(i.client);
    const banned = await main.bans.fetch(i.user.id).catch(() => null);
    if (!banned) return void (await say(`You are not banned from the Yorin server. Join it here: ${INVITE}`));
    const latest = cases(i.user.id).filter((x) => x.kind === 'ban').at(-1);
    if (!latest) return void (await say('We could not find your case. Please email contact@yorin.app with your Discord username.'));
    return void (await openAppealThread(i, latest));
  }

  const id = Number(raw);
  const c = findCase(id);
  if (!c) return void (await say('That case no longer exists.'));
  if (action === 'open') return void (await openAppealForm(i, c));

  // accept / deny: staff, checked against their main-server permissions
  const need = c.kind === 'ban' ? PermissionFlagsBits.BanMembers : PermissionFlagsBits.ModerateMembers;
  if (!(await mainStaff(i.client, i.user.id, need))) return void (await say('Only staff can decide on appeals.'));
  if (appeal(id)?.status !== 'pending') return void (await say('This appeal was already decided.'));
  if (action === 'accept') return void (await decide(i, c, true));
  if (action === 'deny') return void (await i.showModal(declineModal(id)));
}

/** Common checks before a case can be appealed; returns a message when it can't. */
async function blocked(client: Client, c: Case, userId: string) {
  if (userId !== c.userId) return 'This appeal belongs to someone else.';
  const main = await mainGuild(client);
  const active =
    c.kind === 'ban'
      ? !!(await main.bans.fetch(c.userId).catch(() => null))
      : ((await main.members.fetch({ user: c.userId, force: true }).catch(() => null))?.communicationDisabledUntilTimestamp ?? 0) > Date.now();
  if (!active) return `This ${titles[c.kind].toLowerCase()} is no longer active, so there is nothing to appeal.`;
  const prev = appeal(c.id);
  if (prev?.status === 'denied' && Date.now() - prev.at < REAPPEAL_MS) return `Your appeal was declined. You can appeal again ${ts(prev.at + REAPPEAL_MS)}.`;
  return null;
}

/** Bans: a private thread in the appeals server for the member and the staff. */
async function openAppealThread(i: ButtonInteraction, c: Case) {
  const say = (content: string) => i.reply({ content, flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
  const open = kv.get(`appeal-thread:${c.userId}`);
  if (open) {
    const thread = await i.client.channels.fetch(open).catch(() => null);
    if (thread?.isThread() && !thread.archived) return void (await say(`Your appeal is open here: ${thread}`));
  }
  const why = await blocked(i.client, c, i.user.id);
  if (why) return void (await say(why));
  const parent = i.channel;
  if (!i.inCachedGuild() || parent?.type !== ChannelType.GuildText) return void (await say('Press Appeal in #appeal.'));
  await i.deferReply({ flags: MessageFlags.Ephemeral });

  const thread = await parent.threads.create({
    name: `Appeal ${c.id} · ${i.user.username}`.slice(0, 90),
    type: ChannelType.PrivateThread,
    invitable: false,
    autoArchiveDuration: ThreadAutoArchiveDuration.OneWeek,
  });
  await thread.members.add(i.user.id);
  kv.set(`appeal-thread:${c.userId}`, thread.id);
  kv.set(`appeal-thread-case:${c.id}`, thread.id);
  kv.set(`appeal-thread-user:${thread.id}`, c.userId);
  setAppeal(c.id, 'pending');

  const staff = i.guild.roles.cache.filter((r) => STAFF_ROLES.includes(r.name)).map((r) => r.id);
  const intro = card({ title: `Your appeal · case ${c.id}`, color: color.indigo })
    .setDescription(
      [
        'Only you and the Yorin staff can see this thread.',
        '',
        '**Please write here:**',
        '**1.** What happened, in your own words.',
        '**2.** Why you think the ban should be lifted.',
        '',
        'Staff reply here, usually within a few days. The decision is posted in this thread and sent to you by DM.',
      ].join('\n'),
    )
    .addFields({ name: 'Banned', value: ts(c.at, 'f'), inline: true }, { name: 'Reason given', value: c.reason });
  await thread.send({
    content: `${i.user} ${staff.map((id) => `<@&${id}>`).join(' ')}`,
    embeds: [intro],
    allowedMentions: { users: [i.user.id], roles: staff },
  });

  // A heads-up on the main server, with a link into the thread.
  const main = await mainGuild(i.client);
  await main.channels.fetch();
  const target = channel(main, 'appeals') ?? channel(main, config.names.modLog);
  const earlier = cases(c.userId).length - 1;
  const notice = card({ title: `New appeal · case ${c.id} (Ban)`, color: color.indigo }).addFields(
    { name: 'Member', value: `<@${c.userId}> (${c.userTag})`, inline: true },
    { name: 'Banned by', value: `<@${c.modId}> ${ts(c.at)}`, inline: true },
    { name: 'Reason given', value: c.reason },
    ...(earlier > 0 ? [{ name: 'History', value: `${earlier} other case${earlier === 1 ? '' : 's'} · /cases for details` }] : []),
  );
  const links = [{ label: 'Open the appeal', url: thread.url }];
  if (appealsInvite()) links.push({ label: 'Join the appeals server', url: appealsInvite()! });
  // The decision buttons live here, on the staff-only main-server channel: the member can see everything in the thread.
  const sent = await target
    ?.send({ embeds: [notice], components: [decisionRow(c), linkRow(links)], allowedMentions: { parse: [] } })
    .catch(() => null);
  if (sent) kv.set(`appeal-notice:${c.id}`, `${sent.channelId}:${sent.id}`);

  await i.editReply({ content: `Your appeal is open: ${thread}. Write your side there.` });
}

/** Timeouts: the member is still on the server, so the DM button opens a short form. */
async function openAppealForm(i: ButtonInteraction, c: Case) {
  const why = await blocked(i.client, c, i.user.id);
  if (why) return void (await i.reply({ content: why, flags: MessageFlags.Ephemeral }));
  if (appeal(c.id)?.status === 'pending') return void (await i.reply({ content: 'Your appeal is with the staff. You will get a DM with the decision.', flags: MessageFlags.Ephemeral }));
  await i.showModal(
    new ModalBuilder()
      .setCustomId(`appeal:new:${c.id}`)
      .setTitle(`Appeal case ${c.id}`)
      .addComponents(
        new ActionRowBuilder<TextInputBuilder>().addComponents(
          new TextInputBuilder().setCustomId('why').setLabel('Why should we lift it?').setStyle(TextInputStyle.Paragraph).setMaxLength(1000).setRequired(true),
        ),
        new ActionRowBuilder<TextInputBuilder>().addComponents(
          new TextInputBuilder().setCustomId('next').setLabel('Anything else we should know?').setStyle(TextInputStyle.Paragraph).setMaxLength(500).setRequired(false),
        ),
      ),
  );
}

export async function onAppealModal(i: ModalSubmitInteraction) {
  const [, action, raw] = i.customId.split(':');
  const id = Number(raw);
  const c = findCase(id);
  if (!c) return void (await i.reply({ content: 'That case no longer exists.', flags: MessageFlags.Ephemeral }));
  const field = (name: string) => i.fields.getTextInputValue(name).trim();

  if (action === 'deny') {
    if (!i.isFromMessage()) return;
    if (appeal(id)?.status !== 'pending') return void (await i.reply({ content: 'This appeal was already decided.', flags: MessageFlags.Ephemeral }));
    return void (await decide(i, c, false, field('note')));
  }

  if (action === 'new') {
    if (i.user.id !== c.userId || appeal(id)?.status === 'pending') return void (await i.reply({ content: 'This appeal was already sent.', flags: MessageFlags.Ephemeral }));
    const main = await mainGuild(i.client);
    await main.channels.fetch();
    const target = channel(main, 'appeals') ?? channel(main, config.names.modLog);
    if (!target) return void (await i.reply({ content: 'Appeals are not set up yet. Please email contact@yorin.app.', flags: MessageFlags.Ephemeral }));
    const embed = card({ title: `Appeal · case ${id} (${titles[c.kind]})`, description: field('why'), color: color.indigo }).addFields(
      { name: 'Member', value: `<@${c.userId}> (${c.userTag})`, inline: true },
      { name: 'Case by', value: `<@${c.modId}> ${ts(c.at)}`, inline: true },
      { name: 'Original reason', value: c.reason },
    );
    if (field('next')) embed.addFields({ name: 'Also', value: field('next') });
    const earlier = cases(c.userId).length - 1;
    if (earlier > 0) embed.addFields({ name: 'History', value: `${earlier} other case${earlier === 1 ? '' : 's'} · /cases for details` });
    await target.send({ embeds: [embed], components: [decisionRow(c)], allowedMentions: { parse: [] } });
    setAppeal(id, 'pending');
    return void (await i.reply({
      flags: MessageFlags.Ephemeral,
      embeds: [
        card({
          title: 'Appeal sent',
          description: 'Thanks. A staff member will look at it, usually within a few days, and you will get a DM with the decision.',
          color: color.green,
        }),
      ],
    }));
  }
}

async function decide(i: ButtonInteraction | ModalMessageModalSubmitInteraction, c: Case, accepted: boolean, note = '') {
  await i.deferUpdate();
  const main = await mainGuild(i.client);
  if (accepted) {
    const audit = `Appeal accepted by ${i.user.username} (case ${c.id})`;
    if (c.kind === 'ban') await main.members.unban(c.userId, audit).catch(() => {});
    else await (await main.members.fetch({ user: c.userId, force: true }).catch(() => null))?.timeout(null, audit).catch(() => {});
    const lifted = addCase({ kind: c.kind === 'ban' ? 'unban' : 'untimeout', userId: c.userId, userTag: c.userTag, modId: i.user.id, reason: `Appeal of case ${c.id} accepted` });
    await log(main, lifted);
  }
  const delivered = await finishAppeal(i.client, c, accepted, i.user.id, note, i.message.id);

  // The message the button was on: drop the decision buttons, keep the links, add the decision.
  const [embed] = i.message.embeds;
  const updated = card({ title: embed?.title ?? `Appeal · case ${c.id}`, description: embed?.description ?? '', color: accepted ? color.green : color.red }).setFields(
    ...(embed?.fields ?? []),
    { name: 'Decision', value: `${accepted ? 'Accepted' : 'Declined'} by ${i.user}` },
  );
  if (note) updated.addFields({ name: 'Message to them', value: note });
  const keepLinks = i.message.components.filter((r) => 'components' in r && r.components.every((b) => 'url' in b && b.url));
  await i.editReply({ embeds: [updated], components: keepLinks as never });
  if (!delivered) {
    await i.followUp({
      content: `Could not message <@${c.userId}> (closed DMs).${accepted && c.kind === 'ban' ? ` They can rejoin with ${INVITE}` : ''}`,
      flags: MessageFlags.Ephemeral,
      allowedMentions: { parse: [] },
    });
  }
}

/**
 * Closes an appeal: the outcome goes into the member's thread (which is then locked) and to their DMs, and the
 * staff post on the main server is marked. Returns whether the member heard about it.
 */
async function finishAppeal(client: Client, c: Case, accepted: boolean, byId: string, note = '', skipMessageId?: string) {
  setAppeal(c.id, accepted ? 'accepted' : 'denied');
  kv.set(`appeal-thread:${c.userId}`, '');
  const main = await mainGuild(client);
  const decision = `${accepted ? 'Accepted' : 'Declined'} by <@${byId}>`;
  const outcome = card({
    title: accepted ? 'Your appeal was accepted' : 'Your appeal was declined',
    description: accepted
      ? c.kind === 'ban'
        ? `You are unbanned from **${main.name}**. Welcome back: ${INVITE}`
        : `Your timeout in **${main.name}** is lifted.`
      : `The staff reviewed your appeal for case ${c.id} and decided to keep it. You can appeal again ${ts(Date.now() + REAPPEAL_MS)}.`,
    color: accepted ? color.green : color.indigo,
  });
  if (note) outcome.addFields({ name: 'A note from the team', value: note });
  const rejoin = accepted && c.kind === 'ban' ? [linkRow([{ label: 'Rejoin Yorin', url: INVITE }])] : [];

  const threadId = kv.get(`appeal-thread-case:${c.id}`);
  const thread = threadId ? await client.channels.fetch(threadId).catch(() => null) : null;
  if (thread?.isThread()) {
    await thread.send({ content: `<@${c.userId}>`, embeds: [outcome], components: rejoin, allowedMentions: { users: [c.userId] } }).catch(() => {});
    await thread.setLocked(true).catch(() => {});
    await thread.setArchived(true).catch(() => {});
  }

  const [noticeChannel, noticeId] = (kv.get(`appeal-notice:${c.id}`) ?? '').split(':');
  if (noticeChannel && noticeId && noticeId !== skipMessageId) {
    const ch = await client.channels.fetch(noticeChannel).catch(() => null);
    const msg = ch?.isTextBased() ? await ch.messages.fetch(noticeId).catch(() => null) : null;
    const [old] = msg?.embeds ?? [];
    if (msg && old) {
      const keepLinks = msg.components.filter((r) => 'components' in r && r.components.every((b) => 'url' in b && b.url));
      await msg
        .edit({
          embeds: [card({ title: old.title ?? `Appeal · case ${c.id}`, color: accepted ? color.green : color.red }).setFields(...old.fields, { name: 'Decision', value: decision })],
          components: keepLinks as never,
        })
        .catch(() => {});
    }
  }

  const user = await client.users.fetch(c.userId).catch(() => null);
  const delivered = user ? await dm(user, { embeds: [outcome], components: rejoin } as never) : false;
  return delivered || !!thread?.isThread();
}
