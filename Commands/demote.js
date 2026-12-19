function digits(v) { return String(v || "").split(":")[0].replace(/\D/g, ""); }
function normList(list) { if (!Array.isArray(list)) return []; return list.map(x => digits(x)); }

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

module.exports = {
  name: "demote",
  aliases: ["removeadmin", "unadmin"],
  desc: "Demote admin to member",
  category: "Group",
  ownerOnly: false,
  execute: async (a, b, c) => {
    let sock, m, args, from, sender, isOwner, config, reply, number;
    if (a && a.sock) { ({ sock, m, args = [], from, sender, isOwner, config, reply, number } = a); }
    else { sock = a; m = b; const ctx = c || {}; args = ctx.args || []; from = ctx.from || m?.chat || m?.from; sender = ctx.sender || m?.sender; isOwner = ctx.isOwner || m?.isOwner; config = ctx.config; reply = ctx.reply || m?.reply; number = ctx.number; }
    if (!reply) reply = async (txt) => await sock.sendMessage(from, { text: txt }, { quoted: m });
    if (!config) config = { mainOwner: [] };

    const chat = from;
    if (!chat || !chat.endsWith("@g.us")) return reply("❌ Groups only.");

    const senderIds = getAllSenderIds(m, sender);
    const senderDigits = [...senderIds][0] || digits(sender);
    const owners = normList(config?.mainOwner);
    const isMainOwnerNow = isMainOwner(senderIds, config);
    const isPairedNow = isPairedOwner(sock, senderIds);

    let metadata;
    try { metadata = await sock.groupMetadata(chat); }
    catch { return reply("⚠️ Could not load group info. Try again."); }

    // FIX: Sender admin - check ALL sender IDs against ALL participant IDs
    let isSenderAdmin = false;
    if (m?.isAdmin === true) isSenderAdmin = true;
    else {
      for (const p of metadata.participants) {
        if (p.admin === "admin" || p.admin === "superadmin") {
          const pIds = getAllParticipantIds(p);
          for (const id of senderIds) if (pIds.has(id)) isSenderAdmin = true;
        }
      }
    }
    if (!isSenderAdmin && !isAnyOwner(sock, m, sender, config)) {
      return reply("⛔ Only group admins and bot owner can demote.");
    }

    // FIX: Bot admin - check ALL bot IDs against ALL participant IDs
    const botIds = new Set([digits(sock.user?.id), digits(sock.user?.lid)]);
    if (sock.user?.id) botIds.add(String(sock.user.id).split(":")[0].split("@")[0]);
    if (sock.user?.lid) botIds.add(String(sock.user.lid).split(":")[0].split("@")[0]);
    let isBotAdmin = false;
    for (const p of metadata.participants) {
      if (p.admin === "admin" || p.admin === "superadmin") {
        const pIds = getAllParticipantIds(p);
        for (const b of botIds) if (b && pIds.has(b)) isBotAdmin = true;
      }
    }
    if (!isBotAdmin) return reply("⚠️ I am not admin, so I cannot demote. Make me admin first.");

    let targetDigitsList = [];
    const ctx = m?.message?.extendedTextMessage?.contextInfo || {};
    if (ctx.mentionedJid?.length) for (const j of ctx.mentionedJid) targetDigitsList.push(digits(j));
    if (ctx.participant) targetDigitsList.push(digits(ctx.participant));
    if (ctx.participantAlt) targetDigitsList.push(digits(ctx.participantAlt));
    if (args[0] && !targetDigitsList.length) targetDigitsList.push(digits(args[0]));
    targetDigitsList = [...new Set(targetDigitsList.filter(Boolean))];
    if (!targetDigitsList.length) return reply("❌ Usage:\n.demote @user\n.demote 2348012345678\nReply to user + .demote");

    const validTargets = [];
    const skipped = [];
    for (const td of targetDigitsList) {
      // FIX: Find target by ANY ID, not just p.id
      const targetP = metadata.participants.find(p => getAllParticipantIds(p).has(td));
      if (!targetP) { skipped.push(`${td} - not in group`); continue; }
      const targetIds = getAllParticipantIds(targetP);
      if ([...botIds].some(b => b && targetIds.has(b))) { skipped.push(`${td} - cannot demote bot`); continue; }
      if ([...senderIds].some(s => targetIds.has(s)) && !isAnyOwner(sock, m, sender, config)) { skipped.push(`${td} - cannot demote yourself`); continue; }
      if ([...targetIds].some(id => owners.includes(id))) { skipped.push(`${td} - cannot demote Main Owner`); continue; }
      if ([...targetIds].some(id => isPairedOwner(sock, new Set([id])))) { skipped.push(`${td} - cannot demote Paired Owner`); continue; }
      if (targetP.admin === "superadmin") { skipped.push(`${td} - cannot demote group creator`); continue; }
      if (targetP.admin !== "admin") { skipped.push(`${td} - not an admin`); continue; }
      validTargets.push(targetP.id);
    }
    if (!validTargets.length) return reply(`❌ No one to demote.\n${skipped.join("\n")}`);
    try {
      await sock.groupParticipantsUpdate(chat, validTargets, "demote");
      let msg = `✅ Demoted ${validTargets.length} user(s).`;
      if (skipped.length) msg += `\n⚠️ Skipped:\n${skipped.join("\n")}`;
      return reply(msg);
    } catch (e) {
      console.log("[DEMOTE ERROR]", e?.message || e);
      return reply("⚠️ Could not demote. Make sure I am admin and target is not creator.");
    }
  }
};
