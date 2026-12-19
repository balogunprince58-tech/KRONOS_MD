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
function findParticipant(metadata, targetDigits) {
  return metadata?.participants?.find(p => getAllParticipantIds(p).has(targetDigits));
}

module.exports = {
  name: "setname",
  aliases: ["setsubject", "rename"],
  desc: "Change group name",
  category: "Group",
  ownerOnly: false,
  execute: async (a, b, c) => {
    let sock, m, args, from, sender, isOwner, config, reply;
    if (a && a.sock) { ({ sock, m, args = [], from, sender, isOwner, config, reply } = a); }
    else { sock = a; m = b; const ctx = c || {}; args = ctx.args || []; from = ctx.from || m?.chat || m?.from; sender = ctx.sender || m?.sender; isOwner = ctx.isOwner || m?.isOwner; config = ctx.config; reply = ctx.reply || m?.reply; }
    if (!reply) reply = async (txt) => await sock.sendMessage(from, { text: txt }, { quoted: m });
    if (!config) config = { mainOwner: [] };

    if (!from || !from.endsWith("@g.us")) return reply("❌ Groups only.");
    if (!args.length) return reply("❌ Usage: `.setname New Name`");
    const newName = args.join(" ").trim();
    if (newName.length > 100) return reply("❌ Name too long. Max 100 characters.");

    let metadata;
    try { metadata = await sock.groupMetadata(from); }
    catch { return reply("⚠️ Could not load group info. Try again."); }

    const senderIds = getAllSenderIds(m, sender);
    let isSenderAdmin = false;
    if (m?.isAdmin === true) isSenderAdmin = true;
    else {
      for (const id of senderIds) {
        const p = findParticipant(metadata, id);
        if (p && (p.admin === "admin" || p.admin === "superadmin")) isSenderAdmin = true;
      }
    }
    if (!isSenderAdmin && !isAnyOwner(sock, m, sender, config)) {
      return reply("⛔ Only group admins and bot owner can change group name.");
    }

    // FIX: Bot admin - LID safe
    const botIds = new Set([digits(sock.user?.id), digits(sock.user?.lid)]);
    let isBotAdmin = false;
    for (const p of metadata.participants) {
      const pIds = getAllParticipantIds(p);
      let isBot = false;
      for (const b of botIds) if (b && pIds.has(b)) isBot = true;
      if (isBot && (p.admin === "admin" || p.admin === "superadmin")) isBotAdmin = true;
    }
    if (!isBotAdmin) return reply("⚠️ I am not admin, so I cannot change name. Make me admin first.");

    try {
      await sock.groupUpdateSubject(from, newName);
      return reply(`✅ Group name changed to: ${newName}`);
    } catch (e) {
      console.log("[SETNAME ERROR]", e?.message || e);
      return reply("⚠️ Could not change name. Make sure I am admin and try again.");
    }
  }
};
