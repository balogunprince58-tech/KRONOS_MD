function digits(v) { return String(v || "").split(":")[0].replace(/\D/g, ""); }
function normList(list) { if b(!Array.isArray(list)) return []; return list.map(x => digits(x)); }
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
  name: "promote",
  aliases: ["makeadmin", "addadmin", "admin"],
  desc: "Promote member to admin",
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
    const senderIds = getAllSenderIds(m, sender);
    let metadata;
    try { metadata = await sock.groupMetadata(chat); }
    catch { return reply("⚠️ Could not load group info. Try again."); }

    // FIX: Sender admin - LID safe
    let isSenderAdmin = false;
    if (m?.isAdmin === true) isSenderAdmin = true;
    else {
      for (const id of senderIds) {
        const p = findParticipant(metadata, id);
        if (p && (p.admin === "admin" || p.admin === "superadmin")) isSenderAdmin = true;
      }
    }
    if (!isSenderAdmin && !isAnyOwner(sock, m, sender, config)) {
      return reply("⛔ Only group admins and bot owner can promote.");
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
    if (!isBotAdmin) return reply("⚠️ I am not admin, so I cannot promote. Make me admin first.");

    // FIX: Get targets - mention / reply / number / participantAlt (LID)
    let targetDigitsList = [];
    const ctx = m?.message?.extendedTextMessage?.contextInfo || {};
    if (ctx.mentionedJid?.length) for (const j of ctx.mentionedJid) targetDigitsList.push(digits(j));
    if (ctx.participant) targetDigitsList.push(digits(ctx.participant));
    if (ctx.participantAlt) targetDigitsList.push(digits(ctx.participantAlt));
    // Args: only if no mention/reply, and skip command-like words
    if (!targetDigitsList.length) {
      for (const arg of args) {
        const d = digits(arg);
        if (d.length >= 7) targetDigitsList.push(d);
      }
    }
    targetDigitsList = [...new Set(targetDigitsList.filter(Boolean))];
    if (!targetDigitsList.length) {
      return reply("❌ Usage:\n.promote @user\n.promote 2348012345678\nReply to user + .promote\n.promote @user1 @user2 - promote many");
    }

    const validTargets = [];
    const validDigits = [];
    const skipped = [];
    for (const td of targetDigitsList) {
      const targetP = findParticipant(metadata, td);
      if (!targetP) { skipped.push(`${td} - not in group`); continue; }
      if (botIds.has(td) || getAllParticipantIds(targetP).has(digits(sock.user?.id))) { skipped.push(`${td} - bot is already admin`); continue; }
      if (targetP.admin === "admin" || targetP.admin === "superadmin") { skipped.push(`@${td} - already admin`); continue; }
      validTargets.push(targetP.id);
      validDigits.push(td);
    }
    if (!validTargets.length) return reply(`❌ No one to promote.\n${skipped.join("\n")}`);
    try {
      await sock.groupParticipantsUpdate(chat, validTargets, "promote");
      let msg = `✅ Promoted ${validTargets.length} user(s) to admin:\n${validDigits.map(d => `• @${d}`).join("\n")}`;
      if (skipped.length) msg += `\n⚠️ Skipped:\n${skipped.join("\n")}`;
      return await sock.sendMessage(chat, { text: msg, mentions: validTargets }, { quoted: m });
    } catch (e) {
      console.log("[PROMOTE ERROR]", e?.message || e);
      return reply("⚠️ Could not promote. Make sure I am admin and try again.");
    }
  }
};
