/** What each app can load and where to find it: the pinned post in #sources, and /sources anywhere. */
import type { EmbedBuilder } from 'discord.js';
import { repositories, sourcesHub } from './content.ts';
import { card, color, linkRow } from './ui.ts';

/** A help post whose title asks about sources, repositories or extensions. */
export const asksAboutSources = (title: string) => /\b(sources?|repos?|repositor(y|ies)|extensions?|plugins?|add-?ons?|providers?|modules?)\b/i.test(title);

const code = (url: string) => '```\n' + url + '\n```';
const repo = (name: (typeof repositories)[number]['name']) => repositories.find((r) => r.name === name)!.url;

export function sourcesMessage() {
  const overview = card({
    title: 'Sources: find anything on the wotaku wiki',
    url: sourcesHub,
    color: color.gold,
    description: [
      'Yorin ships with **no sources**. Every repository on the **[wotaku wiki](' + sourcesHub + ')** is one link away: Yorin reads almost every format other apps use, and we add more all the time.',
      '',
      '**How it works**',
      '1. Open the wiki and pick a repository (any app\'s section).',
      '2. Copy its link: a GitHub page, an `index.json`, a `manifest.json` or an app link all work.',
      '3. Paste it into Yorin (below). Yorin works out the format and lists the sources.',
      '4. Install the sources you want.',
      '',
      '**What Yorin reads**',
      '› **Manga:** Mihon / Tachiyomi, Aidoku, Paperback, Mana, Suwatte, Kotatsu',
      '› **Anime:** Aniyomi, Seanime, Sora, Hayase, CloudStream',
      '› **Movies & TV:** Stremio add-ons, Nuvio',
      '› **Novels & books:** LNReader, Shosetsu, IReader, Tsundoku',
      '',
      '-# Desktop runs Kotatsu, Shosetsu, IReader and Tsundoku through the built-in Yorin Server. A site behind a captcha may ask you to pass a check once.',
    ].join('\n'),
  });

  const manga = card({ title: 'Manga, manhwa & manhua', color: color.indigo })
    .setDescription('Copy a URL and paste it into the app. Each list is run by its own community.')
    .addFields(
      { name: 'Yorin JS extensions · iOS, Android, desktop', value: code(repo('Manga (JS)')) },
      { name: 'Aidoku community sources · iOS', value: code(repo('Aidoku community sources')) },
      {
        name: 'Mihon / Tachiyomi extensions · Android',
        value: `${code(repo('Keiyoushi extensions'))}Keiyoushi shown here; any Mihon-compatible repo works.`,
      },
    );

  const video = card({ title: 'Anime, movies & TV', color: color.night })
    .setDescription('Video works the same on every app.')
    .addFields(
      { name: 'Yorin anime index · all apps', value: code(repo('Anime (media)')) },
      {
        name: 'Stremio add-ons · all apps',
        value:
          'Any Stremio add-on works: paste its link (it usually ends in `manifest.json`; `stremio://` links work too). **Cinemeta** and **OpenSubtitles** come built in.',
      },
      { name: 'Zangetsu-format repos', value: 'Supported too. Their sources show an **Unverified** badge.' },
    );

  const how = card({ title: 'Where to paste it', color: color.green }).setDescription(
    [
      '› **iOS:** Browse › Sources › **Source lists** (manga, JS and Aidoku in one place). Anime and Stremio: Browse › **Extensions & Add-ons**.',
      '› **Android:** Extensions › ⋮ › **Source repositories** (JS) or **Extension stores** (Mihon APK repos). Anime: the repositories button in anime extensions; Stremio: the **Add-ons** tab.',
      '› **Desktop:** Sources › **Repos**, in manga and in anime. Stremio: the **Add-ons** tab of anime Sources.',
      '',
      'Lost? Tap **Find repositories** in the app, open the [wotaku wiki](https://wotaku.wiki/ext/) or type **/sources** anywhere.',
      'Please keep rule 2: repository lists are fine, links to content sites are not.',
    ].join('\n'),
  );

  const embeds: EmbedBuilder[] = [overview, manga, video, how];
  return { embeds, components: [linkRow([{ label: 'Open the wotaku wiki', url: sourcesHub }])] };
}
