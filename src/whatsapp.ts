/**
 * All outbound WhatsApp message types.
 * Sends via the WhatsApp Cloud API (v19.0).
 */

import axios from "axios";
import {
  WhatsAppTextMessage,
  WhatsAppInteractivePoll,
  WhatsAppLocationMessage,
  WeatherForecast,
  GameSlot,
  SLOT_META,
  GameLocation,
} from "./types.js";
import { formatForecastInline, formatForecastBlock } from "./weather.js";

const WA_API_VERSION = "v19.0";

function apiUrl(): string {
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID;
  return `https://graph.facebook.com/${WA_API_VERSION}/${phoneNumberId}/messages`;
}

function headers(): Record<string, string> {
  return {
    Authorization: `Bearer ${process.env.WHATSAPP_ACCESS_TOKEN}`,
    "Content-Type": "application/json",
  };
}

/** Send a plain text message to any recipient (group or individual). */
export async function sendText(to: string, body: string): Promise<string> {
  const payload: WhatsAppTextMessage = {
    messaging_product: "whatsapp",
    to,
    type: "text",
    text: { body },
  };
  const resp = await axios.post<{ messages: Array<{ id: string }> }>(
    apiUrl(),
    payload,
    { headers: headers() }
  );
  return resp.data.messages[0]?.id ?? "";
}

/**
 * Build a compact forecast description that fits within WhatsApp list-row's
 * 72-character limit.
 * e.g. "⛅ 62°F | partly cloudy | 72% hum | 8mph wind"
 */
function formatForecastRow(f: WeatherForecast): string {
  const raw = `${f.icon} ${f.tempF}°F | ${f.description} | ${f.humidity}% hum | ${f.windMph}mph wind`;
  return raw.length <= 72 ? raw : raw.slice(0, 71) + "…";
}

/**
 * Send an interactive list poll to the group.
 * The WhatsApp Cloud API list message supports up to 10 rows across sections,
 * so all 4 slots fit in a single message — each row shows the weather forecast
 * as its description.
 *
 * Returns the single message ID in an array (signature kept compatible with
 * callers that previously handled two message IDs).
 */
export async function sendWeeklyPoll(
  to: string,
  forecasts: Record<GameSlot, WeatherForecast>
): Promise<string[]> {
  const payload: WhatsAppInteractivePoll = {
    messaging_product: "whatsapp",
    to,
    type: "interactive",
    interactive: {
      type: "list",
      header: { type: "text", text: "⚽ Weekend Football Poll" },
      body: {
        text: "Pick your preferred kick-off slot for this weekend. Tap the button below to see all options with the weather forecast for each slot.",
      },
      footer: { text: "You can change your vote anytime before Friday 9AM" },
      action: {
        button: "View time slots",
        sections: [
          {
            title: "Saturday",
            rows: [
              {
                id: "vote_sat_8am",
                title: "Saturday 8AM",
                description: formatForecastRow(forecasts.sat_8am),
              },
              {
                id: "vote_sat_3pm",
                title: "Saturday 3PM",
                description: formatForecastRow(forecasts.sat_3pm),
              },
            ],
          },
          {
            title: "Sunday",
            rows: [
              {
                id: "vote_sun_8am",
                title: "Sunday 8AM",
                description: formatForecastRow(forecasts.sun_8am),
              },
              {
                id: "vote_sun_3pm",
                title: "Sunday 3PM",
                description: formatForecastRow(forecasts.sun_3pm),
              },
            ],
          },
        ],
      },
    },
  };

  const resp = await axios.post<{ messages: Array<{ id: string }> }>(
    apiUrl(),
    payload,
    { headers: headers() }
  );
  return [resp.data.messages[0]?.id ?? ""];
}

/**
 * Send the Friday headcount update.
 */
export async function sendHeadcountUpdate(
  to: string,
  counts: Record<GameSlot, number>,
  totalVotes: number,
  leadingSlot: GameSlot | null
): Promise<string> {
  const lines = [
    "📊 *Friday Headcount Update*",
    "",
    `Total votes so far: *${totalVotes}*`,
    "",
  ];

  for (const [slot, count] of Object.entries(counts) as [GameSlot, number][]) {
    const meta = SLOT_META[slot];
    const bar = "▓".repeat(count) + "░".repeat(Math.max(0, totalVotes - count));
    lines.push(`${meta.label}: ${bar} (${count} vote${count !== 1 ? "s" : ""})`);
  }

  lines.push("");
  if (leadingSlot) {
    lines.push(`🏆 *Currently leading:* ${SLOT_META[leadingSlot].label}`);
    lines.push("Vote now if you haven't — polls close tonight! ⏰");
  } else {
    lines.push("No votes yet — get voting! 🗳️");
  }

  return sendText(to, lines.join("\n"));
}

/**
 * Send the night-before location + weather drop.
 */
export async function sendNightBeforeMessage(
  to: string,
  slot: GameSlot,
  location: GameLocation,
  forecast: WeatherForecast
): Promise<string> {
  const meta = SLOT_META[slot];
  const lines = [
    `🌙 *Tomorrow's Game — ${meta.label}*`,
    "",
    `📍 *Location:* ${location.name}`,
  ];
  if (location.mapsUrl) {
    lines.push(`🗺️ ${location.mapsUrl}`);
  }
  lines.push("", formatForecastBlock(forecast));
  lines.push("", "See you on the pitch! ⚽🔥");

  const textMsgId = await sendText(to, lines.join("\n"));

  // Also send a native map pin if coords are available
  if (location.lat !== undefined && location.lng !== undefined) {
    await sendLocationPin(to, location);
  }

  return textMsgId;
}

/**
 * Send the game-day morning reminder.
 */
export async function sendGameDayReminder(
  to: string,
  slot: GameSlot,
  playerCount: number,
  forecast: WeatherForecast
): Promise<string> {
  const meta = SLOT_META[slot];
  const lines = [
    `⚽ *Game Day — ${meta.label}*`,
    "",
    `👥 *Players confirmed:* ${playerCount}`,
    "",
    formatForecastBlock(forecast),
    "",
    "Lace up and see you out there! 💪⚽",
  ];
  return sendText(to, lines.join("\n"));
}

/**
 * Send a native WhatsApp location pin.
 */
export async function sendLocationPin(
  to: string,
  location: GameLocation
): Promise<string> {
  if (location.lat === undefined || location.lng === undefined) {
    throw new Error("Cannot send location pin without lat/lng");
  }
  const payload: WhatsAppLocationMessage = {
    messaging_product: "whatsapp",
    to,
    type: "location",
    location: {
      latitude: location.lat,
      longitude: location.lng,
      name: location.name,
      address: location.mapsUrl,
    },
  };
  const resp = await axios.post<{ messages: Array<{ id: string }> }>(
    apiUrl(),
    payload,
    { headers: headers() }
  );
  return resp.data.messages[0]?.id ?? "";
}

/**
 * Send the Ramadan opening message (once, on first Wednesday of Ramadan).
 */
export async function sendRamadanMessage(to: string): Promise<string> {
  return sendText(
    to,
    "🌙 No games during Ramadan — Ramadan Mubarak! See you on the pitch after Eid ⚽"
  );
}

/**
 * Send the post-Ramadan resume message.
 */
export async function sendResumeAfterRamadanMessage(to: string): Promise<string> {
  return sendText(
    to,
    "🎉 Eid Mubarak! We're back — poll incoming for this weekend ⚽"
  );
}

/**
 * Send a DM warning to admin when location hasn't been set before the
 * night-before message would fire.
 */
export async function sendAdminLocationWarning(adminPhone: string): Promise<void> {
  await sendText(
    adminPhone,
    "⚠️ *KUFC Bot Warning*\n\nThe night-before game message is due to fire but no location has been set.\n\nUse !setlocation or !setlocationcoords to set it now, then !droplocation to send it manually."
  );
}
