const fs = require("fs");
const path = require("path");
function digits(v) { return String(v || "").split(":")[0].replace(/\D/g, ""); }

function getAllSenderIds(m, sender) {
  const ids = new Set();
  const add = (v) => { const d = digits(v); if (d) ids.add(d); };
  add(sender); add(m?.sender); add(m?.key?.participant); add(m?.key?.participantAlt); add(m?.key?.remoteJidAlt); add(m?.participant); add(m?.participantAlt);
  return ids;
}
// PAIRED OWNER = sock.user.id | MAIN OWNER = config.mainOwner + env MAIN_OWNER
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

function getActivityFile(botId) { return path.join("./database", `activity_${digits(botId)}.json`); }
function loadAllActivity(botId) {
  try { const f = getActivityFile(botId); if (!fs.existsSync(f)) return {}; return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return {}; }
}
function loadActivity(botId, groupId) { const db = loadAllActivity(botId); return db[groupId] || {}; }
function saveActivity(botId, groupId, userDigits, time) {
  try {
    const file = getActivityFile(botId); fs.mkdirSync("./database", { recursive: true });
    let db = {}; try { if (fs.existsSync(file)) db = JSON.parse(fs.readFileSync(file, "utf8")); } catch {}
    if (!db[groupId]) db[groupId] = {};
    db[groupId][userDigits] = time;
    fs.writeFileSync(file, JSON.stringify(db, null, 2));
  } catch {}
}

async function getGroupAdmins(sock, chat) {
  try {
    const metadata = await sock.groupMetadata(chat);
    const admins = new Set(); let botAdmin = false;
    const botIds = new Set([digits(sock.user?.id), digits(sock.user?.lid)]);
    for (const p of metadata.participants) {
      const pIds = [digits(p.id), digits(p.lid), digits(p.phoneNumber), digits(p.jid), digits(p.pn)];
      const isAdmin = (p.admin === "admin" || p.admin === "superadmin");
      if (isAdmin) { for (const id of pIds) if (id) admins.add(id); if (p.id) admins.add(String(p.id).split(":")[0].split("@")[0].replace(/\D/g, "")); if (p.lid) admins.add(String(p.lid).split(":")[0].split("@")[0].replace(/\D/g, "")); }
      if (isAdmin) { for (const pid of pIds) if (pid && botIds.has(pid)) botAdmin = true; }
    }
    return { admins, botAdmin, metadata };
  } catch { return { admins: new Set(), botAdmin: false, metadata: null }; }
}
function isSenderAdminCheck(admins, senderIds) { for (const id of senderIds) if (admins.has(id)) return true; return false; }

let engineAttached = false;
function attachEngine(sock) {
  if (!sock || engineAttached) return;
  engineAttached = true;
  sock.ev.on('messages.upsert', async ({ messages, type }) => {
    try {
      if (type !== 'notify') return;
      const botId = digits(sock.user?.id); if (!botId) return;
      for (const m of messages) {
        try {
          if (!m?.message) continue;
          const from = m.key.remoteJid;
          if (!from || !from.endsWith("@g.us")) continue;
          if (m.key.fromMe) continue;
          const sender = m.key.participant || from;
          const now = Date.now();
          const ids = getAllSenderIds(m, sender);
          for (const id of ids) saveActivity(botId, from, id, now);
        } catch {}
      }
    } catch {}
  });
  console.log(`✅ ACTIVETAG ENGINE ATTACHED`);
}

module.exports = {
  name: "activetag",
  aliases: ["activet", "onlinetag", "activemembers", "active"],
  desc: "Tag members active in last X days",
  category: "Group",
  ownerOnly: false,
  attachEngine,
  onMessage: async (a, b) => { try { const sock = a?.sock || a; if (sock) attachEngine(sock); } catch {} },
  execute: async (a, b, c) => {
    let sock, m, args, from, sender, isOwner, config, reply, number;
    if (a && a.sock) { ({ sock, m, args = [], from, sender, isOwner, config, reply, number } = a); }
    else { sock = a; m = b; const ctx = c || {}; args = ctx.args || []; from = ctx.from || m?.chat || m?.from; sender = ctx.sender || m?.sender; isOwner = ctx.isOwner || m?.isOwner; config = ctx.config; reply = ctx.reply || m?.reply; number = ctx.number; }
    if (!reply) reply = async (txt) => await sock.sendMessage(from, { text: txt }, { quoted: m });
    if (!config) config = { mainOwner: [] }; // NO hardcoded number
    if (!number) number = digits(sock.user?.id);
    const chat = from;
    if (!chat || !chat.endsWith("@g.us")) return reply("❌ This command works inside groups only.");

    // ===== WHO FIT USE AM: Group Admin + Paired Owner + Main Owner =====
    let metadata = null;
    if (m?.isAdmin === true) {
      // Normal group admin - trust connection.js, skip re-check
    } else {
      const { admins, metadata: meta2 } = await getGroupAdmins(sock, chat);
      const senderIds = getAllSenderIds(m, sender);
      const isSenderAdmin = isSenderAdminCheck(admins, senderIds);
      const isOwnerNow = isAnyOwner(sock, m, sender, config);
      if (!isSenderAdmin && !isOwnerNow) {
        return reply(`⛔ Only group admins and bot owners can use this.\n\n🔍 Debug:\nYour IDs seen: ${[...senderIds].join(", ")}\nAdmins in group: ${[...admins].slice(0,5).join(", ")}...`);
      }
      metadata = meta2;
    }
    if (!metadata) { try { metadata = await sock.groupMetadata(chat); } catch { metadata = null; } }
    if (!metadata) return reply("❌ Could not load group info. Try again.");

    let days = 7; let msgText = args.join(" ");
    if (args[0] && /^\d+$/.test(args[0])) { days = Math.min(parseInt(args[0]), 30); if (days < 1) days = 1; msgText = args.slice(1).join(" "); }
    if (!msgText) msgText = `Active members in last ${days}d, come here`;
    const botId = digits(number);
    const activity = loadActivity(botId, chat);
    const cutoff = Date.now() - days * 24 * 60 * 60 * 1000;
    const botJidDigits = digits(sock.user?.id); const botLidDigits = digits(sock.user?.lid);
    const getLast = (p) => {
      const candidates = [digits(p.id), digits(p.lid), digits(p.phoneNumber), digits(p.jid)];
      let best = 0; for (const c of candidates) if (c && activity[c]) best = Math.max(best, activity[c]); return best;
    };
    const active = metadata.participants.filter(p => {
      const id = digits(p.id); const lid = digits(p.lid);
      if (id === botJidDigits || id === botLidDigits || lid === botJidDigits || lid === botLidDigits) return false;
      return getLast(p) >= cutoff;
    }).sort((a, b) => getLast(b) - getLast(a));
    if (!active.length) return reply(`┏━━━━━━━━━━━━━━━━━❍\n┃ 🟢 *ACTIVE TAG*\n┃\n┗━━━━━━━━━━━━━━━━━❍\n┃ ╼⟡ No active members in last ${days} days.\n┃ ├╼⟡ Bot tracks from when it joined / restarted.\n┃ ├╼⟡ Send messages and try again later.\n┃ ├╼⟡ Try: .activetag 30\n┗━━━━━━━━━━━━━━━━━❍`);
    const CHUNK = 40; const chunks = [];
    for (let i = 0; i < active.length; i += CHUNK) chunks.push(active.slice(i, i + CHUNK));
    for (let ci = 0; ci < chunks.length; ci++) {
      const chunk = chunks[ci];
      const members = chunk.map(p => { const id = p.id || (digits(p.id) + "@s.whatsapp.net"); return id.includes("@") ? id : digits(id) + "@s.whatsapp.net"; });
      const names = chunk.map(p => `@${digits(p.id)}`).join("\n┃ ├╼⟡ ");
      const header = chunks.length > 1 ? `🟢 *ACTIVE TAG* (${ci + 1}/${chunks.length})` : `🟢 *ACTIVE TAG*`;
      const msg = `┏━━━━━━━━━━━━━━━━━❍\n┃ ${header}\n┃\n┗━━━━━━━━━━━━━━━━━❍\n┃✧ *${metadata.subject}*\n┃ ╼⟡  🧸 ${msgText}\n┗━━━━━━━━━━━━━━━━━❍\n┃ ╼⟡ Active: ${active.length}/${metadata.participants.length} in last ${days}d\n┃ ├╼⟡ Showing: ${chunk.length}\n┃ ├╼⟡ ${names}\n┗━━━━━━━━━━━━━━━━━❍`;
      await sock.sendMessage(chat, { text: msg, mentions: members }, { quoted: ci === 0 ? m : undefined });
      if (ci < chunks.length - 1) await new Promise(r => setTimeout(r, 800));
    }
  }
};
