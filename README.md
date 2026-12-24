# Voice Read Bot

A lightweight Discord bot that reads text messages aloud in voice channels using high-quality ElevenLabs text-to-speech.

## Features

- 🎙️ **Voice Message Reading**: Joins a voice channel and reads new messages from a text channel aloud
- 🗣️ **Multiple Voices**: Choose from a range of English and Arabic ElevenLabs voices, and everyone can pick their own
- 🔒 **Private Voices**: Add your own ElevenLabs voice (such as a clone of yourself) from inside Discord; only you can use it
- 🎚️ **Latest ElevenLabs Models**: Uses Eleven v4 Turbo by default, with v4 and Flash v2.5 as options
- 😊 **Emoji Processing**: Converts emojis to spoken descriptions (🔥 → "fire"), reading each unique emoji only once (😂😂😂 → one "laughing")
- 🔗 **Link & Mention Filtering**: Strips URLs, invites, and mentions so they aren't read aloud
- 🧹 **Markdown Cleanup**: Removes bold/italic/spoiler/code formatting before speaking
- ⏰ **Auto-Leave**: Automatically leaves a voice channel after it's been empty for 30 seconds
- ♻️ **Resilient Connections**: Automatically retries and recovers dropped voice connections
- 🎛️ **Buttons**: Pause, skip, clear or stop from the control panel, without typing a command
- ✂️ **Edit & Delete Tracking**: Editing or deleting a queued/playing message immediately stops it being read

## Commands

| Command | What it does |
| --- | --- |
| `/read` | Read this channel aloud in your voice channel |
| `/skip` | Skip the message being read |
| `/stop` | Stop reading and leave |
| `/voice choose` | Pick the voice that reads **your** messages |
| `/voice add` | Use your own ElevenLabs voice, by Voice ID |
| `/voice remove` | Delete your own voice from the bot |
| `/settings` | See or change the server's voice, quality, speed and volume |
| `/help` | Short guide inside Discord |

`/read` posts a panel showing the current message, with **Pause**, **Skip**, **Clear waiting** and **Stop** buttons. Using `/read` again moves the panel to the bottom of the channel. Anyone in the bot's voice channel can control it, and so can admins (Manage Server) from anywhere.

### Private voices

1. In ElevenLabs, copy your voice's ID. The voice must be in the same account as the bot's API key.
2. In Discord, use `/voice add` and paste the ID. The bot tests the voice before saving it.

- The voice only ever reads its owner's messages, and is never listed for anyone else.
- Once a voice is added, the bot refuses the same ID for any other member, in every server.
- Replies are visible only to you, and the ID is not written to the logs.
- In other servers, pick **My private voice** in `/voice choose`.
- Admins can add a voice for a member with the `user` option. They can't replace or remove a voice the member added.
- `/voice remove` deletes it from the bot. The voice stays in ElevenLabs.

Choices are stored on the bot's host in `data/`, which is ignored by git. Keep that folder when you move or redeploy the bot, or members will need to add their voices again.

### `/servers` *(dev only)*

Lists every server the bot is in. Only works inside the server configured via `DEV_SERVER_ID`.

## 🚀 Deployment (Discloud, 24/7 hosting)

Discloud compiles the bot from source on deploy — no local build or ZIP needed.
The [`discloud.config`](discloud.config) tells it how:

```properties
TYPE=bot
MAIN=dist/index.js
BUILD=npm run build   # compiles TypeScript to dist/
START=npm run start   # runs node dist/index.js
```

**Deploy from GitHub:** in the Discloud dashboard, connect this repository and deploy.
Discloud installs dependencies, runs `BUILD`, then `START` (which runs the compiled
`dist/index.js`). Do not upload a prebuilt `dist/` — Discloud builds it.

**Or deploy with the CLI** (`npm i -g discloud`, then `discloud login`):

```bash
discloud upload
```

After the first deploy, set your secrets in the Discloud dashboard (**never commit `.env`**):
`BOT_TOKEN`, `CLIENT_ID`, `ELEVENLABS_API_KEY`, and the rest from [`env.example`](env.example).
The bot registers its slash commands each time it starts.

> The guides in [`docs/`](docs/) describe an older build-locally-and-upload-a-ZIP
> flow; the GitHub / `discloud upload` method above is the current one.

## Setup

### Prerequisites

1. **Discord Bot**: Create an application and bot at the [Discord Developer Portal](https://discord.com/developers/applications)
2. **ElevenLabs Account**: Sign up at [ElevenLabs](https://elevenlabs.io/) for TTS
3. **Node.js**: Version 18 or higher (the bot relies on the built-in global `fetch`)

### Installation

1. **Clone and install:**

```bash
git clone https://github.com/m7md977/voice-read-bot.git
cd voice-read-bot
npm install
```

2. **Configure environment:** Copy `env.example` to `.env` and fill in your values:

```env
# Discord Bot Configuration
BOT_TOKEN=your_discord_bot_token_here
CLIENT_ID=your_discord_application_id_here

# Command Deployment
GLOBAL_COMMANDS=true

# TTS Configuration (ElevenLabs)
TTS_PROVIDER=elevenlabs
ELEVENLABS_API_KEY=your_elevenlabs_api_key_here
ELEVENLABS_VOICE_ID=21m00Tcm4TlvDq8ikWAM
ELEVENLABS_TTS_MODEL_ID=eleven_v4_turbo

# Optional: Dev server for the /servers command
DEV_SERVER_ID=your_dev_server_id_here

# Optional: Discord logging channels
BOT_CATEGORY=your_bot_category_id_here
LOGS_CHANNEL=your_logs_channel_id_here
JOIN_LEFT_CHANNEL=your_join_left_channel_id_here
```

See [`docs/SETUP_ENV.md`](docs/SETUP_ENV.md) for a full walkthrough of each variable.

3. **Build and run:**

```bash
npm run build   # Compile TypeScript to dist/
npm start       # Run the compiled bot
```

Or for development with live TypeScript:

```bash
npm run dev
```

### Discord Bot Permissions

The bot needs these permissions:

- **Send Messages** and **Embed Links** — to post the control panel
- **Connect** — to join voice channels
- **Speak** — to play audio
- **View Channel** — to see the messages to read

Invite URL (replace `YOUR_CLIENT_ID`):

```
https://discord.com/api/oauth2/authorize?client_id=YOUR_CLIENT_ID&permissions=3165184&scope=bot%20applications.commands
```

## Configuration Details

### Voices & Models

Built-in voices are defined in [`src/config.ts`](src/config.ts): English (US & UK) and Modern Standard / Gulf Arabic. Change the server's voice and model with `/settings`; the bot-wide defaults come from `ELEVENLABS_VOICE_ID` and `ELEVENLABS_TTS_MODEL_ID`.

| Model | Best for |
| --- | --- |
| `eleven_v4_turbo` (default) | Natural, fast speech in 90+ languages |
| `eleven_v4` | Best quality, at about double the cost |
| `eleven_flash_v2_5` | The quickest start, with simpler delivery |

Any other model ID, including the retired `eleven_turbo_v2_5`, falls back to `eleven_v4_turbo`.

### Message Handling

- **Emoji Processing**: Emojis are converted to spoken descriptions before synthesis
- **Link Filtering**: URLs, `discord.gg` invites, and bare domains are stripped out
- **Mentions**: User/role/channel mentions are read as "someone" / "a role" / "a channel"
- **Length Limit**: Very long messages are skipped to avoid runaway TTS usage
- **Queue Limit**: The per-session queue is capped (oldest dropped) to bound memory use
- **Edit & Delete Tracking**: If a queued message is edited, its queued text is re-filtered (or dropped if the edit removes all readable content); if it's deleted, it's removed from the queue — and if it's currently playing, playback skips to the next one
- **Voice Problems**: If a personal voice stops working, the message is read in the server voice. If ElevenLabs credits run out, the bot says so once in the channel

## Usage

1. **Join a voice channel**
2. **Use `/read`** in the text channel you want read
3. **Send messages** — they are read aloud in order
4. **Control it** with the panel's buttons, `/skip` or `/stop`

## Troubleshooting

**"The bot's owner still needs to add an ElevenLabs API key"**
- Ensure `TTS_PROVIDER=elevenlabs` and `ELEVENLABS_API_KEY` are set and valid

**"Ask an admin to give me…"**
- Give the bot the listed permissions in that voice or text channel

**"I couldn't join"**
- The voice channel may be full or restricted; check Discord's status and try again

**No audio playback**
- Verify your ElevenLabs API key, voice ID, and remaining credits
- `ffmpeg` is bundled via `ffmpeg-static`, so no separate install is needed

The bot logs connection status, TTS activity, and errors to the console. If `LOGS_CHANNEL` is configured, it also posts startup and error notifications to Discord.

## Development

### Project Structure

```
voice-read-bot/
├── src/
│   ├── commands/                   # One file per slash command
│   │   ├── index.ts                # Command list
│   │   ├── panelButtons.ts         # Control panel buttons
│   │   └── shared.ts               # Replies and who-can-control checks
│   ├── services/
│   │   ├── voice/
│   │   │   ├── VoiceReadManager.ts # Core voice session + queue logic
│   │   │   ├── elevenlabs.ts       # Text-to-speech requests
│   │   │   ├── panel.ts            # Control panel message
│   │   │   ├── speed.ts            # Speaking speed (ffmpeg)
│   │   │   └── EmojiProcessor.ts   # Emoji → spoken-text conversion
│   │   ├── storage/                # Saved voices and settings (data/)
│   │   └── logging/
│   │       └── index.ts            # Console logger
│   ├── types/
│   │   └── Command.ts              # Command interface
│   ├── utils/
│   │   └── discordLogger.ts        # Optional Discord channel logging
│   ├── config.ts                   # Env config + voice/model tables
│   ├── index.ts                    # Bot entry point & event handlers
│   ├── registerCommands.ts         # Slash command registration (runs at startup)
│   └── deploy-commands.ts          # Register commands without starting the bot
├── docs/                           # Deployment & setup guides
├── discloud.config                 # Discloud build/run configuration
├── package.json
├── tsconfig.json
└── README.md
```

### Scripts

```bash
npm run build            # Compile TypeScript to dist/
npm start                # Run the compiled bot
npm run dev              # Run from source with ts-node
npm run deploy-commands  # Register slash commands with Discord
```

## Contributing

Issues and pull requests are welcome. Fork the repo, create a branch, and open a
PR — please run `npm run build` first to make sure it compiles.

## License

Released under the [ISC License](LICENSE) — free to use, modify, and distribute.
