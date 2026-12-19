// Commands/ss.js - .ss <link> | .ss phone <link> | .ss pc <link>
const axios = require("axios");

module.exports = {
  name: "ss",
  aliases: ["screenshot", "shot", "webss"],
  desc: "Screenshot website - Full / Phone / PC",
  category: "Tools",
  ownerOnly: false,
  execute: async (a, b, c) => {
    let sock, m, args, from, reply;
    if (a && a.sock) { ({ sock, m, args = [], from, reply } = a); }
    else { sock = a; m = b; const ctx = c || {}; args = ctx.args || []; from = ctx.from || m?.chat || m?.from; reply = ctx.reply || m?.reply; }
    if (!reply) reply = async (txt) => await sock.sendMessage(from, { text: txt }, { quoted: m });

    let mode = "full";
    let url = "";

    // ✅ Check mode
    if (args[0]?.toLowerCase() === "phone") { mode = "phone"; url = args.slice(1).join(" ").trim(); }
    else if (args[0]?.toLowerCase() === "pc" || args[0]?.toLowerCase() === "desktop") { mode = "pc"; url = args.slice(1).join(" ").trim(); }
    else if (args[0]?.toLowerCase() === "full") { mode = "full"; url = args.slice(1).join(" ").trim(); }
    else { url = args.join(" ").trim(); }

    if (!url) return reply(
      "❌ Usage:\n" +
      "• `.ss google.com` - Full Page\n" +
      "• `.ss phone google.com` - Phone View\n" +
      "• `.ss pc google.com` - PC View"
    );

    if (!url.startsWith("http")) url = "https://" + url;
    await reply(`📸 Taking ${mode} screenshot...`);

    try {
      let ssUrl = "";
      if (mode === "phone") {
        // Phone size - 375x667
        ssUrl = `https://image.thum.io/get/width/375/crop/667/${url}`;
      } else if (mode === "pc") {
        // PC size - 1280x720
        ssUrl = `https://image.thum.io/get/width/1280/crop/720/${url}`;
      } else {
        // Full Page
        ssUrl = `https://image.thum.io/get/width/1200/crop/800/fullpage/${url}`;
      }

      const r = await axios.get(ssUrl, { responseType: "arraybuffer", timeout: 60000, headers: { "User-Agent": "Mozilla/5.0" } });
      const buf = Buffer.from(r.data);

      await sock.sendMessage(from, { image: buf, caption: `📸 ${mode.toUpperCase()} Screenshot\n🔗 ${url}` }, { quoted: m });
    } catch (e) {
      return reply("❌ Screenshot fail. Try full link like `https://google.com`");
    }
  }
};
