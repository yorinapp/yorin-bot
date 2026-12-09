<div align="center">

<img src="assets/banner.png" alt="Yorin 夜輪" width="100%">

# Yorin Bot

The bot of the [Yorin Discord](https://discord.gg/T8rUAeHfu2): release announcements, install help, bug reports and
saved answers, all in Yorin's colours.

<a href="https://discord.gg/T8rUAeHfu2"><img alt="Discord" src="https://img.shields.io/discord/1577816190506504325?label=Discord&logo=discord&logoColor=white&color=5865F2&style=flat-square&labelColor=0F1030"></a>
<img alt="Node 24" src="https://img.shields.io/badge/node-24-FFC27A?logo=node.js&logoColor=white&style=flat-square&labelColor=0F1030">
<img alt="discord.js 14" src="https://img.shields.io/badge/discord.js-14-7C83FF?style=flat-square&labelColor=0F1030">
<a href="LICENSE"><img alt="Licence" src="https://img.shields.io/badge/licence-Apache%202.0-F3EAD3?style=flat-square&labelColor=0F1030"></a>

</div>

## Commands

| Command | What it does |
| --- | --- |
| `/latest` | Newest version of every app, with release dates and links |
| `/download <platform>` | Install steps for iPhone, Android, Android TV or desktop, with direct download buttons and file sizes |
| `/nightly` | Install steps for the Yorin Nightly beta per platform, with buttons to the latest nightly (macOS: right-click › Open the first time) |
| `/sources` | Community repository URLs (manga, anime, Aidoku, APK) with where to paste them |
| `/faq <topic>` | Common answers (autocomplete), optionally mentioning someone |
| `/bug <platform>` | A short form that files a tidy, tagged post in **#bug-reports** |
| `/suggest <platform>` | A short form that files an idea in **#feature-requests** |
| `/solved` | In a **#help** post: marks it Solved and closes it (asker or staff) |
| `/status` | Checks the website, Yorin accounts and downloads, with response times |
| `/about` | Yorin in one card |
| `/stats` | Downloads per platform and account numbers (staff) |
| `/tag show · list · set · delete` | Saved answers: anyone posts them, staff write them without a deploy |

It also:

- **announces every release** of iOS, Android and desktop in **#releases** and **#announcements** (pinging
  *Announcements Ping* and publishing to following servers), with the notes and download buttons;
- **runs the Yorin Nightly beta**: uses the existing *Beta Tester* role (`BETA_ROLE_ID`), creates **#beta-releases** if missing (never renames or deletes), pins a card with Join beta / Leave beta buttons, and announces every release of `yorinapp/yorin-nightly` there only (pinging *Beta Tester*, same poll interval, nothing yet is fine). Needs *Manage Roles* and *Manage Channels*, and the bot's role above *Beta Tester*;
- **greets every new #help post** with a short checklist and the `/solved` hint;
- posts a pinned **welcome card** in every chat channel and a pinned **Read me** post in each forum (kept up to date);
- hands out **achievement roles** (First Words, Regular at 100 messages, Storyteller at 1,000, Founding Member, Bug Hunter, Idea Spark, Helping Hand), staff excluded, and celebrates them in #levels. `LAUNCH_DATE` (YYYY-MM-DD) sets the Founding Member cut-off;
- runs a **help desk** in #open-a-ticket: private ticket threads with staff (open and close with buttons) and staff applications that land in #staff-applications with Accept / Decline (the applicant gets a DM);
- keeps **#install-guide** up to date: one card per platform with direct download buttons, refreshed on start and after every release;
- shows **Watching yorin.app** as its status.

Commands register themselves in the server on every start.

## Run it

Needs Node 24 or newer. There is no build step: Node runs the TypeScript directly.

```sh
cp .env.example .env      # put the bot token in DISCORD_TOKEN
npm install
npm run dev               # restarts on changes
npm run check             # offline: validates commands and reads the release repos
```

### Deploy with Coolify (or any Docker host)

1. **New resource → Public repository** → `https://github.com/yorinapp/yorin-bot`, build pack **Dockerfile**.
2. **Environment variables:** `DISCORD_TOKEN` (mark it secret). Optional: `SUPABASE_SERVICE_ROLE_KEY` for account
   numbers in `/stats`, `GITHUB_TOKEN` for a higher GitHub rate limit.
3. **Persistent storage:** mount a volume at `/data` (tags and release memory live in `yorin-bot.db`).
4. No ports: the bot connects out to Discord. Deploy, then turn on automatic deploys on push.

The first start remembers the current releases without announcing them; every release after that is announced once.

## Layout

```
src/index.ts      client, release announcer, help-forum greeting
src/commands.ts   slash command definitions and handlers
src/content.ts    built-in FAQ and install guides
src/releases.ts   GitHub release reading and download picking
src/ui.ts         the Yorin look: colours, cards, buttons
src/store.ts      SQLite (node:sqlite) for tags and memory
src/config.ts     environment and channel names
```

## Licence

[Apache-2.0](LICENSE). Part of [Yorin](https://github.com/yorinapp/yorin).
