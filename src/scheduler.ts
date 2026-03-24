/**
 * All cron jobs for the KUFC soccer bot.
 *
 * Schedule (all times are in the server's local timezone):
 *  - Monday    06:00  — Reset game state
 *  - Wednesday 09:00  — Send weekly poll (or Ramadan messages)
 *  - Friday    09:00  — Headcount update
 *  - Friday    20:00  — Night-before drop (if Saturday is winning)
 *  - Saturday  08:00  — Game day reminder (if Saturday game)
 *  - Saturday  20:00  — Night-before drop (if Sunday is winning)
 *  - Sunday    07:00  — Game day reminder (if Sunday game)
 */

import cron from "node-cron";
import {
  getGameState,
  getVoteCounts,
  getWinningSlot,
  resetGameState,
  setPollMessageId,
  markHeadcountSent,
  markNightBeforeSent,
  markGameReminderSent,
  getRamadanState,
  markRamadanOpeningMessageSent,
  markRamadanResumeMessageSent,
} from "./state.js";
import {
  sendWeeklyPoll,
  sendHeadcountUpdate,
  sendNightBeforeMessage,
  sendGameDayReminder,
  sendRamadanMessage,
  sendResumeAfterRamadanMessage,
  sendAdminLocationWarning,
} from "./whatsapp.js";
import {
  fetchWeekendForecasts,
  fetchForecastForDateTime,
} from "./weather.js";
import {
  isRamadan,
  isFirstWednesdayOfRamadan,
  isFirstWednesdayAfterRamadan,
} from "./ramadan.js";
import { GameSlot, SLOT_META } from "./types.js";

function groupId(): string {
  return process.env.WHATSAPP_GROUP_ID ?? "";
}

function adminPhone(): string {
  return process.env.ADMIN_PHONE ?? "";
}

function weatherConfig(): { city: string; apiKey: string } {
  return {
    city: process.env.OPENWEATHER_CITY ?? "Oakland,US",
    apiKey: process.env.OPENWEATHER_API_KEY ?? "",
  };
}

/** Returns the next occurrence of a weekday (0=Sun…6=Sat) from now. */
function nextWeekdayDate(weekday: number, hour = 0): Date {
  const d = new Date();
  d.setHours(hour, 0, 0, 0);
  const diff = (weekday - d.getDay() + 7) % 7 || 7;
  d.setDate(d.getDate() + diff);
  return d;
}

// ─── Monday 6AM: Reset state ──────────────────────────────────────────────────
function scheduleWeeklyReset(): void {
  cron.schedule("0 6 * * 1", () => {
    console.log("[scheduler] Monday 6AM — resetting game state");
    resetGameState();
  });
}

// ─── Wednesday 9AM: Weekly poll ───────────────────────────────────────────────
function scheduleWeeklyPoll(): void {
  cron.schedule("0 9 * * 3", async () => {
    console.log("[scheduler] Wednesday 9AM — checking Ramadan status");
    const now = new Date();

    // Check if this is the first Wednesday after Ramadan ends
    const isFirstAfter = await isFirstWednesdayAfterRamadan(now);
    const ramadanState = getRamadanState();

    if (isFirstAfter && !ramadanState.resumeMessageSent) {
      console.log("[scheduler] Sending post-Ramadan resume message + poll");
      await sendResumeAfterRamadanMessage(groupId()).catch(console.error);
      markRamadanResumeMessageSent();
      // Fall through to send the regular poll
    }

    const inRamadan = await isRamadan(now);

    if (inRamadan) {
      const isFirst = await isFirstWednesdayOfRamadan(now);
      if (isFirst && !ramadanState.openingMessageSent) {
        console.log("[scheduler] Sending Ramadan opening message");
        await sendRamadanMessage(groupId()).catch(console.error);
        markRamadanOpeningMessageSent();
      } else {
        console.log("[scheduler] Ramadan active — suppressing poll (not first Wednesday)");
      }
      return;
    }

    // Normal poll
    console.log("[scheduler] Sending weekly poll");
    try {
      const { city, apiKey } = weatherConfig();
      const forecasts = await fetchWeekendForecasts(city, apiKey, now);
      const ids = await sendWeeklyPoll(groupId(), forecasts);
      if (ids[0]) setPollMessageId(ids[0]);
      console.log(`[scheduler] Poll sent, message IDs: ${ids.join(", ")}`);
    } catch (err) {
      console.error("[scheduler] Failed to send weekly poll:", err);
    }
  });
}

// ─── Friday 9AM: Headcount update ────────────────────────────────────────────
function scheduleHeadcountUpdate(): void {
  cron.schedule("0 9 * * 5", async () => {
    const state = getGameState();
    if (state.headcountSentAt) {
      console.log("[scheduler] Headcount already sent this week, skipping");
      return;
    }
    if (await isRamadan()) {
      console.log("[scheduler] Ramadan active — suppressing headcount");
      return;
    }

    console.log("[scheduler] Friday 9AM — sending headcount update");
    const counts = getVoteCounts();
    const winner = getWinningSlot();
    const total = Object.values(counts).reduce((s, c) => s + c, 0);
    try {
      await sendHeadcountUpdate(groupId(), counts, total, winner);
      markHeadcountSent();
    } catch (err) {
      console.error("[scheduler] Failed to send headcount update:", err);
    }
  });
}

// ─── Friday 8PM: Night-before drop (Saturday games) ──────────────────────────
function scheduleNightBeforeSaturday(): void {
  cron.schedule("0 20 * * 5", async () => {
    const state = getGameState();
    if (state.nightBeforeSentAt) return;
    if (await isRamadan()) {
      console.log("[scheduler] Ramadan active — suppressing Fri night-before");
      return;
    }

    const winner = getWinningSlot();
    if (!winner || SLOT_META[winner].day !== "saturday") {
      console.log("[scheduler] Fri 8PM — winner is not Saturday, skipping night-before");
      return;
    }

    console.log("[scheduler] Fri 8PM — sending night-before drop for Saturday game");
    await doNightBefore(winner);
  });
}

// ─── Saturday 8PM: Night-before drop (Sunday games) ──────────────────────────
function scheduleNightBeforeSunday(): void {
  cron.schedule("0 20 * * 6", async () => {
    const state = getGameState();
    if (state.nightBeforeSentAt) return;
    if (await isRamadan()) {
      console.log("[scheduler] Ramadan active — suppressing Sat night-before");
      return;
    }

    const winner = getWinningSlot();
    if (!winner || SLOT_META[winner].day !== "sunday") {
      console.log("[scheduler] Sat 8PM — winner is not Sunday, skipping night-before");
      return;
    }

    console.log("[scheduler] Sat 8PM — sending night-before drop for Sunday game");
    await doNightBefore(winner);
  });
}

async function doNightBefore(slot: GameSlot): Promise<void> {
  const state = getGameState();

  if (!state.location) {
    console.warn("[scheduler] No location set — sending admin warning");
    await sendAdminLocationWarning(adminPhone()).catch(console.error);
    return;
  }

  const meta = SLOT_META[slot];
  const gameDate = nextWeekdayDate(meta.day === "saturday" ? 6 : 0, meta.hour);
  const { city, apiKey } = weatherConfig();

  try {
    const forecast = await fetchForecastForDateTime(city, apiKey, gameDate);
    await sendNightBeforeMessage(groupId(), slot, state.location, forecast);
    markNightBeforeSent();
  } catch (err) {
    console.error("[scheduler] Failed to send night-before message:", err);
  }
}

// ─── Saturday 7AM: Game-day reminder ─────────────────────────────────────────
function scheduleGameDaySaturday(): void {
  cron.schedule("0 7 * * 6", async () => {
    if (await isRamadan()) {
      console.log("[scheduler] Ramadan active — suppressing Sat game-day reminder");
      return;
    }

    const winner = getWinningSlot();
    if (!winner || SLOT_META[winner].day !== "saturday") return;

    const state = getGameState();
    if (state.gameReminderSentAt) return;

    console.log("[scheduler] Sat 7AM — sending game-day reminder");
    await doGameDayReminder(winner);
  });
}

// ─── Sunday 7AM: Game-day reminder ───────────────────────────────────────────
function scheduleGameDaySunday(): void {
  cron.schedule("0 7 * * 0", async () => {
    if (await isRamadan()) {
      console.log("[scheduler] Ramadan active — suppressing Sun game-day reminder");
      return;
    }

    const winner = getWinningSlot();
    if (!winner || SLOT_META[winner].day !== "sunday") return;

    const state = getGameState();
    if (state.gameReminderSentAt) return;

    console.log("[scheduler] Sun 7AM — sending game-day reminder");
    await doGameDayReminder(winner);
  });
}

async function doGameDayReminder(slot: GameSlot): Promise<void> {
  const meta = SLOT_META[slot];
  const gameDate = new Date();
  gameDate.setHours(meta.hour, 0, 0, 0);

  const { city, apiKey } = weatherConfig();
  const counts = getVoteCounts();
  const totalVotes = Object.values(counts).reduce((s, c) => s + c, 0);

  try {
    const forecast = await fetchForecastForDateTime(city, apiKey, gameDate);
    await sendGameDayReminder(groupId(), slot, totalVotes, forecast);
    markGameReminderSent();
  } catch (err) {
    console.error("[scheduler] Failed to send game-day reminder:", err);
  }
}

// ─── Bootstrap ───────────────────────────────────────────────────────────────

export function startScheduler(): void {
  scheduleWeeklyReset();
  scheduleWeeklyPoll();
  scheduleHeadcountUpdate();
  scheduleNightBeforeSaturday();
  scheduleNightBeforeSunday();
  scheduleGameDaySaturday();
  scheduleGameDaySunday();
  console.log("[scheduler] All cron jobs registered ✓");
}
