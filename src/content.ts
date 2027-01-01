/** Built-in answers. Staff add more without a deploy with /tag. */
import { bullets, links, steps } from './ui.ts';

export type Faq = { key: string; title: string; answer: string };

/** The wotaku wiki's extensions page: repository links for every app Yorin can read (kept outside Yorin on purpose). */
export const sourcesHub = 'https://wotaku.wiki/ext/';

export const faqs: Faq[] = [
  {
    key: 'free',
    title: 'Is Yorin free?',
    answer: 'Yes. No ads, no paywalls, no account needed. Yorin is open source under Apache-2.0.',
  },
  {
    key: 'sources',
    title: 'Where are the sources?',
    answer: [
      'Yorin ships with **no sources**. They come from community repositories, and Yorin reads almost every kind other apps use.',
      '',
      `**Find them on the [wotaku wiki](${sourcesHub})**: copy any repository link there and paste it into the app. Yorin works out the format by itself.`,
      '› **iOS:** Browse › Sources › Add a repository',
      '› **Android:** Extensions › ⋮ › Source repositories',
      '› **Desktop:** Sources › Repos',
      '',
      'More help: **/sources**.',
      '',
      '> Share repository lists only, never links to manga or anime sites (rule 2).',
    ].join('\n'),
  },
  {
    key: 'account',
    title: 'Do I need an account?',
    answer: [
      'No. The **Yorin account** is optional and only used for:',
      bullets(['backing up your library', 'syncing progress between phone, TV and desktop', 'friends and recommendations']),
      '',
      'Turn it on in **Settings › Yorin account** and sign in with Google or Discord. On a new device, scan the QR code from your phone.',
    ].join('\n'),
  },
  {
    key: 'import',
    title: 'Can I bring my library from Mihon or Tachiyomi?',
    answer: 'Yes. Make a backup in Mihon, Tachiyomi, TachiyomiJ2K or Aniyomi, then restore it in **Settings › Backup** in Yorin.',
  },
  {
    key: 'loading',
    title: "A title or episode won't load",
    answer: steps([
      'Pull down to refresh, or try another server or source.',
      'Update Yorin and your extensions.',
      'Still broken? Open a post in the **help** forum with your platform, app version and the title.',
    ]),
  },
  {
    key: 'reinstall',
    title: 'Why do I have to reinstall?',
    answer: [
      'In December 2026 the apps got their final Yorin IDs (`app.yorin…`). Phones and TVs treat that as a new app, so:',
      steps([
        'Sign in to your Yorin account **or** make a backup in the old app.',
        'Install the new Yorin.',
        'Sign in again (or restore the backup), then delete the old app.',
      ]),
    ].join('\n'),
  },
  {
    key: 'bugs',
    title: 'How do I report a bug?',
    answer: 'Use **/bug**: it opens a short form and files a tidy post in the bug-reports forum for you.',
  },
  {
    key: 'crash',
    title: 'The app crashed: where do I send the crash log?',
    answer:
      'Use **/crash** and pick your app: it opens a private chat with the team and shows where that app keeps its crash log. Paste or attach the log there with your Yorin version and what you were doing.',
  },
  {
    key: 'opensource',
    title: 'Is Yorin open source?',
    answer: `Yes: every app lives at **[yorinapp/yorin](${links.github})**. Contributions are welcome; see CONTRIBUTING.md.`,
  },
];

export const repositories = [
  { name: 'Manga (JS)', format: 'iOS, Android, desktop', url: 'https://raw.githubusercontent.com/harold0011/ext-index/repo/index.json' },
  { name: 'Anime (media)', format: 'iOS, Android, desktop', url: 'https://raw.githubusercontent.com/harold0011/ext-index/repo/media.json' },
  { name: 'Aidoku community sources', format: 'iOS (Aidoku source list)', url: 'https://aidoku-community.github.io/sources/index.min.json' },
  { name: 'Keiyoushi extensions', format: 'Android (APK repo)', url: 'https://raw.githubusercontent.com/keiyoushi/extensions/repo/index.min.json' },
] as const;

export const install = {
  ios: {
    title: 'Install on iPhone & iPad',
    body: steps([
      `Set up **SideStore** ([guide](${links.sidestore})). No jailbreak, no computer after setup.`,
      'In SideStore open **Sources → +** and add the Yorin source below.',
      'Install **Yorin**. Updates appear in SideStore by themselves.',
    ]),
    extra: `\`\`\`\n${links.sidestoreSource}\n\`\`\``,
    needs: 'iOS 17 or newer',
  },
  android: {
    title: 'Install on Android',
    body: steps([
      'Download **Yorin-arm64.apk** (almost every phone).',
      'Open it and allow installing from your browser if asked.',
      `Yorin updates itself. Prefer an app store feel? Track it with [Obtainium](${links.obtainium}).`,
    ]),
    extra: '',
    needs: 'Android 8.0 or newer',
  },
  tv: {
    title: 'Install on Android TV',
    body: steps([
      'Install **Downloader** (by AFTVnews) from your TV\'s app store.',
      'In Downloader, type the code **2326377** and press **Go**: it downloads the newest Yorin for TV.',
      'Allow Downloader to install apps when the TV asks, then choose **Install**.',
    ]),
    extra: 'Fire TV: allow it under Settings › My Fire TV › Developer options › Install unknown apps. The code always gets the newest release.',
    needs: 'Android TV 8.0 or newer',
  },
  desktop: {
    title: 'Install on Mac, Windows & Linux',
    body: steps([
      'Download the installer for your system below.',
      'Mac: open the .dmg and drag Yorin to Applications. Windows: run the setup. Linux: AppImage or .deb.',
      'Yorin updates itself when a new version is out.',
    ]),
    extra: '',
    needs: 'macOS 12+, Windows 10/11, or a recent Linux',
  },
} as const;
