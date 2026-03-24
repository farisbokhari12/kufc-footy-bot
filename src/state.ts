/**
 * In-memory game state.
 * NOTE: For production use, replace the in-memory store with SQLite (e.g. via
 * better-sqlite3) so state survives process restarts and deploys.
 */

import { GameState, GameSlot, GameLocation, RamadanState, SLOT_META, Vote } from "./types.js";

// ─── Game State ───────────────────────────────────────────────────────────────

let gameState: GameState = createFreshGameState();

function createFreshGameState(): GameState {
  return {
    votes: [],
    location: null,
    pollMessageId: null,
    pollSentAt: null,
    headcountSentAt: null,
    nightBeforeSentAt: null,
    gameReminderSentAt: null,
    weekStartedAt: new Date(),
  };
}

export function getGameState(): Readonly<GameState> {
  return gameState;
}

export function resetGameState(): void {
  console.log("[state] Resetting game state for new week");
  gameState = createFreshGameState();
}

export function recordVote(phone: string, slot: GameSlot): void {
  // Replace any existing vote from this phone number
  gameState.votes = gameState.votes.filter((v) => v.phone !== phone);
  gameState.votes.push({ phone, slot, timestamp: new Date() });
}

export function getVoteCounts(): Record<GameSlot, number> {
  const counts: Record<GameSlot, number> = {
    sat_8am: 0,
    sat_3pm: 0,
    sun_8am: 0,
    sun_3pm: 0,
  };
  for (const vote of gameState.votes) {
    counts[vote.slot]++;
  }
  return counts;
}

export function getWinningSlot(): GameSlot | null {
  const counts = getVoteCounts();
  let winner: GameSlot | null = null;
  let max = 0;
  for (const [slot, count] of Object.entries(counts) as [GameSlot, number][]) {
    if (count > max) {
      max = count;
      winner = slot;
    }
  }
  return max > 0 ? winner : null;
}

export function setLocation(location: GameLocation): void {
  gameState.location = location;
}

export function setPollMessageId(id: string): void {
  gameState.pollMessageId = id;
  gameState.pollSentAt = new Date();
}

export function markHeadcountSent(): void {
  gameState.headcountSentAt = new Date();
}

export function markNightBeforeSent(): void {
  gameState.nightBeforeSentAt = new Date();
}

export function markGameReminderSent(): void {
  gameState.gameReminderSentAt = new Date();
}

export function buildStatusReport(): string {
  const state = gameState;
  const counts = getVoteCounts();
  const winner = getWinningSlot();
  const total = state.votes.length;

  const lines: string[] = [
    "📋 *Week Status*",
    "",
    `📊 *Votes (${total} total)*`,
  ];

  for (const [slot, count] of Object.entries(counts) as [GameSlot, number][]) {
    const meta = SLOT_META[slot];
    const bar = "▓".repeat(count) + "░".repeat(Math.max(0, 5 - count));
    lines.push(`  ${meta.label}: ${bar} (${count})`);
  }

  lines.push("");
  if (winner) {
    lines.push(`🏆 *Leading:* ${SLOT_META[winner].label}`);
  } else {
    lines.push("🗳️ No votes yet");
  }

  lines.push("");
  lines.push("📍 *Location:* " + (state.location ? state.location.name : "Not set"));

  lines.push("");
  lines.push("📨 *Messages sent this week:*");
  lines.push(`  Poll: ${state.pollSentAt ? state.pollSentAt.toLocaleString() : "not yet"}`);
  lines.push(`  Headcount: ${state.headcountSentAt ? state.headcountSentAt.toLocaleString() : "not yet"}`);
  lines.push(`  Night-before: ${state.nightBeforeSentAt ? state.nightBeforeSentAt.toLocaleString() : "not yet"}`);
  lines.push(`  Game reminder: ${state.gameReminderSentAt ? state.gameReminderSentAt.toLocaleString() : "not yet"}`);

  return lines.join("\n");
}

export function getVoterList(): Vote[] {
  return [...gameState.votes];
}

// ─── Ramadan State ────────────────────────────────────────────────────────────

let ramadanState: RamadanState = {
  dates: null,
  openingMessageSent: false,
  resumeMessageSent: false,
  lastCheckedYear: null,
};

export function getRamadanState(): Readonly<RamadanState> {
  return ramadanState;
}

export function setRamadanDates(
  year: number,
  startDate: Date,
  endDate: Date,
  eidDate: Date
): void {
  ramadanState.dates = { year, startDate, endDate, eidDate };
  ramadanState.lastCheckedYear = year;
}

export function markRamadanOpeningMessageSent(): void {
  ramadanState.openingMessageSent = true;
}

export function markRamadanResumeMessageSent(): void {
  ramadanState.resumeMessageSent = true;
}

export function resetRamadanMessagesForNewYear(): void {
  ramadanState.openingMessageSent = false;
  ramadanState.resumeMessageSent = false;
}
