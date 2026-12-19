// Commands/botbio.js - .botbio My Bot - Owner Only
const fs = require("fs");
const path = require("path");

function digits(v) { return String(v || "").split(":")[0].replace(/\D/g, ""); }
const FILE = path.join("./database", "botsettings.json");

function load() {
  try { return JSON.parse(fs.readFileSync(FILE, "utf8")); }
  catch {
    return {
      prefix: ".", mode: "public", autoread: false, autostatus: false,
      autolike: false, autoreact: false, antibot: false, antilink: false,
      welcome: false, goodbye: false, botName: "KRONOS X MD",
      botBio: "KRONOS X MD - Multi Session Bot", ownerNumber: ""
    };
  }
}
function save(d) { fs.mkdirSync("./database", { recursive: true }); fs.writeFileSync(FILE, JSON.stringify(d, null, 2)); }
function syncToGlobal(db) {
  try {
    global.db = global.db || {}; global.db.settings = global.db.settings || {};
    if (db.botBio) global.db.settings.botBio = db.botBio;
    globalThis.botSettings = db;
  } catch {}
}
function getSenderIds(m, sender) {
  const s = new Set();
  const add = (v) => { const d = digits(v); if (d) s.add(d); };
  add(sender); add(m?.sender); add(m?.key?.participant); add(m?.key?.participantAlt); add(m?.key?.remoteJidAlt);
  return s;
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
  const ids = getSenderIds(m, sender);
  return isPairedOwner(sock, ids) || isMainOwner(ids, config);
}

module.exports = {
  name: "botbio",
  aliases: ["setbio", "setbotbio", "bio", "bioset"],
  desc: "Change bot bio",
  category: "Bot",
  ownerOnly: true,
  execute: async (a, b, c) => {
    let sock, m, args, from, sender, isOwner, config, reply;
    if (a && a.sock) { ({ sock, m, args = [], from, sender, isOwner, config, reply } = a); }
    else { sock = a; m = b; const ctx = c || {}; args = ctx.args || []; from = ctx.from || m?.chat || m?.from; sender = ctx.sender || m?.sender; isOwner = ctx.isOwner || m?.isOwner; config = ctx.config; reply = ctx.reply || m?.reply; }
    if (!reply) reply = async (txt) => await sock.sendMessage(from, { text: txt }, { quoted: m });
    if (!config) config = { mainOwner: [] };

    if (!isAnyOwner(sock, m, sender, config)) {
      return reply(`┏━━━━━━━━━━━━━━━━━❍\n┃💨  🔥 *OWNER ONLY* 🔥\n┗━━━━━━━━━━━━━━━━━❍\n┃✧ Only bot owner can change bot bio.\n┃ ╼⟡ 👑 You are not owner\n┗━━━━━━━━━━━━━━━━━❍`);
    }

    const db = load(); syncToGlobal(db);
    const value = args.join(" ");

    if (!value) {
      return reply(`┏━━━━━━━━━━━━━━━━━❍\n┃💨  🔥 *BOT BIO* 🔥\n┗━━━━━━━━━━━━━━━━━❍\n┃✧ *Current Bot Bio*\n┃ ╼⟡ Bio: *${db.botBio}*\n┃ ╼⟡ Change: .botbio My Bot\n┃ ╼⟡ Change: .setbio My Bot\n┗━━━━━━━━━━━━━━━━━❍`);
    }

    const old = db.botBio;
    db.botBio = value;
    save(db); syncToGlobal(db);
    try { await sock.updateProfileStatus(value); } catch {}

    return reply(`┏━━━━━━━━━━━━━━━━━❍\n┃💨  🔥 *BOT BIO CHANGED* 🔥\n┗━━━━━━━━━━━━━━━━━❍\n┃✧ *Bot Bio Updated*\n┃ ╼⟡ Old: ${old}\n┃ ╼⟡ New: *${value}*\n┃ ╼⟡ Applied live ✅\n┗━━━━━━━━━━━━━━━━━❍`);
  }
};
