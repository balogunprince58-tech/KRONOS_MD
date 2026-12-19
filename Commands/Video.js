// Commands/video.js - VIDEO 30 CATEGORIES - NO yt-dlp, NO INSTALL, FREE Invidious
async function fetchJSON(url, timeout = 20000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeout);
  try { const r = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0" }, signal: ctrl.signal }); return await r.json(); }
  finally { clearTimeout(t); }
}
async function fetchBuffer(url, timeout = 90000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeout);
  try {
    const r = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120 Safari/537.36" }, signal: ctrl.signal });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return Buffer.from(await r.arrayBuffer());
  } finally { clearTimeout(t); }
}

const HOSTS = ["https://inv.nadeko.net", "https://invidious.0011.lt", "https://inv.us.projectsegfau.lt"];
async function invSearch(q) {
  for (const h of HOSTS) {
    try { const j = await fetchJSON(`${h}/api/v1/search?q=${encodeURIComponent(q)}&type=video`); if (j?.[0]?.videoId) return j[0]; } catch {}
  }
  return null;
}
async function invVideo(id) {
  for (const h of HOSTS) {
    try { const j = await fetchJSON(`${h}/api/v1/videos/${id}`); if (j && (j.formatStreams?.length || j.adaptiveFormats?.length)) return j; } catch {}
  }
  return null;
}
// ✅ Combined mp4 (video+audio) - not video-only
function pickMp4(info) {
  const streams = (info.formatStreams || []).filter(f => f.mimeType?.includes("mp4") && f.url);
  if (!streams.length) return null;
  // Prefer 720 or below, closest to 720
  streams.sort((a, b) => {
    const qa = parseInt(String(a.qualityLabel || "").replace(/\D/g, "")) || 0;
    const qb = parseInt(String(b.qualityLabel || "").replace(/\D/g, "")) || 0;
    return Math.abs(qa - 720) - Math.abs(qb - 720);
  });
  return streams[0];
}
async function searchAndDownload(query) {
  const found = await invSearch(query);
  if (!found?.videoId) throw new Error("Not found on YouTube");
  const info = await invVideo(found.videoId);
  if (!info) throw new Error("Video info failed, try again");
  const chosen = pickMp4(info);
  if (!chosen?.url) throw new Error("No mp4 format");
  const buf = await fetchBuffer(chosen.url);
  if (!buf || buf.length < 1000) throw new Error("Empty download");
  if (buf.length > 90 * 1024 * 1024) throw new Error("File too big (>90MB), try shorter video");
  return { buf, title: info.title || query, author: info.author || "Unknown" };
}

module.exports = {
  name: "video",
  aliases: ["vid", "videos", "vids"],
  desc: "Videos - 30 categories, real file, no yt-dlp",
  category: "Media",
  ownerOnly: false,
  execute: async (a, b, c) => {
    let sock, m, args, from, reply;
    if (a && a.sock) { ({ sock, m, args = [], from, reply } = a); }
    else { sock = a; m = b; const ctx = c || {}; args = ctx.args || []; from = ctx.from || m?.chat || m?.from; reply = ctx.reply || m?.reply; }
    if (!reply) reply = async (txt) => await sock.sendMessage(from, { text: txt }, { quoted: m });

    const sub = (args[0] || "list").toLowerCase();
    const text = args.slice(1).join(" ");
    const list = `🎬 *VIDEO - 30*\n\n1. .video funny\n2. .video cat\n3. .video dog\n4. .video anime\n5. .video nature\n6. .video space\n7. .video ocean\n8. .video city\n9. .video football\n10. .video dance\n11. .video music\n12. .video motivation\n13. .video love\n14. .video sad\n15. .video happy\n16. .video car\n17. .video bike\n18. .video food\n19. .video gaming\n20. .video tech\n21. .video science\n22. .video animal\n23. .video baby\n24. .video wedding\n25. .video travel\n26. .video workout\n27. .video cooking\n28. .video magic\n29. .video search <name>\n30. .video random`;
    if (sub === "list" || sub === "help") return reply(list);
    try {
      const CATS = ["funny", "cat", "dog", "anime", "nature", "space", "ocean", "city", "football", "dance", "music", "motivation", "love", "sad", "happy", "car", "bike", "food", "gaming", "tech", "science", "animal", "baby", "wedding", "travel", "workout", "cooking", "magic"];
      if (sub === "search") {
        if (!text) return reply("Usage: .video search cat funny");
        await reply(`⏳ Searching video for "${text}"...`);
        const { buf, title } = await searchAndDownload(`${text} video`);
        return await sock.sendMessage(from, { video: buf, caption: `🎬 Video: ${title}`, mimetype: "video/mp4" }, { quoted: m });
      }
      if (sub === "random") {
        const pick = CATS[Math.floor(Math.random() * CATS.length)];
        await reply(`⏳ Getting random video: ${pick}...`);
        const { buf, title } = await searchAndDownload(`${pick} video`);
        return await sock.sendMessage(from, { video: buf, caption: `🎬 Random: ${title}`, mimetype: "video/mp4" }, { quoted: m });
      }
      if (CATS.includes(sub)) {
        await reply(`⏳ Downloading ${sub} video...`);
        const { buf, title } = await searchAndDownload(`${sub} video`);
        return await sock.sendMessage(from, { video: buf, caption: `🎬 ${title}`, mimetype: "video/mp4" }, { quoted: m });
      }
      return reply(`❌ Unknown video.\n${list}`);
    } catch (e) {
      console.log("[VIDEO ERROR]", e.message);
      return reply(`❌ Video error: ${e.message}\nTry again or use .download youtube <link>`);
    }
  }
};
