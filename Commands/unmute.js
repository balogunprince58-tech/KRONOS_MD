const fs = require("fs");
const path = require("path");
function digits(v) { return String(v || "").split(":")[0].replace(/\D/g, ""); }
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
  add(sender); add(m?.sender); add(m?.key?.participant); add(m?.key?.participantAlt); add(m?.key?.remoteJidAlt);
  return ids;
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

module.exports = {
  name: "unmute",
  aliases: ["unmutemember", "unsilence"],
  desc: "Unmute a member",
  category: "Group",
  ownerOnly: false,
  execute: async (a, b, c) => {
    let sock, m, args, from, sender, isOwner, config, reply;
    if (a && a.sock) { ({ sock, m, args = [], from, sender, isOwner, config, reply } = a); }
    else { sock = a; m = b; const ctx = c || {}; args = ctx.args || []; from = ctx.from || m?.chat || m?.from; sender = ctx.sender || m?.sender; isOwner = ctx.isOwner || m?.isOwner; config = ctx.config; reply = ctx.reply || m?.reply; }
    if (!reply) reply = async (txt) => await sock.sendMessage(from, { text: txt }, { quoted: m });
    if (!config) config = { mainOwner: [] };

    const chat = from;
    if (!chat || !chat.endsWith("@g.us")) return reply("❌ This command works inside groups only.");
    let admins = new Set();
    let metadata = null;
    try {
      metadata = await sock.groupMetadata(chat);
      for (const p of metadata.participants) {
        if (p.admin === "admin" || p.admin === "superadmin") {
          for (const id of getAllParticipantIds(p)) admins.add(id);
        }
      }
    } catch {}
    const senderIds = getAllSenderIds(m, sender);
    const me = [...senderIds][0] || digits(sender);
    let isSenderAdmin = false;
    if (m?.isAdmin === true) isSenderAdmin = true;
    else { for (const id of senderIds) if (admins.has(id)) isSenderAdmin = true; }
    // FIX: Crash safe - config?.mainOwner
    if (!isSenderAdmin && !isAnyOwner(sock, m, sender, config)) {
      return reply("⛔ Only group admins and bot owners can unmute members.");
    }

    // FIX: Target - mention / reply / number - include participantAlt for LID
    let target = null;
    let targetIds = new Set();
    const ctx = m.message?.extendedTextMessage?.contextInfo || {};
    if (ctx?.participant) targetIds.add(digits(ctx.participant));
    if (ctx?.participantAlt) targetIds.add(digits(ctx.participantAlt));
    if (ctx?.mentionedJid?.length) {
      for (const j of ctx.mentionedJid) targetIds.add(digits(j));
    }
    if (!targetIds.size && args[0]) targetIds.add(digits(args[0]));
    // Remove empty
    targetIds = new Set([...targetIds].filter(Boolean));
    target = [...targetIds][0];
    if (!target || target.length < 7) return reply("❌ Usage: .unmute @user / Reply + .unmute");

    // FIX: Bot ID - use sock.user.id, not number (sender)
    const botId = digits(sock.user?.id);
    const file = path.join("./database", `mute_${botId}.json`);
    let db = {};
    try { if (fs.existsSync(file)) db = JSON.parse(fs.readFileSync(file, "utf8")); } catch {}
    if (!db[chat]) db[chat] = {};

    // FIX: Find muted entry by ANY ID - LID vs phone mismatch
    // If target na LID, but mute entry na phone, we need find via group participant
    let foundKey = null;
    for (const id of targetIds) if (db[chat][id]) { foundKey = id; break; }
    if (!foundKey) {
      // Try via group participant: find participant wey match target, check all its IDs
      const p = metadata?.participants?.find(x => getAllParticipantIds(x).has(target));
      if (p) {
        for (const id of getAllParticipantIds(p)) if (db[chat][id]) { foundKey = id; break; }
      }
    }
    if (!foundKey) return reply(`⚠️ @${target} is not muted.`);

    delete db[chat][foundKey];
    // Also delete viol count for this user (from mute kick feature)
    try {
      const violFile = path.join("./database", `mute_viol_${botId}.json`);
      if (fs.existsSync(violFile)) {
        const violDb = JSON.parse(fs.readFileSync(violFile, "utf8"));
        if (violDb[chat]) {
          for (const k of Object.keys(violDb[chat])) if (k.includes(foundKey) || k.includes(target)) delete violDb[chat][k];
          fs.writeFileSync(violFile, JSON.stringify(violDb, null, 2));
        }
      }
    } catch {}
    fs.mkdirSync("./database", { recursive: true });
    fs.writeFileSync(file, JSON.stringify(db, null, 2));

    // FIX: Mentions - real JIDs
    const targetP = metadata?.participants?.find(x => getAllParticipantIds(x).has(foundKey) || getAllParticipantIds(x).has(target));
    const targetJid = targetP?.id || (foundKey + "@s.whatsapp.net");
    const senderP = metadata?.participants?.find(x => getAllParticipantIds(x).has(me));
    const senderJid = senderP?.id || sender || (me + "@s.whatsapp.net");
    await sock.sendMessage(chat, {
      text: `┏━━━━━━━━━━━━━━━━━❍\n┃ 🔊 *UNMUTED*\n┃\n┗━━━━━━━━━━━━━━━━━❍\n┃ ╼⟡ User: @${foundKey}\n┃ ├╼⟡ Unmuted by: @${me}\n┃ ├╼⟡ They can send messages again\n┗━━━━━━━━━━━━━━━━━❍`,
      mentions: [targetJid, senderJid]
    }, { quoted: m });
  }
};
