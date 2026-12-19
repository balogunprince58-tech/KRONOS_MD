const axios = require("axios");
const { downloadMediaMessage } = require("@whiskeysockets/baileys");
async function fetchBuffer(url) {
  const r = await axios.get(url, { responseType: "arraybuffer", timeout: 20000, headers: { "User-Agent": "Mozilla/5.0" } });
  return Buffer.from(r.data);
}
module.exports = {
  name: "sticker",
  aliases: ["stk", "stickers"], // FIX: Remove "s" - too short, go clash with search
  desc: "Stickers - reply image = sticker + 30 sticker search",
  category: "Media",
  ownerOnly: false,
  execute: async (a, b, c) => {
    let sock, m, args, from, reply;
    if (a && a.sock) { ({ sock, m, args = [], from, reply } = a); }
    else { sock = a; m = b; const ctx = c || {}; args = ctx.args || []; from = ctx.from || m?.chat || m?.from; reply = ctx.reply || m?.reply; }
    if (!reply) reply = async (txt) => await sock.sendMessage(from, { text: txt }, { quoted: m });

    const ctx = m.message?.extendedTextMessage?.contextInfo || {};
    // FIX: If no args + reply to image/video, CONVERT first - don't show list
    if (!args.length) {
      let target = null;
      const q = ctx.quotedMessage;
      if (m.message?.imageMessage) target = m;
      else if (q?.imageMessage) target = { key: { remoteJid: from, id: ctx.stanzaId, participant: ctx.participant, participantAlt: ctx.participantAlt, fromMe: false }, message: q };
      else if (m.message?.videoMessage) target = m;
      else if (q?.videoMessage) target = { key: { remoteJid: from, id: ctx.stanzaId, participant: ctx.participant, participantAlt: ctx.participantAlt, fromMe: false }, message: q };
      if (target) {
        try {
          const buf = await downloadMediaMessage(target, "buffer", {}, { logger: sock.logger || { level: "silent" }, reuploadRequest: sock.updateMediaMessage });
          return await sock.sendMessage(from, { sticker: Buffer.from(buf) }, { quoted: m });
        } catch (e) { return reply(`❌ Sticker error: ${e.message}`); }
      }
      // No image + no arg = show list
      return reply(`😎 *STICKER*\n\nReply to image/video with .sticker\nOr: .sticker cat / dog / anime / meme / happy ...\nType .sticker list for all 30`);
    }

    const sub = (args[0] || "list").toLowerCase();
    const list = `😎 *STICKER - 30*\n\n1. .sticker - Reply to image = sticker\n2. .sticker meme\n3. .sticker cat\n4. .sticker dog\n5. .sticker anime\n6. .sticker waifu\n7. .sticker happy\n8. .sticker sad\n9. .sticker love\n10. .sticker angry\n11. .sticker laugh\n12. .sticker cry\n13. .sticker hug\n14. .sticker pat\n15. .sticker dance\n16. .sticker hello\n17. .sticker bye\n18. .sticker goodmorning\n19. .sticker goodnight\n20. .sticker birthday\n21. .sticker congratulations\n22. .sticker thankyou\n23. .sticker sorry\n24. .sticker funny\n25. .sticker cool\n26. .sticker fire\n27. .sticker crown\n28. .sticker flower\n29. .sticker food\n30. .sticker random`;
    if (sub === "list" || sub === "help") return reply(list);
    try {
      const sendStickerFromUrl = async (url) => {
        const buf = await fetchBuffer(url);
        return await sock.sendMessage(from, { sticker: buf }, { quoted: m });
      };
      // FIX: Unsplash dead -> Picsum + waifu.pics + meme-api (all still work)
      const sendStickerFromPicsum = async (query) => {
        const buf = await fetchBuffer(`https://picsum.photos/512/512?random=${encodeURIComponent(query)}`);
        return await sock.sendMessage(from, { sticker: buf }, { quoted: m });
      };
      const stickerMap = {
        meme: async () => { const r = await axios.get("https://meme-api.com/gimme", { timeout: 15000 }); return await sendStickerFromUrl(r.data.url); },
        cat: async () => { const r = await axios.get("https://api.thecatapi.com/v1/images/search", { timeout: 15000 }); return await sendStickerFromUrl(r.data[0].url); },
        dog: async () => { const r = await axios.get("https://dog.ceo/api/breeds/image/random", { timeout: 15000 }); return await sendStickerFromUrl(r.data.message); },
        anime: async () => { const r = await axios.get("https://api.waifu.pics/sfw/waifu", { timeout: 15000 }); return await sendStickerFromUrl(r.data.url); },
        waifu: async () => { const r = await axios.get("https://api.waifu.pics/sfw/waifu", { timeout: 15000 }); return await sendStickerFromUrl(r.data.url); },
        happy: async () => sendStickerFromPicsum("happy"),
        sad: async () => sendStickerFromPicsum("sad"),
        love: async () => sendStickerFromPicsum("love"),
        angry: async () => sendStickerFromPicsum("angry"),
        laugh: async () => sendStickerFromPicsum("laugh"),
        cry: async () => sendStickerFromPicsum("cry"),
        hug: async () => { const r = await axios.get("https://api.waifu.pics/sfw/hug", { timeout: 15000 }); return await sendStickerFromUrl(r.data.url); },
        pat: async () => { const r = await axios.get("https://api.waifu.pics/sfw/pat", { timeout: 15000 }); return await sendStickerFromUrl(r.data.url); },
        dance: async () => { const r = await axios.get("https://api.waifu.pics/sfw/dance", { timeout: 15000 }); return await sendStickerFromUrl(r.data.url); },
        hello: async () => sendStickerFromPicsum("hello"),
        bye: async () => sendStickerFromPicsum("bye"),
        goodmorning: async () => sendStickerFromPicsum("morning"),
        goodnight: async () => sendStickerFromPicsum("night"),
        birthday: async () => sendStickerFromPicsum("birthday"),
        congratulations: async () => sendStickerFromPicsum("celebration"),
        thankyou: async () => sendStickerFromPicsum("thanks"),
        sorry: async () => sendStickerFromPicsum("sorry"),
        funny: async () => sendStickerFromPicsum("funny"),
        cool: async () => sendStickerFromPicsum("cool"),
        fire: async () => sendStickerFromPicsum("fire"),
        crown: async () => sendStickerFromPicsum("crown"),
        flower: async () => sendStickerFromPicsum("flower"),
        food: async () => sendStickerFromPicsum("food"),
        random: async () => sendStickerFromPicsum("random"),
      };
      if (stickerMap[sub]) {
        await reply("⏳ Making sticker...");
        return await stickerMap[sub]();
      }
      // Fallback: .sticker <unknown> + reply to image = convert
      let target = null;
      const q = ctx.quotedMessage;
      if (m.message?.imageMessage) target = m;
      else if (q?.imageMessage) target = { key: { remoteJid: from, id: ctx.stanzaId, participant: ctx.participant, participantAlt: ctx.participantAlt, fromMe: false }, message: q };
      else if (m.message?.videoMessage) target = m;
      else if (q?.videoMessage) target = { key: { remoteJid: from, id: ctx.stanzaId, participant: ctx.participant, participantAlt: ctx.participantAlt, fromMe: false }, message: q };
      if (target) {
        const buf = await downloadMediaMessage(target, "buffer", {}, { logger: sock.logger || { level: "silent" }, reuploadRequest: sock.updateMediaMessage });
        return await sock.sendMessage(from, { sticker: Buffer.from(buf) }, { quoted: m });
      }
      return reply(`❌ Unknown sticker.\n${list}\n\nOr reply to an image with .sticker`);
    } catch (e) {
      console.log("[STICKER ERROR]", e.message);
      return reply(`❌ Sticker error: ${e.message}`);
    }
  }
};
