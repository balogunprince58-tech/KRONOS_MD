require("dotenv").config();

function cleanList(val, fallback) {
  const raw = val || fallback || "";
  return raw.split(",").map(n => String(n).replace(/[^0-9]/g, "").trim()).filter(Boolean);
}

module.exports = {
  botName: process.env.BOT_NAME || "KRONOS X MD",
  ownerName: process.env.OWNER_NAME || "Kronos",

  // ===== OWNER - ALL NAMES SAME, SO owner.js NEVER FAILS =====
  // Put YOUR number first, bot number second
  // Example: MAIN_OWNER=2348012345678,234807156915
  mainOwner: cleanList(process.env.MAIN_OWNER, "2349036952699"),
  ownerNumber: cleanList(process.env.OWNER_NUMBER, "2349035962699"),
  owner: cleanList(process.env.OWNER_NUMBER, "2349035962699"),
  sudo: cleanList(process.env.SUDO_NUMBERS, ""),

  bannedNumbers: cleanList(process.env.BANNED_NUMBERS, ""),

  prefix: process.env.PREFIX || ".",

  // ===== SEPARATE BOT - FIXED =====
  // Minkira: ./sessions + PORT 3000
  // Faceless: ./faceless_sessions + PORT 3001
  sessionDir: process.env.SESSION_DIR || "./faceless_sessions",
  port: parseInt(process.env.PORT) || 3001,

  profilePic: process.env.PROFILE_PIC || "https://i.postimg.cc/XvfKDpCV/file-00000000f0a081f4b2317f3292ed0b18.png",
  channelInvite: process.env.CHANNEL_INVITE || "0029Vb9WJqQA89MqERzbHG0n",

  // ===== FIX: Read GROQ only once from .env =====
  groqApiKey: process.env.GROQ_API_KEY || "",
  openaiApiKey: process.env.OPENAI_API_KEY || "",

  mode: (process.env.MODE || "public").toLowerCase(),
  react: { wait: "⏳", done: "✅" }
};
