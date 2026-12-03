/** Joins and leaves of the Yorin server, posted quietly in #joins instead of #general. */
import type { GuildMember, PartialGuildMember, TextChannel } from 'discord.js';
import { config } from './config.ts';
import { card, color } from './ui.ts';

const channel = (m: GuildMember | PartialGuildMember) => m.guild.channels.cache.find((c) => c.name === 'joins') as TextChannel | undefined;
const ts = (ms: number) => `<t:${Math.floor(ms / 1000)}:R>`;

export async function onJoin(member: GuildMember) {
  if (member.guild.id !== config.guildId || member.user.bot) return;
  const embed = card({
    title: `Welcome, ${member.displayName}`,
    description: `${member} joined. Say hi in #general! Start with #rules and #install-guide.`,
    color: color.green,
  })
    .setThumbnail(member.displayAvatarURL({ size: 128 }))
    .addFields({ name: 'Member', value: `#${member.guild.memberCount}`, inline: true }, { name: 'Account created', value: ts(member.user.createdTimestamp), inline: true });
  await channel(member)?.send({ embeds: [embed], allowedMentions: { parse: [] } });
}

export async function onLeave(member: GuildMember | PartialGuildMember) {
  if (member.guild.id !== config.guildId || member.user?.bot) return;
  const name = member.user?.username ?? 'Someone';
  const embed = card({ title: `${name} left`, color: color.night })
    .setThumbnail(member.user?.displayAvatarURL({ size: 128 }) ?? null)
    .addFields({ name: 'Members now', value: `${member.guild.memberCount}`, inline: true });
  if (member.joinedTimestamp) embed.addFields({ name: 'Joined', value: ts(member.joinedTimestamp), inline: true });
  await channel(member)?.send({ embeds: [embed], allowedMentions: { parse: [] } });
}
