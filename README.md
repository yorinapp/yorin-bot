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
| `/giveaway create · list · edit · end · reroll · cancel` | Giveaways in **#giveaways** with a generated banner and a Join button (staff) |
| `/poll create · list · edit · end` | Polls in **#polls** with buttons, optional images and live results (staff) |

It also:

- **announces every release** of iOS, Android and desktop in **#releases** only, with the notes and download
  buttons, pinging only that platform's roles (iOS: *iOS*/*iPhone*/*iPad*; Android: *Android*, *Android TV*;
  desktop: *Desktop*/*Windows*/*macOS*/*Mac*/*Linux*; names matched ignoring case, override with
  `PLATFORM_ROLES="ios=iOS;android=Android,Android TV;desktop=Desktop"`). **#announcements** is left for the
  maintainer's own posts. The bot needs *Mention @everyone, @here and All Roles* in #releases, or the roles must be
  mentionable;
- **runs the Yorin Nightly beta**: uses the existing *Beta Tester* role (`BETA_ROLE_ID`), creates **#beta-releases** if missing (never renames or deletes), pins a card with Join beta / Leave beta buttons, and announces every release of `yorinapp/yorin-nightly` there only (pinging *Beta Tester*, same poll interval, nothing yet is fine). Needs *Manage Roles* and *Manage Channels*, and the bot's role above *Beta Tester*;
- **greets every new #help post** with a short checklist and the `/solved` hint;
- posts a pinned **welcome card** in every chat channel and a pinned **Read me** post in each forum (kept up to date);
- hands out **achievement roles** (First Words, Regular at 100 messages, Storyteller at 1,000, Bug Hunter, Idea Spark, Helping Hand), staff excluded, and celebrates them in #levels;
- runs a **help desk** in #open-a-ticket: private ticket threads with staff (open and close with buttons) and staff applications that land in #staff-applications with Accept / Decline (the applicant gets a DM);
- runs **giveaways** in **#giveaways** (see below);
- runs **polls** in **#polls** (see below);
- keeps **#install-guide** up to date: one card per platform with direct download buttons, refreshed on start and after every release;
- shows **Watching yorin.app** as its status.

Commands register themselves in the server on every start.

### Giveaways

`/giveaway create prize duration [winners] [description] [image] [role] [style]` posts a card in **#giveaways**:
a generated 1200×480 banner (the prize big, winners and end date; the staff's image framed on the right if one is
attached), a **Join** button that toggles entry and shows the live count, and a **Participants** button (staff
only, private list). Prizes with "Nitro" in the name get the purple **Nitro preset** (an original emblem with the
length, e.g. "1 MONTH"); `style` overrides it. Durations read like `30m`, `12h`, `1d`, `1d 12h` (1 minute to
60 days).

At the deadline the bot draws unique random winners among entrants still in the server (holding `role` if set),
turns the card into its Ended state, congratulates the winners under it with mentions and DMs them. Giveaways are
stored in the database, so a restart resumes the timers and ends anything that came due while it was down.
`list` shows running and recent ones with links, `edit id` changes prize, description, end (`ends_in`, from now),
winners, image or style (the banner is redrawn), `end id` ends now, `reroll id` draws new winners (people who
already won only come back if nobody else is left), `cancel id` ends without winners. Ids autocomplete.

### Polls

`/poll create question [options] [option1…option10] [image…image5] [layout] [duration] [multiple] [results]` posts a poll in
**#polls** with 2 to 10 options, written as `a | b | c` or one per field. Up to 5 options vote with buttons
(1️⃣ Floating pill…), more with a menu plus **Remove my vote**. One choice per member by default (press another
to change, the same to take it back); `multiple` allows several. Results show live as bars in the card, or only at
the end (`results: Only when it ends`). Images are posted as plain attachments, so Discord shows them large and
opens them full size: one image as it is, several (one per option) each with its number and option name in a
badge in the corner, or with `layout: One combined image` as one big numbered grid (1800 px wide; 2–3 wide
shots stack full width, more go 2 or 3 across; scaled to stay under 4000 px and 10 MB). Edits (votes,
`/poll edit`, the end) keep them untouched.
Example: `/poll create question: Which navbar do you like? options: Floating pill | Rounded tabs | Classic bar`
with the three screenshots as `image`, `image2`, `image3`.

Without `duration` a poll runs until `/poll end id`. When it ends the card shows the final bars with the winner
(ties share it), a results chart is posted under it and, when every option had its own image, a **Winner** card
with the winning option's image (each tied winner's, up to 4) follows. Those per-option originals are kept in
`/data/media` only until then. `list` and `edit id` (question, `ends_in` from now or
`off`) work like giveaways.

### Channels it sets up

On start the bot finds **#giveaways** and **#polls** by name (creating them when missing: #giveaways near
#announcements, #polls next to #giveaways) and keeps their permissions as:

| Who | Allowed | Denied |
| --- | --- | --- |
| @everyone | View channel, Read message history | Send messages, Send in threads, Create public / private threads, Add reactions |
| Yorin Bot | View, Send, Embed links, Attach files, Manage messages, Read history, Add reactions | |
| Admin, Moderator | View, Send, Embed links, Attach files, Read history, Add reactions | |

Members take part only with the buttons. Only overwrites that differ are written (and logged in #mod-log). The bot
needs *Manage Channels* and *Manage Roles* for this.

## Run it

Needs Node 24 or newer. There is no build step: Node runs the TypeScript directly.

```sh
cp .env.example .env      # put the bot token in DISCORD_TOKEN
npm install
npm run dev               # restarts on changes
npm run check             # offline: validates commands and reads the release repos
npm test                  # unit tests for the giveaway and poll logic and the generated images
```

### Deploy with Coolify (or any Docker host)

1. **New resource → Public repository** → `https://github.com/yorinapp/yorin-bot`, build pack **Dockerfile**.
2. **Environment variables:** `DISCORD_TOKEN` (mark it secret). Optional: `SUPABASE_SERVICE_ROLE_KEY` for account
   numbers in `/stats`, `GITHUB_TOKEN` for a higher GitHub rate limit.
3. **Persistent storage:** mount a volume at `/data` (tags, release memory, giveaways and polls live in
   `yorin-bot.db`; giveaway images in `media/`).
4. No ports: the bot connects out to Discord. Deploy, then turn on automatic deploys on push.

The first start remembers the current releases without announcing them; every release after that is announced once.

## Layout

```
src/index.ts      client, release announcer, help-forum greeting
src/commands.ts   slash command definitions and handlers
src/content.ts    built-in FAQ and install guides
src/releases.ts   GitHub release reading and download picking
src/ui.ts         the Yorin look: colours, cards, buttons
src/store.ts      SQLite (node:sqlite) for tags, memory, giveaways and polls
src/giveaways.ts  /giveaway, the Join button, timers and winner draws
src/polls.ts      /poll, voting buttons and menus, live and final results
src/channels.ts   the read-only #giveaways / #polls setup and staff checks
src/art.ts        generated images: banners, numbered poll images and result charts (SVG → PNG with resvg)
src/draw.ts       pure logic: durations, fair draws, vote tallies (tested in test/)
fonts/            Outfit and Inter (SIL OFL) for the generated images
src/config.ts     environment and channel names
```

## Licence

[Apache-2.0](LICENSE). Part of [Yorin](https://github.com/yorinapp/yorin).
