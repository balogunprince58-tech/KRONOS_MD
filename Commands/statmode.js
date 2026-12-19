const fs = require("fs");
const path = require("path");
function toSC(s) {
  const mp = { a:'ᴀ',b:'ʙ',c:'ᴄ',d:'ᴅ',e:'ᴇ',f:'ғ',g:'ɢ',h:'ʜ',i:'ɪ',j:'ᴊ',k:'ᴋ',l:'ʟ',m:'ᴍ',n:'ɴ',o:'ᴏ',p:'ᴘ',q:'ǫ',r:'ʀ',s:'ꜱ',t:'ᴛ',u:'ᴜ',v:'ᴠ',w:'ᴡ',x:'x',y:'ʏ',z:'ᴢ' };
  return String(s).toLowerCase().split('').map(c => mp[c] || c).join('');
}
function digits(v) { return String(v || "").split(":")[0].replace(/\D/g, ""); }
function getAllParticipantIds(p) {
  const ids = new Set();
  const add = (v) => { const d = digits(v); if (d) ids.add(d); };
  add(p.id); add(p.lid); add(p.phoneNumber); add(p.jid); add(p.pn);
  if (p.id) add(String(p.id).split(":")[0].split("@")[0]);
  if (p.lid) add(String(p.lid).split(":")[0].split("@")[0]);
  return ids;
}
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
function findParticipant(metadata, targetDigits) {
  return metadata?.participants?.find(p => getAllParticipantIds(p).has(targetDigits));
}
const DIR = "./database";
const FILE = path.join(DIR, "statusmode.json");
function loadModes() {
  try { if (fs.existsSync(FILE)) return JSON.parse(fs.readFileSync(FILE, "utf8")); } catch {}
  return {};
}
function saveModes(data) {
  try { fs.mkdirSync(DIR, { recursive: true }); fs.writeFileSync(FILE, JSON.stringify(data, null, 2)); } catch {}
}
if (!globalThis._statusMode) globalThis._statusMode = loadModes();
function ensureListener(sock) {
  if (!sock || sock._statusModeListener) return;
  sock._statusModeListener = true;
  sock.ev.on('messages.upsert', async ({ messages }) => {
    for (const msg of messages || []) {
      try {
        const content = msg.message?.groupStatusMentionMessage || msg.message?.statusMentionMessage;
        if (!content) continue;
        const groupJid = content.groupJid || msg.key.remoteJid;
        if (!groupJid?.endsWith('@g.us')) continue;
        const mode = globalThis._statusMode[groupJid];
        if (!mode || mode === 'off') continue;
        const offender = msg.key.participant || msg.key.participantAlt || msg.key.remoteJid;
        if (!offender) continue;
        const botIds = new Set([digits(sock.user?.id), digits(sock.user?.lid)]);
        if (botIds.has(digits(offender))) continue;
        // FIX: Exempt owners too - owner fit mention group for status, no go kick owner
        const offenderIds = getAllSenderIds(msg, offender);
        if (isPairedOwner(sock, offenderIds) || isMainOwner(offenderIds, {})) continue;
        let isAdmin = false;
        let isBotAdmin = false;
        try {
          const metadata = await sock.groupMetadata(groupJid);
          // FIX: LID safe find
          for (const id of offenderIds) {
            const p = findParticipant(metadata, id);
            if (p && (p.admin === "admin" || p.admin === "superadmin")) isAdmin = true;
          }
          for (const p of metadata.participants) {
            const pIds = getAllParticipantIds(p);
            let isBot = false;
            for (const b of botIds) if (b && pIds.has(b)) isBot = true;
            if (isBot && (p.admin === "admin" || p.admin === "superadmin")) isBotAdmin = true;
          }
        } catch {}
        if (isAdmin) continue;
        if (!isBotAdmin) continue;
        try {
          await sock.sendMessage(groupJid, {
            delete: { remoteJid: groupJid, fromMe: false, id: msg.key.id, participant: offender }
          });
        } catch {}
        if (mode === 'warn') {
          await sock.sendMessage(groupJid, {
            text: `⚠️ @${digits(offender)} ${toSC('do not mention this group in your status')}`,
            mentions: [offender]
          }).catch(() => {});
        }
        if (mode === 'kick') {
          try { await sock.groupParticipantsUpdate(groupJid, [offender], 'remove'); } catch {}
        }
      } catch {}
    }
  });
}
module.exports = {
  name: 'statusmode',
  aliases: ['mentionmode', 'setstatusmode'],
  desc: 'Set group mention in status mode',
  category: 'Group',
  ownerOnly: false,
  ensureListener,
  execute: async (a, b, c) => {
    let sock, m, args, from, sender, isOwner, config, reply;
    if (a && a.sock) { ({ sock, m, args = [], from, sender, isOwner, config, reply } = a); }
    else { sock = a; m = b; const ctx = c || {}; args = ctx.args || []; from = ctx.from || m?.chat || m?.from; sender = ctx.sender || m?.sender; isOwner = ctx.isOwner || m?.isOwner; config = ctx.config; reply = ctx.reply || m?.reply; }
    if (!reply) reply = async (txt) => await sock.sendMessage(from, { text: txt }, { quoted: m });
    if (!config) config = { mainOwner: [] };
    if (!from || !from.endsWith('@g.us')) return await reply(`❌ ${toSC('use in group')}`);
    let isAdmin = false;
    try {
      const metadata = await sock.groupMetadata(from);
      const senderIds = getAllSenderIds(m, sender);
      for (const id of senderIds) {
        const p = findParticipant(metadata, id);
        if (p && (p.admin === "admin" || p.admin === "superadmin")) isAdmin = true;
      }
    } catch {}
    if (!isAdmin && !isAnyOwner(sock, m, sender, config)) {
      return await reply(`⛔ ${toSC('only admins can use this')}`);
    }
    ensureListener(sock);
    const mode = (args[0] || '').toLowerCase();
    const current = globalThis._statusMode[from] || 'off';
    if (!mode) {
      return await reply(
        `⚙️ ${toSC('status mention mode')}: ${current}\n\n` +
        `.statusmode warn - ${toSC('warn + delete')}\n` +
        `.statusmode kick - ${toSC('kick + delete')}\n` +
        `.statusmode delete - ${toSC('delete only')}\n` +
        `.statusmode off`
      );
    }
    if (!['warn', 'kick', 'delete', 'off'].includes(mode)) {
      return await reply(`❌ ${toSC('invalid mode')}: warn / kick / delete / off`);
    }
    if (mode === 'off') {
      delete globalThis._statusMode[from];
      saveModes(globalThis._statusMode);
      return await reply(`✅ ${toSC('status mode off')}`);
    }
    globalThis._statusMode[from] = mode;
    saveModes(globalThis._statusMode);
    return await reply(`✅ ${toSC('status mode set to')}: ${mode}`);
  }
};
