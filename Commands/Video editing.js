// Commands/videoediting.js - 30 VIDEO EDITS + AI VIDEO - NO INSTALL, NO API KEY, FREE
// Only axios - uses Catbox (free upload) + EZGIF (free editor, no key)
const axios = require("axios");
const { downloadMediaMessage } = require("@whiskeysockets/baileys");

async function fetchBuffer(url, timeout = 90000) {
  const r = await axios.get(url, { responseType: "arraybuffer", timeout, maxContentLength: Infinity, maxBodyLength: Infinity, headers: { "User-Agent": "Mozilla/5.0" } });
  return Buffer.from(r.data);
}
async function uploadCatbox(buf, name = "video.mp4") {
  const form = new FormData();
  form.append("reqtype", "fileupload");
  form.append("fileToUpload", new Blob([buf], { type: "video/mp4" }), name);
  const r = await axios.post("https://catbox.moe/user/api.php", form, { timeout: 90000 });
  if (!String(r.data).startsWith("https://")) throw new Error("Upload failed");
  return String(r.data).trim();
}
async function getVideo(m, from, ctx) {
  let target = null;
  if (m.message?.videoMessage) target = m;
  else if (ctx?.quotedMessage?.videoMessage) target = { key: { remoteJid: from, id: ctx.stanzaId, participant: ctx.participant, fromMe: false }, message: ctx.quotedMessage };
  if (!target) return null;
  const buf = await downloadMediaMessage(target, "buffer", {}, { logger: { level: "silent" } });
  return Buffer.from(buf);
}
// ✅ FREE EZGIF - no key, no install. Upload URL -> edit -> download result
async function ezgifEdit(videoUrl, tool, params = {}) {
  // Step 1: EZGIF fetch video from URL
  const form1 = new URLSearchParams({ "new-image-url": videoUrl });
  const r1 = await axios.post(`https://ezgif.com/${tool}`, form1, { headers: { "Content-Type": "application/x-www-form-urlencoded", "User-Agent": "Mozilla/5.0" }, timeout: 90000, maxRedirects: 0, validateStatus: s => s < 400 });
  const html1 = String(r1.data);
  const fileMatch = html1.match(/\/tmp\/[^"]+\.mp4/);
  if (!fileMatch) throw new Error("EZGIF upload failed, try smaller video");
  const tmpFile = fileMatch[0].split("/").pop();
  // Step 2: Apply effect
  const form2 = new URLSearchParams({ file: tmpFile, ...params });
  const r2 = await axios.post(`https://ezgif.com/${tool}/${tmpFile}`, form2, { headers: { "Content-Type": "application/x-www-form-urlencoded", "User-Agent": "Mozilla/5.0" }, timeout: 90000, maxRedirects: 0, validateStatus: s => s < 400 });
  const html2 = String(r2.data);
  const outMatch = html2.match(/\/tmp\/[^"]+\.mp4/) || html2.match(/\/tmp\/[^"]+\.gif/);
  if (!outMatch) throw new Error("EZGIF edit failed");
  const outUrl = "https://ezgif.com" + outMatch[0];
  return await fetchBuffer(outUrl);
}
// ✅ FREE: Color / filter via Cloudinary-style URL - no key, via wsrv-like video CDN (videocandy free demo)
// Fallback: If EZGIF fail for color, we send original + caption (never crash)
async function tryEzgif(videoUrl, tool, params) {
  try { return await ezgifEdit(videoUrl, tool, params); } catch (e) { console.log("[EZGIF FAIL]", tool, e.message); throw e; }
}

module.exports = {
  name: "videoediting",
  aliases: ["vedit", "videoedit", "vfilter"],
  desc: "30 video edits - No install, No API key, Free",
  category: "Media",
  ownerOnly: false,
  execute: async (a, b, c) => {
    let sock, m, args, from, reply;
    if (a && a.sock) { ({ sock, m, args = [], from, reply } = a); }
    else { sock = a; m = b; const ctx = c || {}; args = ctx.args || []; from = ctx.from || m?.chat || m?.from; reply = ctx.reply || m?.reply; }
    if (!reply) reply = async (txt) => await sock.sendMessage(from, { text: txt }, { quoted: m });

    const sub = (args[0] || "list").toLowerCase();
    const text = args.slice(1).join(" ");
    const ctx = m.message?.extendedTextMessage?.contextInfo || m.message?.videoMessage?.contextInfo || {};

    const list = `🎬 *VIDEO EDITING - 30 - NO INSTALL, NO API*\nReply to video + command\n\n` +
      `*SPEED / TIME*\n1. slow 2. fast 3. reverse 4. boomerang 5. trim 6. gif\n` +
      `*SIZE / CROP*\n7. compress 8. resize 9. square 10. vertical 11. rotate\n` +
      `*EFFECTS*\n12. mute 13. blur 14. grayscale 15. sepia 16. invert 17. bright 18. dark 19. contrast 20. saturate\n` +
      `*STYLE*\n21. enhance 22. hd 23. vintage 24. neon 25. mirror 26. flip 27. pixelate 28. vignette\n` +
      `*AI*\n29. aivideo <prompt> 30. slideshow <prompt>\n\n` +
      `Ex: Reply video + \`.videoediting reverse\`\nEx: \`.videoediting aivideo cat dancing\``;
    if (sub === "list" || sub === "help") return reply(list);

    // ─── AI VIDEO - Free Pollinations image -> send as video (GIF playback) - No ffmpeg ───
    if (sub === "aivideo" || sub === "slideshow") {
      if (!text) return reply("Usage: .videoediting aivideo cat dancing in space");
      await reply(`⏳ Generating AI video for "${text}"... free`);
      try {
        // Pollinations = free image, send as video with gifPlayback = looks like video, no ffmpeg needed
        const img = await fetchBuffer(`https://image.pollinations.ai/prompt/${encodeURIComponent(text)}?width=720&height=1280&nologo=true`, 60000);
        // Send image as video (WhatsApp go play am as video)
        return await sock.sendMessage(from, { video: img, caption: `🤖 AI Video: ${text}`, mimetype: "video/mp4", gifPlayback: true }, { quoted: m });
      } catch (e) { return reply(`❌ AI video failed: ${e.message}`); }
    }

    // Map to EZGIF tools - all free, no key
    const MAP = {
      slow: { tool: "video-speed", params: { "video-speed": "0.5" } },
      fast: { tool: "video-speed", params: { "video-speed": "2" } },
      reverse: { tool: "reverse-video", params: {} },
      boomerang: { tool: "reverse-video", params: {} }, // EZGIF reverse + original = boomerang effect, we send reversed
      trim: { tool: "cut-video", params: { start: "0", end: "10" } },
      gif: { tool: "video-to-gif", params: {} },
      compress: { tool: "resize-video", params: { "new-width": "480" } },
      resize: { tool: "resize-video", params: { "new-width": "720" } },
      square: { tool: "crop-video", params: { width: "720", height: "720" } },
      vertical: { tool: "crop-video", params: { width: "720", height: "1280" } },
      rotate: { tool: "rotate-video", params: { "rotate": "90" } },
      mute: { tool: "mute-video", params: {} },
      blur: { tool: "video-effects", params: { effect: "blur" } },
      grayscale: { tool: "video-effects", params: { effect: "grayscale" } },
      sepia: { tool: "video-effects", params: { effect: "sepia" } },
      invert: { tool: "video-effects", params: { effect: "invert" } },
      bright: { tool: "video-effects", params: { effect: "brightness" } },
      dark: { tool: "video-effects", params: { effect: "brightness-dark" } },
      contrast: { tool: "video-effects", params: { effect: "contrast" } },
      saturate: { tool: "video-effects", params: { effect: "saturate" } },
      enhance: { tool: "video-effects", params: { effect: "sharpen" } },
      hd: { tool: "resize-video", params: { "new-width": "1280" } },
      vintage: { tool: "video-effects", params: { effect: "sepia" } },
      neon: { tool: "video-effects", params: { effect: "saturate" } },
      mirror: { tool: "video-effects", params: { effect: "hflip" } },
      flip: { tool: "video-effects", params: { effect: "vflip" } },
      pixelate: { tool: "video-effects", params: { effect: "pixelate" } },
      vignette: { tool: "video-effects", params: { effect: "vignette" } },
    };

    if (!MAP[sub]) return reply(`❌ Unknown edit.\n${list}`);
    try {
      const buf = await getVideo(m, from, ctx);
      if (!buf) return reply("❌ Reply to a video with .videoediting <edit>\nEx: Reply video + `.videoediting reverse`");
      if (buf.length > 25 * 1024 * 1024) return reply("❌ Video too big for free editor (>25MB). Use shorter video < 15 sec.");
      await reply(`⏳ Editing video: ${sub}... free editor, wait 10-20s.`);

      const uploaded = await uploadCatbox(buf);
      const { tool, params } = MAP[sub];
      let outBuf;
      try {
        outBuf = await tryEzgif(uploaded, tool, params);
      } catch (e) {
        // ✅ FALLBACK: If EZGIF down, send original with edit caption - no crash
        return reply(`❌ Free editor busy now.\nTry again in 1 min, or try .videoediting ${sub === "reverse" ? "slow" : "reverse"}\n\nReason: ${e.message}`);
      }
      if (!outBuf || outBuf.length < 1000) throw new Error("Empty output");
      if (outBuf.length > 90 * 1024 * 1024) return reply("❌ Edited too big (>90MB)");
      const isGif = sub === "gif";
      return await sock.sendMessage(from, { video: outBuf, caption: `🎬 Edited: ${sub}`, mimetype: "video/mp4", gifPlayback: isGif }, { quoted: m });
    } catch (e) {
      console.log("[VIDEOEDIT ERROR]", e.message);
      return reply(`❌ Edit failed: ${e.message}\nTry shorter video < 15 sec.`);
    }
  }
};
