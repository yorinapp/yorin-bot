/** What each app can load and where to find it: the pinned post in #sources, and /sources anywhere. */
import type { EmbedBuilder } from 'discord.js';
import { repositories, sourcesHub } from './content.ts';
import { card, color, linkRow } from './ui.ts';

const code = (url: string) => '```\n' + url + '\n```';
const repo = (name: (typeof repositories)[number]['name']) => repositories.find((r) => r.name === name)!.url;

export function sourcesMessage() {
  const overview = card({
    title: 'Sources: what works where',
    url: sourcesHub,
    color: color.gold,
    description: [
      'Yorin ships with **no sources**. You add community repositories and add-ons, and Yorin loads what you choose.',
      '',
      '**iPhone & iPad**',
      '› Manga: **Yorin JS extensions** and **Aidoku sources**',
      '› Video: anime repositories and **Stremio add-ons**',
      '',
      '**Android & Android TV**',
      '› Manga: **Mihon / Tachiyomi extensions** (APK repos) and **Yorin JS extensions**',
      '› Video: anime repositories and **Stremio add-ons**',
      '',
      '**Mac, Windows & Linux**',
      '› Manga: **Yorin JS extensions**',
      '› Video: anime repositories and **Stremio add-ons**',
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
      'Lost? Tap **Find repositories** in the app or type **/sources** anywhere.',
      'Please keep rule 2: repository lists are fine, links to content sites are not.',
    ].join('\n'),
  );

  const embeds: EmbedBuilder[] = [overview, manga, video, how];
  return { embeds, components: [linkRow([{ label: 'Full repository list', url: sourcesHub }])] };
}
