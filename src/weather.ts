/**
 * OpenWeatherMap integration.
 * Uses the free 5-day / 3-hour forecast endpoint to get weather for each
 * game slot on the upcoming Saturday and Sunday.
 */

import axios from "axios";
import { WeatherForecast, OwmForecastResponse, OwmForecastItem, GameSlot, SLOT_META } from "./types.js";

const BASE_URL = "https://api.openweathermap.org/data/2.5/forecast";

/** Convert Kelvin → Fahrenheit */
function kelvinToF(k: number): number {
  return Math.round((k - 273.15) * 9 / 5 + 32);
}

/** Convert m/s → mph */
function msToMph(ms: number): number {
  return Math.round(ms * 2.237);
}

/** Map OWM icon code to a representative emoji */
function iconEmoji(iconCode: string): string {
  const map: Record<string, string> = {
    "01d": "☀️",  "01n": "🌙",
    "02d": "⛅",  "02n": "⛅",
    "03d": "☁️",  "03n": "☁️",
    "04d": "☁️",  "04n": "☁️",
    "09d": "🌧️",  "09n": "🌧️",
    "10d": "🌦️",  "10n": "🌧️",
    "11d": "⛈️",  "11n": "⛈️",
    "13d": "❄️",  "13n": "❄️",
    "50d": "🌫️",  "50n": "🌫️",
  };
  return map[iconCode] ?? "🌡️";
}

/**
 * Find the forecast item closest to a given UTC timestamp from the list.
 */
function closestForecast(items: OwmForecastItem[], targetUnix: number): OwmForecastItem {
  return items.reduce((best, item) =>
    Math.abs(item.dt - targetUnix) < Math.abs(best.dt - targetUnix) ? item : best
  );
}

function buildForecast(item: OwmForecastItem): WeatherForecast {
  return {
    description: item.weather[0]?.description ?? "unknown",
    tempF: kelvinToF(item.main.temp),
    feelsLikeF: kelvinToF(item.main.feels_like),
    humidity: item.main.humidity,
    windMph: msToMph(item.wind.speed),
    icon: iconEmoji(item.weather[0]?.icon ?? ""),
  };
}

/**
 * Format a WeatherForecast as a compact inline string for poll options.
 * e.g. "⛅ 62°F, feels 58°F | Humidity 72% | Wind 8mph | partly cloudy"
 */
export function formatForecastInline(f: WeatherForecast): string {
  return `${f.icon} ${f.tempF}°F, feels ${f.feelsLikeF}°F | ${f.humidity}% humidity | ${f.windMph}mph wind | ${f.description}`;
}

/**
 * Format a WeatherForecast as a multi-line string for reminder messages.
 */
export function formatForecastBlock(f: WeatherForecast): string {
  return [
    `${f.icon} *Weather Forecast*`,
    `  Temperature: ${f.tempF}°F (feels ${f.feelsLikeF}°F)`,
    `  Conditions: ${f.description}`,
    `  Humidity: ${f.humidity}%`,
    `  Wind: ${f.windMph} mph`,
  ].join("\n");
}

/**
 * Fetch forecasts for all four game slots for the coming weekend.
 * Returns a map of GameSlot → WeatherForecast.
 *
 * @param city   OWM city string, e.g. "Oakland,US"
 * @param apiKey OWM API key
 * @param referenceDate  The Wednesday the poll is being sent (used to find
 *                       the next Saturday and Sunday)
 */
export async function fetchWeekendForecasts(
  city: string,
  apiKey: string,
  referenceDate: Date = new Date()
): Promise<Record<GameSlot, WeatherForecast>> {
  const url = `${BASE_URL}?q=${encodeURIComponent(city)}&appid=${apiKey}&cnt=40`;
  const response = await axios.get<OwmForecastResponse>(url);
  const items = response.data.list;

  // Find next Saturday and Sunday from the reference date
  const sat = nextWeekday(referenceDate, 6); // 6 = Saturday
  const sun = nextWeekday(referenceDate, 0); // 0 = Sunday

  const slots: Record<GameSlot, Date> = {
    sat_8am: setHour(sat, 8),
    sat_3pm: setHour(sat, 15),
    sun_8am: setHour(sun, 8),
    sun_3pm: setHour(sun, 15),
  };

  const forecasts = {} as Record<GameSlot, WeatherForecast>;
  for (const [slot, date] of Object.entries(slots) as [GameSlot, Date][]) {
    const targetUnix = Math.floor(date.getTime() / 1000);
    const item = closestForecast(items, targetUnix);
    forecasts[slot] = buildForecast(item);
  }

  return forecasts;
}

/**
 * Fetch a single forecast for a specific date/hour.
 */
export async function fetchForecastForDateTime(
  city: string,
  apiKey: string,
  targetDate: Date
): Promise<WeatherForecast> {
  const url = `${BASE_URL}?q=${encodeURIComponent(city)}&appid=${apiKey}&cnt=40`;
  const response = await axios.get<OwmForecastResponse>(url);
  const items = response.data.list;
  const targetUnix = Math.floor(targetDate.getTime() / 1000);
  const item = closestForecast(items, targetUnix);
  return buildForecast(item);
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

/** Return the next occurrence of a weekday (0=Sun…6=Sat) from a given date. */
function nextWeekday(from: Date, weekday: number): Date {
  const d = new Date(from);
  d.setHours(0, 0, 0, 0);
  const diff = (weekday - d.getDay() + 7) % 7 || 7;
  d.setDate(d.getDate() + diff);
  return d;
}

/** Return a new Date with the hour set (UTC-local hour; runs in server TZ). */
function setHour(d: Date, hour: number): Date {
  const copy = new Date(d);
  copy.setHours(hour, 0, 0, 0);
  return copy;
}

// Re-export SLOT_META so scheduler can use it without extra imports
export { SLOT_META };
