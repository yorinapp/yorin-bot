/**
 * Help desk: private support tickets and staff applications.
 * - #open-a-ticket holds a panel (kept up to date by the bot) with "Open a ticket" and "Apply for staff".
 * - A ticket is a private thread in #tickets with the member and staff; either side can close it.
 * - Applications land in the staff-only #staff-applications channel with Accept / Decline buttons. Accepting opens
 *   a private chat in #tickets for the candidate and staff; the bot also DMs the candidate either way.
 * - "Close" buttons and /close end a ticket or a candidate chat (candidate chats: staff only).
 */
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  MessageFlags,
  ModalBuilder,
  PermissionFlagsBits,
  TextInputBuilder,
  TextInputStyle,
  ThreadAutoArchiveDuration,
  type ButtonInteraction,
  type ChatInputCommandInteraction,
  type Guild,
  type GuildMember,
  type ModalMessageModalSubmitInteraction,
  type ModalSubmitInteraction,
  type TextChannel,
} from 'discord.js';
import { kv } from './store.ts';
import { card, color } from './ui.ts';

const names = {
  panel: 'open-a-ticket',
  tickets: 'tickets',
  applications: 'staff-applications',
  staffRoles: ['Admin', 'Moderator'],
} as const;

const byName = (guild: Guild, name: string) => guild.channels.cache.find((c) => c.name === name) as TextChannel | undefined;
const staffRoleIds = (guild: Guild) => guild.roles.cache.filter((r) => (names.staffRoles as readonly string[]).includes(r.name)).map((r) => r.id);
const isStaff = (member: GuildMember | null) =>
  !!member && (member.permissions.has(PermissionFlagsBits.ManageMessages) || member.roles.cache.some((r) => (names.staffRoles as readonly string[]).includes(r.name)));

const button = (id: string, label: string, style = ButtonStyle.Secondary) => new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(style);
const row = (...buttons: ButtonBuilder[]) => new ActionRowBuilder<ButtonBuilder>().addComponents(buttons);
const input = (id: string, label: string, style: TextInputStyle, opts: { required?: boolean; placeholder?: string; max?: number } = {}) =>
  new ActionRowBuilder<TextInputBuilder>().addComponents(
    new TextInputBuilder()
      .setCustomId(id)
      .setLabel(label)
      .setStyle(style)
      .setRequired(opts.required ?? true)
      .setPlaceholder(opts.placeholder ?? '')
      .setMaxLength(opts.max ?? (style === TextInputStyle.Short ? 100 : 1000)),
  );

/** Opens a private thread in #tickets with the member and pings staff. */
async function openPrivateChat(guild: Guild, userId: string, name: string, message: { title: string; description: string; footer: string }, closeId: string) {
  const parent = byName(guild, names.tickets);
  if (!parent) return null;
  const thread = await parent.threads.create({
    name: name.slice(0, 90),
    type: ChannelType.PrivateThread,
    invitable: false,
    autoArchiveDuration: ThreadAutoArchiveDuration.OneWeek,
  });
  await thread.members.add(userId);
  const staff = staffRoleIds(guild);
  await thread.send({
    content: `<@${userId}> ${staff.map((id) => `<@&${id}>`).join(' ')}`,
    embeds: [card({ title: message.title, description: message.description, color: color.indigo }).setFooter({ text: message.footer })],
    components: [row(button(closeId, 'Close', ButtonStyle.Danger))],
    allowedMentions: { users: [userId], roles: staff },
  });
  return thread;
}

/** Closes the ticket or candidate chat the interaction happened in. Shared by the Close buttons and /close. */
async function closeChat(i: ButtonInteraction | ChatInputCommandInteraction) {
  const thread = i.channel;
  const ticketOwner = thread?.isThread() ? kv.get(`ticket-owner:${thread.id}`) : undefined;
  const candidate = thread?.isThread() ? kv.get(`candidate:${thread.id}`) : undefined;
  if (!thread?.isThread() || (!ticketOwner && !candidate)) {
    return void (await i.reply({ content: 'Use **/close** inside a ticket or a candidate chat.', flags: MessageFlags.Ephemeral }));
  }
  const staff = isStaff(i.member as GuildMember);
  if (candidate ? !staff : i.user.id !== ticketOwner && !staff) {
    return void (await i.reply({
      content: candidate ? 'Only staff can close a candidate chat.' : 'Only the person who opened this ticket or staff can close it.',
      flags: MessageFlags.Ephemeral,
    }));
  }
  await i.reply({
    embeds: [card({ title: candidate ? 'Chat closed' : 'Ticket closed', description: `Closed by ${i.user}. Thanks for reaching out.`, color: color.green })],
  });
  if (ticketOwner) kv.set(`ticket:${ticketOwner}`, '');
  if (candidate) kv.set(`candidate-chat:${candidate}`, '');
  await thread.setLocked(true).catch(() => {});
  await thread.setArchived(true).catch(() => {});
}

export const onCloseCommand = (i: ChatInputCommandInteraction) => closeChat(i);

/** Where each app keeps its crash log, in words a member can follow. */
const crashSteps: Record<string, string[]> = {
  ios: [
    'On the iPhone or iPad: **Settings › Privacy & Security › Analytics & Improvements › Analytics Data**.',
    'Find the newest entries starting with **Yorin** (or **Tachiyomi**), open one, tap **Share** and send it here.',
  ],
  android: [
    'In Yorin: **Settings › Advanced › Share crash logs**, then send the file here.',
    'If Yorin closes before you get there, the crash screen has a **Share crash logs** button too.',
  ],
  tv: [
    'In Yorin on the TV: **Settings › Advanced › Share crash logs**.',
    'No way to share from the TV? Tell us the TV model and what you did right before the crash.',
  ],
  desktop: [
    'Open the logs folder and attach the newest file:',
    '› Windows: press Win+R and paste `%LOCALAPPDATA%\\app.yorin.desktop\\logs`',
    '› Mac: Finder › Go › Go to Folder… › `~/Library/Logs/app.yorin.desktop`',
    '› Linux: `~/.local/share/app.yorin.desktop/logs`',
  ],
};

/** /crash: a private chat in #tickets with the member and staff, with the steps to get that app's crash log. */
export async function openCrashChat(i: ChatInputCommandInteraction, platform: string, label: string) {
  if (!i.guild) return;
  const open = kv.get(`crash:${i.user.id}`);
  if (open) {
    const thread = await i.guild.channels.fetch(open).catch(() => null);
    if (thread?.isThread() && !thread.archived) {
      return void (await i.reply({ content: `You already have an open crash report: ${thread}`, flags: MessageFlags.Ephemeral }));
    }
  }
  await i.deferReply({ flags: MessageFlags.Ephemeral });
  const thread = await openPrivateChat(
    i.guild,
    i.user.id,
    `Crash · ${label} · ${i.user.username}`,
    {
      title: `Crash report · ${label}`,
      description: [
        ...(crashSteps[platform] ?? []),
        '',
        'Also tell us your **Yorin version** (Settings › About), your **device**, and **what you were doing** when it crashed (which source, screen or title).',
        '',
        'Only you and staff can see this chat.',
      ].join('\n'),
      footer: 'Close it with the button or /close once it is sorted.',
    },
    'ticket:close',
  );
  if (!thread) return void (await i.editReply('Crash reports are not set up on this server yet.'));
  kv.set(`ticket-owner:${thread.id}`, i.user.id);
  kv.set(`crash:${i.user.id}`, thread.id);
  await i.editReply(`Opened a private crash report: ${thread}`);
}

/** Keeps exactly one panel message in #open-a-ticket (edits it in place on every start). */
export async function syncHelpdeskPanel(guild: Guild, botId: string) {
  const channel = byName(guild, names.panel);
  if (!channel) return;
  const panel = {
    embeds: [
      card({
        title: 'Talk to the Yorin team',
        description: [
          '**Open a ticket** for anything you would rather not post in public:',
          '› account or sync problems tied to your email',
          '› reporting a member or a message',
          '› partnership and press questions',
          '',
          'Bugs and questions everyone can learn from belong in the **help** and **bug-reports** forums.',
          'App crashed? Type **/crash** to send the crash log privately.',
          '',
          '**Apply for staff** to help moderate, support members or test beta builds.',
        ].join('\n'),
      }),
    ],
    components: [row(button('ticket:open', 'Open a ticket', ButtonStyle.Primary), button('apply:open', 'Apply for staff'))],
  };
  const mine = [...(await channel.messages.fetch({ limit: 20 })).values()].filter((m) => m.author.id === botId);
  if (mine[0]) await mine[0].edit(panel);
  else await channel.send({ ...panel, allowedMentions: { parse: [] } });
}

export async function onHelpdeskButton(i: ButtonInteraction) {
  const [kind, action, target] = i.customId.split(':');
  if (!i.guild) return;

  if (kind === 'ticket' && action === 'open') {
    const open = kv.get(`ticket:${i.user.id}`);
    if (open) {
      const thread = await i.guild.channels.fetch(open).catch(() => null);
      if (thread?.isThread() && !thread.archived) {
        return void (await i.reply({ content: `You already have an open ticket: ${thread}`, flags: MessageFlags.Ephemeral }));
      }
    }
    return void (await i.showModal(
      new ModalBuilder()
        .setCustomId('ticket:new')
        .setTitle('Open a ticket')
        .addComponents(
          input('topic', 'What is it about?', TextInputStyle.Short, { placeholder: 'Account sync, report a member, …', max: 80 }),
          input('details', 'Tell us more', TextInputStyle.Paragraph, { placeholder: 'Only staff and you will see this.' }),
        ),
    ));
  }

  if ((kind === 'ticket' || kind === 'apply') && action === 'close') return void (await closeChat(i));

  if (kind === 'apply' && action === 'open') {
    return void (await i.showModal(
      new ModalBuilder()
        .setCustomId('apply:new')
        .setTitle('Apply for staff')
        .addComponents(
          input('role', 'Which role?', TextInputStyle.Short, { placeholder: 'Moderator, Support, Beta tester, …', max: 60 }),
          input('about', 'About you', TextInputStyle.Paragraph, { placeholder: 'How do you use Yorin? Any moderation or support experience?' }),
          input('time', 'Time zone and availability', TextInputStyle.Short, { placeholder: 'CET, evenings and weekends', max: 100 }),
          input('why', 'Why do you want to help?', TextInputStyle.Paragraph, { required: false }),
        ),
    ));
  }

  if (kind === 'apply' && (action === 'accept' || action === 'decline')) {
    if (!isStaff(i.member as GuildMember)) {
      return void (await i.reply({ content: 'Only staff can decide on applications.', flags: MessageFlags.Ephemeral }));
    }
    if (action === 'accept') return void (await decideApplication(i, true, target!));
    return void (await i.showModal(
      new ModalBuilder()
        .setCustomId(`apply:decline:${target}`)
        .setTitle('Decline application')
        .addComponents(
          input('note', 'Message to the applicant (optional)', TextInputStyle.Paragraph, {
            required: false,
            placeholder: 'Sent with the decline DM. Leave empty for the standard message.',
          }),
        ),
    ));
  }
}

/** Records the decision on the application card, opens the candidate chat on accept, and DMs the applicant. */
async function decideApplication(i: ButtonInteraction | ModalMessageModalSubmitInteraction, accepted: boolean, target: string, note = '') {
  if (!i.guild) return;
  const [embed] = i.message.embeds;
  await i.deferUpdate();
  const user = await i.client.users.fetch(target).catch(() => null);
  let chat = null;
  if (accepted) {
    chat = await openPrivateChat(
      i.guild,
      target,
      `Candidate · ${user?.username ?? target}`,
      {
        title: `Welcome, ${user?.displayName ?? 'candidate'}`,
        description: [
          'Your staff application was accepted. This chat is just you and the staff team: ask anything, and we will talk through the next steps here.',
          '',
          embed?.title ? `**Applied for:** ${embed.title.replace(/^Staff application · /, '')}` : '',
        ]
          .join('\n')
          .trim(),
        footer: 'Only you and staff can see this thread · staff close it with /close',
      },
      'apply:close',
    ).catch(() => null);
    if (chat) {
      kv.set(`candidate:${chat.id}`, target);
      kv.set(`candidate-chat:${target}`, chat.id);
    }
  }
  const decision = `${accepted ? 'Accepted' : 'Declined'} by ${i.user}${chat ? ` · chat: ${chat}` : ''}`;
  const updated = card({ title: embed?.title ?? 'Staff application', description: embed?.description ?? '', color: accepted ? color.green : color.red }).setFields(
    ...(embed?.fields ?? []),
    { name: 'Decision', value: decision },
  );
  if (note) updated.addFields({ name: 'Message sent to them', value: note });
  await i.editReply({ embeds: [updated], components: [] });
  const dm = card({
    title: accepted ? 'Your staff application was accepted' : 'About your staff application',
    description: accepted
      ? `Thank you! We opened a private chat for you and the staff team on the Yorin server${chat ? `: ${chat}` : ''}. Say hi there.`
      : 'Thank you for offering to help. We are not adding anyone for that role right now, but you are welcome to apply again later.',
    color: accepted ? color.green : color.indigo,
  });
  if (note) dm.addFields({ name: 'A note from the team', value: note });
  const delivered = await user?.send({ embeds: [dm] }).then(() => true, () => false);
  if (!delivered) {
    await i.followUp({ content: `Could not DM <@${target}> (their DMs are closed). Let them know another way.`, flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
  }
}

export async function onHelpdeskModal(i: ModalSubmitInteraction) {
  if (!i.guild) return;
  const field = (id: string) => i.fields.getTextInputValue(id).trim();
  if (i.customId.startsWith('apply:decline:')) {
    if (!i.isFromMessage()) return;
    return void (await decideApplication(i, false, i.customId.split(':')[2]!, field('note')));
  }
  await i.deferReply({ flags: MessageFlags.Ephemeral });

  if (i.customId === 'ticket:new') {
    const count = Number(kv.get('ticket:count') ?? '0') + 1;
    const thread = await openPrivateChat(
      i.guild,
      i.user.id,
      `${String(count).padStart(4, '0')} · ${field('topic')}`,
      { title: field('topic'), description: field('details'), footer: `Ticket #${count} · only you and staff can see this thread · /close when done` },
      'ticket:close',
    );
    if (!thread) return void (await i.editReply('Tickets are not set up on this server yet.'));
    kv.set('ticket:count', String(count));
    kv.set(`ticket:${i.user.id}`, thread.id);
    kv.set(`ticket-owner:${thread.id}`, i.user.id);
    return void (await i.editReply({ embeds: [card({ title: 'Ticket opened', description: `Here it is: ${thread}`, color: color.green })] }));
  }

  if (i.customId === 'apply:new') {
    const channel = byName(i.guild, names.applications);
    if (!channel) return void (await i.editReply('Applications are not set up on this server yet.'));
    const member = i.member as GuildMember | null;
    const joined = member?.joinedTimestamp ? `<t:${Math.floor(member.joinedTimestamp / 1000)}:R>` : 'unknown';
    const embed = card({ title: `Staff application · ${field('role')}`, description: field('about'), color: color.indigo }).addFields(
      { name: 'Applicant', value: `${i.user} (${i.user.username})`, inline: true },
      { name: 'Joined the server', value: joined, inline: true },
      { name: 'Time zone and availability', value: field('time') },
    );
    if (field('why')) embed.addFields({ name: 'Why they want to help', value: field('why') });
    await channel.send({
      embeds: [embed],
      components: [row(button(`apply:accept:${i.user.id}`, 'Accept', ButtonStyle.Success), button(`apply:decline:${i.user.id}`, 'Decline'))],
      allowedMentions: { parse: [] },
    });
    return void (await i.editReply({
      embeds: [card({ title: 'Application sent', description: 'Thanks for offering to help! Staff will look at it soon. If it is a yes, you get a private chat with the staff team here on the server, and the bot sends you a DM either way.', color: color.green })],
    }));
  }
}
