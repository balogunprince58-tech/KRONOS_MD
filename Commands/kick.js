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
  name: "kick",
  aliases: ["remove", "k"], // FIX: Remove 🫴 emoji alias - e dey break loader for some bots
  desc: "Kick a member from group",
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

    const senderIds = getAllSenderIds(m, sender);
    const senderDigits = [...senderIds][0] || digits(sender);
    const owners = normList(config?.mainOwner);
    const isMainOwnerNow = isMainOwner(senderIds, config);
    const isPairedNow = isPairedOwner(sock, senderIds);

    let metadata;
    try { metadata = await sock.groupMetadata(chat); } catch { return reply("⚠️ Could not load group info. Try again."); }

    // FIX: Find sender + bot by ANY ID, not just p.id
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
    const botIds = new Set([digits(sock.user?.id), digits(sock.user?.lid)]);
    if (sock.user?.id) botIds.add(String(sock.user.id).split(":")[0].split("@")[0]);
    let isBotAdmin = false;
    for (const p of metadata.participants) {
      if (p.admin === "admin" || p.admin === "superadmin") {
        const pIds = getAllParticipantIds(p);
        for (const b of botIds) if (b && pIds.has(b)) isBotAdmin = true;
      }
    }
    const authorised = isSenderAdmin || isAnyOwner(sock, m, sender, config);
    if (!authorised) return reply("⛔ Only group admins and bot owners can kick members.");
    if (!isBotAdmin) return reply("⚠️ I am not admin, so I cannot kick. Make me admin first.");

    let targetDigits = null;
    const ctx = m.message?.extendedTextMessage?.contextInfo;
    if (ctx?.participant) targetDigits = digits(ctx.participant);
    if (!targetDigits && ctx?.participantAlt) targetDigits = digits(ctx.participantAlt);
    if (!targetDigits && ctx?.mentionedJid?.length) targetDigits = digits(ctx.mentionedJid[0]);
    if (!targetDigits && args[0]) targetDigits = digits(args[0]);
    if (!targetDigits) {
      return reply(`┏━━━━━━━━━━━━━━━━━❍\n┃ 👢 *KICK*\n┗━━━━━━━━━━━━━━━━━❍\n┃ ╼⟡ Usage:\n┃ ├╼⟡ .kick @user\n┃ ├╼⟡ .kick 2348012345678\n┃ ├╼⟡ Reply to user message + .kick\n┗━━━━━━━━━━━━━━━━━❍`);
    }

    // FIX: Compare with ALL IDs
    const isBotTarget = [...botIds].some(b => b && b === targetDigits);
    if (isBotTarget) return reply("❌ I cannot kick myself.");
    const isSelfTarget = [...senderIds].some(s => s === targetDigits);
    if (isSelfTarget && !isAnyOwner(sock, m, sender, config)) return reply("❌ You cannot kick yourself.");
    if (owners.includes(targetDigits)) return reply("❌ You cannot kick the Main Owner.");
    // Cannot kick Paired Owner either
    if (isPairedOwner(sock, new Set([targetDigits]))) return reply("❌ You cannot kick the Paired Owner (bot owner).");

    const targetP = metadata.participants.find(x => getAllParticipantIds(x).has(targetDigits));
    if (!targetP) return reply("❌ That user is not in this group.");
    const targetIds = getAllParticipantIds(targetP);
    const isTargetAdmin = !!(targetP.admin === "admin" || targetP.admin === "superadmin");
    if (isTargetAdmin && !isAnyOwner(sock, m, sender, config)) {
      return reply("⛔ You cannot kick another admin. Only bot owner can kick an admin.");
    }
    if (targetP.admin === "superadmin") return reply("❌ Cannot kick group creator.");

    const reason = args.slice(1).join(" ") || "No reason given";
    const targetJid = targetP.id;
    const senderP = metadata.participants.find(x => { const pIds = getAllParticipantIds(x); for (const id of senderIds) if (pIds.has(id)) return true; return false; });
    try {
      await sock.groupParticipantsUpdate(chat, [targetJid], "remove");
      await sock.sendMessage(chat, {
        text: `┏━━━━━━━━━━━━━━━━━❍\n┃ 👢 *KICKED*\n┗━━━━━━━━━━━━━━━━━❍\n┃✧ *FACELESS X MD*\n┃ ╼⟡  🧸 User removed\n┗━━━━━━━━━━━━━━━━━❍\n┃ ╼⟡ User: @${targetDigits}\n┃ ├╼⟡ Kicked by: @${senderDigits}\n┃ ├╼⟡ Reason: ${reason}\n┗━━━━━━━━━━━━━━━━━❍`,
        mentions: [targetJid, senderP?.id || sender]
      });
    } catch (e) {
      console.log("[KICK ERROR]", e?.message || e);
      return reply("⚠️ Could not kick user.\nMake sure:\n1. I am admin\n2. Target is not super-admin / creator\n3. Try again in 5 sec");
    }
  }
};
