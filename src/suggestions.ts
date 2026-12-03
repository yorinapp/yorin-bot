/**
 * Top suggestions: once a feature-requests post reaches TOP_VOTES 👍 on its starter message, it is featured in
 * #top-suggestions, and that card keeps its vote count and status tag up to date.
 */
import { ChannelType, type MessageReaction, type PartialMessageReaction, type TextChannel } from 'discord.js';
import { config } from './config.ts';
import { kv } from './store.ts';
import { card, color, linkRow } from './ui.ts';

export const TOP_VOTES = Number(process.env.TOP_SUGGESTION_VOTES || '100');
const STATUS_TAGS = ['Planned', 'In progress', 'Done', 'Declined'];

export async function onSuggestionVote(r: MessageReaction | PartialMessageReaction) {
  const reaction = r.partial ? await r.fetch().catch(() => null) : r;
  if (!reaction || reaction.emoji.name !== '👍') return;
  const message = reaction.message.partial ? await reaction.message.fetch().catch(() => null) : reaction.message;
  const thread = message?.channel;
  if (!message || !message.inGuild() || message.guildId !== config.guildId || !thread?.isThread()) return;
  const forum = thread.parent;
  if (forum?.type !== ChannelType.GuildForum || forum.name !== config.names.ideas || message.id !== thread.id) return;

  const votes = reaction.count ?? 0;
  const key = `top:${thread.id}`;
  const featured = kv.get(key);
  if (!featured && votes < TOP_VOTES) return;
  const top = message.guild.channels.cache.find((c) => c.name === 'top-suggestions') as TextChannel | undefined;
  if (!top) return;

  const tags = forum.availableTags.filter((t) => thread.appliedTags.includes(t.id)).map((t) => t.name);
  const status = tags.find((t) => STATUS_TAGS.includes(t));
  const platforms = tags.filter((t) => !STATUS_TAGS.includes(t));
  // Posts from /suggest carry the idea in the bot's embed; a hand-written post's text needs the privileged
  // Message Content intent, which the bot doesn't use, so those show the title only.
  const text = message.author.id === message.client.user.id ? message.embeds[0]?.description : message.content;
  const embed = card({ title: thread.name, url: thread.url, color: status === 'Done' ? color.green : color.gold }).addFields(
    { name: 'Votes', value: `**${votes}** 👍`, inline: true },
    { name: 'Status', value: status ?? 'Open', inline: true },
    { name: 'Platforms', value: platforms.join(', ') || 'All', inline: true },
  );
  if (text) embed.setDescription(text.length > 600 ? `${text.slice(0, 600)}…` : text);
  // /suggest posts are owned by the bot; the member who suggested it is remembered at posting time.
  const by = kv.get(`idea-owner:${thread.id}`) || (thread.ownerId !== message.client.user.id ? thread.ownerId : null);
  if (by) embed.addFields({ name: 'Suggested by', value: `<@${by}>`, inline: true });
  const payload = { embeds: [embed], components: [linkRow([{ label: 'Vote and discuss', url: thread.url }])] };

  const existing = featured ? await top.messages.fetch(featured).catch(() => null) : null;
  if (existing) {
    await existing.edit(payload);
    return;
  }
  const sent = await top.send({ ...payload, allowedMentions: { parse: [] } });
  kv.set(key, sent.id);
}
