function digits(v) { return String(v || "").split(":")[0].replace(/\D/g, ""); }
function getAllParticipantIds(p) {
  const ids = new Set();
  const add = (v) => { const d = digits(v); if (d) ids.add(d); };
  add(p.id); add(p.lid); add(p.phoneNumber); add(p.jid); add(p.pn);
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
  name: "accept",
  aliases: ["acceptrequest", "acceptreq", "approve", "acceptall"],
  desc: "Accept group join requests",
  category: "Group",
  ownerOnly: false,
  execute: async (a, b, c) => {
    let sock, m, args, from, sender, isOwner, config, reply;
    if (a && a.sock) { ({ sock, m, args = [], from, sender, isOwner, config, reply } = a); }
    else { sock = a; m = b; const ctx = c || {}; args = ctx.args || []; from = ctx.from || m?.chat || m?.from; sender = ctx.sender || m?.sender; isOwner = ctx.isOwner || m?.isOwner; config = ctx.config; reply = ctx.reply || m?.reply; }
    if (!reply) reply = async (txt) => await sock.sendMessage(from, { text: txt }, { quoted: m });
    if (!config) config = { mainOwner: [] };
    const chat = from;
    if (!chat || !chat.endsWith("@g.us")) return reply("❌ Groups only.");

    // Admin check - Group Admin + Paired + Main
    const metadata = await sock.groupMetadata(chat).catch(() => null);
    if (!metadata) return reply("❌ Could not load group info.");
    let isSenderAdmin = false;
    if (m?.isAdmin === true) isSenderAdmin = true;
    else {
      const senderIds = getAllSenderIds(m, sender);
      for (const p of metadata.participants) {
        if (p.admin === "admin" || p.admin === "superadmin") {
          const pIds = getAllParticipantIds(p);
          for (const id of senderIds) if (pIds.has(id)) isSenderAdmin = true;
        }
      }
    }
    if (!isSenderAdmin && !isAnyOwner(sock, m, sender, config)) return reply("⛔ Only group admins and bot owners can accept requests.");

    // Bot admin check - LID safe
    const botIds = new Set([digits(sock.user?.id), digits(sock.user?.lid)]);
    let botAdmin = false;
    for (const p of metadata.participants) {
      if (p.admin === "admin" || p.admin === "superadmin") {
        const pIds = getAllParticipantIds(p);
        for (const b of botIds) if (b && pIds.has(b)) botAdmin = true;
      }
    }
    if (!botAdmin) return reply("⚠️ I am not admin, I cannot accept requests. Make me admin first.");

    // Get pending requests
    let pending = [];
    try { pending = await sock.groupRequestParticipantsList(chat); } catch (e) { return reply(`❌ Could not load requests: ${e.message}\nMake sure group get "Approve new participants" ON for settings.`); }
    if (!pending || !pending.length) return reply("✅ No pending join requests.\nEverybody don already enter.");

    // .accept @user = accept only that user, .accept all / .accept = accept all
    const ctx = m?.message?.extendedTextMessage?.contextInfo || {};
    let targets = [];
    if (ctx.mentionedJid?.length) targets = ctx.mentionedJid;
    else if (ctx.participant) targets = [ctx.participant];
    else if (args[0] && args[0].toLowerCase() !== "all") {
      const d = digits(args[0]);
      const found = pending.find(p => digits(p.jid) === d || digits(p.lid) === d);
      if (found) targets = [found.jid || found.id];
      else return reply(`❌ @${d} no dey for pending requests.\nUse .requests to see list.`);
    } else {
      targets = pending.map(p => p.jid || p.id).filter(Boolean);
    }

    try {
      // Baileys: approve = "approve"
      await sock.groupRequestParticipantsUpdate(chat, targets, "approve");
      return reply(`✅ Accepted ${targets.length} request(s).\n${targets.map(j => `• @${digits(j)}`).join("\n")}\n\nUse .requests to see remaining.`);
    } catch (e) {
      console.log("[ACCEPT ERROR]", e.message);
      return reply(`❌ Could not accept: ${e.message}`);
    }
  }
};
