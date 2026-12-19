// Commands/autoreact.js - .autoreact on/off - 100 emojis - NO other file needed
// Loader loads all Commands/*.js, so this file attaches its own engine
const fs = require("fs");
const path = require("path");

function digits(v) { return String(v || "").split(":")[0].replace(/\D/g, ""); }
const FILE = path.join("./database", "auto.json");

function load() { try { return JSON.parse(fs.readFileSync(FILE, "utf8")); } catch { return {}; } }
function save(d) { fs.mkdirSync("./database", { recursive: true }); fs.writeFileSync(FILE, JSON.stringify(d, null, 2)); }
function isOn(chat, key) { const db = load(); return !!(db[chat]?.[key] || db["global"]?.[key]); }

// ─── 100 DIFFERENT EMOJIS ───
const REACT_EMOJIS = ["❤️","🧡","💛","💚","💙","💜","🖤","🤍","🤎","💔","💖","💗","💓","💞","💕","💘","💝","✨","🔥","💥","⭐","🌟","💫","⚡","🌈","☀️","🌙","🎉","🎊","🎈","🎁","🏆","🥇","🥰","😍","😘","😜","🤪","😎","🤩","🥳","😂","🤣","😅","😊","😇","😉","🙃","😋","😛","🤗","🤔","🤨","😐","🙄","😴","🤯","🥵","🥶","😱","😨","😰","😢","😭","😤","😡","🤬","👍","👎","👏","🙏","🙌","👋","✌️","🤞","🤟","👌","👊","✊","💪","🦾","👀","👁️","🧠","💀","👻","👽","🤖","🐶","🐱","🐭","🐹","🐰","🦊","🐻","🐼","🐨","🐯","🦁","🐮","🐷","🐸","🐵","🙈","🙉","🙊","🐔","🐧","🐦","🦄","🐝","🦋","🌸","🌹","🌻","🌼","🍕","🍔","🍟","🌮","🍩","🍪","🍫","🍿","🥤","🍻","🥂","🍾","🎂","🍰","🧁","🍦","🍭","🍬","⚽","🏀","🏈","⚾","🎾","🎮","🎲","🎯","🎸","🎹","🎤","🎧","🎬","📸","💎","👑","💰","🤑","🚀","🛸","🌍","🔮","🧸","🎀"];
function getRandomEmoji() { return REACT_EMOJIS[Math.floor(Math.random() * REACT_EMOJIS.length)]; }
function getChatEmoji(chat) {
  const db = load();
  return db[chat]?.autoreactEmoji || db["global"]?.autoreactEmoji || null;
}

function getAllSenderIds(m, sender) {
  const ids = new Set();
  const add = (v) => { const d = digits(v); if (d) ids.add(d); };
  add(sender); add(m?.sender); add(m?.key?.participant); add(m?.key?.participantAlt); add(m?.key?.remoteJidAlt);
  return ids;
}
function getAllParticipantIds(p) {
  const ids = new Set();
  const add = (v) => { const d = digits(v); if (d) ids.add(d); };
  add(p.id); add(p.lid); add(p.phoneNumber); add(p.jid); add(p.pn);
  return ids;
}
async function getGroupAdmins(sock, chat) {
  try {
    const metadata = await sock.groupMetadata(chat);
    const admins = new Set();
    for (const p of metadata.participants) { if (p.admin === "admin" || p.admin === "superadmin") { for (const id of getAllParticipantIds(p)) admins.add(id); } }
    return { admins, metadata };
  } catch { return { admins: new Set(), metadata: null }; }
}
function isPairedOwner(sock, ids) {
  if (!sock?.user) return false;
  return ids.has(digits(sock.user.id)) || (digits(sock.user.lid) && ids.has(digits(sock.user.lid)));
}
function isMainOwner(ids, config) {
  const list = [...(config?.mainOwner || []), process.env.MAIN_OWNER || "", process.env.OWNER_NUMBER || ""].map(digits).filter(Boolean);
  for (const id of ids) if (list.includes(id)) return true;
  return false;
}
function isAnyOwner(sock, m, sender, config) {
  if (m?.key?.fromMe || m?.fromMe) return true;
  if (m?.isOwner) return true;
  const ids = getAllSenderIds(m, sender);
  return isPairedOwner(sock, ids) || isMainOwner(ids, config);
}

// ─── ENGINE INSIDE THIS FILE - No lib file needed ───
let engineAttached = false;
function attachEngine(sock) {
  if (!sock || engineAttached) return;
  engineAttached = true;
  sock.ev.on('messages.upsert', async ({ messages, type }) => {
    try {
      if (type !== 'notify') return;
      for (const m of messages) {
        try {
          if (!m?.message) continue;
          const from = m.key.remoteJid;
          if (!from) continue;
          if (!from.endsWith("@g.us") && !from.endsWith("@s.whatsapp.net")) continue;
          if (m.key.fromMe) continue;
          if (!isOn(from, "autoreact")) continue;
          const emoji = getChatEmoji(from) || getRandomEmoji();
          await sock.sendMessage(from, { react: { text: emoji, key: m.key } });
        } catch {}
      }
    } catch {}
  });
  console.log(`✅ AUTOREACT ENGINE ATTACHED - 100 emojis`);
}

module.exports = {
  name: "autoreact",
  aliases: ["auto-react", "reactauto"],
  desc: "Auto react with 100 different emojis",
  category: "Auto",
  ownerOnly: false,
  attachEngine,
  // Loader calls this - auto attaches engine, no index.js change needed
  onMessage: async (a, b) => { try { const sock = a?.sock || a; if (sock) attachEngine(sock); } catch {} },

  execute: async (a, b, c) => {
    let sock, m, args, from, sender, isOwner, config, reply;
    if (a && a.sock) { ({ sock, m, args = [], from, sender, isOwner, config, reply } = a); }
    else { sock = a; m = b; const ctx = c || {}; args = ctx.args || []; from = ctx.from || m?.chat || m?.from; sender = ctx.sender || m?.sender; isOwner = ctx.isOwner || m?.isOwner; config = ctx.config; reply = ctx.reply || m?.reply; }
    if (!reply) reply = async (txt) => await sock.sendMessage(from, { text: txt }, { quoted: m });
    if (!config) config = { mainOwner: [] };

    const chat = from;
    const action = (args[0] || "").toLowerCase();
    let scope = "group";
    let customEmoji = null;
    for (const arg of args.slice(1)) {
      if (arg.toLowerCase() === "global") scope = "global";
      else if (arg.toLowerCase() === "random") customEmoji = "random";
      else if (/\p{Emoji}/u.test(arg)) customEmoji = arg;
    }
    const key = scope === "global" ? "global" : chat;

    if (!action) {
      const saved = getChatEmoji(chat);
      return reply(
        `┏━━━━━━━━━━━━━━━━━❍\n` +
        `┃💨  🔥 *AUTOREACT* 🔥\n` +
        `┗━━━━━━━━━━━━━━━━━❍\n` +
        `┃✧ *Auto React - 100 Emojis*\n` +
        `┃ ╼⟡ This Group: ${isOn(chat, "autoreact") ? "✅ ON" : "❌ OFF"}\n` +
        `┃ ╼⟡ Global: ${isOn("global", "autoreact") ? "✅ ON" : "❌ OFF"}\n` +
        `┃ ╼⟡ Emoji: ${saved ? saved : "🎲 Random (100 emojis)"}\n` +
        `┃ ╼⟡ Turn On: .autoreact on\n` +
        `┃ ╼⟡ Fixed Emoji: .autoreact on 🔥\n` +
        `┃ ╼⟡ Random Emoji: .autoreact on random\n` +
        `┃ ╼⟡ Change Emoji: .autoreact emoji 😍\n` +
        `┃ ╼⟡ Turn Off: .autoreact off\n` +
        `┗━━━━━━━━━━━━━━━━━❍`
      );
    }

    if (action === "emoji") {
      if (!args[1]) return reply(`┏━━━━━━━━━━━━━━━━━❍\n┃💨  🔥 *AUTOREACT FAILED* 🔥\n┗━━━━━━━━━━━━━━━━━❍\n┃✧ Usage: .autoreact emoji 🔥\n┃ ╼⟡ Or: .autoreact emoji random\n┗━━━━━━━━━━━━━━━━━❍`);
      const db = load(); if (!db[key]) db[key] = {};
      if (args[1]?.toLowerCase() === "random") delete db[key].autoreactEmoji;
      else db[key].autoreactEmoji = args[1];
      save(db);
      return reply(`┏━━━━━━━━━━━━━━━━━❍\n┃💨  🔥 *AUTOREACT EMOJI* 🔥\n┗━━━━━━━━━━━━━━━━━❍\n┃✧ *Emoji Updated*\n┃ ╼⟡ New Emoji: ${args[1]?.toLowerCase() === "random" ? "🎲 Random (100 emojis)" : args[1]}\n┗━━━━━━━━━━━━━━━━━❍`);
    }

    if (!["on", "off"].includes(action)) {
      return reply(`┏━━━━━━━━━━━━━━━━━❍\n┃💨  🔥 *AUTOREACT FAILED* 🔥\n┗━━━━━━━━━━━━━━━━━❍\n┃✧ *Usage*\n┃ ╼⟡ .autoreact on\n┃ ╼⟡ .autoreact on 🔥\n┃ ╼⟡ .autoreact on random\n┃ ╼⟡ .autoreact off\n┗━━━━━━━━━━━━━━━━━❍`);
    }

    if (scope === "global") {
      const senderIds = getAllSenderIds(m, sender);
      if (!isOwner && !isMainOwner(senderIds, config)) {
        return reply(`┏━━━━━━━━━━━━━━━━━❍\n┃💨  🔥 *OWNER ONLY* 🔥\n┗━━━━━━━━━━━━━━━━━❍\n┃✧ Only Main Owner can set global autoreact.\n┃ ╼⟡ 👑 You are not Main Owner\n┗━━━━━━━━━━━━━━━━━❍`);
      }
    } else {
      if (!chat || !chat.endsWith("@g.us")) {
        return reply(`┏━━━━━━━━━━━━━━━━━❍\n┃💨  🔥 *AUTOREACT FAILED* 🔥\n┗━━━━━━━━━━━━━━━━━❍\n┃✧ Use in group for group autoreact,\n┃ ╼⟡ or add 'global' at end.\n┗━━━━━━━━━━━━━━━━━❍`);
      }
      if (m?.isAdmin !== true) {
        const { admins } = await getGroupAdmins(sock, chat);
        const senderIds = getAllSenderIds(m, sender);
        let isAdmin = false; for (const id of senderIds) if (admins.has(id)) isAdmin = true;
        if (!isAdmin && !isAnyOwner(sock, m, sender, config)) {
          return reply(`┏━━━━━━━━━━━━━━━━━❍\n┃💨  🔥 *ADMIN ONLY* 🔥\n┗━━━━━━━━━━━━━━━━━❍\n┃✧ Only group admins and bot owners can set autoreact.\n┃ ╼⟡ ⛔ You are not admin\n┗━━━━━━━━━━━━━━━━━❍`);
        }
      }
    }

    const db = load(); if (!db[key]) db[key] = {};
    db[key]["autoreact"] = action === "on";
    if (customEmoji === "random") delete db[key].autoreactEmoji;
    else if (customEmoji) db[key].autoreactEmoji = customEmoji;
    save(db);

    return reply(
      `┏━━━━━━━━━━━━━━━━━❍\n` +
      `┃💨  🔥 *AUTOREACT ${action === "on" ? "ON" : "OFF"}* 🔥\n` +
      `┗━━━━━━━━━━━━━━━━━❍\n` +
      `┃✧ *Auto React - 100 Emojis*\n` +
      `┃ ╼⟡ Status: ${action === "on" ? "✅ ON" : "❌ OFF"}\n` +
      `┃ ╼⟡ Scope: ${scope === "global" ? "ALL chats" : "THIS group"}\n` +
      `┃ ╼⟡ Emoji: ${customEmoji ? (customEmoji === "random" ? "🎲 Random (100 emojis)" : customEmoji) : "🎲 Random (100 emojis)"}\n` +
      `┃ ╼⟡ Bot will react different emoji each time\n` +
      `┗━━━━━━━━━━━━━━━━━❍`
    );
  }
};
