# KUFC Soccer Bot ⚽

A WhatsApp bot for a weekend soccer group. It sends weekly polls with weather forecasts, headcount updates, night-before location drops, and game-day reminders. Ramadan mode auto-detects Ramadan dates and suppresses messages accordingly.

---

## Features

| Feature | Description |
|---------|-------------|
| **Wednesday 9AM** | Sends a WhatsApp poll with 4 time slots, each with an OpenWeatherMap forecast |
| **Friday 9AM** | Posts headcount update with vote counts and leading slot |
| **Night before** | Drops game location + weather forecast (Fri 8PM for Sat games, Sat 8PM for Sun games) |
| **Game day 7AM** | Final reminder with player count, time, and weather |
| **Ramadan mode** | Auto-detects Ramadan via AlAdhan API; suppresses messages; sends Mubarak/Eid messages |
| **Admin DMs** | Full admin command set via WhatsApp DM |

---

## Quick Start

### 1. Prerequisites

- Node.js 18+
- A [Meta Developer account](https://developers.facebook.com) with WhatsApp Cloud API access
- A free [OpenWeatherMap](https://openweathermap.org/api) API key

### 2. Install

```bash
git clone https://github.com/farisbokhari12/kufc-soccer-bot.git
cd kufc-soccer-bot
npm install
cp .env.example .env
# Fill in your .env values (see below)
```

### 3. Build & Run

```bash
npm run build
npm start

# Or for development (no build step):
npm run dev
```

---

## Environment Variables

Copy `.env.example` to `.env` and fill in:

| Variable | Description |
|----------|-------------|
| `WHATSAPP_PHONE_NUMBER_ID` | From Meta Developer Console → WhatsApp → API Setup |
| `WHATSAPP_ACCESS_TOKEN` | Long-lived or temporary access token |
| `WHATSAPP_GROUP_ID` | Group chat ID (format: `1234567890-1234567890@g.us`) — inspect an incoming webhook message to find it |
| `WHATSAPP_VERIFY_TOKEN` | A random string you choose; must match what you set in Meta webhook config |
| `ADMIN_PHONE` | Admin's number in E.164 format, e.g. `15105551234` |
| `OPENWEATHER_API_KEY` | Free key from openweathermap.org |
| `OPENWEATHER_CITY` | City for forecasts, e.g. `Oakland,US` (default) |
| `PORT` | Server port (default: `3000`) |
| `RAMADAN_OVERRIDE` | `true` / `false` to force Ramadan mode on/off; leave blank for auto |

---

## Meta WhatsApp Cloud API Setup

1. Go to [developers.facebook.com](https://developers.facebook.com) and create an app (type: **Business**).
2. Add the **WhatsApp** product.
3. Under **WhatsApp → API Setup**, note your **Phone Number ID** and **Temporary Access Token** (or generate a permanent system-user token).
4. Under **WhatsApp → Configuration**, add a webhook:
   - URL: `https://<your-domain>/webhook`
   - Verify token: the value you set in `WHATSAPP_VERIFY_TOKEN`
   - Subscribe to: **messages**
5. Add your test phone number to the sandbox, or complete business verification to send to any number.

### Finding your Group ID

Send a message to the WhatsApp group from a number linked to your app. The bot will receive a webhook POST. Log `req.body` to see the `from` field — that's your group ID (ends in `@g.us`).

---

## OpenWeatherMap Setup

1. Sign up at [openweathermap.org](https://openweathermap.org).
2. Go to **My API Keys** and copy your default key.
3. Set `OPENWEATHER_API_KEY` in `.env`.
4. Set `OPENWEATHER_CITY` to your city, e.g. `Oakland,US` or `London,GB`.

The bot uses the **5-day / 3-hour forecast** endpoint (free tier, 60 calls/min).

---

## AlAdhan API (Ramadan Dates)

No API key required. The bot calls `https://api.aladhan.com/v1/islamicCalendar/{year}/{month}` to find all days in Hijri month 9 (Ramadan) and month 10 day 1 (Eid al-Fitr).

Results are cached in memory for the year. Use `RAMADAN_OVERRIDE=true/false` to bypass if the dates are off.

---

## Admin Commands

Send these as WhatsApp DMs to the bot's phone number:

| Command | Description |
|---------|-------------|
| `!sendpoll` | Manually trigger the weekly poll |
| `!results` | Show current vote tally and leading slot |
| `!status` | Full week status (messages sent, location, votes) |
| `!setlocation <name> \| <maps url>` | Save game location with Google Maps link |
| `!setlocationcoords <name> \| <lat> \| <lng>` | Save location with GPS pin (native WhatsApp map pin) |
| `!droplocation` | Send the location to the group immediately |
| `!ramadan` | Show Ramadan mode status and this year's dates |
| `!help` | List all commands |

---

## Deploy to Render (Free Tier)

1. Push this repo to GitHub.
2. Go to [render.com](https://render.com) → **New → Web Service**.
3. Connect your GitHub repo.
4. Settings:
   - **Build command:** `npm install && npm run build`
   - **Start command:** `npm start`
   - **Environment:** Node
5. Add all environment variables from `.env.example` under **Environment**.
6. Deploy. Render gives you a public HTTPS URL — use it as your Meta webhook URL.

> **Note:** Free Render instances spin down after 15 minutes of inactivity. Use the `/health` endpoint with an uptime monitor (e.g. UptimeRobot free tier) to keep it alive, or upgrade to a paid plan.

---

## Project Structure

```
src/
  index.ts        — Express app + startup
  scheduler.ts    — All cron jobs
  webhook.ts      — Incoming message + poll vote handler
  whatsapp.ts     — All outbound message types (text, poll, location)
  weather.ts      — OpenWeatherMap integration
  ramadan.ts      — AlAdhan API integration + Ramadan state
  state.ts        — In-memory game state + reset logic
  types.ts        — All shared TypeScript types
```

> **Production note:** Game state is currently stored in memory. For production, replace the state module with [better-sqlite3](https://github.com/WiseLibs/better-sqlite3) so votes and location survive restarts and deploys.

---

## License

MIT
