const fs = require("fs");
const path = require("path");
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
function loadActivity(botId, groupId) {
  try {
    const file = path.join("./database", `activity_${botId}.json`);
    if (!fs.existsSync(file)) return {};
    const db = JSON.parse(fs.readFileSync(file, "utf8"));
    return db[groupId] || {};
  } catch { return {}; }
}
function loadExempt(botId, groupId) {
  try {
    const file = path.join("./database", `inactivetag_exempt_${botId}_${groupId.replace(/[^0-9]/g, "")}.json`);
    if (!fs.existsSync(file)) return [];
    return JSON.parse(fs.readFileSync(file, "utf8")).map(digits);
  } catch { return []; }
}
async function getAdmins(sock, chat) {
  try {
    const metadata = await sock.groupMetadata(chat);
    const admins = new Set();
    for (const p of metadata.participants) {
      if (p.admin === "admin" || p.admin === "superadmin") {
        for (const id of getAllParticipantIds(p)) admins.add(id);
      }
    }
    return { admins, metadata };
  } catch { return { admins: new Set(), metadata: null }; }
}
function formatLastSeen(ts) {
  if (!ts) return "Never";
  const diff = Date.now() - ts;
  const d = Math.floor(diff / (24 * 60 * 60 * 1000));
  if (d >= 1) return `${d}d ago`;
  const h = Math.floor(diff / (60 * 60 * 1000));
  if (h >= 1) return `${h}h ago`;
  const m = Math.floor(diff / (60 * 1000));
  return `${m}m ago`;
}
function getLastSeen(activity, p) {
  const ids = getAllParticipantIds(p);
  let latest = 0;
  for (const id of ids) {
    if (activity[id] && activity[id] > latest) latest = activity[id];
    for (const k of Object.keys(activity)) if (digits(k) === id && activity[k] > latest) latest = activity[k];
  }
  return latest;
}

module.exports = {
  name: "kickinactive",
  aliases: ["kickinactivemembers", "kickghost", "removeghost"],
  desc: "Kick members inactive for X+ days - with confirm",
  category: "Group",
  ownerOnly: false,
  execute: async (a, b, c) => {
    let sock, m, args, from, sender, isOwner, config, reply, number;
    if (a && a.sock) { ({ sock, m, args = [], from, sender, isOwner, config, reply, number } = a); }
    else { sock = a; m = b; const ctx = c || {}; args = ctx.args || []; from = ctx.from || m?.chat || m?.from; sender = ctx.sender || m?.sender; isOwner = ctx.isOwner || m?.isOwner; config = ctx.config; reply = ctx.reply || m?.reply; number = ctx.number; }
    if (!reply) reply = async (txt) => await sock.sendMessage(from, { text: txt }, { quoted: m });
    if (!config) config = { mainOwner: [] };
    if (!number) number = digits(sock.user?.id);

    const chat = from;
    if (!chat || !chat.endsWith("@g.us")) return reply("❌ This command works inside groups only.");

    const { admins, metadata } = await getAdmins(sock, chat);
    const senderIds = getAllSenderIds(m, sender);
    let isSenderAdmin = false;
    if (m?.isAdmin === true) isSenderAdmin = true;
    else { for (const id of senderIds) if (admins.has(id)) isSenderAdmin = true; }
    if (!isSenderAdmin && !isAnyOwner(sock, m, sender, config)) {
      return reply("⛔ Only group admins and bot owners can use this.");
    }
    if (!metadata) return reply("❌ Could not load group info. Try again.");

    // FIX: Bot admin - LID safe
    const botIds = new Set([digits(sock.user?.id), digits(sock.user?.lid)]);
    let isBotAdmin = false;
    for (const p of metadata.participants) {
      if (p.admin === "admin" || p.admin === "superadmin") {
        const pIds = getAllParticipantIds(p);
        for (const b of botIds) if (b && pIds.has(b)) isBotAdmin = true;
      }
    }
    if (!isBotAdmin) return reply("❌ Bot must be admin to kick members.");

    let days = 30;
    let confirm = false;
    for (const arg of args) {
      if (/^\d+$/.test(arg)) days = Math.min(parseInt(arg), 90);
      if (arg.toLowerCase() === "confirm") confirm = true;
    }
    if (days < 1) days = 1;

    const botId = digits(number);
    const activity = loadActivity(botId, chat);
    const exempt = loadExempt(botId, chat);
    const cutoff = Date.now() - days * 24 * 60 * 60 * 1000;

    const inactive = metadata.participants.filter(p => {
      const pIds = getAllParticipantIds(p);
      for (const b of botIds) if (b && pIds.has(b)) return false;
      if (p.admin === "admin" || p.admin === "superadmin") return false;
      // FIX: Exempt - check ALL IDs, not just p.id
      for (const id of pIds) if (exempt.includes(id)) return false;
      // FIX: Owner protection - never kick Paired/Main Owner even if inactive
      for (const id of pIds) if (isMainOwner(new Set([id]), config) || isPairedOwner(sock, new Set([id]))) return false;
      const last = getLastSeen(activity, p);
      return last < cutoff;
    }).sort((a, b) => getLastSeen(activity, a) - getLastSeen(activity, b));

    if (!inactive.length) {
      return reply(`┏━━━━━━━━━━━━━━━━━❍\n┃ 🔴 *KICK INACTIVE*\n┃\n┗━━━━━━━━━━━━━━━━━❍\n┃ ╼⟡ Everyone is active! No inactive members in last ${days} days.\n┃ ├╼⟡ Try: .kickinactive 14 for shorter period\n┗━━━━━━━━━━━━━━━━━❍`);
    }

    // SAFETY: Ask confirm first - so you no go kick 50 people by mistake
    if (!confirm) {
      const preview = inactive.slice(0, 10).map(p => `@${digits(p.id)} (${formatLastSeen(getLastSeen(activity, p))})`).join("\n┃ ├╼⟡ ");
      return reply(`⚠️ *KICK INACTIVE - CONFIRM*\n\n┏━━━━━━━━━━━━━━━━━❍\n┃ 🔴 Inactive: ${inactive.length} in last ${days}d\n┃ ├╼⟡ ${preview}${inactive.length > 10 ? `\n┃ ├╼⟡ ... +${inactive.length - 10} more` : ""}\n┃ ├╼⟡ Admins + Exempt + Owners skipped ✅\n┗━━━━━━━━━━━━━━━━━❍\n\nTo proceed, type:\n.kickinactive ${days} confirm`);
    }

    let kicked = 0; let failed = 0;
    for (const p of inactive) {
      try { await sock.groupParticipantsUpdate(chat, [p.id], "remove"); kicked++; } catch { failed++; }
      await new Promise(r => setTimeout(r, 1000));
    }
    return reply(`┏━━━━━━━━━━━━━━━━━❍\n┃ 🔴 *KICK INACTIVE*\n┃\n┗━━━━━━━━━━━━━━━━━❍\n┃✧ *${metadata.subject}*\n┃ ╼⟡ Inactive: ${inactive.length} in last ${days}d\n┃ ├╼⟡ Kicked: ${kicked}\n┃ ├╼⟡ Failed: ${failed}\n┃ ├╼⟡ Admins + Exempt skipped\n┗━━━━━━━━━━━━━━━━━❍`);
  }
};
