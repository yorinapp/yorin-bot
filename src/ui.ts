/** The Yorin look for every message the bot sends: colours, icons, footers and button rows. */
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, type ColorResolvable } from 'discord.js';

export const color = {
  gold: 0xffc27a,
  moon: 0xf3ead3,
  night: 0x1e1f55,
  green: 0x3fb98f,
  amber: 0xf2a54e,
  red: 0xf06a7a,
  indigo: 0x7c83ff,
} as const;

const asset = (name: string) => `https://raw.githubusercontent.com/yorinapp/yorin-bot/main/assets/${name}`;
/** The bot's own avatar (the Yorin moon), set on login; the repo copy is only a fallback. */
export let icon = asset('icon.png');
export function useAvatar(url: string) {
  icon = url;
}

export const platforms = {
  ios: { label: 'iPhone & iPad', short: 'iOS', color: color.moon },
  android: { label: 'Android', short: 'Android', color: 0x3ddc84 },
  tv: { label: 'Android TV', short: 'TV', color: 0x3ddc84 },
  desktop: { label: 'Mac, Windows & Linux', short: 'Desktop', color: 0x24c8db },
} as const;
export type PlatformKey = keyof typeof platforms;

export const links = {
  site: 'https://yorin.app',
  download: 'https://yorin.app/download',
  faq: 'https://yorin.app/#faq',
  github: 'https://github.com/yorinapp/yorin',
  sidestore: 'https://docs.sidestore.io',
  sidestoreHome: 'https://sidestore.io',
  sidestoreSource: 'https://raw.githubusercontent.com/yorinapp/yorin-ios/main/sidestore/yorin.json',
  nightlyRepo: 'https://github.com/yorinapp/yorin-nightly',
  nightlySidestoreSource: 'https://raw.githubusercontent.com/yorinapp/yorin-nightly/main/sidestore/yorin-nightly.json',
  obtainium: 'https://obtainium.imranr.dev',
} as const;

/** A branded embed: Yorin author line, colour, footer and timestamp. */
export function card(options: { title?: string; description?: string; color?: ColorResolvable; url?: string } = {}) {
  const embed = new EmbedBuilder()
    .setColor(options.color ?? color.gold)
    .setAuthor({ name: 'Yorin 夜輪', iconURL: icon, url: links.site })
    .setFooter({ text: 'yorin.app · manga, anime, movies & TV', iconURL: icon })
    .setTimestamp(new Date());
  if (options.title) embed.setTitle(options.title);
  if (options.description) embed.setDescription(options.description);
  if (options.url) embed.setURL(options.url);
  return embed;
}

/** A row of link buttons (at most five). */
export function linkRow(buttons: { label: string; url: string; emoji?: string }[]) {
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    buttons.slice(0, 5).map((b) => {
      const button = new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel(b.label).setURL(b.url);
      if (b.emoji) button.setEmoji(b.emoji);
      return button;
    }),
  );
}

/** "• item" lines with a soft bullet. */
export const bullets = (lines: string[]) => lines.map((l) => `› ${l}`).join('\n');

/** Numbered steps with bold numbers. */
export const steps = (lines: string[]) => lines.map((l, i) => `**${i + 1}.** ${l}`).join('\n');

/** Makes GitHub release markdown look right inside an embed (headings become bold lines, long text is cut). */
export function tidyNotes(markdown: string, max = 1800): string {
  const text = markdown
    .replace(/\r/g)
    .replace(/^#{1,6}\s*(.+)$/gm, '**$1**')
    .replace(/^\s*[-*]\s+/gm, '› ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return text.length > max ? `${text.slice(0, max).replace(/\s+\S*$/)}…` : text;
}

export const bytes = (n: number) => (n >= 1_000_000 ? `${(n / 1_000_000).toFixed(0)} MB` : `${Math.max(1, Math.round(n / 1000))} KB`);
