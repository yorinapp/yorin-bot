/**
 * Community touches:
 * - a pinned welcome card in every chat channel and a pinned "Read me" post in each forum, kept up to date;
 * - achievement roles for activity (staff excluded), announced in #levels.
 */
import {
  ChannelType,
  type ForumChannel,
  type Guild,
  type GuildMember,
  type Message,
  type MessageCreateOptions,
  type MessageEditOptions,
  type TextChannel,
} from 'discord.js';
import { config } from './config.ts';
import { sourcesMessage } from './sources.ts';
import { TOP_VOTES } from './suggestions.ts';
import { kv } from './store.ts';
import { bullets, card, color, links } from './ui.ts';

const STAFF_ROLES = ['Admin', 'Moderator'];
/** Members who joined before this date get Founding Member. Set LAUNCH_DATE (YYYY-MM-DD) when Yorin goes public. */
const LAUNCH = Date.parse(process.env.LAUNCH_DATE ?? '2027-01-01');

export const achievements = {
  firstWords: { role: 'First Words', title: 'First Words', text: 'sent their first message. Welcome in!' },
  regular: { role: 'Regular', title: 'Regular', text: 'has sent 100 messages. A familiar face now.' },
  storyteller: { role: 'Storyteller', title: 'Storyteller', text: 'has sent 1,000 messages. Legend.' },
  founding: { role: 'Founding Member', title: 'Founding Member', text: 'was here before Yorin went public.' },
  bugHunter: { role: 'Bug Hunter', title: 'Bug Hunter', text: 'filed their first bug report. Thank you!' },
  ideaSpark: { role: 'Idea Spark', title: 'Idea Spark', text: 'shared their first feature idea.' },
  helper: { role: 'Helping Hand', title: 'Helping Hand', text: 'has replied in 25 help posts. Hero.' },
} as const;
export type Achievement = keyof typeof achievements;

// ---------- intros ----------

const intros: Record<string, { title: string; lines: string[] }> = {
  general: {
    title: 'Welcome to #general',
    lines: [
      'The main hangout: talk about Yorin, what you are reading or watching, and anything around it.',
      '',
      bullets([
        'New here? **/download** for your device, **/faq** for quick answers.',
        'Something broken? **/bug** files a tidy report for you.',
        'Want something added? **/suggest** posts an idea others can vote on.',
        'Chatting earns XP and unlocks roles: see #levels.',
      ]),
    ],
  },
  recommendations: {
    title: 'Recommend something',
    lines: [
      'Share what you are loving. A simple format works best:',
      '',
      '**Title** · manga / manhwa / anime / movie / show',
      '> one or two lines on why you love it',
      '',
      'Titles only: please no links to sites or uploads (rule 2).',
    ],
  },
  showcase: {
    title: 'Show your setup',
    lines: [
      'Post screenshots of your library, reader settings, themes, TV setup or desk.',
      '',
      bullets(['Blur anything personal.', 'Crop out source names and sites.', 'Tips on how you set it up are very welcome.']),
    ],
  },
  'off-topic': {
    title: 'Off-topic',
    lines: ['Everything that is not Yorin: games, music, life. Keep it friendly and keep it SFW.'],
  },
  levels: {
    title: 'Levels and achievements',
    lines: [
      'Chatting earns XP. Levels unlock roles: **Page Turner** (5), **Binge Watcher** (10), **Night Owl** (20), **Moonlit** (35) and **Night Ring** (50). Check yours with **/rank**.',
      '',
      '**Achievements**',
      bullets(Object.values(achievements).map((a) => `**${a.title}**: ${achievementHint(a.title)}`)),
    ],
  },
  'top-suggestions': {
    title: 'Top suggestions',
    lines: [
      `The most wanted ideas: every post in #feature-requests that reaches **${TOP_VOTES} 👍** shows up here, with its votes and status kept up to date.`,
      '',
      'Want something here? Post it with **/suggest** and get people voting.',
    ],
  },
  'dev-chat': {
    title: 'Build Yorin with us',
    lines: [
      `Yorin is open source: **[yorinapp/yorin](${links.github})**. iOS (SwiftUI), Android (Kotlin), desktop (Tauri + Svelte) and the website live in one repo.`,
      '',
      bullets([
        'Start with **CONTRIBUTING.md**: every app builds from a clean clone.',
        'Look for issues labelled **good first issue**.',
        'Ask anything about the code right here.',
      ]),
    ],
  },
};

function achievementHint(title: string) {
  return (
    {
      'First Words': 'say hi anywhere',
      Regular: '100 messages',
      Storyteller: '1,000 messages',
      'Founding Member': 'join before the public launch',
      'Bug Hunter': 'file a report with /bug',
      'Idea Spark': 'post an idea with /suggest',
      'Helping Hand': 'reply in 25 help posts',
    } as Record<string, string>
  )[title];
}

const forumGuides: Record<string, { title: string; lines: string[] }> = {
  help: {
    title: 'Read me: getting help',
    lines: [
      'One post per problem. Tag your platform, then tell us:',
      bullets(['your **app version** (Settings › About)', 'what you tried', 'a **screenshot** or screen recording if you can']),
      '',
      'Check **/faq** first. Fixed? Type **/solved** in your post to close it.',
    ],
  },
  'bug-reports': {
    title: 'Read me: reporting bugs',
    lines: [
      'The easiest way is **/bug**: it asks the right questions and files the post for you.',
      '',
      'Posting by hand? One bug per post with platform, app version, steps to reproduce, what you expected and what happened. Search first, it may already be known.',
    ],
  },
  'feature-requests': {
    title: 'Read me: feature ideas',
    lines: [
      'Use **/suggest**, or open a post with one idea. Search first and **vote with 👍** on ideas you like: the most wanted ones move up the roadmap.',
      '',
      `Ideas that reach **${TOP_VOTES} 👍** are featured in #top-suggestions.`,
    ],
  },
};

export async function upsertPinned(channel: TextChannel, payload: Pick<MessageCreateOptions, 'embeds' | 'components'>) {
  const key = `intro:${channel.id}`;
  const known = kv.get(key);
  const existing = known ? await channel.messages.fetch(known).catch(() => null) : null;
  if (existing) {
    await existing.edit(payload as MessageEditOptions);
    return;
  }
  const sent = await channel.send({ ...payload, allowedMentions: { parse: [] } });
  kv.set(key, sent.id);
  await sent.pin().catch(() => {});
}

const upsertIntro = (channel: TextChannel, title: string, lines: string[]) =>
  upsertPinned(channel, { embeds: [card({ title, description: lines.join('\n') })] });

async function upsertForumGuide(forum: ForumChannel, title: string, lines: string[]) {
  const key = `guide:${forum.id}`;
  const payload = { embeds: [card({ title, description: lines.join('\n') })] };
  const known = kv.get(key);
  const thread = known ? await forum.threads.fetch(known).catch(() => null) : null;
  if (thread) {
    const starter = await thread.fetchStarterMessage().catch(() => null);
    if (starter) await starter.edit(payload);
    return;
  }
  const created = await forum.threads.create({ name: title, message: { ...payload, allowedMentions: { parse: [] } } });
  kv.set(key, created.id);
  await created.pin().catch(() => {});
  await created.setLocked(true).catch(() => {});
}

export async function syncIntros(guild: Guild) {
  for (const [name, intro] of Object.entries(intros)) {
    const channel = guild.channels.cache.find((c) => c.name === name && c.type === ChannelType.GuildText) as TextChannel | undefined;
    if (channel) await upsertIntro(channel, intro.title, intro.lines).catch((e) => console.log('intro', name, e.message));
  }
  for (const [name, guide] of Object.entries(forumGuides)) {
    const forum = guild.channels.cache.find((c) => c.name === name && c.type === ChannelType.GuildForum) as ForumChannel | undefined;
    if (forum) await upsertForumGuide(forum, guide.title, guide.lines).catch((e) => console.log('guide', name, e.message));
  }
  const sources = guild.channels.cache.find((c) => c.name === 'sources' && c.type === ChannelType.GuildText) as TextChannel | undefined;
  if (sources) await upsertPinned(sources, sourcesMessage()).catch((e) => console.log('sources', e.message));
}

// ---------- achievements ----------

const isStaff = (member: GuildMember) =>
  member.id === member.guild.ownerId || member.roles.cache.some((r) => STAFF_ROLES.includes(r.name));

/** Gives an achievement once and celebrates it in #levels. */
export async function award(member: GuildMember, which: Achievement) {
  if (isStaff(member)) return;
  const a = achievements[which];
  const key = `ach:${which}:${member.id}`;
  if (kv.get(key)) return;
  const role = member.guild.roles.cache.find((r) => r.name === a.role);
  if (!role) return;
  kv.set(key, String(Date.now()));
  await member.roles.add(role, `Achievement: ${a.title}`).catch(() => {});
  const levels = member.guild.channels.cache.find((c) => c.name === 'levels') as TextChannel | undefined;
  await levels
    ?.send({
      embeds: [card({ title: `Achievement unlocked: ${a.title}`, description: `${member} ${a.text}`, color: color.gold }).setThumbnail(member.displayAvatarURL({ size: 128 }))],
      allowedMentions: { parse: [] },
    })
    .catch(() => {});
}

export async function onMessage(message: Message) {
  if (!message.inGuild() || message.author.bot || message.guildId !== config.guildId || message.system) return;
  const member = message.member ?? (await message.guild.members.fetch(message.author.id).catch(() => null));
  if (!member || isStaff(member)) return;

  const key = `msgs:${member.id}`;
  const count = Number(kv.get(key) ?? '0') + 1;
  kv.set(key, String(count));
  if (count === 1) {
    await award(member, 'firstWords');
    if ((member.joinedTimestamp ?? Infinity) < LAUNCH) await award(member, 'founding');
  }
  if (count >= 100) await award(member, 'regular');
  if (count >= 1000) await award(member, 'storyteller');

  // Replies inside someone else's help post.
  const ch = message.channel;
  if (ch.isThread() && ch.parent?.type === ChannelType.GuildForum && ch.parent.name === 'help' && ch.ownerId !== member.id) {
    const hk = `help-replies:${member.id}`;
    const replies = Number(kv.get(hk) ?? '0') + 1;
    kv.set(hk, String(replies));
    if (replies >= 25) await award(member, 'helper');
  }
}
