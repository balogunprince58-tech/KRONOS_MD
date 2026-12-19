// Commands/goodbye.js - .goodbye on = send goodbye when person leave - Works with loader
const axios = require("axios");
const fs = require("fs");
const path = require("path");
function digits(v) { return String(v || "").split(":")[0].replace(/\D/g, ""); }

const DB = path.join("./database", "goodbye.json");
const GOODBYE_VIDEO = "https://files.catbox.moe/689iu4.mp4";

function loadDB() { try { if (fs.existsSync(DB)) return JSON.parse(fs.readFileSync(DB, "utf8")); } catch {} return {}; }
function saveDB(d) { fs.mkdirSync("./database", { recursive: true }); fs.writeFileSync(DB, JSON.stringify(d, null, 2)); }
function isOn(chat) { return loadDB()[chat] === true; }

function getAllParticipantIds(p) {
  const ids = new Set();
  const add = (v) => { const d = digits(v); if (d) ids.add(d); };
  add(p.id); add(p.lid); add(p.phoneNumber); add(p.jid); add(p.pn);
  if (p.id) add(String(p.id).split(":")[0].split("@")[0]);
  if (p.lid) add(String(p.lid).split(":")[0].split("@")[0]);
  return ids;
}
function getAllSenderIds(m, sender) {
  const ids = new Set();
  const add = (v) => { const d = digits(v); if (d) ids.add(d); };
  add(sender); add(m?.sender); add(m?.key?.participant); add(m?.key?.participantAlt);
  return ids;
}

async function sendGoodbye(sock, chat, jid) {
  try {
    let groupName = "Group", members = "?";
    try { const metadata = await sock.groupMetadata(chat); groupName = metadata.subject || "Group"; members = metadata.participants.length; } catch {}
    const user = digits(jid);
    // ✅ FIX: Person don comot, e no go dey for participants again - use jid directly, no look for am for list
    const userJid = jid.includes("@") ? jid : user + "@s.whatsapp.net";
    const caption =
`╭───〔 🌙 *G O O D B Y E* 〕───╮\n` +
`│\n` +
`│  👋  *@${user} left...*\n` +
`│\n` +
`│  ✦ ──── ✦ ──── ✦\n` +
`│\n` +
`│  🏠  *${groupName}*\n` +
`│  👥  *Members now:* ${members}\n` +
`│  💔  *We go miss you...*\n` +
`│\n` +
`│  ✦ ──── ✦ ──── ✦\n` +
`│\n` +
`│  🕊️  *Goodbye, take care...*\n` +
`│  ✨  *Door still open for you.*\n` +
`│\n` +
`╰───〔 👋 *SEE YOU AGAIN* 〕───╯`;
    try {
      const r = await axios.get(GOODBYE_VIDEO, { responseType: "arraybuffer", timeout: 20000, headers: { "User-Agent": "Mozilla/5.0" } });
      await sock.sendMessage(chat, { video: Buffer.from(r.data), caption, mentions: [userJid], gifPlayback: true, mimetype: "video/mp4" });
    } catch {
      await sock.sendMessage(chat, { text: caption, mentions: [userJid] });
    }
    console.log(`[BYE SENT] @${user} in ${groupName}`);
  } catch (e) { console.log("[GOODBYE ERROR]", e.message); }
}

async function onGroupUpdate(sock, update) {
  try {
    if (!update || !update.participants) return;
    // ✅ FIX: Baileys fit send "remove" / "REMOVE" / "leave"
    const action = String(update.action || "").toLowerCase();
    if (action !== "remove" && action !== "leave") return;
    const chat = update.id;
    if (!chat || !chat.endsWith("@g.us")) return;
    if (!isOn(chat)) { console.log(`[BYE SKIP] ${chat} - OFF, run .goodbye on`); return; }
    for (const jid of update.participants) {
      if (digits(jid) === digits(sock.user?.id) || digits(jid) === digits(sock.user?.lid)) continue;
      await new Promise(r => setTimeout(r, 800));
      await sendGoodbye(sock, chat, jid);
    }
  } catch (e) { console.log("[BYE EV]", e.message); }
}

// ✅ LOADER GO CALL THIS AUTO - no manual line
function attach(sock) {
  if (!sock || !sock.ev) return;
  if (sock._goodbyeAttached) return;
  sock._goodbyeAttached = true;
  sock.ev.on("group-participants.update", (update) => onGroupUpdate(sock, update));
  console.log("[GOODBYE] Listener attached ✅");
}

module.exports = {
  name: "goodbye",
  aliases: ["bye", "left"],
  desc: "Goodbye when person leave - .goodbye on/off",
  category: "Group",
  ownerOnly: false,
  attachEngine: attach, // <-- loader dey call this
  attach,
  onGroupUpdate,

  // ✅ BACKUP: Loader wey call onMessage go attach am too + stub backup
  onMessage: async ({ sock, m, from }) => {
    try {
      attach(sock);
      if (m && from && String(from).endsWith("@g.us")) {
        const stub = m.messageStubType;
        // Stub 28 = REMOVE, 32 = LEAVE
        if (stub === 28 || stub === 32 || stub === "GROUP_PARTICIPANT_REMOVE" || stub === "GROUP_PARTICIPANT_LEAVE") {
          if (!isOn(from)) return;
          const params = m.messageStubParameters || [];
          for (const jid of params) {
            if (digits(jid) === digits(sock.user?.id)) continue;
            await sendGoodbye(sock, from, jid);
          }
        }
      }
    } catch {}
  },

  execute: async (a, b, c) => {
    let sock, m, args, from, sender, reply, isOwner;
    if (a && a.sock) { ({ sock, m, args = [], from, sender, reply, isOwner } = a); }
    else { sock = a; m = b; const ctx = c || {}; args = ctx.args || []; from = ctx.from || m?.chat || m?.from; sender = ctx.sender || m?.sender; reply = ctx.reply || m?.reply; isOwner = ctx.isOwner; }
    if (!reply) reply = async (txt) => await sock.sendMessage(from, { text: txt }, { quoted: m });
    const chat = from;
    if (!chat || !chat.endsWith("@g.us")) return reply("❌ Groups only. Go group, type .goodbye on");

    let isAdmin = false;
    try {
      const meta = await sock.groupMetadata(chat);
      const ids = getAllSenderIds(m, sender);
      for (const p of meta.participants) {
        if (p.admin === "admin" || p.admin === "superadmin") {
          const pIds = getAllParticipantIds(p);
          for (const id of ids) if (pIds.has(id)) isAdmin = true;
        }
      }
    } catch {}
    const isBotOwner = isOwner || m?.isOwner || m?.key?.fromMe;
    if (!isAdmin && !isBotOwner) return reply("⛔ Only group admins fit turn goodbye on/off.");

    const sub = (args[0] || "status").toLowerCase();
    const db = loadDB();

    if (sub === "on") {
      db[chat] = true; saveDB(db); attach(sock);
      await sendGoodbye(sock, chat, sender);
      return reply("✅ *GOODBYE ON*\n\nPerson comot → bot go send goodbye video + message.\nTest goodbye don send above 👆");
    }
    if (sub === "off") {
      db[chat] = false; saveDB(db);
      return reply("❌ *GOODBYE OFF*");
    }
    if (sub === "test") {
      if (!isOn(chat)) return reply("❌ Goodbye OFF. Run .goodbye on first.");
      await sendGoodbye(sock, chat, sender);
      return reply("✅ Test goodbye sent!");
    }
    return reply(`👋 *GOODBYE*\n\nStatus: ${isOn(chat) ? "ON ✅" : "OFF ❌"}\n\n.goodbye on - Turn ON\n.goodbye off - Turn OFF\n.goodbye test - Test am`);
  }
};
