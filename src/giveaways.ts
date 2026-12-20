/**
 * Giveaways in #giveaways (found by name, created if missing, read-only for members).
 * Staff run them with /giveaway create · list · edit · end · reroll · cancel. Each giveaway is a card with a
 * generated banner (the Nitro preset for Nitro prizes), a Join button with the live entry count and a staff-only
 * Participants list. Giveaways live in the kv store, so the deadline survives restarts; a 15-second tick ends them,
 * draws unique winners (meeting the required role), announces them in the channel and DMs them.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  ActionRowBuilder,
  AttachmentBuilder,
  ButtonBuilder,
  ButtonStyle,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
  type Attachment,
  type AutocompleteInteraction,
  type ButtonInteraction,
  type ChatInputCommandInteraction,
  type Client,
  type Guild,
  type GuildMember,
  type SlashCommandIntegerOption,
  type TextChannel,
} from 'discord.js';
import { dataUri, giveawayBannerSvg, imageSize, isNitro, renderPng, type BannerStyle } from './art.ts';
import { download, ensureReadOnlyChannel, isStaffMember, messageUrl } from './channels.ts';
import { clip, drawWinners, formatDuration, parseDuration, shuffled } from './draw.ts';
import { mediaDir, records } from './store.ts';
import { card, color } from './ui.ts';

export const GIVEAWAY_CHANNEL = 'giveaways';
const MIN = 60_000;
const MAX = 60 * 86_400_000;

export type Giveaway = {
  id: number;
  guildId: string;
  channelId: string;
  messageId: string;
  hostId: string;
  prize: string;
  description?: string;
  winners: number;
  endsAt: number;
  roleId?: string;
  style: BannerStyle;
  /** The staff's image, saved under DATA_DIR/media so the banner can be redrawn after edits. */
  imageFile?: string;
  entrants: string[];
  status: 'running' | 'ended' | 'cancelled';
  winnerIds: string[];
  createdAt: number;
  endedAt?: number;
};

const store = records<Giveaway>('giveaway');
const log = (...args: unknown[]) => console.log(new Date().toISOString(), ...args);
const ts = (ms: number, style = 'R') => `<t:${Math.floor(ms / 1000)}:${style}>`;
const nitroColor = 0x8b5cf6;

// ---------- command ----------

const idOption = (o: SlashCommandIntegerOption) =>
  o.setName('id').setDescription('Which giveaway').setRequired(true).setAutocomplete(true).setMinValue(1);

export const giveawayDefinitions = [
  new SlashCommandBuilder()
    .setName('giveaway')
    .setDescription('Run giveaways in #giveaways (staff)')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
    .addSubcommand((s) =>
      s
        .setName('create')
        .setDescription('Start a giveaway with a generated banner')
        .addStringOption((o) => o.setName('prize').setDescription('What they win, e.g. Discord Nitro · 1 month').setRequired(true).setMaxLength(80))
        .addStringOption((o) => o.setName('duration').setDescription('How long it runs, e.g. 1d, 12h, 30m, 1d 12h').setRequired(true).setMaxLength(32))
        .addIntegerOption((o) => o.setName('winners').setDescription('How many winners (default 1)').setMinValue(1).setMaxValue(20))
        .addStringOption((o) => o.setName('description').setDescription('A few words under the prize').setMaxLength(1000))
        .addAttachmentOption((o) => o.setName('image').setDescription('An image of the prize, framed in the banner'))
        .addRoleOption((o) => o.setName('role').setDescription('Only members with this role can join'))
        .addStringOption((o) =>
          o
            .setName('style')
            .setDescription('Banner style (default: Nitro for Nitro prizes, Yorin otherwise)')
            .addChoices({ name: 'Yorin', value: 'yorin' }, { name: 'Nitro (purple)', value: 'nitro' }),
        ),
    )
    .addSubcommand((s) => s.setName('list').setDescription('Running giveaways, with links'))
    .addSubcommand((s) =>
      s
        .setName('edit')
        .setDescription('Change a running giveaway')
        .addIntegerOption(idOption)
        .addStringOption((o) => o.setName('prize').setDescription('New prize').setMaxLength(80))
        .addStringOption((o) => o.setName('description').setDescription('New description ("-" removes it)').setMaxLength(1000))
        .addStringOption((o) => o.setName('ends_in').setDescription('New end, counted from now, e.g. 2d or 6h').setMaxLength(32))
        .addIntegerOption((o) => o.setName('winners').setDescription('New number of winners').setMinValue(1).setMaxValue(20))
        .addAttachmentOption((o) => o.setName('image').setDescription('New prize image'))
        .addStringOption((o) =>
          o.setName('style').setDescription('Banner style').addChoices({ name: 'Yorin', value: 'yorin' }, { name: 'Nitro (purple)', value: 'nitro' }),
        ),
    )
    .addSubcommand((s) => s.setName('end').setDescription('End now and draw the winners').addIntegerOption(idOption))
    .addSubcommand((s) =>
      s
        .setName('reroll')
        .setDescription('Draw new winners for an ended giveaway')
        .addIntegerOption(idOption)
        .addIntegerOption((o) => o.setName('winners').setDescription('How many to draw (default: as many as before)').setMinValue(1).setMaxValue(20)),
    )
    .addSubcommand((s) => s.setName('cancel').setDescription('Cancel without winners').addIntegerOption(idOption)),
].map((c) => c.toJSON());

// ---------- the card ----------

const bannerName = (g: Giveaway) => `giveaway-${g.id}.png`;

function readImage(g: Giveaway) {
  if (!g.imageFile) return undefined;
  try {
    const bytes = readFileSync(join(mediaDir, g.imageFile));
    return { href: dataUri(bytes), ...imageSize(bytes) };
  } catch {
    return undefined;
  }
}

/**
 * The banner PNG for a giveaway (falls back to no image if the staff's image cannot be drawn). Rendered once and
 * cached under DATA_DIR/media; `fresh` redraws it after an edit.
 */
export function banner(g: Pick<Giveaway, 'id' | 'prize' | 'winners' | 'endsAt' | 'style' | 'imageFile'>, fresh = false): AttachmentBuilder {
  const cached = join(mediaDir, `giveaway-${g.id}-banner.png`);
  let png: Buffer | undefined;
  if (!fresh) {
    try {
      png = readFileSync(cached);
    } catch {}
  }
  if (!png) {
    const base = { prize: g.prize, winners: g.winners, endsAt: g.endsAt, style: g.style };
    try {
      png = renderPng(giveawayBannerSvg({ ...base, image: readImage(g as Giveaway) }));
    } catch (e) {
      log('giveaway banner', (e as Error).message);
      png = renderPng(giveawayBannerSvg(base));
    }
    try {
      writeFileSync(cached, png);
    } catch {}
  }
  return new AttachmentBuilder(png, { name: bannerName(g as Giveaway) });
}

/**
 * Every edit re-uploads the banner with the card. An embed's attachment://name only resolves against files sent in
 * the same request: on an edit that merely keeps the old attachment, Discord drops the embed image (seen with polls).
 * Sending the file again and `attachments: []` (drop the old copy) is the path the first post already uses.
 */
export const giveawayEdit = (g: Giveaway, fresh = false) => ({ ...giveawayMessage(g), files: [banner(g, fresh)], attachments: [] });

export function giveawayMessage(g: Giveaway) {
  const nitro = g.style === 'nitro';
  const embed = card({ title: `🎁 ${g.prize}`, color: nitro ? nitroColor : color.gold }).setImage(`attachment://${bannerName(g)}`);
  const lines: string[] = [];
  if (g.description) lines.push(g.description, '');
  if (g.status === 'running') {
    lines.push(
      `Press **Join** to enter. Press it again to leave.`,
      '',
      `› **Ends** ${ts(g.endsAt)} · ${ts(g.endsAt, 'f')}`,
      `› **Winners** ${g.winners}`,
      `› **Entries** ${g.entrants.length}`,
    );
    if (g.roleId) lines.push(`› **Who can join** members with <@&${g.roleId}>`);
    lines.push(`› **Hosted by** <@${g.hostId}>`);
  } else if (g.status === 'ended') {
    embed.setTitle(`🎉 ${g.prize} · ended`).setColor(nitro ? nitroColor : color.green);
    lines.push(
      g.winnerIds.length ? `**Winner${g.winnerIds.length === 1 ? '' : 's'}:** ${g.winnerIds.map((id) => `<@${id}>`).join(', ')}` : '**No winner:** nobody who could win joined.',
      '',
      `› **Ended** ${ts(g.endedAt ?? g.endsAt)} · **Entries** ${g.entrants.length}`,
      `› **Hosted by** <@${g.hostId}>: winners, they will contact you.`,
    );
  } else {
    embed.setTitle(`${g.prize} · cancelled`).setColor(color.red);
    lines.push('This giveaway was cancelled. No winners were drawn.');
  }
  embed.setDescription(lines.join('\n')).setFooter({ text: `Giveaway #${g.id} · ${g.status === 'running' ? 'ends' : 'ended'}` });
  embed.setTimestamp(new Date(g.status === 'running' ? g.endsAt : (g.endedAt ?? g.endsAt)));

  const join = new ButtonBuilder()
    .setCustomId(`gw:join:${g.id}`)
    .setEmoji(g.status === 'running' ? '🎉' : '🔒')
    .setLabel(g.status === 'running' ? `Join · ${g.entrants.length}` : `${g.status === 'ended' ? 'Ended' : 'Cancelled'} · ${g.entrants.length} entries`)
    .setStyle(g.status === 'running' ? ButtonStyle.Primary : ButtonStyle.Secondary)
    .setDisabled(g.status !== 'running');
  const people = new ButtonBuilder().setCustomId(`gw:people:${g.id}`).setLabel('Participants').setStyle(ButtonStyle.Secondary);
  return {
    embeds: [embed],
    components: g.status === 'cancelled' ? [] : [new ActionRowBuilder<ButtonBuilder>().addComponents(join, people)],
    allowedMentions: { parse: [] as never[] },
  };
}

// ---------- live updates and ending ----------

let client: Client | undefined;
const pending = new Map<number, ReturnType<typeof setTimeout>>();

async function fetchMessage(g: Giveaway) {
  const channel = (await client?.channels.fetch(g.channelId).catch(() => null)) as TextChannel | null;
  return channel ? await channel.messages.fetch(g.messageId).catch(() => null) : null;
}

/** Edits the card at most every 3 seconds while people join. */
function refreshSoon(id: number) {
  if (pending.has(id)) return;
  pending.set(
    id,
    setTimeout(async () => {
      pending.delete(id);
      const g = store.get(id);
      if (!g) return;
      const message = await fetchMessage(g);
      if (message) await message.edit(giveawayEdit(g)).catch((e) => log('giveaway refresh', e.message));
    }, 3_000),
  );
}

async function refreshNow(g: Giveaway, redraw = false) {
  const t = pending.get(g.id);
  if (t) clearTimeout(t), pending.delete(g.id);
  const message = await fetchMessage(g);
  if (!message) return false;
  await message.edit(giveawayEdit(g, redraw));
  return true;
}

/** Winners in random order among entrants still in the server and holding the required role. */
async function pickWinners(guild: Guild, g: Giveaway, count: number, exclude: string[] = []) {
  const out: string[] = [];
  for (const id of shuffled(g.entrants, exclude)) {
    if (out.length >= count) break;
    const member = await guild.members.fetch(id).catch(() => null);
    if (!member || member.user.bot) continue;
    if (g.roleId && !member.roles.cache.has(g.roleId)) continue;
    out.push(id);
  }
  return out;
}

async function announce(g: Giveaway, winners: string[], reroll = false) {
  const message = await fetchMessage(g);
  const channel = message?.channel ?? ((await client?.channels.fetch(g.channelId).catch(() => null)) as TextChannel | null);
  if (!channel || !('send' in channel)) return;
  const link = messageUrl(g.guildId, g.channelId, g.messageId);
  const text = winners.length
    ? `🎉 Congratulations ${winners.map((id) => `<@${id}>`).join(', ')}! You ${reroll ? 'are the new winner' + (winners.length === 1 ? '' : 's') + ' of' : 'won'} **${g.prize}**.`
    : `Nobody could be drawn for **${g.prize}**: no eligible entries.`;
  const embed = card({
    title: reroll ? 'New winners drawn' : 'Giveaway ended',
    color: winners.length ? color.green : color.amber,
    description: winners.length ? `<@${g.hostId}> will contact you to hand over the prize. Keep your DMs open.\n[Jump to the giveaway](${link})` : `[Jump to the giveaway](${link})`,
  });
  await (message
    ? message.reply({ content: text, embeds: [embed], allowedMentions: { users: winners, repliedUser: false } })
    : channel.send({ content: text, embeds: [embed], allowedMentions: { users: winners } })
  ).catch((e) => log('giveaway announce', e.message));
  for (const id of winners) {
    const user = await client?.users.fetch(id).catch(() => null);
    await user
      ?.send({
        embeds: [
          card({
            title: `You won ${g.prize}!`,
            color: color.gold,
            description: `Congratulations! You won the **${g.prize}** giveaway in the Yorin Discord. <@${g.hostId}> will contact you to hand it over.\n[See the giveaway](${link})`,
          }),
        ],
      })
      .catch(() => log(`giveaway ${g.id}: could not DM ${id}`));
  }
}

export async function endGiveaway(id: number) {
  // Re-read: entries may have arrived since the caller loaded it.
  const g = store.get(id);
  if (!g || g.status !== 'running') return g;
  // Marked first so the tick and /giveaway end can never draw twice.
  g.status = 'ended';
  g.endedAt = Date.now();
  store.put(g);
  const guild = await client?.guilds.fetch(g.guildId).catch(() => null);
  g.winnerIds = guild ? await pickWinners(guild, g, g.winners) : drawWinners(g.entrants, g.winners);
  store.put(g);
  log(`giveaway ${g.id}: ended, ${g.winnerIds.length} winner(s) of ${g.entrants.length}`);
  await refreshNow(g).catch((e) => log('giveaway end edit', e.message));
  await announce(g, g.winnerIds);
  return g;
}

async function tick() {
  const now = Date.now();
  for (const g of store.all()) if (g.status === 'running' && g.endsAt <= now) await endGiveaway(g.id).catch((e) => log('giveaway end', e.message));
}

/** Startup: the channel and its permissions, then the deadline tick (which also ends anything due while offline). */
export async function syncGiveaways(guild: Guild, c: Client) {
  client = c;
  await ensureReadOnlyChannel(guild, c.user!.id, GIVEAWAY_CHANNEL, 'Giveaways: press Join on a giveaway to enter. Winners are drawn at random when it ends.', 'announcements');
  await tick();
  setInterval(() => void tick().catch((e) => log('giveaways', e.message)), 15_000);
}

// ---------- buttons ----------

export async function onGiveawayButton(i: ButtonInteraction) {
  const [, action, raw] = i.customId.split(':');
  const g = store.get(Number(raw));
  const reply = (title: string, description: string, c: number = color.green) =>
    i.reply({ embeds: [card({ title, description, color: c })], flags: MessageFlags.Ephemeral });
  if (!g) return void (await reply('Giveaway', 'This giveaway no longer exists.', color.amber));

  if (action === 'people') {
    if (!isStaffMember(i.member as GuildMember)) return void (await reply('Participants', 'Only staff can see who joined.', color.amber));
    const list = g.entrants.map((id) => `<@${id}>`);
    let text = '';
    for (const [n, m] of list.entries()) {
      if (text.length + m.length > 3900) {
        text += `\n…and ${list.length - n} more`;
        break;
      }
      text += (n ? ' ' : '') + m;
    }
    return void (await reply(`Participants · ${g.entrants.length}`, text || '*Nobody yet.*', color.indigo));
  }

  if (g.status !== 'running') return void (await reply('Giveaway', 'This giveaway has ended.', color.amber));
  const member = i.member as GuildMember | null;
  const inside = g.entrants.includes(i.user.id);
  if (!inside && g.roleId && !(member?.roles.cache.has(g.roleId) ?? false))
    return void (await reply('Not this time', `Only members with <@&${g.roleId}> can join this giveaway.`, color.amber));
  // Read, change and save without awaiting in between, so simultaneous clicks never lose an entry.
  const fresh = store.get(g.id)!;
  fresh.entrants = inside ? fresh.entrants.filter((id) => id !== i.user.id) : [...fresh.entrants, i.user.id];
  store.put(fresh);
  refreshSoon(g.id);
  await (inside
    ? reply("You left", `You are no longer in the **${g.prize}** giveaway. Press Join to enter again.`, color.amber)
    : reply("You're in! 🎉", `You joined the **${g.prize}** giveaway. Winners are drawn ${ts(g.endsAt)}. Good luck!`));
}

// ---------- /giveaway ----------

async function saveImage(id: number, attachment: Attachment): Promise<string | 'bad'> {
  if (!attachment.contentType?.startsWith('image/')) return 'bad';
  const file = await download(attachment.url);
  if (!file) return 'bad';
  const name = `giveaway-${id}`;
  writeFileSync(join(mediaDir, name), file.bytes);
  return name;
}

const styleFor = (choice: string | null, prize: string): BannerStyle => (choice === 'nitro' || choice === 'yorin' ? choice : isNitro(prize) ? 'nitro' : 'yorin');

export async function onGiveawayCommand(i: ChatInputCommandInteraction) {
  const done = (title: string, description: string, c: number = color.green) => i.editReply({ embeds: [card({ title, description, color: c })] });
  if (!i.inCachedGuild() || !isStaffMember(i.member)) {
    return void (await i.reply({ embeds: [card({ title: 'Staff only', description: 'Only staff can run giveaways.', color: color.amber })], flags: MessageFlags.Ephemeral }));
  }
  await i.deferReply({ flags: MessageFlags.Ephemeral });
  const sub = i.options.getSubcommand();

  if (sub === 'create') {
    const prize = i.options.getString('prize', true).trim();
    const duration = parseDuration(i.options.getString('duration', true));
    if (!duration || duration < MIN || duration > MAX) return void (await done('Check the duration', 'Use something like **30m**, **12h**, **1d** or **1d 12h** (1 minute to 60 days).', color.amber));
    const channel = await ensureReadOnlyChannel(i.guild, i.client.user.id, GIVEAWAY_CHANNEL, 'Giveaways: press Join on a giveaway to enter.', 'announcements');
    if (!channel) return void (await done('No #giveaways', 'I could not find or create #giveaways. Check that I can manage channels.', color.red));
    const id = store.nextId();
    const g: Giveaway = {
      id,
      guildId: i.guildId,
      channelId: channel.id,
      messageId: '',
      hostId: i.user.id,
      prize,
      description: i.options.getString('description')?.trim() || undefined,
      winners: i.options.getInteger('winners') ?? 1,
      endsAt: Date.now() + duration,
      roleId: i.options.getRole('role')?.id,
      style: styleFor(i.options.getString('style'), prize),
      entrants: [],
      status: 'running',
      winnerIds: [],
      createdAt: Date.now(),
    };
    const attachment = i.options.getAttachment('image');
    if (attachment) {
      const saved = await saveImage(id, attachment);
      if (saved === 'bad') return void (await done('Check the image', 'Attach a PNG, JPEG, GIF or WebP image under 10 MB.', color.amber));
      g.imageFile = saved;
    }
    const sent = await channel.send({ ...giveawayMessage(g), files: [banner(g, true)] });
    g.messageId = sent.id;
    store.put(g);
    log(`giveaway ${id}: ${prize}, ends in ${formatDuration(duration)}`);
    return void (await done(`Giveaway #${id} is live`, `**${prize}** in ${channel}, ends ${ts(g.endsAt)}.\n[Open it](${sent.url})\n\nManage it with **/giveaway edit · end · reroll · cancel** and id **${id}**.`));
  }

  if (sub === 'list') {
    const all = store.all();
    const running = all.filter((g) => g.status === 'running');
    const recent = all.filter((g) => g.status === 'ended').slice(-5).reverse();
    const line = (g: Giveaway) =>
      `**#${g.id}** · [${clip(g.prize, 60)}](${messageUrl(g.guildId, g.channelId, g.messageId)}) · ${g.entrants.length} entr${g.entrants.length === 1 ? 'y' : 'ies'} · ${g.status === 'running' ? `ends ${ts(g.endsAt)}` : `ended ${ts(g.endedAt ?? g.endsAt)}`}`;
    const embed = card({ title: 'Giveaways', color: color.indigo, description: running.length ? running.map(line).join('\n') : '*No giveaway is running. Start one with /giveaway create.*' });
    if (recent.length) embed.addFields({ name: 'Recently ended', value: recent.map(line).join('\n').slice(0, 1024) });
    return void (await i.editReply({ embeds: [embed] }));
  }

  const g = store.get(i.options.getInteger('id', true));
  if (!g || g.guildId !== i.guildId) return void (await done('Not found', 'No giveaway with that id. See **/giveaway list**.', color.amber));

  if (sub === 'edit') {
    if (g.status !== 'running') return void (await done('Already over', 'Only running giveaways can be edited.', color.amber));
    const prize = i.options.getString('prize')?.trim();
    const description = i.options.getString('description')?.trim();
    const endsIn = i.options.getString('ends_in');
    const winners = i.options.getInteger('winners');
    const style = i.options.getString('style');
    const attachment = i.options.getAttachment('image');
    if (endsIn) {
      const ms = parseDuration(endsIn);
      if (!ms || ms < MIN || ms > MAX) return void (await done('Check the end', 'Use something like **30m**, **12h** or **2d**, counted from now.', color.amber));
      g.endsAt = Date.now() + ms;
    }
    if (attachment) {
      const saved = await saveImage(g.id, attachment);
      if (saved === 'bad') return void (await done('Check the image', 'Attach a PNG, JPEG, GIF or WebP image under 10 MB.', color.amber));
      g.imageFile = saved;
    }
    if (prize) g.prize = prize;
    if (description) g.description = description === '-' ? undefined : description;
    if (winners) g.winners = winners;
    if (style) g.style = style as BannerStyle;
    else if (prize) g.style = styleFor(null, prize);
    // Keep entries that arrived while we were downloading.
    g.entrants = store.get(g.id)!.entrants;
    store.put(g);
    const redraw = !!(prize || endsIn || winners || style || attachment);
    const ok = await refreshNow(g, redraw).catch((e) => (log('giveaway edit', e.message), false));
    return void (await done(`Giveaway #${g.id} updated`, ok ? `Saved. [Open it](${messageUrl(g.guildId, g.channelId, g.messageId)})` : 'Saved, but I could not edit the message (was it deleted?).'));
  }

  if (sub === 'end') {
    if (g.status !== 'running') return void (await done('Already over', `Giveaway #${g.id} has already ${g.status}.`, color.amber));
    const ended = (await endGiveaway(g.id)) ?? g;
    return void (await done(`Giveaway #${g.id} ended`, ended.winnerIds.length ? `Winners: ${ended.winnerIds.map((id) => `<@${id}>`).join(', ')}` : 'No eligible entries, so no winner.'));
  }

  if (sub === 'reroll') {
    if (g.status !== 'ended') return void (await done('Not ended yet', 'Reroll works on ended giveaways. Use **/giveaway end** first.', color.amber));
    const count = i.options.getInteger('winners') ?? g.winners;
    // New faces first: previous winners only come back if there is nobody else.
    let fresh = await pickWinners(i.guild, g, count, g.winnerIds);
    if (!fresh.length) fresh = await pickWinners(i.guild, g, count);
    if (!fresh.length) return void (await done('Nobody to draw', 'There are no eligible entries left.', color.amber));
    g.winnerIds = fresh;
    store.put(g);
    await refreshNow(g).catch((e) => log('giveaway reroll edit', e.message));
    await announce(g, fresh, true);
    return void (await done(`Giveaway #${g.id} rerolled`, `New winner${fresh.length === 1 ? '' : 's'}: ${fresh.map((id) => `<@${id}>`).join(', ')}`));
  }

  if (sub === 'cancel') {
    if (g.status !== 'running') return void (await done('Already over', `Giveaway #${g.id} has already ${g.status}.`, color.amber));
    g.status = 'cancelled';
    g.endedAt = Date.now();
    store.put(g);
    await refreshNow(g).catch((e) => log('giveaway cancel', e.message));
    return void (await done(`Giveaway #${g.id} cancelled`, 'The card now says it was cancelled. Nobody was drawn.'));
  }
}

export async function onGiveawayAutocomplete(i: AutocompleteInteraction) {
  const focused = String(i.options.getFocused()).toLowerCase();
  const sub = i.options.getSubcommand();
  const wanted = sub === 'reroll' ? 'ended' : 'running';
  const choices = store
    .all()
    .filter((g) => g.guildId === i.guildId && g.status === wanted)
    .reverse()
    .filter((g) => !focused || String(g.id).startsWith(focused) || g.prize.toLowerCase().includes(focused))
    .slice(0, 25)
    .map((g) => ({ name: clip(`#${g.id} · ${g.prize} · ${g.entrants.length} entries`, 100), value: g.id }));
  await i.respond(choices);
}
