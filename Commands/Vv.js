// Commands/vv.js - View Once Opener - NEW Baileys + OWNER ONLY
const { downloadContentFromMessage } = require('@whiskeysockets/baileys');

function toSC(s) {
  const mp = { a: 'ᴀ', b: 'ʙ', c: 'ᴄ', d: 'ᴅ', e: 'ᴇ', f: 'ғ', g: 'ɢ', h: 'ʜ', i: 'ɪ', j: 'ᴊ', k: 'ᴋ', l: 'ʟ', m: 'ᴍ', n: 'ɴ', o: 'ᴏ', p: 'ᴘ', q: 'ǫ', r: 'ʀ', s: 'ꜱ', t: 'ᴛ', u: 'ᴜ', v: 'ᴠ', w: 'ᴡ', x: 'x', y: 'ʏ', z: 'ᴢ' };
  return String(s).toLowerCase().split('').map(c => mp[c] || c).join('');
}
function digits(v) { return String(v || "").split(":")[0].replace(/\D/g, ""); }

function isOwnerCheck(sock, m, sender, isOwner, config) {
  if (isOwner) return true;
  if (m?.key?.fromMe || m?.fromMe) return true;
  if (m?.isOwner) return true;
  const ids = [digits(sender), digits(m?.sender), digits(m?.key?.participant)];
  const botIds = [digits(sock?.user?.id), digits(sock?.user?.lid)].filter(Boolean);
  if (ids.some(id => botIds.includes(id))) return true;
  const main = [...(config?.mainOwner || []), process.env.MAIN_OWNER, process.env.OWNER_NUMBER].map(digits).filter(Boolean);
  if (ids.some(id => main.includes(id))) return true;
  return false;
}

// ─── Unwrap ONLY to CHECK type, NOT to download ───
function unwrap(msg) {
  let q = msg;
  for (let i = 0; i < 6; i++) {
    if (!q) break;
    if (q.ephemeralMessage) q = q.ephemeralMessage.message;
    else if (q.viewOnceMessage) q = q.viewOnceMessage.message;
    else if (q.viewOnceMessageV2) q = q.viewOnceMessageV2.message;
    else if (q.viewOnceMessageV2Extension) q = q.viewOnceMessageV2Extension.message;
    else if (q.documentWithCaptionMessage) q = q.documentWithCaptionMessage.message;
    else break;
  }
  return q;
}

async function streamToBuffer(stream) {
  const chunks = [];
  for await (const chunk of stream) chunks.push(chunk);
  return Buffer.concat(chunks);
}

module.exports = {
  name: "vv",
  aliases: ["viewonce", "vo"],
  desc: "Open view once message - Owner Only",
  category: "Download",
  ownerOnly: true,
  execute: async (a, b, c) => {
    let sock, m, args, from, sender, reply, isOwner, config;
    if (a && a.sock) { ({ sock, m, args = [], from, sender, reply, isOwner, config } = a); }
    else { sock = a; m = b; const ctx = c || {}; args = ctx.args || []; from = ctx.from || m?.chat || m?.from; sender = ctx.sender || m?.sender; reply = ctx.reply || m?.reply; isOwner = ctx.isOwner; config = ctx.config; }
    if (!reply) reply = async (txt) => await sock.sendMessage(from, { text: txt }, { quoted: m });
    if (!config) config = { mainOwner: [] };

    if (!isOwnerCheck(sock, m, sender, isOwner, config)) {
      return reply(`> ${toSC('Owner only')}`);
    }

    try {
      // ─── GET QUOTED - ALL places ───
      let ctxInfo = m.message?.extendedTextMessage?.contextInfo
        || m.message?.imageMessage?.contextInfo
        || m.message?.videoMessage?.contextInfo
        || m.message?.stickerMessage?.contextInfo
        || m?.contextInfo || null;

      let quotedMsg = null;
      let quotedKey = null;

      if (ctxInfo?.quotedMessage) {
        quotedMsg = ctxInfo.quotedMessage;
        quotedKey = {
          remoteJid: from,
          id: ctxInfo.stanzaId,
          fromMe: false,
          participant: ctxInfo.participant || ctxInfo.mentionedJid?.[0]
        };
      }
      if (!quotedMsg && m?.quoted) {
        quotedMsg = m.quoted.message || m.quoted.msg || m.quoted;
        quotedKey = m.quoted.key || quotedKey;
      }
      if (!quotedMsg && m?.quotedMessage) quotedMsg = m.quotedMessage;

      // ✅ NEW BAILEYS: handler fit don already unwrap m.quoted into { message: {...} }
      // If m.quoted itself IS the media, use am
      if (!quotedMsg && m?.quoted?.imageMessage) quotedMsg = { imageMessage: m.quoted.imageMessage };
      if (!quotedMsg && m?.quoted?.videoMessage) quotedMsg = { videoMessage: m.quoted.videoMessage };
      if (!quotedMsg && m?.quoted?.audioMessage) quotedMsg = { audioMessage: m.quoted.audioMessage };

      if (!quotedMsg) return reply(`> ${toSC('Reply to a view once message')}`);

      // Check type with unwrap, but KEEP original for download
      const q = unwrap(quotedMsg);
      const isImage = !!q.imageMessage;
      const isVideo = !!q.videoMessage;
      const isAudio = !!q.audioMessage;
      if (!isImage && !isVideo && !isAudio) {
        return reply(`> ${toSC('That is not a view once photo / video / audio')}`);
      }
      const mediaType = isImage ? 'image' : isVideo ? 'video' : 'audio';
      const mediaObj = q[mediaType + 'Message'];

      // Fix key - MUST be the quoted message key, not your own message key
      if (!quotedKey) quotedKey = { remoteJid: from, id: ctxInfo?.stanzaId || m?.quoted?.key?.id, participant: ctxInfo?.participant };
      if (!quotedKey.remoteJid) quotedKey.remoteJid = from;
      if (!quotedKey.id) quotedKey.id = ctxInfo?.stanzaId;

      let buffer = null;

      // ─── METHOD 1 [NEW BAILEYS - BEST]: downloadMediaMessage with ORIGINAL quotedMsg (with viewOnce wrapper) ───
      try {
        buffer = await sock.downloadMediaMessage({ key: quotedKey, message: quotedMsg });
        console.log('[VV] M1 original size:', buffer?.length);
      } catch (e) { console.log('[VV] M1 fail:', e.message); }

      // ─── METHOD 2: downloadMediaMessage with UNWRAPPED ───
      if (!buffer || buffer.length < 100) {
        try {
          buffer = await sock.downloadMediaMessage({ key: quotedKey, message: { [mediaType + 'Message']: mediaObj } });
          console.log('[VV] M2 unwrapped size:', buffer?.length);
        } catch (e) { console.log('[VV] M2 fail:', e.message); }
      }

      // ─── METHOD 3: downloadContentFromMessage with mediaObj + directPath fix ───
      if (!buffer || buffer.length < 100) {
        try {
          // New Baileys needs mediaKey + directPath + fileSha256 intact - mediaObj get am
          const stream = await downloadContentFromMessage(mediaObj, mediaType);
          buffer = await streamToBuffer(stream);
          console.log('[VV] M3 stream size:', buffer?.length);
        } catch (e) { console.log('[VV] M3 fail:', e.message); }
      }

      // ─── METHOD 4: If handler stored m.quoted as full WAMessage ───
      if ((!buffer || buffer.length < 100) && m?.quoted?.key) {
        try {
          buffer = await sock.downloadMediaMessage(m.quoted);
          console.log('[VV] M4 quoted size:', buffer?.length);
        } catch (e) { console.log('[VV] M4 fail:', e.message); }
      }

      if (!buffer || buffer.length < 100) {
        return reply(`> ${toSC('Failed to download view once. Try again or resend')}`);
      }

      if (isImage) await sock.sendMessage(from, { image: buffer, caption: `> ${toSC('view once opened ooh')}` }, { quoted: m });
      else if (isVideo) await sock.sendMessage(from, { video: buffer, caption: `> ${toSC('view once opened ooh')}` }, { quoted: m });
      else if (isAudio) await sock.sendMessage(from, { audio: buffer, mimetype: 'audio/mpeg', ptt: mediaObj?.ptt || false }, { quoted: m });

      try { await sock.sendMessage(from, { react: { text: '👀', key: m.key } }); } catch {}

    } catch (e) {
      console.log('[VV ERROR]', e);
      return reply(`> ${toSC('Failed to open view once')}`);
    }
  }
};
