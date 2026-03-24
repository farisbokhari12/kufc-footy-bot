/**
 * Ramadan detection via the AlAdhan API.
 * Endpoint: https://api.aladhan.com/v1/islamicCalendar
 * No API key required.
 *
 * Strategy:
 *  1. Fetch the Islamic calendar for a Gregorian year.
 *  2. Find all days that fall in Hijri month 9 (Ramadan) and month 10 day 1 (Eid).
 *  3. Cache results in memory for the year; refresh on January 1.
 */

import axios from "axios";
import {
  AlAdhanCalendarResponse,
  AlAdhanDay,
  RamadanDates,
} from "./types.js";
import {
  getRamadanState,
  setRamadanDates,
  resetRamadanMessagesForNewYear,
} from "./state.js";

const BASE_URL = "https://api.aladhan.com/v1/islamicCalendar";

/** Parse "DD-MM-YYYY" from AlAdhan gregorian.date into a JS Date at midnight */
function parseGregorianDate(ddmmyyyy: string): Date {
  const [dd, mm, yyyy] = ddmmyyyy.split("-").map(Number);
  // Month is 0-indexed in JS Date
  return new Date(yyyy, mm - 1, dd, 0, 0, 0, 0);
}

/**
 * Fetch and compute Ramadan start/end dates for a given Gregorian year.
 * Ramadan can span two Gregorian months (e.g. Feb–Mar or Mar–Apr), so we
 * fetch multiple months and scan for Hijri month 9.
 */
async function fetchRamadanDates(gregorianYear: number): Promise<RamadanDates> {
  const ramadanDays: Date[] = [];
  let eidDate: Date | null = null;

  // Ramadan (Hijri month 9) will fall somewhere in the Gregorian year.
  // We scan all 12 months to be safe.
  for (let month = 1; month <= 12; month++) {
    const url = `${BASE_URL}/${gregorianYear}/${month}`;
    try {
      const resp = await axios.get<AlAdhanCalendarResponse>(url);
      if (resp.data.code !== 200) continue;

      const days: AlAdhanDay[] = resp.data.data as unknown as AlAdhanDay[];
      for (const day of days) {
        const hijriMonth = day.date.hijri.month.number;
        const hijriDay = Number(day.date.hijri.day);
        const gregDate = parseGregorianDate(day.date.gregorian.date);

        if (hijriMonth === 9) {
          ramadanDays.push(gregDate);
        }
        // First day of Shawwal = Eid al-Fitr
        if (hijriMonth === 10 && hijriDay === 1 && eidDate === null) {
          eidDate = gregDate;
        }
      }
    } catch (err) {
      console.warn(`[ramadan] Failed to fetch month ${month}/${gregorianYear}:`, err);
    }
  }

  if (ramadanDays.length === 0) {
    throw new Error(`Could not find Ramadan dates for ${gregorianYear}`);
  }
  if (!eidDate) {
    throw new Error(`Could not find Eid date for ${gregorianYear}`);
  }

  ramadanDays.sort((a, b) => a.getTime() - b.getTime());
  const startDate = ramadanDays[0];
  const endDate = ramadanDays[ramadanDays.length - 1];

  return { year: gregorianYear, startDate, endDate, eidDate };
}

/**
 * Ensure the Ramadan dates for `year` are loaded into state.
 * Re-fetches if the cached year doesn't match.
 */
export async function ensureRamadanDates(year: number): Promise<RamadanDates> {
  const state = getRamadanState();

  if (state.dates && state.dates.year === year) {
    return state.dates;
  }

  console.log(`[ramadan] Fetching Ramadan dates for ${year}…`);
  const dates = await fetchRamadanDates(year);
  setRamadanDates(year, dates.startDate, dates.endDate, dates.eidDate);

  // Reset per-year message flags when year changes
  if (state.lastCheckedYear !== null && state.lastCheckedYear !== year) {
    resetRamadanMessagesForNewYear();
  }

  console.log(
    `[ramadan] Ramadan ${year}: ${dates.startDate.toDateString()} → ${dates.endDate.toDateString()} | Eid: ${dates.eidDate.toDateString()}`
  );
  return dates;
}

/**
 * Returns true if `date` falls within Ramadan (inclusive of start and end).
 * Respects RAMADAN_OVERRIDE env var.
 */
export async function isRamadan(date: Date = new Date()): Promise<boolean> {
  const override = process.env.RAMADAN_OVERRIDE;
  if (override === "true") return true;
  if (override === "false") return false;

  try {
    const dates = await ensureRamadanDates(date.getFullYear());
    const d = date.getTime();
    return d >= dates.startDate.getTime() && d <= dates.endDate.getTime();
  } catch (err) {
    console.error("[ramadan] Could not determine Ramadan status:", err);
    return false; // fail-safe: don't suppress messages if API is down
  }
}

/**
 * Returns true if `date` is on or after the day after Ramadan ends (i.e.
 * Ramadan is over) but `date` was within Ramadan for `date.getFullYear()`.
 */
export async function isFirstWednesdayAfterRamadan(date: Date): Promise<boolean> {
  if (date.getDay() !== 3) return false; // must be Wednesday

  try {
    const dates = await ensureRamadanDates(date.getFullYear());
    const afterRamadan = date > dates.endDate;
    // Check that the Wednesday before this one was still in Ramadan
    const prevWednesday = new Date(date);
    prevWednesday.setDate(prevWednesday.getDate() - 7);
    const prevWasInRamadan =
      prevWednesday >= dates.startDate && prevWednesday <= dates.endDate;
    return afterRamadan && prevWasInRamadan;
  } catch {
    return false;
  }
}

/**
 * Returns true if `date` is the first Wednesday on or after Ramadan starts
 * (used to send the "No games during Ramadan" message exactly once).
 */
export async function isFirstWednesdayOfRamadan(date: Date): Promise<boolean> {
  if (date.getDay() !== 3) return false;

  try {
    const dates = await ensureRamadanDates(date.getFullYear());
    const inRamadan = date >= dates.startDate && date <= dates.endDate;
    if (!inRamadan) return false;

    const prevWednesday = new Date(date);
    prevWednesday.setDate(prevWednesday.getDate() - 7);
    const prevWasInRamadan =
      prevWednesday >= dates.startDate && prevWednesday <= dates.endDate;
    return !prevWasInRamadan; // this Wednesday is in Ramadan, last one wasn't
  } catch {
    return false;
  }
}

/** Human-readable Ramadan status string for the !ramadan admin command */
export async function ramadanStatusMessage(now: Date = new Date()): Promise<string> {
  const override = process.env.RAMADAN_OVERRIDE;
  const overrideNote =
    override === "true"
      ? "\n⚠️ RAMADAN_OVERRIDE=true (forced ON)"
      : override === "false"
      ? "\n⚠️ RAMADAN_OVERRIDE=false (forced OFF)"
      : "";

  try {
    const dates = await ensureRamadanDates(now.getFullYear());
    const active = await isRamadan(now);
    return [
      `🌙 *Ramadan Status ${dates.year}*`,
      `  Active now: ${active ? "Yes ✅" : "No ❌"}`,
      `  Start: ${dates.startDate.toDateString()}`,
      `  End (last day): ${dates.endDate.toDateString()}`,
      `  Eid al-Fitr: ${dates.eidDate.toDateString()}`,
      overrideNote,
    ]
      .filter(Boolean)
      .join("\n");
  } catch (err) {
    return `❌ Could not fetch Ramadan dates: ${String(err)}${overrideNote}`;
  }
}
