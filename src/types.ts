// ─── WhatsApp API Payloads ────────────────────────────────────────────────────

export interface WhatsAppTextMessage {
  messaging_product: "whatsapp";
  to: string;
  type: "text";
  text: { body: string };
}

export interface WhatsAppInteractivePoll {
  messaging_product: "whatsapp";
  to: string;
  type: "interactive";
  interactive: {
    type: "list";
    header?: { type: "text"; text: string };
    body: { text: string };
    footer?: { text: string };
    action: {
      button: string;   // label for the "open list" button, max 20 chars
      sections: Array<{
        title: string;
        rows: Array<{
          id: string;
          title: string;       // max 24 chars
          description?: string; // max 72 chars
        }>;
      }>;
    };
  };
}

export interface WhatsAppLocationMessage {
  messaging_product: "whatsapp";
  to: string;
  type: "location";
  location: {
    latitude: number;
    longitude: number;
    name: string;
    address?: string;
  };
}

// Incoming webhook types
export interface WhatsAppWebhookPayload {
  object: string;
  entry: WebhookEntry[];
}

export interface WebhookEntry {
  id: string;
  changes: WebhookChange[];
}

export interface WebhookChange {
  value: WebhookValue;
  field: string;
}

export interface WebhookValue {
  messaging_product: string;
  metadata: { display_phone_number: string; phone_number_id: string };
  contacts?: WebhookContact[];
  messages?: IncomingMessage[];
  statuses?: MessageStatus[];
}

export interface WebhookContact {
  profile: { name: string };
  wa_id: string;
}

export interface IncomingMessage {
  from: string;
  id: string;
  timestamp: string;
  type: "text" | "interactive" | "button" | "location" | "image" | "audio" | "video" | "document" | "sticker" | "order" | "system" | "unknown";
  text?: { body: string };
  interactive?: {
    type: "button_reply" | "list_reply" | "nfm_reply";
    button_reply?: { id: string; title: string };
    list_reply?: { id: string; title: string; description: string };
  };
  button?: { payload: string; text: string };
  context?: { from: string; id: string };
}

export interface MessageStatus {
  id: string;
  recipient_id: string;
  status: "sent" | "delivered" | "read" | "failed";
  timestamp: string;
}

// ─── Poll & Game State ────────────────────────────────────────────────────────

export type GameSlot = "sat_8am" | "sat_3pm" | "sun_8am" | "sun_3pm";

export interface SlotMeta {
  label: string;       // e.g. "Saturday 8AM"
  day: "saturday" | "sunday";
  hour: number;        // 8 or 15
}

export const SLOT_META: Record<GameSlot, SlotMeta> = {
  sat_8am:  { label: "Saturday 8AM",  day: "saturday", hour: 8  },
  sat_3pm:  { label: "Saturday 3PM",  day: "saturday", hour: 15 },
  sun_8am:  { label: "Sunday 8AM",    day: "sunday",   hour: 8  },
  sun_3pm:  { label: "Sunday 3PM",    day: "sunday",   hour: 15 },
};

export interface Vote {
  phone: string;
  slot: GameSlot;
  timestamp: Date;
}

export interface GameLocation {
  name: string;
  mapsUrl?: string;
  lat?: number;
  lng?: number;
}

export interface GameState {
  votes: Vote[];
  location: GameLocation | null;
  pollMessageId: string | null;
  pollSentAt: Date | null;
  headcountSentAt: Date | null;
  nightBeforeSentAt: Date | null;
  gameReminderSentAt: Date | null;
  weekStartedAt: Date | null;
}

// ─── Ramadan State ────────────────────────────────────────────────────────────

export interface RamadanDates {
  year: number;
  startDate: Date;   // first day of Ramadan
  endDate: Date;     // last day of Ramadan (day before Eid)
  eidDate: Date;     // first day of Shawwal (Eid al-Fitr)
}

export interface RamadanState {
  dates: RamadanDates | null;
  openingMessageSent: boolean;
  resumeMessageSent: boolean;
  lastCheckedYear: number | null;
}

// ─── Weather ──────────────────────────────────────────────────────────────────

export interface WeatherForecast {
  description: string;   // e.g. "partly cloudy"
  tempF: number;
  feelsLikeF: number;
  humidity: number;
  windMph: number;
  icon: string;          // emoji
}

// OpenWeatherMap 5-day/3-hour forecast response shapes
export interface OwmForecastResponse {
  list: OwmForecastItem[];
  city: { name: string; country: string };
}

export interface OwmForecastItem {
  dt: number;
  main: {
    temp: number;
    feels_like: number;
    humidity: number;
  };
  weather: Array<{ description: string; icon: string }>;
  wind: { speed: number };
  dt_txt: string;
}

// ─── AlAdhan API ─────────────────────────────────────────────────────────────

export interface AlAdhanCalendarResponse {
  code: number;
  status: string;
  data: AlAdhanMonth[];
}

export type AlAdhanMonth = AlAdhanDay[];

export interface AlAdhanDay {
  date: {
    readable: string;         // "01 Mar 2025"
    timestamp: string;
    hijri: {
      date: string;           // "01-09-1446"
      month: { number: number; en: string; ar: string };
      year: string;
      day: string;
    };
    gregorian: {
      date: string;           // "01-03-2025"
      month: { number: number; en: string };
      year: string;
      day: string;
    };
  };
  meta: {
    timezone: string;
    method: { id: number; name: string };
  };
}
