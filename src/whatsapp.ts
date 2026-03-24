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
 * Send an interactive button poll to the group.
 * WhatsApp's interactive "button" type supports up to 3 buttons, but for a
 * 4-option poll we split into two messages (Sat options, Sun options).
 *
 * Returns the message IDs of both messages.
 */
export async function sendWeeklyPoll(
  to: string,
  forecasts: Record<GameSlot, WeatherForecast>
): Promise<string[]> {
  const messageIds: string[] = [];

  // Message 1: Saturday options
  const satPayload: WhatsAppInteractivePoll = {
    messaging_product: "whatsapp",
    to,
    type: "interactive",
    interactive: {
      type: "button",
      header: { type: "text", text: "⚽ Weekend Football Poll — Saturday" },
      body: {
        text:
          "Vote for your preferred Saturday kick-off time!\n\n" +
          `🕗 *8AM* — ${formatForecastInline(forecasts.sat_8am)}\n\n` +
          `🕒 *3PM* — ${formatForecastInline(forecasts.sat_3pm)}`,
      },
      footer: { text: "Also check Sunday options in the next message 👇" },
      action: {
        buttons: [
          { type: "reply", reply: { id: "vote_sat_8am", title: "Sat 8AM ⚽" } },
          { type: "reply", reply: { id: "vote_sat_3pm", title: "Sat 3PM ⚽" } },
        ],
      },
    },
  };

  const r1 = await axios.post<{ messages: Array<{ id: string }> }>(
    apiUrl(),
    satPayload,
    { headers: headers() }
  );
  messageIds.push(r1.data.messages[0]?.id ?? "");

  // Message 2: Sunday options
  const sunPayload: WhatsAppInteractivePoll = {
    messaging_product: "whatsapp",
    to,
    type: "interactive",
    interactive: {
      type: "button",
      header: { type: "text", text: "⚽ Weekend Football Poll — Sunday" },
      body: {
        text:
          "Vote for your preferred Sunday kick-off time!\n\n" +
          `🕗 *8AM* — ${formatForecastInline(forecasts.sun_8am)}\n\n` +
          `🕒 *3PM* — ${formatForecastInline(forecasts.sun_3pm)}`,
      },
      footer: { text: "Reply to cast your vote 👆" },
      action: {
        buttons: [
          { type: "reply", reply: { id: "vote_sun_8am", title: "Sun 8AM ⚽" } },
          { type: "reply", reply: { id: "vote_sun_3pm", title: "Sun 3PM ⚽" } },
        ],
      },
    },
  };

  const r2 = await axios.post<{ messages: Array<{ id: string }> }>(
    apiUrl(),
    sunPayload,
    { headers: headers() }
  );
  messageIds.push(r2.data.messages[0]?.id ?? "");

  return messageIds;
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
