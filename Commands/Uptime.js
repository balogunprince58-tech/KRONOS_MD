function formatUptime(seconds) {
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  const parts = [];
  if (d) parts.push(`${d}d`);
  if (h) parts.push(`${h}h`);
  if (m) parts.push(`${m}m`);
  parts.push(`${s}s`);
  return parts.join(" ");
}

module.exports = {
  name: "uptime",
  aliases: ["up", "runtime"],
  desc: "Show how long bot has been online",
  category: "General",
  ownerOnly: false,

  execute: async ({ sender, number, isOwner, config, reply, sock, from, m }) => {
    const up = formatUptime(process.uptime());
    const mem = (process.memoryUsage().heapUsed / 1024 / 1024).toFixed(2);

    const txt = `┏━━━━━━━━━━━━━━━━━❍
┃ ⏰ *UPTIME*
┃
┗━━━━━━━━━━━━━━━━━❍
┃✧ *KRONOS X MD*
┃ ╼⟡  🧸 Bot is running
┗━━━━━━━━━━━━━━━━━❍
┃ ╼⟡ Uptime: ${up}
┃ ├╼⟡ Started: ${new Date(Date.now() - process.uptime() * 1000).toLocaleString()}
┃ ├╼⟡ Memory: ${mem} MB
┃ ├╼⟡ Node: ${process.version}
┃ ├╼⟡ Platform: ${process.platform}
┃ ├╼⟡ Session Owner: ${number}
┃ ├╼⟡ You: @${sender.replace(/[^0-9]/g, "")}
┗━━━━━━━━━━━━━━━━━❍`;

    await sock.sendMessage(from, { text: txt, mentions: [sender + "@s.whatsapp.net"] }, { quoted: m });
  }
};
