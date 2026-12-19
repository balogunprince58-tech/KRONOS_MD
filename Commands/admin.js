function digits(v) {
  return String(v || "").split(":")[0].replace(/\D/g, "");
}

async function getAdmins(sock, chat) {
  try {
    const metadata = await sock.groupMetadata(chat);
    const admins = new Set();
    for (const p of metadata.participants) {
      if (p.admin === "admin" || p.admin === "superadmin") admins.add(digits(p.id));
    }
    return { admins, metadata };
  } catch { return { admins: new Set(), metadata: null }; }
}

module.exports = {
  name: "admins",
  aliases: ["adminlist", "listadmin", "groupadmins"],
  desc: "Tag all group admins",
  category: "Group",
  ownerOnly: false,

  execute: async ({ from, sender, args, number, isOwner, config, reply, sock, m }) => {
    const chat = from;
    if (!chat.endsWith("@g.us")) return reply("❌ This command works inside groups only.");

    const { admins, metadata } = await getAdmins(sock, chat);
    if (!metadata) return reply("❌ Could not load group info. Try again.");

    const adminParts = metadata.participants.filter(p => p.admin === "admin" || p.admin === "superadmin");

    if (!adminParts.length) {
      return reply(`┏━━━━━━━━━━━━━━━━━❍
┃ 👑 *ADMINS*
┃
┗━━━━━━━━━━━━━━━━━❍
┃ ╼⟡ No admins found in this group.
┗━━━━━━━━━━━━━━━━━❍`);
    }

    // FIX: Use REAL p.id (LID safe) for mentions, not digits + @s.whatsapp.net
    const members = adminParts.map(p => p.id);
    const names = adminParts.map(p => {
      const tag = p.admin === "superadmin" ? "Creator 👑" : "Admin";
      return `@${digits(p.id)} - ${tag}`;
    }).join("\n┃ ├╼⟡ ");

    const msg = `┏━━━━━━━━━━━━━━━━━❍
┃ 👑 *ADMINS* - ${metadata.subject}
┃
┗━━━━━━━━━━━━━━━━━❍
┃ ╼⟡ Total Admins: ${adminParts.length}/${metadata.participants.length}
┃ ├╼⟡ ${names}
┗━━━━━━━━━━━━━━━━━❍`;

    return sock.sendMessage(chat, { text: msg, mentions: members }, { quoted: m });
  }
};
