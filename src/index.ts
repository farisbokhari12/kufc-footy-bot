/**
 * KUFC Soccer Bot — Express entry point
 *
 * Starts the webhook server and registers all cron jobs.
 */

import "dotenv/config";
import express from "express";
import { handleVerification, handleIncoming } from "./webhook.js";
import { startScheduler } from "./scheduler.js";

const app = express();

// Parse JSON bodies (required for WhatsApp webhook payloads)
app.use(express.json());

// ─── WhatsApp Webhook ─────────────────────────────────────────────────────────
// GET  /webhook — Meta verification handshake
app.get("/webhook", handleVerification);

// POST /webhook — Incoming messages and status updates
app.post("/webhook", handleIncoming);

// ─── Health check ─────────────────────────────────────────────────────────────
app.get("/health", (_req, res) => {
  res.json({ status: "ok", uptime: process.uptime() });
});

// ─── Start ────────────────────────────────────────────────────────────────────
const PORT = Number(process.env.PORT ?? 3000);

app.listen(PORT, () => {
  console.log(`[server] KUFC Soccer Bot listening on port ${PORT}`);

  // Validate required env vars
  const required = [
    "WHATSAPP_PHONE_NUMBER_ID",
    "WHATSAPP_ACCESS_TOKEN",
    "WHATSAPP_GROUP_ID",
    "WHATSAPP_VERIFY_TOKEN",
    "ADMIN_PHONE",
    "OPENWEATHER_API_KEY",
  ] as const;

  const missing = required.filter((k) => !process.env[k]);
  if (missing.length > 0) {
    console.warn(`[server] ⚠️  Missing env vars: ${missing.join(", ")}`);
    console.warn("[server] Copy .env.example to .env and fill in the values.");
  }

  // Start all scheduled jobs
  startScheduler();
});
