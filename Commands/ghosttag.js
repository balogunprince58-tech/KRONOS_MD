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
async function getAdmins(sock, chat) {
  try {
    const metadata = await sock.groupMetadata(chat);
    const admins = new Set();
    for (const p of metadata.participants) {
      if (p.admin === "admin" || p.admin === "superadmin") {
        for (const id of getAllParticipantIds(p)) admins.add(id);
      }
    }
    return { admins, metadata };
  } catch { return { admins: new Set(), metadata: null }; }
}

module.exports = {
  name: "ghosttag",
  aliases: ["ghost", "gtag", "invisibletag"],
  desc: "Ghost tag - tag all with invisible message",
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

    // FIX: Admin check - ALL IDs, LID safe
    const { admins, metadata } = await getAdmins(sock, chat);
    const senderIds = getAllSenderIds(m, sender);
    let isSenderAdmin = false;
    if (m?.isAdmin === true) isSenderAdmin = true;
    else { for (const id of senderIds) if (admins.has(id)) isSenderAdmin = true; }
    if (!isSenderAdmin && !isAnyOwner(sock, m, sender, config)) {
      return reply("⛔ Only group admins and bot owners can use this.");
    }
    if (!metadata) return reply("❌ Could not load group info. Try again.");

    // FIX: Mentions - use REAL JID (p.id), not digits + @s.whatsapp.net
    // LID members must be tagged with @lid, else dem no go get ping
    const botIds = new Set([digits(sock.user?.id), digits(sock.user?.lid)]);
    if (sock.user?.id) botIds.add(String(sock.user.id).split(":")[0].split("@")[0]);
    const allMembers = [];
    for (const p of metadata.participants) {
      const pIds = getAllParticipantIds(p);
      let isBot = false; for (const b of botIds) if (b && pIds.has(b)) isBot = true;
      if (isBot) continue;
      if (p.id) allMembers.push(p.id); // REAL JID - keep as e be
    }
    if (!allMembers.length) return reply("❌ No members to tag.");

    const custom = args.join(" ").trim();
    const ZW = "\u200b\u2060\u200b";
    const ghostText = custom ? `${ZW}\n${custom}\n${ZW}` : ZW;

    const CHUNK = 40;
    const chunks = [];
    for (let i = 0; i < allMembers.length; i += CHUNK) chunks.push(allMembers.slice(i, i + CHUNK));

    for (let i = 0; i < chunks.length; i++) {
      const textToSend = i === 0 ? ghostText : ZW;
      await sock.sendMessage(chat, { text: textToSend, mentions: chunks[i] }, { quoted: i === 0 ? m : undefined });
      if (i < chunks.length - 1) await new Promise(r => setTimeout(r, 600));
    }
    try { await sock.sendMessage(chat, { react: { text: "👻", key: m.key } }); } catch {}
  }
};
