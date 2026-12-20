/**
 * Bot-run read-only channels (#giveaways, #polls): found by name or created, and their permissions kept as:
 * everyone reads (no messages, threads or reactions; they take part with buttons), the bot posts and manages,
 * staff (Admin, Moderator) can post. Only overwrites that differ are written, so restarts do not spam the audit log.
 */
import {
  ChannelType,
  PermissionFlagsBits,
  type Guild,
  type GuildMember,
  type PermissionResolvable,
  type TextChannel,
} from 'discord.js';
import { config } from './config.ts';
import { card, color } from './ui.ts';

export const STAFF_ROLES = ['Admin', 'Moderator'];

const log = (...args: unknown[]) => console.log(new Date().toISOString(), ...args);

/** Staff: the owner, Manage Messages, or an Admin / Moderator role. */
export const isStaffMember = (member: GuildMember | null | undefined) =>
  !!member &&
  (member.id === member.guild.ownerId ||
    member.permissions.has(PermissionFlagsBits.ManageMessages) ||
    member.roles.cache.some((r) => STAFF_ROLES.includes(r.name)));

const F = PermissionFlagsBits;
export const readOnly = {
  everyone: {
    allow: [F.ViewChannel, F.ReadMessageHistory],
    deny: [F.SendMessages, F.SendMessagesInThreads, F.CreatePublicThreads, F.CreatePrivateThreads, F.AddReactions],
  },
  bot: {
    allow: [F.ViewChannel, F.SendMessages, F.EmbedLinks, F.AttachFiles, F.ManageMessages, F.ReadMessageHistory, F.AddReactions],
    deny: [] as bigint[],
  },
  staff: {
    allow: [F.ViewChannel, F.SendMessages, F.EmbedLinks, F.AttachFiles, F.ReadMessageHistory, F.AddReactions],
    deny: [] as bigint[],
  },
};

const toFlags = (rule: { allow: bigint[]; deny: bigint[] }) =>
  Object.fromEntries([...rule.allow.map((f) => [flagName(f), true]), ...rule.deny.map((f) => [flagName(f), false])]) as Record<string, boolean>;
const flagName = (bit: bigint) => Object.entries(PermissionFlagsBits).find(([, v]) => v === bit)![0];

/** Finds the text channel by name (creating it next to `nearName`'s category when missing) and applies the read-only rules. */
export async function ensureReadOnlyChannel(guild: Guild, botId: string, name: string, topic: string, nearName?: string): Promise<TextChannel | undefined> {
  let channel = guild.channels.cache.find((c) => c.name === name && (c.type === ChannelType.GuildText || c.type === ChannelType.GuildAnnouncement)) as TextChannel | undefined;
  const staffIds = guild.roles.cache.filter((r) => STAFF_ROLES.includes(r.name)).map((r) => r.id);
  const wanted: { id: string; type: 0 | 1; rule: { allow: bigint[]; deny: bigint[] } }[] = [
    { id: guild.roles.everyone.id, type: 0, rule: readOnly.everyone },
    { id: botId, type: 1, rule: readOnly.bot },
    ...staffIds.map((id) => ({ id, type: 0 as const, rule: readOnly.staff })),
  ];
  if (!channel) {
    const near = nearName ? guild.channels.cache.find((c) => c.name === nearName) : undefined;
    channel = await guild.channels
      .create({
        name,
        type: ChannelType.GuildText,
        parent: near?.parentId ?? undefined,
        topic,
        permissionOverwrites: wanted.map((w) => ({ id: w.id, type: w.type, allow: w.rule.allow as PermissionResolvable, deny: w.rule.deny as PermissionResolvable })),
        reason: `Yorin Bot: #${name}`,
      })
      .catch((e) => (log(`#${name}`, e.message), undefined));
    if (channel) {
      log(`created #${name}`);
      await logSetup(guild, `Created ${channel}: everyone reads and takes part with buttons, staff and the bot post.`);
    }
    return channel;
  }
  let changed = 0;
  for (const w of wanted) {
    const current = channel.permissionOverwrites.cache.get(w.id);
    const ok = current && w.rule.allow.every((f) => current.allow.has(f)) && w.rule.deny.every((f) => current.deny.has(f));
    if (ok) continue;
    await channel.permissionOverwrites
      .edit(w.id, toFlags(w.rule), { type: w.type, reason: `Yorin Bot: #${name} is read-only for members` })
      .then(() => changed++)
      .catch((e) => log(`#${name} permissions`, e.message));
  }
  if (changed) {
    log(`#${name}: set ${changed} permission overwrites`);
    await logSetup(guild, `Updated the permissions of ${channel}: everyone reads and takes part with buttons, staff and the bot post.`);
  }
  return channel;
}

async function logSetup(guild: Guild, what: string) {
  const modLog = guild.channels.cache.find((c) => c.name === config.names.modLog) as TextChannel | undefined;
  await modLog?.send({ embeds: [card({ title: 'Channel setup', description: what, color: color.green })], allowedMentions: { parse: [] } }).catch(() => {});
}

/** Image attachment → bytes (at most 10 MB), or null. */
export async function download(url: string, max = 10_000_000): Promise<{ bytes: Uint8Array; type: string | null } | null> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(15_000) });
    if (!res.ok) return null;
    const bytes = new Uint8Array(await res.arrayBuffer());
    return bytes.byteLength <= max ? { bytes, type: res.headers.get('content-type') } : null;
  } catch {
    return null;
  }
}

/** A message link. */
export const messageUrl = (guildId: string, channelId: string, messageId: string) => `https://discord.com/channels/${guildId}/${channelId}/${messageId}`;
