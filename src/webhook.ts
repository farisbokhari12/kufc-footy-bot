/**
 * Incoming WhatsApp webhook handler.
 * Handles:
 *  - GET  /webhook  — Meta verification challenge
 *  - POST /webhook  — Incoming messages (poll votes + admin commands)
 */

import { Request, Response } from "express";
import {
  WhatsAppWebhookPayload,
  IncomingMessage,
  GameSlot,
} from "./types.js";
import {
  recordVote,
  getVoteCounts,
  getWinningSlot,
  setLocation,
  buildStatusReport,
  getVoterList,
  getGameState,
} from "./state.js";
import {
  sendText,
  sendWeeklyPoll,
  sendLocationPin,
  sendRamadanMessage,
  sendResumeAfterRamadanMessage,
  sendAdminLocationWarning,
} from "./whatsapp.js";
import { fetchWeekendForecasts } from "./weather.js";
import { ramadanStatusMessage, isRamadan } from "./ramadan.js";
import { SLOT_META } from "./types.js";

const VOTE_ID_TO_SLOT: Record<string, GameSlot> = {
  vote_sat_8am: "sat_8am",
  vote_sat_3pm: "sat_3pm",
  vote_sun_8am: "sun_8am",
  vote_sun_3pm: "sun_3pm",
};

function isAdmin(phone: string): boolean {
  const adminPhone = process.env.ADMIN_PHONE ?? "";
  // Normalize: strip non-digits for comparison
  const normalize = (p: string) => p.replace(/\D/g, "");
  return normalize(phone) === normalize(adminPhone);
}

function groupId(): string {
  return process.env.WHATSAPP_GROUP_ID ?? "";
}

// ─── GET /webhook — Meta verification ─────────────────────────────────────────

export function handleVerification(req: Request, res: Response): void {
  const mode = req.query["hub.mode"];
  const token = req.query["hub.verify_token"];
  const challenge = req.query["hub.challenge"];

  if (mode === "subscribe" && token === process.env.WHATSAPP_VERIFY_TOKEN) {
    console.log("[webhook] Verification successful");
    res.status(200).send(challenge);
  } else {
    console.warn("[webhook] Verification failed");
    res.sendStatus(403);
  }
}

// ─── POST /webhook — Incoming messages ────────────────────────────────────────

export async function handleIncoming(req: Request, res: Response): Promise<void> {
  // Always acknowledge quickly so Meta doesn't retry
  res.sendStatus(200);

  const body = req.body as WhatsAppWebhookPayload;
  if (body.object !== "whatsapp_business_account") return;

  for (const entry of body.entry ?? []) {
    for (const change of entry.changes ?? []) {
      if (change.field !== "messages") continue;
      const value = change.value;
      for (const msg of value.messages ?? []) {
        await processMessage(msg).catch((err) =>
          console.error("[webhook] Error processing message:", err)
        );
      }
    }
  }
}

async function processMessage(msg: IncomingMessage): Promise<void> {
  const from = msg.from;

  // ── Interactive button reply (poll vote) ──────────────────────────────────
  if (msg.type === "interactive" && msg.interactive?.type === "button_reply") {
    const buttonId = msg.interactive.button_reply?.id ?? "";
    const slot = VOTE_ID_TO_SLOT[buttonId];
    if (slot) {
      recordVote(from, slot);
      console.log(`[webhook] Vote recorded: ${from} → ${slot}`);
      // Silent acknowledgement — no reply to the group to avoid spam
    }
    return;
  }

  // ── Text commands ─────────────────────────────────────────────────────────
  if (msg.type === "text") {
    const text = (msg.text?.body ?? "").trim();

    // Admin commands (only from admin phone)
    if (isAdmin(from)) {
      await handleAdminCommand(from, text);
      return;
    }

    // Group members: no public commands exposed
  }
}

async function handleAdminCommand(from: string, text: string): Promise<void> {
  const lower = text.toLowerCase();

  // !help
  if (lower === "!help") {
    await sendText(
      from,
      [
        "🤖 *KUFC Bot — Admin Commands*",
        "",
        "!sendpoll — Manually trigger the weekly poll",
        "!results — Show current vote tally",
        "!status — Full week status",
        "!setlocation <name> | <maps url> — Save game location",
        "!setlocationcoords <name> | <lat> | <lng> — Save with GPS pin",
        "!droplocation — Send location to group now",
        "!ramadan — Show Ramadan mode status",
        "!help — This message",
      ].join("\n")
    );
    return;
  }

  // !sendpoll
  if (lower === "!sendpoll") {
    const inRamadan = await isRamadan();
    if (inRamadan) {
      await sendText(from, "🌙 Ramadan mode is active — poll suppressed. Use RAMADAN_OVERRIDE=false to override.");
      return;
    }
    try {
      await sendText(from, "📤 Sending poll to group…");
      const city = process.env.OPENWEATHER_CITY ?? "Oakland,US";
      const apiKey = process.env.OPENWEATHER_API_KEY ?? "";
      const forecasts = await fetchWeekendForecasts(city, apiKey);
      const ids = await sendWeeklyPoll(groupId(), forecasts);
      await sendText(from, `✅ Poll sent! Message IDs: ${ids.join(", ")}`);
    } catch (err) {
      await sendText(from, `❌ Failed to send poll: ${String(err)}`);
    }
    return;
  }

  // !results
  if (lower === "!results") {
    const counts = getVoteCounts();
    const winner = getWinningSlot();
    const votes = getVoterList();
    const total = votes.length;
    const lines = [
      `📊 *Vote Results (${total} total)*`,
      "",
    ];
    for (const [slot, count] of Object.entries(counts) as [GameSlot, number][]) {
      lines.push(`${SLOT_META[slot].label}: ${count} vote${count !== 1 ? "s" : ""}`);
    }
    lines.push("");
    lines.push(winner ? `🏆 Leading: ${SLOT_META[winner].label}` : "No votes yet");
    await sendText(from, lines.join("\n"));
    return;
  }

  // !status
  if (lower === "!status") {
    await sendText(from, buildStatusReport());
    return;
  }

  // !setlocation <name> | <maps url>
  if (lower.startsWith("!setlocation ") && !lower.startsWith("!setlocationcoords")) {
    const args = text.slice("!setlocation ".length).split("|").map((s) => s.trim());
    if (args.length < 2) {
      await sendText(from, "Usage: !setlocation <name> | <google maps url>");
      return;
    }
    const [name, mapsUrl] = args;
    setLocation({ name, mapsUrl });
    await sendText(from, `✅ Location set: *${name}*\n${mapsUrl}`);
    return;
  }

  // !setlocationcoords <name> | <lat> | <lng>
  if (lower.startsWith("!setlocationcoords ")) {
    const args = text.slice("!setlocationcoords ".length).split("|").map((s) => s.trim());
    if (args.length < 3) {
      await sendText(from, "Usage: !setlocationcoords <name> | <lat> | <lng>");
      return;
    }
    const [name, latStr, lngStr] = args;
    const lat = parseFloat(latStr);
    const lng = parseFloat(lngStr);
    if (isNaN(lat) || isNaN(lng)) {
      await sendText(from, "❌ Invalid coordinates. Example: !setlocationcoords Tassajara Park | 37.8211 | -121.9124");
      return;
    }
    setLocation({ name, lat, lng });
    await sendText(from, `✅ Location set with GPS pin: *${name}* (${lat}, ${lng})`);
    return;
  }

  // !droplocation
  if (lower === "!droplocation") {
    const state = getGameState();
    if (!state.location) {
      await sendText(from, "❌ No location set. Use !setlocation or !setlocationcoords first.");
      return;
    }
    const loc = state.location;
    // Send text to group
    const lines = [`📍 *Game Location: ${loc.name}*`];
    if (loc.mapsUrl) lines.push(loc.mapsUrl);
    await sendText(groupId(), lines.join("\n"));
    // Send GPS pin if available
    if (loc.lat !== undefined && loc.lng !== undefined) {
      await sendLocationPin(groupId(), loc);
    }
    await sendText(from, "✅ Location dropped to group.");
    return;
  }

  // !ramadan
  if (lower === "!ramadan") {
    const status = await ramadanStatusMessage();
    await sendText(from, status);
    return;
  }

  // Unknown command
  await sendText(from, `❓ Unknown command: "${text}"\n\nSend !help for a list of commands.`);
}
