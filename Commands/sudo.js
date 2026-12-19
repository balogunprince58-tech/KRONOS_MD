const fs = require("fs");
const path = require("path");
function digits(v) { return String(v || "").split(":")[0].replace(/\D/g, ""); }
function getFile(botId) { return path.join("./database", `sudo_${digits(botId)}.json`); }
function load(botId) {
  try { if (fs.existsSync(getFile(botId))) return JSON.parse(fs.readFileSync(getFile(botId), "utf8")); } catch {}
  return { sudo: [] };
}
function save(botId, data) { fs.mkdirSync("./database", { recursive: true }); fs.writeFileSync(getFile(botId), JSON.stringify(data, null, 2)); }
function getSenderIds(m, sender) {
  const s = new Set();
  const add = (v) => { const d = digits(v); if (d) s.add(d); };
  add(sender); add(m?.sender); add(m?.key?.participant); add(m?.key?.participantAlt); add(m?.key?.remoteJidAlt);
  return s;
}
function isAnyOwner(sock, m, sender, config, isOwner) {
  if (m?.key?.fromMe || m?.fromMe) return true;
  if (isOwner) return true;
  const ids = getSenderIds(m, sender);
  if (sock?.user && (ids.has(digits(sock.user.id)) || (digits(sock.user.lid) && ids.has(digits(sock.user.lid))))) return true;
  const list = [...(config?.mainOwner || []), process.env.MAIN_OWNER || "", process.env.OWNER_NUMBER || ""].map(digits).filter(Boolean);
  for (const id of ids) if (list.includes(id)) return true;
  return false;
}
// Helper for connection.js: if (isSudo(sock, m, sender)) allow owner cmds
function isSudo(sock, m, sender) {
  const botId = digits(sock.user?.id);
  const db = load(botId);
  const ids = getSenderIds(m, sender);
  for (const id of ids) if (db.sudo.includes(id)) return true;
  return false;
}
module.exports = {
  name: "addsudo",
  aliases: ["desudo", "listsudo", "sudo"],
  desc: "Add / Remove / List sudo users - sudo can use owner commands",
  category: "Owner",
  ownerOnly: true,
  load, save, isSudo,
  execute: async (a, b, c) => {
    let sock, m, args, from, sender, isOwner, config, reply, cmdName;
    if (a && a.sock) { ({ sock, m, args = [], from, sender, isOwner, config, reply, cmdName } = a); }
    else { sock = a; m = b; const ctx = c || {}; args = ctx.args || []; from = ctx.from || m?.chat || m?.from; sender = ctx.sender || m?.sender; isOwner = ctx.isOwner || m?.isOwner; config = ctx.config; reply = ctx.reply || m?.reply; cmdName = ctx.cmdName; }
    if (!reply) reply = async (txt) => await sock.sendMessage(from, { text: txt }, { quoted: m });
    if (!config) config = { mainOwner: [] };
    if (!isAnyOwner(sock, m, sender, config, isOwner)) return reply("🔐 Owner only.");

    const botId = digits(sock.user?.id); // FIX: Bot ID, not sender number
    const db = load(botId);
    if (!Array.isArray(db.sudo)) db.sudo = [];

    // FIX: Detect used command from message text, NOT cmdName (loader no dey pass am)
    // m text like ".desudo @user" or ".sudo add @user"
    const rawText = m?.message?.conversation || m?.message?.extendedTextMessage?.text || m?.message?.imageMessage?.caption || m?.message?.videoMessage?.caption || "";
    const prefix = globalThis.botPrefix || ".";
    let used = (cmdName || "").toLowerCase();
    if (!used || used === "addsudo") {
      // Try parse from rawText
      const firstWord = rawText.trim().split(/\s+/)[0] || "";
      const clean = firstWord.replace(/^[.,!\/]/, "").toLowerCase();
      if (["addsudo", "desudo", "listsudo", "sudo"].includes(clean)) used = clean;
      else used = "addsudo";
    }

    // ===== LISTSUDO =====
    if (used === "listsudo") {
      if (!db.sudo.length) {
        return reply(`┏━━━━━━━━━━━━━━━━━❍\n┃ 👑 *SUDO LIST*\n┃\n┗━━━━━━━━━━━━━━━━━❍\n┃ ╼⟡ No sudo users yet.\n┃ ├╼⟡ Use: .addsudo @user\n┗━━━━━━━━━━━━━━━━━❍`);
      }
      const list = db.sudo.map((n, i) => `┃ ├╼⟡ ${i + 1}. @${n}`).join("\n");
      // FIX: Mentions - need real JIDs, try find in group
      let mentions = db.sudo.map(n => n + "@s.whatsapp.net");
      try {
        if (from?.endsWith("@g.us")) {
          const meta = await sock.groupMetadata(from);
          mentions = db.sudo.map(n => {
            const p = meta.participants.find(x => digits(x.id) === n || digits(x.lid) === n);
            return p?.id || (n + "@s.whatsapp.net");
          });
        }
      } catch {}
      return await sock.sendMessage(from, { text: `┏━━━━━━━━━━━━━━━━━❍\n┃ 👑 *SUDO LIST*\n┃\n┗━━━━━━━━━━━━━━━━━❍\n┃✧ *KRONOS X MD*\n┃ ╼⟡  🧸 Total Sudo: ${db.sudo.length}\n┗━━━━━━━━━━━━━━━━━❍\n${list}\n┗━━━━━━━━━━━━━━━━━❍`, mentions }, { quoted: m });
    }

    // Get target
    const ctx = m.message?.extendedTextMessage?.contextInfo || {};
    const getTarget = (argList) => {
      if (ctx?.participant) return digits(ctx.participant);
      if (ctx?.participantAlt) return digits(ctx.participantAlt);
      if (ctx?.mentionedJid?.length) return digits(ctx.mentionedJid[0]);
      if (argList?.[0]) return digits(argList[0]);
      return null;
    };
    let target = null;

    // .sudo add / .sudo del / .sudo list
    if (used === "sudo") {
      const sub = (args[0] || "list").toLowerCase();
      if (sub === "list") {
        if (!db.sudo.length) return reply("👑 No sudo users yet.");
        return reply(`👑 SUDO LIST (${db.sudo.length})\n\n${db.sudo.map((n, i) => `${i + 1}. @${n}`).join("\n")}`);
      }
      if (sub === "add" || sub === "del" || sub === "remove") {
        target = getTarget(args.slice(1));
        if (!target) return reply("❌ Usage: .sudo add @user / .sudo del @user");
        if (sub === "add") {
          if (db.sudo.includes(target)) return reply("⚠️ User is already sudo.");
          db.sudo.push(target); save(botId, db);
          return reply(`✅ Added sudo: @${target}`);
        } else {
          db.sudo = db.sudo.filter(x => x !== target); save(botId, db);
          return reply(`❌ Removed sudo: @${target}`);
        }
      }
      return reply("❌ Use: .sudo add @user, .sudo del @user, .sudo list");
    }

    target = getTarget(args);
    if (!target || target.length < 7) {
      return reply(`┏━━━━━━━━━━━━━━━━━❍\n┃ 👑 *SUDO*\n┃\n┗━━━━━━━━━━━━━━━━━❍\n┃ ╼⟡ Usage:\n┃ ├╼⟡ .addsudo @user\n┃ ├╼⟡ .addsudo 2348012345678\n┃ ├╼⟡ Reply + .addsudo\n┃ ├╼⟡ .desudo @user\n┃ ├╼⟡ .listsudo\n┗━━━━━━━━━━━━━━━━━❍`);
    }

    if (used === "addsudo") {
      // FIX: Crash safe
      const mainOwners = [...(config?.mainOwner || []), process.env.MAIN_OWNER || ""].map(digits);
      if (mainOwners.includes(target)) return reply("❌ That user is already Main Owner.");
      if (target === digits(sock.user?.id)) return reply("❌ Cannot add bot as sudo.");
      if (db.sudo.includes(target)) return reply(`⚠️ @${target} is already sudo.`);
      db.sudo.push(target);
      save(botId, db);
      return reply(`┏━━━━━━━━━━━━━━━━━❍\n┃ 👑 *SUDO ADDED*\n┃\n┗━━━━━━━━━━━━━━━━━❍\n┃✧ *KRONOS X MD*\n┃ ╼⟡  🧸 New sudo added\n┗━━━━━━━━━━━━━━━━━❍\n┃ ╼⟡ User: @${target}\n┃ ├╼⟡ Added by: @${digits(sender)}\n┃ ├╼⟡ Total Sudo: ${db.sudo.length}\n┃ ├╼⟡ Power: Can use owner commands\n┗━━━━━━━━━━━━━━━━━❍`);
    }
    if (used === "desudo") {
      if (!db.sudo.includes(target)) return reply(`⚠️ @${target} is not sudo.`);
      db.sudo = db.sudo.filter(x => x !== target);
      save(botId, db);
      return reply(`┏━━━━━━━━━━━━━━━━━❍\n┃ 👑 *SUDO REMOVED*\n┃\n┗━━━━━━━━━━━━━━━━━❍\n┃✧ *KRONOS X MD*\n┃ ╼⟡  🧸 Sudo removed\n┗━━━━━━━━━━━━━━━━━❍\n┃ ╼⟡ User: @${target}\n┃ ├╼⟡ Removed by: @${digits(sender)}\n┃ ├╼⟡ Total Sudo: ${db.sudo.length}\n┗━━━━━━━━━━━━━━━━━❍`);
    }
    return reply("❌ Unknown sudo cmd. Use .addsudo / .desudo / .listsudo / .sudo");
  }
};
