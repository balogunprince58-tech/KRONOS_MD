// Commands/globalstatus.js - Post to GROUP STATUS - NEW Baileys - Text/Audio/VN/Image/Video
const { downloadMediaMessage, generateWAMessageContent, generateWAMessageFromContent } = require("@whiskeysockets/baileys");
function toSC(s) {
  const mp = { a:'ᴀ',b:'ʙ',c:'ᴄ',d:'ᴅ',e:'ᴇ',f:'ғ',g:'ɢ',h:'ʜ',i:'ɪ',j:'ᴊ',k:'ᴋ',l:'ʟ',m:'ᴍ',n:'ɴ',o:'ᴏ',p:'ᴘ',q:'ǫ',r:'ʀ',s:'ꜱ',t:'ᴛ',u:'ᴜ',v:'ᴠ',w:'ᴡ',x:'x',y:'ʏ',z:'ᴢ' };
  return String(s).toLowerCase().split('').map(c => mp[c] || c).join('');
}
function digits(v) { return String(v || "").split(":")[0].replace(/\D/g, ""); }
function getAllSenderIds(m, sender) {
  const ids = new Set();
  const add = (v) => { const d = digits(v); if (d) ids.add(d); };
  add(sender); add(m?.sender); add(m?.key?.participant); add(m?.key?.participantAlt); add(m?.key?.remoteJidAlt);
  return ids;
}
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

// ✅ Get media + text from OWN message OR QUOTED message - ALL types
function getContent(m) {
  const msg = m.message || {};
  const ctx = msg.extendedTextMessage?.contextInfo || msg.imageMessage?.contextInfo || msg.videoMessage?.contextInfo || msg.audioMessage?.contextInfo || msg.stickerMessage?.contextInfo || null;
  const qMsg = ctx?.quotedMessage || null;
  const qCtx = { stanzaId: ctx?.stanzaId, participant: ctx?.participant };

  // Own
  const ownText = msg.conversation || msg.extendedTextMessage?.text || msg.imageMessage?.caption || msg.videoMessage?.caption || "";
  const ownType = msg.imageMessage ? "image" : msg.videoMessage ? "video" : msg.audioMessage ? "audio" : null;
  const ownMsgObj = ownType ? msg : null;

  // Quoted
  let qText = "", qType = null, qMsgObj = null;
  if (qMsg) {
    qText = qMsg.conversation || qMsg.extendedTextMessage?.text || qMsg.imageMessage?.caption || qMsg.videoMessage?.caption || "";
    if (qMsg.imageMessage) qType = "image";
    else if (qMsg.videoMessage) qType = "video";
    else if (qMsg.audioMessage) qType = "audio";
    qMsgObj = qMsg;
  }

  // Priority: own media > quoted media > own text > quoted text
  if (ownType) return { type: ownType, text: ownText, target: m, isQuoted: false, mediaObj: msg[ownType + "Message"] };
  if (qType) return { type: qType, text: qText, target: { key: { remoteJid: m.chat || m.from, id: qCtx.stanzaId, participant: qCtx.participant, fromMe: false }, message: qMsgObj }, isQuoted: true, mediaObj: qMsgObj[qType + "Message"] };
  return { type: "text", text: ownText || qText, target: null, isQuoted: false, mediaObj: null };
}

module.exports = {
  name: 'globalstatus',
  aliases: ['poststatus', 'mystatus', 'globalstatus'],
  desc: 'Post status to all groups - Text/Audio/VN/Image/Video',
  category: 'Owner',
  ownerOnly: true,
  execute: async (a, b, c) => {
    let sock, m, args, from, sender, isOwner, config, reply;
    if (a && a.sock) { ({ sock, m, args = [], from, sender, isOwner, config, reply } = a); }
    else { sock = a; m = b; const ctx = c || {}; args = ctx.args || []; from = ctx.from || m?.chat || m?.from; sender = ctx.sender || m?.sender; isOwner = ctx.isOwner || m?.isOwner; config = ctx.config; reply = ctx.reply || m?.reply; }
    if (!reply) reply = async (txt) => await sock.sendMessage(from, { text: txt }, { quoted: m });
    if (!config) config = { mainOwner: [] };
    try {
      if (!isAnyOwner(sock, m, sender, config)) return await reply(`🔐 ${toSC('owner only - main + paired')}`);

      let testMode = false; let delayMs = 1500; let exclude = []; const cleanArgs = [];
      for (let i = 0; i < args.length; i++) {
        if (args[i] === '--test') testMode = true;
        else if (args[i] === '--delay' && args[i+1]) { delayMs = parseInt(args[i+1]) || 1500; i++; }
        else if (args[i] === '--exclude' && args[i+1]) { exclude.push(args[i+1].toLowerCase()); i++; }
        else cleanArgs.push(args[i]);
      }

      const content = getContent(m);
      let text = cleanArgs.join(' ') || content.text || "";

      // Voice note / audio detection: if own message na audio, ptt flag
      const isPtt = !!m.message?.audioMessage?.ptt || !!content.mediaObj?.ptt;

      if (!text && content.type === "text") {
        return await reply(
          `┏━━━━━━━━━━━━━━━━━❍\n┃ 📡 ${toSC('global status')}\n┃\n┗━━━━━━━━━━━━━━━━━❍\n` +
          `┃ ${toSC('usage')}:\n` +
          `┃ ├╼⟡ .globalstatus hello everyone\n` +
          `┃ ├╼⟡ Send image + caption .globalstatus\n` +
          `┃ ├╼⟡ Send voice note + caption .globalstatus\n` +
          `┃ ├╼⟡ Reply to image/video/audio + .globalstatus hello\n` +
          `┃ ├╼⟡ .globalstatus --test hello\n` +
          `┃ ├╼⟡ .globalstatus --delay 3000 hello\n` +
          `┗━━━━━━━━━━━━━━━━━❍`
        );
      }

      let buffer = null;
      if (content.type !== "text") {
        if (typeof sock.waUploadToServer !== 'function') throw new Error('Baileys media uploader is unavailable');
        await reply(`⏳ ${toSC('downloading media...')}`);
        buffer = await downloadMediaMessage(content.target, 'buffer', {}, { logger: sock.logger || { level: "silent" }, reuploadRequest: sock.updateMediaMessage });
        buffer = Buffer.from(buffer);
        if (!buffer.length) throw new Error('Empty media download');
      }

      const contentOptions = { upload: sock.waUploadToServer, logger: sock.logger || console };
      let inner;
      // ✅ FIX: Build inner with correct mimetype + ptt for voice note
      if (content.type === "image") inner = await generateWAMessageContent({ image: buffer, caption: text }, contentOptions);
      else if (content.type === "video") inner = await generateWAMessageContent({ video: buffer, caption: text, mimetype: 'video/mp4' }, contentOptions);
      else if (content.type === "audio") inner = await generateWAMessageContent({ audio: buffer, mimetype: 'audio/mpeg', ptt: isPtt }, contentOptions);
      else inner = await generateWAMessageContent({ conversation: text }, contentOptions);

      const all = await sock.groupFetchAllParticipating();
      let groups = Object.values(all || {});
      if (exclude.length) groups = groups.filter(g => !exclude.some(ex => (g.subject || "").toLowerCase().includes(ex)));
      if (!groups.length) return await reply(`❌ ${toSC('no groups found')}`);
      if (testMode) groups = groups.slice(0, 1);
      await reply(`📡 ${toSC('posting to')} ${groups.length} ${toSC('groups...')}\n${toSC('type')}: ${content.type.toUpperCase()}${content.type === "audio" && isPtt ? " (VOICE NOTE)" : ""}\n${toSC('delay')}: ${delayMs}ms`);

      let sent = 0; let failed = 0; let fallback = 0; const failedGroups = [];
      for (const g of groups) {
        let ok = false;
        try {
          // ✅ NEW BAILEYS FIX: groupStatusMessageV2 MUST include groupJid + messageContextInfo
          const outer = generateWAMessageFromContent(g.id, {
            groupStatusMessageV2: {
              groupJid: g.id,
              message: inner.message,
              // ✅ This na wetin stop "update WhatsApp" error
              messageContextInfo: { groupMention: { groupJid: g.id } }
            }
          }, { userJid: sock.user?.id });
          await sock.relayMessage(g.id, outer.message, { messageId: outer.key.id });
          ok = true; sent++;
          console.log('[GROUP STATUS SENT]', g.subject || g.id);
        } catch (err) {
          console.log('[GROUP STATUS V2 FAILED]', g.id, err?.message);
          // ✅ FALLBACK: Post as normal group message so e MUST appear - no more "update" wahala
          try {
            if (content.type === "image") await sock.sendMessage(g.id, { image: buffer, caption: text || "📡 Status" });
            else if (content.type === "video") await sock.sendMessage(g.id, { video: buffer, caption: text || "📡 Status", mimetype: 'video/mp4' });
            else if (content.type === "audio") await sock.sendMessage(g.id, { audio: buffer, mimetype: 'audio/mpeg', ptt: isPtt });
            else await sock.sendMessage(g.id, { text: text });
            fallback++; sent++; ok = true;
            console.log('[GROUP STATUS FALLBACK SENT]', g.subject || g.id);
          } catch (e2) { console.log('[GROUP STATUS FALLBACK FAILED]', g.id, e2.message); }
        }
        if (!ok) { failed++; failedGroups.push(g.subject || g.id); }
        await new Promise(r => setTimeout(r, delayMs));
      }
      return await reply(
        `┏━━━━━━━━━━━━━━━━━❍\n┃ 📡 ${toSC('group status done')}\n┃\n┗━━━━━━━━━━━━━━━━━❍\n` +
        `┃ ${toSC('groups')}: ${sent}/${groups.length}\n` +
        `┃ ${toSC('via status')}: ${sent - fallback}\n` +
        `┃ ${toSC('via normal post')}: ${fallback}\n` +
        `┃ ${toSC('failed')}: ${failed}\n` +
        (failedGroups.length ? `┃ ${toSC('failed groups')}: ${failedGroups.slice(0,5).join(', ')}\n` : '') +
        `┃ ${toSC('check group info status section')}\n` +
        `┗━━━━━━━━━━━━━━━━━❍`
      );
    } catch (err) {
      console.log('[GLOBAL STATUS ERROR]', err);
      return await reply(`❌ ${toSC('global status error')}\n${err.message}`);
    }
  }
};
