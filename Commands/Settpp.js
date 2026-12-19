const { downloadMediaMessage } = require("@whiskeysockets/baileys");
function digits(v) { return String(v || "").split(":")[0].replace(/\D/g, ""); }
function getSenderIds(m, sender) {
  const s = new Set();
  const add = (v) => { const d = digits(v); if (d) s.add(d); };
  add(sender); add(m?.sender); add(m?.key?.participant); add(m?.key?.participantAlt); add(m?.key?.remoteJidAlt);
  return s;
}
function isAnyOwner(sock, m, sender, config, isOwner) {
  if (m?.key?.fromMe || m?.fromMe) return true;
  if (isOwner) return true;
  const ids = getSenderIds(m, sender);
  if (sock?.user && (ids.has(digits(sock.user.id)) || (digits(sock.user.lid) && ids.has(digits(sock.user.lid))))) return true;
  const list = [...(config?.mainOwner || []), process.env.MAIN_OWNER || "", process.env.OWNER_NUMBER || ""].map(digits).filter(Boolean);
  for (const id of ids) if (list.includes(id)) return true;
  return false;
}

module.exports = {
  name: "setpp",
  aliases: ["setprofile", "setpic", "botpp"],
  desc: "Set bot profile picture",
  category: "Owner",
  ownerOnly: true,
  execute: async (a, b, c) => {
    let sock, m, args, from, sender, isOwner, config, reply;
    if (a && a.sock) { ({ sock, m, args = [], from, sender, isOwner, config, reply } = a); }
    else { sock = a; m = b; const ctx = c || {}; args = ctx.args || []; from = ctx.from || m?.chat || m?.from; sender = ctx.sender || m?.sender; isOwner = ctx.isOwner || m?.isOwner; config = ctx.config; reply = ctx.reply || m?.reply; }
    if (!reply) reply = async (txt) => await sock.sendMessage(from, { text: txt }, { quoted: m });
    if (!config) config = { mainOwner: [] };
    if (!isAnyOwner(sock, m, sender, config, isOwner)) return reply("🔐 Owner only.");

    let target = null;
    if (m.message?.imageMessage) {
      target = m;
    } else {
      const ctx = m.message?.extendedTextMessage?.contextInfo || {};
      const q = ctx?.quotedMessage;
      if (q?.imageMessage) {
        target = {
          key: {
            remoteJid: from,
            id: ctx.stanzaId,
            participant: ctx.participant || ctx.participantAlt || sender,
            participantAlt: ctx.participantAlt,
            fromMe: false
          },
          message: q
        };
      } else if (m.quoted) {
        target = m.quoted;
      }
    }
    if (!target) {
      return reply(`┏━━━━━━━━━━━━━━━━━❍\n┃ 🖼️ *SET PP*\n┃\n┗━━━━━━━━━━━━━━━━━❍\n┃ ╼⟡ Usage:\n┃ ├╼⟡ Send an image with caption .setpp\n┃ ├╼⟡ Reply to an image + .setpp\n┃ ├╼⟡ Only bot owner can use this\n┗━━━━━━━━━━━━━━━━━❍`);
    }
    try {
      await reply("⏳ Setting bot profile picture, please wait...");
      const buffer = await downloadMediaMessage(target, "buffer", {}, { logger: sock.logger || { level: "silent" }, reuploadRequest: sock.updateMediaMessage });
      if (!buffer || !Buffer.from(buffer).length) return reply("❌ Could not download image. Try again.");
      await sock.updateProfilePicture(sock.user.id, Buffer.from(buffer));
      // FIX: Mention - use real sender JID, not sender + @s.whatsapp.net
      const senderJid = sender || m.key.participant || m.key.participantAlt || m.key.remoteJid;
      await sock.sendMessage(from, {
        text: `┏━━━━━━━━━━━━━━━━━❍\n┃ 🖼️ *PROFILE PICTURE UPDATED*\n┃\n┗━━━━━━━━━━━━━━━━━❍\n┃✧ *FACELESS X MD*\n┃ ╼⟡  🧸 Bot profile picture changed\n┗━━━━━━━━━━━━━━━━━❍\n┃ ╼⟡ Changed by: @${digits(sender)}\n┃ ├╼⟡ Status: ✅ Success\n┗━━━━━━━━━━━━━━━━━❍`,
        mentions: [senderJid]
      }, { quoted: m });
    } catch (e) {
      console.log("[SETPP ERROR]", e.message);
      return reply("❌ Failed to set profile picture. Make sure the image is clear and try again.");
    }
  }
};
