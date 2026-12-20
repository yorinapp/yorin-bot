/**
 * Polls in #polls (created if missing, read-only for members: they vote with buttons or a menu).
 * Staff run them with /poll create · list · edit · end. A poll has 2–10 options, optional images (one image, or one
 * per option with its number burned in, posted as plain attachments so Discord shows them as a large gallery),
 * one or several choices per member, live or hidden results
 * and an optional deadline that survives restarts. At the end the card shows the final bars and the winner, and a
 * results chart is posted under it.
 */
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  ActionRowBuilder,
  AttachmentBuilder,
  ButtonBuilder,
  ButtonStyle,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
  StringSelectMenuBuilder,
  type Attachment,
  type AutocompleteInteraction,
  type ButtonInteraction,
  type ChatInputCommandInteraction,
  type Client,
  type Guild,
  type Message,
  type SlashCommandIntegerOption,
  type StringSelectMenuInteraction,
  type TextChannel,
} from 'discord.js';
import { combinedImageSvg, dataUri, imageSize, numberedImageSvg, pollResultsSvg, renderPng, renderPngUnder, winnerCardSvg } from './art.ts';
import { download, ensureReadOnlyChannel, isStaffMember, messageUrl } from './channels.ts';
import { bar, clip, keepAttachments, keycap, parseDuration, parseOptions, percent, tally, toggleVote, winnerImages } from './draw.ts';
import { mediaDir, records } from './store.ts';
import { card, color } from './ui.ts';

export const POLL_CHANNEL = 'polls';
const MIN = 60_000;
const MAX = 30 * 86_400_000;
/** Up to this many options vote with buttons; more use a menu. */
const BUTTON_LIMIT = 5;

export type PollLayout = 'separate' | 'combined';

export type Poll = {
  id: number;
  guildId: string;
  channelId: string;
  messageId: string;
  hostId: string;
  question: string;
  options: string[];
  multi: boolean;
  /** Results visible while it runs (otherwise only at the end). */
  live: boolean;
  endsAt?: number;
  /** User id → chosen option indexes. */
  votes: Record<string, number[]>;
  status: 'running' | 'ended';
  /** How many images are attached to the message (plain attachments, kept on every edit). */
  images?: number;
  /** Files in DATA_DIR/media with each option's own image (index = option), kept until the winner card is posted. */
  optionImages?: string[];
  /** Several option images: posted one by one (default) or as one combined grid. */
  layout?: PollLayout;
  createdAt: number;
  endedAt?: number;
};

const store = records<Poll>('poll');
const log = (...args: unknown[]) => console.log(new Date().toISOString(), ...args);
const ts = (ms: number, style = 'R') => `<t:${Math.floor(ms / 1000)}:${style}>`;

// ---------- command ----------

const idOption = (o: SlashCommandIntegerOption) => o.setName('id').setDescription('Which poll').setRequired(true).setAutocomplete(true).setMinValue(1);

const create = new SlashCommandBuilder()
  .setName('poll')
  .setDescription('Run polls in #polls (staff)')
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
  .addSubcommand((s) => {
    s.setName('create')
      .setDescription('Start a poll (2–10 options, optional images)')
      .addStringOption((o) => o.setName('question').setDescription('e.g. Which navbar do you like?').setRequired(true).setMaxLength(200))
      .addStringOption((o) => o.setName('options').setDescription('Options split by |, e.g. Floating pill | Rounded tabs | Classic bar').setMaxLength(1000));
    for (let n = 1; n <= 10; n++) s.addStringOption((o) => o.setName(`option${n}`).setDescription(`Option ${n}`).setMaxLength(100));
    s.addAttachmentOption((o) => o.setName('image').setDescription('One image for the poll, or the image of option 1'));
    for (let n = 2; n <= 5; n++) s.addAttachmentOption((o) => o.setName(`image${n}`).setDescription(`The image of option ${n} (each image is posted numbered)`));
    return s
      .addStringOption((o) =>
        o
          .setName('layout')
          .setDescription('Several images: posted one by one (default) or as one big combined image')
          .addChoices({ name: 'Separate images', value: 'separate' }, { name: 'One combined image', value: 'combined' }),
      )
      .addStringOption((o) => o.setName('duration').setDescription('How long it runs, e.g. 1d or 12h (default: until /poll end)').setMaxLength(32))
      .addBooleanOption((o) => o.setName('multiple').setDescription('Members may pick several options (default: one)'))
      .addStringOption((o) =>
        o
          .setName('results')
          .setDescription('When results are visible (default: live)')
          .addChoices({ name: 'Live, while voting', value: 'live' }, { name: 'Only when it ends', value: 'end' }),
      );
  })
  .addSubcommand((s) => s.setName('list').setDescription('Running polls, with links'))
  .addSubcommand((s) =>
    s
      .setName('edit')
      .setDescription('Change a running poll')
      .addIntegerOption(idOption)
      .addStringOption((o) => o.setName('question').setDescription('New question').setMaxLength(200))
      .addStringOption((o) => o.setName('ends_in').setDescription('New end, counted from now (e.g. 6h), or "off" for no deadline').setMaxLength(32)),
  )
  .addSubcommand((s) => s.setName('end').setDescription('End now and post the results').addIntegerOption(idOption));

export const pollDefinitions = [create.toJSON()];

// ---------- the card ----------

function resultLines(p: Poll, final: boolean) {
  const t = tally(p.votes, p.options.length);
  const show = p.live || final;
  return {
    t,
    text: p.options
      .map((o, n) => {
        const win = final && t.winners.includes(n);
        const head = `${keycap(n)} ${win ? `**${o}** 🏆` : o}`;
        if (!show) return head;
        const c = t.counts[n]!;
        return `${head}\n\`${bar(c, t.votes)}\` **${percent(c, t.votes)}%** · ${c} vote${c === 1 ? '' : 's'}`;
      })
      .join('\n'),
  };
}

export function pollMessage(p: Poll) {
  const final = p.status === 'ended';
  const { t, text } = resultLines(p, final);
  const meta: string[] = [];
  if (final) {
    meta.push(
      t.winners.length
        ? `🏆 **${t.winners.map((n) => `${n + 1} · ${p.options[n]}`).join('** and **')}** ${t.winners.length > 1 ? 'tie' : 'wins'} with ${percent(t.counts[t.winners[0]!]!, t.votes)}%`
        : '**No votes.**',
      `› **Ended** ${ts(p.endedAt ?? Date.now())} · **${t.voters}** voter${t.voters === 1 ? '' : 's'}`,
    );
  } else {
    meta.push(
      p.endsAt ? `› **Ends** ${ts(p.endsAt)} · ${ts(p.endsAt, 'f')}` : '› **Open** until staff end it',
      p.multi ? '› **Pick as many as you like.** Press again to take one back.' : '› **One choice.** Press another to change it, the same one to take it back.',
      `› **${t.voters}** voter${t.voters === 1 ? '' : 's'}${p.live ? '' : ' · results are shown when the poll ends'}`,
    );
  }
  const embed = card({ title: `📊 ${clip(p.question, 240)}`, color: final ? color.green : color.indigo })
    .setDescription(`${text}\n\n${meta.join('\n')}`.slice(0, 4096))
    .setFooter({ text: `Poll #${p.id}${final ? ' · final results' : ''}` });
  // No embed image: the option images are plain attachments (a big gallery), which every edit keeps as they are.

  const components: ActionRowBuilder<ButtonBuilder | StringSelectMenuBuilder>[] = [];
  if (!final) {
    if (p.options.length <= BUTTON_LIMIT) {
      components.push(
        new ActionRowBuilder<ButtonBuilder>().addComponents(
          p.options.map((o, n) => new ButtonBuilder().setCustomId(`poll:vote:${p.id}:${n}`).setEmoji(keycap(n)).setLabel(clip(o, 34)).setStyle(ButtonStyle.Secondary)),
        ),
      );
    } else {
      components.push(
        new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
          new StringSelectMenuBuilder()
            .setCustomId(`poll:pick:${p.id}`)
            .setPlaceholder(p.multi ? 'Pick one or more options' : 'Pick an option')
            .setMinValues(1)
            .setMaxValues(p.multi ? p.options.length : 1)
            .addOptions(p.options.map((o, n) => ({ label: clip(`${n + 1}. ${o}`, 100), value: String(n), emoji: keycap(n) }))),
        ),
        new ActionRowBuilder<ButtonBuilder>().addComponents(
          new ButtonBuilder().setCustomId(`poll:clear:${p.id}`).setLabel('Remove my vote').setStyle(ButtonStyle.Secondary),
        ),
      );
    }
  }
  return { embeds: [embed], components, allowedMentions: { parse: [] as never[] } };
}

// ---------- updates and ending ----------

let client: Client | undefined;
const pending = new Map<number, ReturnType<typeof setTimeout>>();

async function fetchMessage(p: Poll) {
  const channel = (await client?.channels.fetch(p.channelId).catch(() => null)) as TextChannel | null;
  return channel ? await channel.messages.fetch(p.messageId).catch(() => null) : null;
}

/** Edits send no files and list every existing attachment, so the option images stay. */
export const pollEdit = (p: Poll, existing: Iterable<Attachment>) => keepAttachments(existing, pollMessage(p));
const keep = (message: Message, p: Poll) => pollEdit(p, message.attachments.values());

/** Live bars: the card is edited at most every 2.5 seconds while people vote. */
function refreshSoon(id: number) {
  if (pending.has(id)) return;
  pending.set(
    id,
    setTimeout(async () => {
      pending.delete(id);
      const p = store.get(id);
      if (!p) return;
      const message = await fetchMessage(p);
      if (message) await message.edit(keep(message, p)).catch((e) => log('poll refresh', e.message));
    }, 2_500),
  );
}

export async function endPoll(id: number) {
  const p = store.get(id);
  if (!p || p.status !== 'running') return p;
  p.status = 'ended';
  p.endedAt = Date.now();
  store.put(p);
  const t = pending.get(id);
  if (t) clearTimeout(t), pending.delete(id);
  const message = await fetchMessage(p);
  if (message) await message.edit(keep(message, p)).catch((e) => log('poll end edit', e.message));
  const result = tally(p.votes, p.options.length);
  log(`poll ${p.id}: ended, ${result.voters} voter(s)`);
  const name = `poll-${p.id}-results.png`;
  let file: AttachmentBuilder | undefined;
  try {
    file = new AttachmentBuilder(renderPng(pollResultsSvg({ id: p.id, question: p.question, options: p.options, ...result })), { name });
  } catch (e) {
    log('poll results image', (e as Error).message);
  }
  const embed = card({
    title: `Results: ${clip(p.question, 230)}`,
    color: color.green,
    description: result.winners.length
      ? `🏆 **${result.winners.map((n) => `${n + 1} · ${p.options[n]}`).join('** and **')}** ${result.winners.length > 1 ? 'share the win' : 'wins'} with **${result.counts[result.winners[0]!]}** vote${result.counts[result.winners[0]!] === 1 ? '' : 's'} (${percent(result.counts[result.winners[0]!]!, result.votes)}%). Thanks for voting!`
      : 'Nobody voted this time.',
  });
  if (file) embed.setImage(`attachment://${name}`);
  const payload = { embeds: [embed], files: file ? [file] : [], allowedMentions: { parse: [] as never[], repliedUser: false } };
  const channel = message?.channel ?? ((await client?.channels.fetch(p.channelId).catch(() => null)) as TextChannel | null);
  const results = await (message ? message.reply(payload) : channel && 'send' in channel ? channel.send(payload) : Promise.resolve()).catch((e) => log('poll results', e.message));
  // The winner's own image, as its own message under the results (plain attachments, never edited).
  const cards = winnerCards(p, result);
  if (cards.length) {
    const winnerPayload = {
      content: `🏆 **Winner${cards.length > 1 ? 's' : ''}:** ${winnerImages(result.winners, p.optionImages).map((n) => `${keycap(n)} ${p.options[n]}`).join(' · ')}`,
      files: cards,
      allowedMentions: { parse: [] as never[], repliedUser: false },
    };
    await (results && 'reply' in results ? results.reply(winnerPayload) : channel && 'send' in channel ? channel.send(winnerPayload) : Promise.resolve()).catch((e) =>
      log('poll winner image', e.message),
    );
  }
  removeOptionImages(p);
  return p;
}

/** Winner cards (up to 4 on a tie) for the winning options that have their own image; none for polls without. */
export function winnerCards(p: Poll, result: ReturnType<typeof tally>): AttachmentBuilder[] {
  const out: AttachmentBuilder[] = [];
  for (const n of winnerImages(result.winners, p.optionImages)) {
    try {
      const bytes = readFileSync(join(mediaDir, p.optionImages![n]!));
      const { svg, width } = winnerCardSvg({ href: dataUri(bytes), ...imageSize(bytes) }, n, p.options[n] ?? '', result.counts[n] ?? 0, percent(result.counts[n] ?? 0, result.votes));
      out.push(new AttachmentBuilder(renderPngUnder(svg, width), { name: `poll-${p.id}-winner-${n + 1}.png` }));
    } catch (e) {
      log('poll winner card', (e as Error).message);
    }
  }
  return out;
}

function removeOptionImages(p: Poll) {
  for (const name of p.optionImages ?? []) if (name) rmSync(join(mediaDir, name), { force: true });
}

async function tick() {
  const now = Date.now();
  for (const p of store.all()) if (p.status === 'running' && p.endsAt && p.endsAt <= now) await endPoll(p.id).catch((e) => log('poll end', e.message));
}

/** Startup: #polls and its permissions, then the deadline tick (ends anything due while offline). */
export async function syncPolls(guild: Guild, c: Client) {
  client = c;
  await ensureReadOnlyChannel(guild, c.user!.id, POLL_CHANNEL, 'Polls: vote with the buttons under each poll. Results update live unless the poll says otherwise.', 'giveaways');
  await tick();
  setInterval(() => void tick().catch((e) => log('polls', e.message)), 15_000);
}

// ---------- votes ----------

export async function onPollComponent(i: ButtonInteraction | StringSelectMenuInteraction) {
  const [, action, raw, option] = i.customId.split(':');
  const reply = (title: string, description: string, c: number = color.green) =>
    i.reply({ embeds: [card({ title, description, color: c })], flags: MessageFlags.Ephemeral });
  // Read, change and save with no await in between, so simultaneous votes never overwrite each other.
  const p = store.get(Number(raw));
  if (!p) return void (await reply('Poll', 'This poll no longer exists.', color.amber));
  if (p.status !== 'running') return void (await reply('Poll', 'This poll has ended.', color.amber));
  let picks: number[];
  if (action === 'clear') picks = [];
  else if (action === 'pick' && i.isStringSelectMenu()) picks = i.values.map(Number).filter((n) => n >= 0 && n < p.options.length).sort((a, b) => a - b);
  else picks = toggleVote(p.votes[i.user.id], Number(option), p.multi);
  if (picks.length) p.votes[i.user.id] = picks;
  else delete p.votes[i.user.id];
  store.put(p);
  refreshSoon(p.id);
  const names = picks.map((n) => `${keycap(n)} **${p.options[n]}**`).join('\n');
  await (picks.length
    ? reply(p.multi && picks.length > 1 ? 'Votes saved' : 'Vote saved', `${p.multi ? 'Your picks' : 'You voted for'}:\n${names}${p.live ? '' : '\n\nResults are shown when the poll ends.'}`)
    : reply('Vote removed', 'You have no vote in this poll now.', color.amber));
}

// ---------- /poll ----------

const imageNames = ['image', 'image2', 'image3', 'image4', 'image5'];
const extOf = (a: Attachment) => (/\.(png|jpe?g|gif|webp)$/i.exec(a.name)?.[1]?.toLowerCase() ?? (a.contentType?.split('/')[1] || 'png')).replace('jpeg', 'jpg');

/**
 * One image is posted as it is. Several are posted separately, each with its option number and name burned in, or
 * (layout "combined") as one big numbered grid. Either way they are plain attachments, never in the embed.
 */
async function pollImages(id: number, attachments: Attachment[], options: string[], layout: PollLayout = 'separate', saved: string[] = []): Promise<AttachmentBuilder[] | 'bad'> {
  if (!attachments.length) return [];
  if (attachments.some((a) => !a.contentType?.startsWith('image/'))) return 'bad';
  const files = await Promise.all(attachments.map((a) => download(a.url)));
  if (files.some((f) => !f)) return 'bad';
  // One image per option: keep the originals for the winner card at the end (one image is the poll's, not option 1's).
  if (files.length > 1) {
    files.forEach((f, n) => {
      if (n >= options.length) return;
      const name = `poll-${id}-${n + 1}.${extOf(attachments[n]!)}`;
      try {
        writeFileSync(join(mediaDir, name), f!.bytes);
        saved[n] = name;
      } catch (e) {
        log('poll image save', (e as Error).message);
      }
    });
  }
  if (files.length === 1) return [new AttachmentBuilder(Buffer.from(files[0]!.bytes), { name: `poll-${id}.${extOf(attachments[0]!)}` })];
  const imgs = files.map((f, n) => {
    const size = imageSize(f!.bytes);
    return { href: dataUri(f!.bytes, f!.type), width: size.width || attachments[n]!.width || 0, height: size.height || attachments[n]!.height || 0 };
  });
  if (layout === 'combined') {
    try {
      const { svg, width } = combinedImageSvg(imgs, options);
      return [new AttachmentBuilder(renderPngUnder(svg, width), { name: `poll-${id}.png` })];
    } catch (e) {
      log('poll combined image', (e as Error).message);
    }
  }
  return files.map((f, n) => {
    const img = imgs[n]!;
    try {
      return new AttachmentBuilder(renderPng(numberedImageSvg(img, n, options[n] ?? '')), { name: `poll-${id}-${n + 1}.png` });
    } catch (e) {
      log('poll image', (e as Error).message);
      return new AttachmentBuilder(Buffer.from(f!.bytes), { name: `poll-${id}-${n + 1}.${extOf(attachments[n]!)}` });
    }
  });
}

export async function onPollCommand(i: ChatInputCommandInteraction) {
  const done = (title: string, description: string, c: number = color.green) => i.editReply({ embeds: [card({ title, description, color: c })] });
  if (!i.inCachedGuild() || !isStaffMember(i.member)) {
    return void (await i.reply({ embeds: [card({ title: 'Staff only', description: 'Only staff can run polls.', color: color.amber })], flags: MessageFlags.Ephemeral }));
  }
  await i.deferReply({ flags: MessageFlags.Ephemeral });
  const sub = i.options.getSubcommand();

  if (sub === 'create') {
    const question = i.options.getString('question', true).trim();
    const options = parseOptions(
      i.options.getString('options'),
      Array.from({ length: 10 }, (_, n) => i.options.getString(`option${n + 1}`)),
    ).map((o) => clip(o, 100));
    if (options.length < 2 || options.length > 10)
      return void (await done('Check the options', 'A poll needs **2 to 10 options**: write them as `a | b | c` in **options**, or fill **option1**, **option2**, …', color.amber));
    const rawDuration = i.options.getString('duration');
    const duration = rawDuration ? parseDuration(rawDuration) : null;
    if (rawDuration && (!duration || duration < MIN || duration > MAX))
      return void (await done('Check the duration', 'Use something like **30m**, **12h**, **1d** or **3d** (1 minute to 30 days), or leave it empty.', color.amber));
    const channel = await ensureReadOnlyChannel(i.guild, i.client.user.id, POLL_CHANNEL, 'Polls: vote with the buttons under each poll.', 'giveaways');
    if (!channel) return void (await done('No #polls', 'I could not find or create #polls. Check that I can manage channels.', color.red));
    const id = store.nextId();
    const attachments = imageNames.map((n) => i.options.getAttachment(n)).filter((a): a is Attachment => !!a);
    const layout = (i.options.getString('layout') ?? 'separate') as PollLayout;
    const saved: string[] = [];
    const images = await pollImages(id, attachments, options, layout, saved).catch((e) => (log('poll image', e.message), 'bad' as const));
    if (images === 'bad') return void (await done('Check the images', 'Attach PNG, JPEG, GIF or WebP images under 10 MB each.', color.amber));
    const p: Poll = {
      id,
      guildId: i.guildId,
      channelId: channel.id,
      messageId: '',
      hostId: i.user.id,
      question,
      options,
      multi: i.options.getBoolean('multiple') ?? false,
      live: (i.options.getString('results') ?? 'live') === 'live',
      endsAt: duration ? Date.now() + duration : undefined,
      votes: {},
      status: 'running',
      images: images.length || undefined,
      layout,
      optionImages: saved.length ? Array.from({ length: options.length }, (_, n) => saved[n] ?? '') : undefined,
      createdAt: Date.now(),
    };
    const sent = await channel.send({ ...pollMessage(p), files: images });
    p.messageId = sent.id;
    store.put(p);
    log(`poll ${id}: ${question} (${options.length} options)`);
    return void (await done(`Poll #${id} is live`, `**${question}** in ${channel}${p.endsAt ? `, ends ${ts(p.endsAt)}` : ''}.\n[Open it](${sent.url})\n\nManage it with **/poll edit · end** and id **${id}**.`));
  }

  if (sub === 'list') {
    const all = store.all().filter((p) => p.guildId === i.guildId);
    const running = all.filter((p) => p.status === 'running');
    const recent = all.filter((p) => p.status === 'ended').slice(-5).reverse();
    const line = (p: Poll) => {
      const voters = Object.keys(p.votes).length;
      const when = p.status === 'running' ? (p.endsAt ? `ends ${ts(p.endsAt)}` : 'no deadline') : `ended ${ts(p.endedAt ?? 0)}`;
      return `**#${p.id}** · [${clip(p.question, 60)}](${messageUrl(p.guildId, p.channelId, p.messageId)}) · ${voters} voter${voters === 1 ? '' : 's'} · ${when}`;
    };
    const embed = card({ title: 'Polls', color: color.indigo, description: running.length ? running.map(line).join('\n') : '*No poll is running. Start one with /poll create.*' });
    if (recent.length) embed.addFields({ name: 'Recently ended', value: recent.map(line).join('\n').slice(0, 1024) });
    return void (await i.editReply({ embeds: [embed] }));
  }

  const p = store.get(i.options.getInteger('id', true));
  if (!p || p.guildId !== i.guildId) return void (await done('Not found', 'No poll with that id. See **/poll list**.', color.amber));
  if (p.status !== 'running') return void (await done('Already over', `Poll #${p.id} has already ended.`, color.amber));

  if (sub === 'edit') {
    const question = i.options.getString('question')?.trim();
    const endsIn = i.options.getString('ends_in')?.trim();
    let endsAt = p.endsAt;
    if (endsIn) {
      if (/^(off|none|never|no)$/i.test(endsIn)) endsAt = undefined;
      else {
        const ms = parseDuration(endsIn);
        if (!ms || ms < MIN || ms > MAX) return void (await done('Check the end', 'Use something like **30m**, **12h** or **2d** from now, or **off** for no deadline.', color.amber));
        endsAt = Date.now() + ms;
      }
    }
    // Re-read so votes cast meanwhile are kept, then change only what was asked.
    const fresh = store.get(p.id)!;
    if (question) fresh.question = question;
    fresh.endsAt = endsAt;
    store.put(fresh);
    const message = await fetchMessage(fresh);
    const ok = message ? await message.edit(keep(message, fresh)).then(() => true, (e) => (log('poll edit', e.message), false)) : false;
    return void (await done(`Poll #${p.id} updated`, ok ? `Saved. [Open it](${messageUrl(p.guildId, p.channelId, p.messageId)})` : 'Saved, but I could not edit the message (was it deleted?).'));
  }

  if (sub === 'end') {
    const ended = (await endPoll(p.id)) ?? p;
    const t = tally(ended.votes, ended.options.length);
    return void (await done(`Poll #${p.id} ended`, `Results are posted under the poll. ${t.voters} voter${t.voters === 1 ? '' : 's'}.`));
  }
}

export async function onPollAutocomplete(i: AutocompleteInteraction) {
  const focused = String(i.options.getFocused()).toLowerCase();
  const choices = store
    .all()
    .filter((p) => p.guildId === i.guildId && p.status === 'running')
    .reverse()
    .filter((p) => !focused || String(p.id).startsWith(focused) || p.question.toLowerCase().includes(focused))
    .slice(0, 25)
    .map((p) => ({ name: clip(`#${p.id} · ${p.question}`, 100), value: p.id }));
  await i.respond(choices);
}
