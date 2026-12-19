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
  name: "tagall",
  aliases: ["everyone", "all"],
  desc: "Tag all members with beautiful list",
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

    let metadata = null;
    let isSenderAdmin = false;
    try {
      metadata = await sock.groupMetadata(chat);
      const senderIds = getAllSenderIds(m, sender);
      if (m?.isAdmin === true) isSenderAdmin = true;
      else {
        for (const id of senderIds) {
          const p = metadata.participants.find(x => getAllParticipantIds(x).has(id));
          if (p && (p.admin === "admin" || p.admin === "superadmin")) isSenderAdmin = true;
        }
      }
    } catch {}
    // FIX: Crash safe - config?.mainOwner, not config.mainOwner
    if (!isSenderAdmin && !isAnyOwner(sock, m, sender, config)) {
      return reply("⛔ Only group admins and bot owners can use this.");
    }
    if (!metadata) {
      try { metadata = await sock.groupMetadata(chat); } catch { return reply("❌ Could not load group info."); }
    }

    const text = args.join(" ") || "Attention everyone";
    const members = metadata.participants.map(p => p.id);
    // FIX: Use real digits per participant - LID members go show their LID digits, no go show empty
    const names = metadata.participants.map(p => `@${digits(p.id) || digits(p.lid)}`).join("\n┃ ├╼⟡ ");

    // FIX: WhatsApp limit - if group big (100+), split to avoid message too long / fail
    if (members.length > 80) {
      // Send in chunks of 50
      const chunks = [];
      for (let i = 0; i < members.length; i += 50) chunks.push(members.slice(i, i + 50));
      await sock.sendMessage(chat, { text: `┏━━━━━━━━━━━━━━━━━❍\n┃ 📢 *TAG ALL*\n┃\n┗━━━━━━━━━━━━━━━━━❍\n┃✧ *${metadata.subject}*\n┃ ╼⟡  🧸 ${text}\n┗━━━━━━━━━━━━━━━━━❍\n┃ ╼⟡ Members: ${members.length} (sent in ${chunks.length} parts)\n┗━━━━━━━━━━━━━━━━━❍` }, { quoted: m });
      for (const chunk of chunks) {
        const chunkNames = chunk.map(jid => `@${digits(jid)}`).join(" ");
        await sock.sendMessage(chat, { text: `📢 ${text}\n\n${chunkNames}`, mentions: chunk });
        await new Promise(r => setTimeout(r, 500));
      }
      return;
    }

    const msg = `┏━━━━━━━━━━━━━━━━━❍\n┃ 📢 *TAG ALL*\n┃\n┗━━━━━━━━━━━━━━━━━❍\n┃✧ *${metadata.subject}*\n┃ ╼⟡  🧸 ${text}\n┗━━━━━━━━━━━━━━━━━❍\n┃ ╼⟡ Members: ${members.length}\n┃ ├╼⟡ ${names}\n┗━━━━━━━━━━━━━━━━━❍`;
    await sock.sendMessage(chat, { text: msg, mentions: members }, { quoted: m });
  }
};
