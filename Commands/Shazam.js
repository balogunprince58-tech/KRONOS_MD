// Commands/shazam.js - Reply to Video/Audio/Sticker -> Find song -> Auto send Audio + MP4
const axios = require("axios");
const { downloadMediaMessage } = require("@whiskeysockets/baileys");

async function fetchBuffer(url, timeout = 60000) {
  const r = await axios.get(url, { responseType: "arraybuffer", timeout, maxContentLength: Infinity, headers: { "User-Agent": "Mozilla/5.0" } });
  return Buffer.from(r.data);
}
async function fetchJson(url, timeout = 30000) {
  const r = await axios.get(url, { timeout, headers: { "User-Agent": "Mozilla/5.0" } });
  return r.data;
}
async function uploadCatbox(buf, name = "audio.mp3") {
  const form = new FormData();
  form.append("reqtype", "fileupload");
  form.append("fileToUpload", new Blob([buf]), name);
  const r = await axios.post("https://catbox.moe/user/api.php", form, { timeout: 90000 });
  if (!String(r.data).startsWith("https://")) throw new Error("Upload failed");
  return String(r.data).trim();
}
async function getMedia(m, from, ctx) {
  let target = null, type = null;
  if (m.message?.audioMessage) { target = m; type = "audio"; }
  else if (m.message?.videoMessage) { target = m; type = "video"; }
  else if (m.message?.stickerMessage) { target = m; type = "sticker"; }
  else if (ctx?.quotedMessage?.audioMessage) { target = { key: { remoteJid: from, id: ctx.stanzaId, participant: ctx.participant, fromMe: false }, message: ctx.quotedMessage }; type = "audio"; }
  else if (ctx?.quotedMessage?.videoMessage) { target = { key: { remoteJid: from, id: ctx.stanzaId, participant: ctx.participant, fromMe: false }, message: ctx.quotedMessage }; type = "video"; }
  else if (ctx?.quotedMessage?.stickerMessage) { target = { key: { remoteJid: from, id: ctx.stanzaId, participant: ctx.participant, fromMe: false }, message: ctx.quotedMessage }; type = "sticker"; }
  if (!target) return null;
  const buf = await downloadMediaMessage(target, "buffer", {}, { logger: { level: "silent" } });
  return { buf: Buffer.from(buf), type };
}
// Free Invidious for full song
const HOSTS = ["https://inv.nadeko.net", "https://invidious.0011.lt"];
async function invSearch(q) {
  for (const h of HOSTS) { try { const j = await fetchJson(`${h}/api/v1/search?q=${encodeURIComponent(q)}&type=video`); if (j?.[0]?.videoId) return j[0]; } catch {} }
  return null;
}
async function invVideo(id) {
  for (const h of HOSTS) { try { const j = await fetchJson(`${h}/api/v1/videos/${id}`); if (j?.formatStreams?.length) return j; } catch {} }
  return null;
}

module.exports = {
  name: "shazam",
  aliases: ["findsong", "whatsong", "musicfind"],
  desc: "Reply to video/audio/sticker -> Find song -> Auto send audio + MP4",
  category: "Music",
  ownerOnly: false,
  execute: async (a, b, c) => {
    let sock, m, args, from, reply;
    if (a && a.sock) { ({ sock, m, args = [], from, reply } = a); }
    else { sock = a; m = b; const ctx = c || {}; args = ctx.args || []; from = ctx.from || m?.chat || m?.from; reply = ctx.reply || m?.reply; }
    if (!reply) reply = async (txt) => await sock.sendMessage(from, { text: txt }, { quoted: m });

    const ctx = m.message?.extendedTextMessage?.contextInfo || m.message?.videoMessage?.contextInfo || m.message?.audioMessage?.contextInfo || m.message?.stickerMessage?.contextInfo || {};
    const text = args.join(" ");

    // ✅ If user type .shazam <song name> - direct search, no media needed
    if (text && !ctx?.quotedMessage && !m.message?.videoMessage && !m.message?.audioMessage) {
      await reply(`⏳ Searching "${text}"...`);
      const found = await invSearch(text);
      if (!found) return reply("❌ Song not found.");
      const info = await invVideo(found.videoId);
      const audioFmt = info?.adaptiveFormats?.filter(f => f.mimeType?.includes("audio"))?.sort((a, b) => b.bitrate - a.bitrate)?.[0];
      const videoFmt = info?.formatStreams?.filter(f => f.mimeType?.includes("mp4"))?.[0];
      if (audioFmt?.url) {
        const abuf = await fetchBuffer(audioFmt.url);
        await sock.sendMessage(from, { audio: abuf, mimetype: "audio/mpeg", fileName: `${found.title}.mp3` }, { quoted: m });
      }
      if (videoFmt?.url) {
        const vbuf = await fetchBuffer(videoFmt.url);
        return await sock.sendMessage(from, { video: vbuf, caption: `🎵 ${found.title}\n👤 ${found.author}`, mimetype: "video/mp4" }, { quoted: m });
      }
      return reply("❌ Could not download song.");
    }

    const media = await getMedia(m, from, ctx);
    if (!media) return reply("❌ Usage:\n• Reply to video / audio / sticker with `.shazam`\n• Send video / audio + caption `.shazam`\n• `.shazam Asake Why Love`");

    // Sticker get no audio - tell am
    if (media.type === "sticker") {
      return reply("❌ Sticker get no audio.\nReply to video / voice note / audio with .shazam\n\nSticker na image, e no fit carry music.");
    }

    await reply("⏳ Listening to music... Shazam dey find am 🎧");
    try {
      const upUrl = await uploadCatbox(media.buf, media.type === "video" ? "video.mp4" : "audio.mp3");

      // ✅ FREE Shazam APIs - no key, try 3
      let song = null;
      const apis = [
        `https://api.vreden.my.id/api/shazam?url=${encodeURIComponent(upUrl)}`,
        `https://api.davidcyriltech.my.id/shazam?url=${encodeURIComponent(upUrl)}`,
        `https://api.nekolabs.my.id/downloader/shazam?url=${encodeURIComponent(upUrl)}`,
      ];
      for (const api of apis) {
        try {
          const j = await fetchJson(api, 30000);
          const s = j?.result || j?.data || j;
          const title = s?.title || s?.song || s?.name;
          const artist = s?.artist || s?.author || s?.artists?.[0]?.name || "";
          if (title) { song = { title, artist, cover: s?.cover || s?.image || s?.thumbnail }; console.log("[SHAZAM OK]", api); break; }
        } catch (e) { console.log("[SHAZAM FAIL]", api.slice(0, 50), e.message); continue; }
      }

      if (!song) return reply("❌ Could not identify song.\nTry louder / clearer video, or use `.shazam <song name>`");

      const fullName = `${song.title} ${song.artist}`.trim();
      await reply(`🎵 *Found!*\n\n🎶 *${song.title}*\n👤 *${song.artist || "Unknown"}*\n\n⏳ Downloading full audio + MP4...`);

      // ✅ Auto download FULL song via Invidious - audio + video MP4
      const found = await invSearch(fullName);
      if (!found) return reply(`🎵 Found: ${song.title} - ${song.artist}\n\n❌ Full download failed, search am for YouTube.`);
      const info = await invVideo(found.videoId);
      const audioFmt = info?.adaptiveFormats?.filter(f => f.mimeType?.includes("audio") && f.url)?.sort((a, b) => (b.bitrate || 0) - (a.bitrate || 0))?.[0];
      const videoFmt = info?.formatStreams?.filter(f => f.mimeType?.includes("mp4") && f.url)?.sort((a, b) => (parseInt(b.qualityLabel) || 0) - (parseInt(a.qualityLabel) || 0))?.[0];

      // 1. Send cover if get am
      if (song.cover) { try { const cb = await fetchBuffer(song.cover); await sock.sendMessage(from, { image: cb, caption: `🎵 ${song.title}\n👤 ${song.artist}` }, { quoted: m }); } catch {} }

      // 2. Send AUDIO (mp3)
      if (audioFmt?.url) {
        const abuf = await fetchBuffer(audioFmt.url);
        if (abuf.length > 1000) await sock.sendMessage(from, { audio: abuf, mimetype: "audio/mpeg", fileName: `${song.title} - ${song.artist}.mp3` }, { quoted: m });
      }
      // 3. Send VIDEO (MP4) - as you ask
      if (videoFmt?.url) {
        const vbuf = await fetchBuffer(videoFmt.url);
        if (vbuf.length > 1000 && vbuf.length < 90 * 1024 * 1024) {
          return await sock.sendMessage(from, { video: vbuf, caption: `🎬 MP4: ${song.title}\n👤 ${song.artist}`, mimetype: "video/mp4" }, { quoted: m });
        }
      }
      return reply(`✅ Done: ${song.title} - ${song.artist}`);
    } catch (e) {
      console.log("[SHAZAM ERROR]", e.message);
      return reply(`❌ Shazam error: ${e.message}\nTry .shazam <song name>`);
    }
  }
};
