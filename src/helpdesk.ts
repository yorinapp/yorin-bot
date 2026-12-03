/**
 * Help desk: private support tickets and staff applications.
 * - #open-a-ticket holds a panel (kept up to date by the bot) with "Open a ticket" and "Apply for staff".
 * - A ticket is a private thread in #tickets with the member and staff; either side can close it.
 * - Applications land in the staff-only #staff-applications channel with Accept / Decline buttons.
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
  type Guild,
  type GuildMember,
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

  if (kind === 'ticket' && action === 'close') {
    const thread = i.channel;
    if (!thread?.isThread()) return;
    const owner = kv.get(`ticket-owner:${thread.id}`);
    if (i.user.id !== owner && !isStaff(i.member as GuildMember)) {
      return void (await i.reply({ content: 'Only the person who opened this ticket or staff can close it.', flags: MessageFlags.Ephemeral }));
    }
    await i.reply({ embeds: [card({ title: 'Ticket closed', description: `Closed by ${i.user}. Thanks for reaching out.`, color: color.green })] });
    if (owner) kv.set(`ticket:${owner}`, '');
    await thread.setLocked(true).catch(() => {});
    await thread.setArchived(true).catch(() => {});
    return;
  }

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
    const accepted = action === 'accept';
    const [embed] = i.message.embeds;
    const updated = card({ title: embed?.title ?? 'Staff application', description: embed?.description ?? '', color: accepted ? color.green : color.red })
      .setFields(...(embed?.fields ?? []), { name: 'Decision', value: `${accepted ? 'Accepted' : 'Declined'} by ${i.user}` });
    await i.update({ embeds: [updated], components: [] });
    const user = await i.client.users.fetch(target!).catch(() => null);
    await user
      ?.send({
        embeds: [
          card({
            title: accepted ? 'Your staff application was accepted' : 'About your staff application',
            description: accepted
              ? 'Thank you! A member of the team will reach out to you on the Yorin server soon.'
              : 'Thank you for offering to help. We are not adding anyone for that role right now, but you are welcome to apply again later.',
            color: accepted ? color.green : color.indigo,
          }),
        ],
      })
      .catch(() => {});
  }
}

export async function onHelpdeskModal(i: ModalSubmitInteraction) {
  if (!i.guild) return;
  const field = (id: string) => i.fields.getTextInputValue(id).trim();
  await i.deferReply({ flags: MessageFlags.Ephemeral });

  if (i.customId === 'ticket:new') {
    const parent = byName(i.guild, names.tickets);
    if (!parent) return void (await i.editReply('Tickets are not set up on this server yet.'));
    const count = Number(kv.get('ticket:count') ?? '0') + 1;
    kv.set('ticket:count', String(count));
    const thread = await parent.threads.create({
      name: `${String(count).padStart(4, '0')} · ${field('topic')}`.slice(0, 90),
      type: ChannelType.PrivateThread,
      invitable: false,
      autoArchiveDuration: ThreadAutoArchiveDuration.OneWeek,
    });
    await thread.members.add(i.user.id);
    kv.set(`ticket:${i.user.id}`, thread.id);
    kv.set(`ticket-owner:${thread.id}`, i.user.id);
    const staff = staffRoleIds(i.guild);
    await thread.send({
      content: `${i.user} ${staff.map((id) => `<@&${id}>`).join(' ')}`,
      embeds: [
        card({ title: field('topic'), description: field('details'), color: color.indigo }).setFooter({
          text: `Ticket #${count} · only you and staff can see this thread`,
        }),
      ],
      components: [row(button('ticket:close', 'Close ticket', ButtonStyle.Danger))],
      allowedMentions: { users: [i.user.id], roles: staff },
    });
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
      embeds: [card({ title: 'Application sent', description: 'Thanks for offering to help! Staff will get back to you by DM.', color: color.green })],
    }));
  }
}
