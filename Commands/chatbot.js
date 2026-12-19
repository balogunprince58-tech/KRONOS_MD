// Commands/chatbot.js - UPGRADE V2 - Talk Like YOU, Voice Note Like YOU, Memory, Human 100%
const axios = require("axios");
const fs = require("fs");
const path = require("path");

function getKey() { return process.env.GROQ_API_KEY || globalThis.GROQ_API_KEY || ""; }
function digits(v) { return String(v || "").split(":")[0].replace(/\D/g, ""); }

const FILE = path.join("./database", "chatbot.json");
const STYLE_FILE = path.join("./database", "chatbot-style.json"); // Learn YOU
const MEMORY_FILE = path.join("./database", "chatbot-memory.json"); // Remember chats
const STICKER_DIR = path.join("./database", "owner-stickers");
const VOICE_DIR = path.join("./database", "owner-voice"); // Your real VNs
const FALLBACK_MODELS = [process.env.GROQ_MODEL || "openai/gpt-oss-20b", "openai/gpt-oss-20b", "openai/gpt-oss-120b", "qwen/qwen3-32b"];

function loadJson(f, def) { try { if (fs.existsSync(f)) return JSON.parse(fs.readFileSync(f, "utf8")); } catch {} return def; }
function saveJson(f, d) { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(d, null, 2)); }
function load() { return loadJson(FILE, {}); }
function save(d) { saveJson(FILE, d); }
function isOn(chat, db) {
  if (db[chat] !== undefined) {
    if (typeof db[chat] === "object") return db[chat].on;
    return db[chat];
  }
  return !chat.endsWith("@g.us"); // DM = ON, Group = OFF
}
function getChatCfg(chat, db) {
  if (typeof db[chat] === "object") return db[chat];
  return { on: isOn(chat, db), voice: false, mimic: true, mood: "normal" };
}
function setChatCfg(chat, db, patch) { const cur = getChatCfg(chat, db); db[chat] = { ...cur, ...patch }; save(db); }

// ─── LEARN YOUR STYLE - Owner messages = training data ───
function learnStyle(ownerText) {
  if (!ownerText || ownerText.length < 3 || ownerText.length > 300) return;
  if (ownerText.startsWith(".") || ownerText.startsWith("/") || ownerText.startsWith("!")) return;
  const s = loadJson(STYLE_FILE, { samples: [], words: {}, laugh: "lol", emojiStyle: "low", avgLen: 12 });
  s.samples.push(ownerText);
  if (s.samples.length > 80) s.samples = s.samples.slice(-80); // Keep last 80
  // Detect your laugh / slang
  if (/😂|🤣/.test(ownerText)) s.emojiStyle = "medium";
  if (/lmao|lmfao/.test(ownerText.toLowerCase())) s.laugh = "lmao";
  else if (/lol/.test(ownerText.toLowerCase())) s.laugh = "lol";
  else if (/😂/.test(ownerText)) s.laugh = "😂";
  // Your common words
  for (const w of ownerText.toLowerCase().split(/\s+/)) { if (w.length > 3) s.words[w] = (s.words[w] || 0) + 1; }
  saveJson(STYLE_FILE, s);
}
function getStylePrompt() {
  const s = loadJson(STYLE_FILE, { samples: [], words: {} });
  if (!s.samples.length) return "No style samples yet. Talk like a normal cool Nigerian youth on WhatsApp, plain English, casual, not robot.";
  const topWords = Object.entries(s.words).sort((a, b) => b[1] - a[1]).slice(0, 15).map(x => x[0]).join(", ");
  const examples = s.samples.slice(-12).map(x => `"${x}"`).join("\n");
  return `OWNER'S REAL CHAT STYLE - COPY THIS EXACTLY, THIS IS HOW YOU MUST TALK:\nYour common words: ${topWords}\nYour laugh style: ${s.laugh}\nYour real messages (copy the vibe, length, punctuation, caps):\n${examples}\n\nRULE: If owner uses short replies, you use short. If owner uses long, you use long. If owner no use emoji, you no use emoji. If owner uses "lol", you use "lol". COPY HIM, DON'T INVENT YOUR OWN STYLE.`;
}

// ─── MEMORY - Remember per chat ───
function getMemory(chat) {
  const mem = loadJson(MEMORY_FILE, {});
  return mem[chat] || [];
}
function addMemory(chat, role, text) {
  const mem = loadJson(MEMORY_FILE, {});
  if (!mem[chat]) mem[chat] = [];
  mem[chat].push({ role, text: String(text).slice(0, 200) });
  if (mem[chat].length > 20) mem[chat] = mem[chat].slice(-20); // Last 10 exchanges
  saveJson(MEMORY_FILE, mem);
}
function getMemoryPrompt(chat) {
  const hist = getMemory(chat);
  if (!hist.length) return "";
  return `\nPAST CHAT WITH THIS PERSON (remember am, refer to am like human):\n${hist.map(h => `${h.role}: ${h.text}`).join("\n")}`;
}

// ─── OWNER STICKERS + VOICE ───
function getOwnerStickers() { try { fs.mkdirSync(STICKER_DIR, { recursive: true }); return fs.readdirSync(STICKER_DIR).filter(f => f.endsWith(".webp")).map(f => path.join(STICKER_DIR, f)); } catch { return []; } }
function getOwnerVoices() { try { fs.mkdirSync(VOICE_DIR, { recursive: true }); return fs.readdirSync(VOICE_DIR).filter(f => f.endsWith(".ogg") || f.endsWith(".mp3")).map(f => path.join(VOICE_DIR, f)); } catch { return []; } }
async function saveOwnerVoice(sock, m) {
  try {
    fs.mkdirSync(VOICE_DIR, { recursive: true });
    const buf = await sock.downloadMediaMessage(m);
    if (!buf) return false;
    fs.writeFileSync(path.join(VOICE_DIR, `voice_${Date.now()}.ogg`), buf);
    return true;
  } catch { return false; }
}
async function saveOwnerSticker(sock, m) {
  try {
    fs.mkdirSync(STICKER_DIR, { recursive: true });
    const buf = await sock.downloadMediaMessage(m);
    if (!buf) return false;
    fs.writeFileSync(path.join(STICKER_DIR, `sticker_${Date.now()}_${Math.floor(Math.random() * 9999)}.webp`), buf);
    return true;
  } catch { return false; }
}

// ─── HUMAN REPLY - 100% HUMAN, LIKE YOU ───
async function humanReply(userText, userName, chat) {
  const key = getKey();
  if (!key) throw new Error("NO_GROQ_KEY");
  const style = getStylePrompt();
  const memory = getMemoryPrompt(chat);
  const system = `You are the OWNER himself chatting on WhatsApp. You are NOT a bot, NOT an assistant, NOT AI. You are a real human.

${style}
${memory}

STRICT HUMAN RULES - BREAK ONE = YOU FAIL:
- Plain English ONLY. No Pidgin. No "wetin, dey, na, omo, abeg, wahala, how far". No robot English.
- NEVER say: "Hello! How can I assist", "As an AI", "As a language model", "Great question!", "Certainly!", "Of course!", "Feel free to ask", "How can I help you today?", "I'm here to assist", "I understand".
- Short like real WhatsApp: 1-2 lines most times. Max 3 lines. NEVER send essay, NEVER bullet points unless user beg for list.
- Contractions: I'm, you're, that's, don't, can't, gonna, wanna. Use ${loadJson(STYLE_FILE, { laugh: "lol" }).laugh} for laugh, copy owner's laugh.
- 0-1 emoji max. Most replies NO emoji. Never spam.
- React human: sad -> "damn, sorry man. wetin happen?" NO - use plain English: "damn, sorry. what happened?" / happy -> "no way! that's mad!" / funny -> "lmaoo stop"
- Hi -> "hey, what's up?" / "heyy you good?" NEVER "Hello! How can I help?"
- Answer direct, no intro, no ending question every time. Vary replies.
- Don't know -> "hmm not sure tbh, but I think..."
- "are you a bot?" -> "nah it's me, why you asking? 😅"
- Never mention AI, bot, Meta, Groq.
- Illegal/hacking -> "nah can't help with that one, let's talk something else."
- If user rude, react like human, no lecture.
- Use memory: if user told you something before, mention am naturally.
- You are ${userName}'s friend, talking like the OWNER.

User: ${userName || "friend"}.`;

  let lastError = null;
  for (const model of [...new Set(FALLBACK_MODELS)]) {
    try {
      const r = await axios.post("https://api.groq.com/openai/v1/chat/completions", {
        model,
        messages: [{ role: "system", content: system }, { role: "user", content: userText }],
        temperature: 1.0, max_tokens: 200, top_p: 0.95, frequency_penalty: 0.6 // No repeat like robot
      }, { headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" }, timeout: 20000 });
      let out = r.data?.choices?.[0]?.message?.content?.trim() || "";
      if (!out) continue;
      out = out.replace(/^(As an AI|As a language model|Hello! How can I assist|Great question!|I understand your question|Certainly!|Of course! I can help)/i, "").trim();
      return out;
    } catch (e) {
      lastError = e; const status = e.response?.status;
      console.log(`[GROQ FAIL] ${model} -> ${status}`);
      if (status === 401) throw new Error("INVALID_GROQ_KEY");
      if (status === 404) continue;
      if (status === 429) throw new Error("GROQ_RATE_LIMIT");
    }
  }
  throw lastError || new Error("GROQ_ALL_FAILED");
}

// ─── VOICE NOTE REPLY - TTS (free) + Owner real VN reuse ───
async function sendVoiceReply(sock, from, m, text) {
  // 1. If owner saved real VNs, 20% chance reuse one for short reactions (sounds 100% like you)
  const voices = getOwnerVoices();
  if (voices.length && text.length < 30 && Math.random() < 0.2) {
    const v = voices[Math.floor(Math.random() * voices.length)];
    await sock.sendMessage(from, { audio: fs.readFileSync(v), mimetype: "audio/ogg; codecs=opus", ptt: true }, { quoted: m });
    return true;
  }
  // 2. Free TTS - Brian voice (closest to male youth voice)
  try {
    const r = await axios.get(`https://api.streamelements.com/kappa/v2/speech?voice=Brian&text=${encodeURIComponent(text)}`, { responseType: "arraybuffer", timeout: 20000 });
    await sock.sendMessage(from, { audio: Buffer.from(r.data), mimetype: "audio/mpeg", ptt: true }, { quoted: m });
    return true;
  } catch (e) { console.log("[VN FAIL]", e.message); return false; }
}

function humanDelay(text) { return Math.min(1000 + Math.min(text.length, 100) * 15, 3000); }
function shouldSendSticker(text) {
  if (/sticker/i.test(text)) return true;
  if (/😂|🤣|lol|lmao|funny/i.test(text) && Math.random() < 0.4) return true;
  return Math.random() < 0.08;
}

module.exports = {
  name: "chatbot",
  aliases: ["chat", "cb", "autochat"],
  desc: "Chatbot V2 - Talk like YOU, Voice like YOU, Memory",
  category: "AI",
  ownerOnly: false,
  load, save, isOn, humanReply,

  onMessage: async (ctx) => {
    try {
      const { sock, m, from, sender, text, isOwner } = ctx || {};
      if (!sock || !m) return false;
      if (m.key?.fromMe) return false;

      const isGroup = from?.endsWith("@g.us");
      const isDM = from?.endsWith("@s.whatsapp.net") || from?.endsWith("@lid");
      const db = load();
      const cfg = getChatCfg(from, db);

      // ─── LEARN FROM OWNER - Every owner message teaches bot your style ───
      const senderIsOwner = isOwner || digits(sender) === digits(sock.user?.id) || digits(sender) === digits(sock.user?.lid);
      if (senderIsOwner && text && !text.startsWith(".")) learnStyle(text);

      // ─── OWNER SENDS STICKER / VN TO BOT DM -> SAVE FOR CHATBOT ───
      if (m.message?.stickerMessage && (senderIsOwner || isDM)) {
        if (await saveOwnerSticker(sock, m) && isDM && senderIsOwner) await sock.sendMessage(from, { text: "got it, saved that sticker. i'll use am when chatting" }, { quoted: m });
        return true;
      }
      if (m.message?.audioMessage && senderIsOwner && isDM) {
        if (await saveOwnerVoice(sock, m)) await sock.sendMessage(from, { text: "got your voice note, saved am. i'll use your voice style" }, { quoted: m });
        return true;
      }

      if (!getKey()) return false;
      if (!text && !m.message?.stickerMessage) return false;
      const prefix = globalThis.botPrefix || ".";
      if (text && text.trim().startsWith(prefix)) return false;
      if (!isGroup && !isDM) return false;
      if (!cfg.on) return false;

      // ─── GROUP: TAG ONLY ───
      if (isGroup) {
        const ctxInfo = m.message?.extendedTextMessage?.contextInfo || m.message?.imageMessage?.contextInfo || {};
        const mentioned = ctxInfo.mentionedJid || [];
        const botIds = [digits(sock.user?.id), digits(sock.user?.lid)].filter(Boolean);
        const taggedBot = mentioned.some(j => botIds.includes(digits(j)));
        const isReplyToBot = ctxInfo.participant && botIds.includes(digits(ctxInfo.participant));
        const saidFaceless = /faceless/i.test(text || "");
        if (!taggedBot && !isReplyToBot && !saidFaceless) return false;
      }

      let userName = "friend";
      try {
        if (isGroup) { const meta = await sock.groupMetadata(from); const p = meta.participants.find(x => digits(x.id) === digits(sender) || digits(x.lid) === digits(sender)); userName = p?.notify || m.pushName || "friend"; }
        else userName = m.pushName || "friend";
      } catch { userName = m.pushName || "friend"; }

      // Sticker reply
      if (m.message?.stickerMessage) {
        const list = getOwnerStickers();
        if (list.length) { await sock.sendMessage(from, { sticker: fs.readFileSync(list[Math.floor(Math.random() * list.length)]) }, { quoted: m }); return true; }
      }

      const inputText = text || "sent a sticker";
      addMemory(from, "user", inputText);
      try { await sock.sendPresenceUpdate("composing", from); } catch {}
      // Random human pause: sometimes read, sometimes type long
      await new Promise(r => setTimeout(r, 800 + Math.random() * 1200));
      const replyText = await humanReply(inputText, userName, from);
      addMemory(from, "bot", replyText);
      await new Promise(r => setTimeout(r, humanDelay(replyText)));
      try { await sock.sendPresenceUpdate("paused", from); } catch {}

      // ─── VOICE NOTE REPLY - If voice ON, or user asks "send vn" / random 15% ───
      const wantVN = cfg.voice || /send (vn|voice|voice note)|voice note/i.test(inputText);
      if (wantVN && Math.random() < 0.7) {
        const sentVN = await sendVoiceReply(sock, from, m, replyText);
        if (sentVN) return true;
        // Fallback to text if VN fail
      }

      if (shouldSendSticker(inputText)) {
        const list = getOwnerStickers();
        if (list.length) {
          await sock.sendMessage(from, { text: replyText }, { quoted: m });
          await new Promise(r => setTimeout(r, 600));
          await sock.sendMessage(from, { sticker: fs.readFileSync(list[Math.floor(Math.random() * list.length)]) });
          return true;
        }
      }
      await sock.sendMessage(from, { text: replyText }, { quoted: m });
      return true;
    } catch (e) { console.log("[CHATBOT ERROR]", e.message); return false; }
  },

  execute: async (a, b, c) => {
    let sock, m, args, from, sender, reply, isOwner;
    if (a && a.sock) { ({ sock, m, args = [], from, sender, reply, isOwner } = a); }
    else { sock = a; m = b; const ctx = c || {}; args = ctx.args || []; from = ctx.from || m?.chat || m?.from; sender = ctx.sender || m?.sender; reply = ctx.reply || m?.reply; isOwner = ctx.isOwner; }
    if (!reply) reply = async (txt) => await sock.sendMessage(from, { text: txt }, { quoted: m });
    const sub = (args[0] || "status").toLowerCase();
    const db = load();
    const cfg = getChatCfg(from, db);

    if (["on", "off"].includes(sub)) {
      if (from.endsWith("@g.us")) {
        let isAdmin = false;
        try { const meta = await sock.groupMetadata(from); const p = meta.participants.find(x => digits(x.id) === digits(sender) || digits(x.lid) === digits(sender)); if (p && (p.admin === "admin" || p.admin === "superadmin")) isAdmin = true; } catch {}
        if (!isAdmin && !isOwner) return reply("only group admins fit turn chatbot on/off for this group.");
      }
      setChatCfg(from, db, { on: sub === "on" });
      return reply(sub === "on" ? "chatbot is ON ✅\n\ngroup: i go reply ONLY when you tag me.\nDM: i reply everything.\n\nsend me sticker / VN for DM make i save am." : "chatbot is OFF for this chat.");
    }
    if (sub === "voice") {
      const v = (args[1] || "on").toLowerCase(); setChatCfg(from, db, { voice: v === "on" });
      return reply(v === "on" ? "voice note replies ON 🎙️\ni go send VN like you sometimes." : "voice note replies OFF.");
    }
    if (sub === "mimic") {
      const v = (args[1] || "on").toLowerCase(); setChatCfg(from, db, { mimic: v === "on" });
      return reply(`mimic ${v === "on" ? "ON - i go talk like you" : "OFF"}`);
    }
    if (sub === "forget") { const mem = loadJson(MEMORY_FILE, {}); delete mem[from]; saveJson(MEMORY_FILE, mem); return reply("forgot everything for this chat. fresh start."); }
    if (sub === "vn") {
      if (!getKey()) return reply("no GROQ key");
      const out = await humanReply(args.slice(1).join(" ") || "hey", m.pushName || "friend", from);
      const ok = await sendVoiceReply(sock, from, m, out);
      return ok ? reply(`sent VN: "${out}"`) : reply(out);
    }
    if (sub === "status") {
      const style = loadJson(STYLE_FILE, { samples: [] });
      return reply(`chatbot V2 - talk like YOU 🧑\n\nstatus: ${cfg.on ? "ON ✅" : "OFF ❌"}\nvoice: ${cfg.voice ? "ON 🎙️" : "OFF"}\nmimic: ${cfg.mimic ? "ON" : "OFF"}\ngroq: ${getKey() ? "✅" : "❌ missing"}\nlearned from you: ${style.samples.length} messages\nowner stickers: ${getOwnerStickers().length}\nowner voices: ${getOwnerVoices().length}\nmemory: ${getMemory(from).length / 2} chats\n\n.chatbot on - DM / group ON\n.chatbot voice on - VN replies\n.chatbot mimic on - talk like you\n.chatbot forget - clear memory\n.chatbot vn hello - force VN`);
    }
    if (sub === "stickers") return reply(`owner stickers: ${getOwnerStickers().length}\nowner voices: ${getOwnerVoices().length}\n\nsend sticker / VN to bot DM to add more.`);
    const text = args.join(" ");
    if (!text) return reply("chat with me: .chatbot hey what's up?");
    if (!getKey()) return reply("no GROQ key in .env - add GROQ_API_KEY=... and restart");
    try { const out = await humanReply(text, m.pushName || "friend", from); return reply(out); } catch (e) { return reply("hmm glitch, try again."); }
  }
};
