
const axios = require("axios");
const fs = require("fs");
const path = require("path");

const DB = path.join(process.cwd(), "database", "welcome.json");
const WELCOME_VIDEO = "https://files.catbox.moe/689iu4.mp4";

const attachedSockets = new WeakSet();

function loadDB() {
  try {
    if (fs.existsSync(DB)) {
      return JSON.parse(fs.readFileSync(DB, "utf8"));
    }
  } catch (e) {
    console.log("[WLC DB]", e.message);
  }
  return {};
}

function saveDB(db) {
  fs.mkdirSync(path.dirname(DB), { recursive: true });
  fs.writeFileSync(DB, JSON.stringify(db, null, 2));
}

function isOn(chat) {
  return loadDB()[chat] === true;
}

function normalizeJid(value) {
  return String(value || "").split(":")[0].toLowerCase();
}

function digits(value) {
  return normalizeJid(value).split("@")[0].replace(/\D/g, "");
}

function getParticipant(participants, jid) {
  const target = digits(jid);

  return participants.find(p => {
    const ids = [
      p.id,
      p.lid,
      p.phoneNumber,
      p.jid,
      p.pn
    ];

    return ids.some(id =>
      normalizeJid(id) === normalizeJid(jid) ||
      (target && digits(id) === target)
    );
  });
}

async function sendWelcome(sock, chat, jid) {
  try {
    const metadata = await sock.groupMetadata(chat);
    const participant = getParticipant(metadata.participants || [], jid);

    const userJid = participant?.id || jid;
    const user = digits(userJid);

    if (!user) {
      console.log("[WLC] Could not identify joining member.");
      return;
    }

    const groupName = metadata.subject || "Group";
    const members = metadata.participants.length;

    const caption =
`╭───〔 🎉 *W E L C O M E* 〕───╮
│
│ 👋 *@${user} joined...*
│
│ ✦ ──── ✦ ──── ✦
│
│ 🏠 *${groupName}*
│ 👥 *Members now:* ${members}
│ 🎉 *Welcome to the family...*
│
│ ✦ ──── ✦ ──── ✦
│
│ 📖 *Read group rules & enjoy!*
│ ✨ *Make yourself at home.*
│
╰───〔 🎉 *WELCOME TO THE GROUP* 〕───╯`;

    try {
      const response = await axios.get(WELCOME_VIDEO, {
        responseType: "arraybuffer",
        timeout: 20000,
        headers: { "User-Agent": "Mozilla/5.0" }
      });

      await sock.sendMessage(chat, {
        video: Buffer.from(response.data),
        caption,
        mentions: [userJid],
        gifPlayback: true,
        mimetype: "video/mp4"
      });
    } catch (error) {
      console.log("[WLC VIDEO] Video unavailable, sending text.");
      await sock.sendMessage(chat, {
        text: caption,
        mentions: [userJid]
      });
    }

    console.log(`[WLC SENT] @${user} in ${groupName}`);
  } catch (error) {
    console.log("[WLC ERROR]", error.message);
  }
}

// Automatic group join listener
async function onGroupUpdate(sock, update) {
  try {
    if (!update || !update.id || !Array.isArray(update.participants)) {
      return;
    }

    const chat = update.id;
    const action = String(update.action || "").toLowerCase();

    if (!chat.endsWith("@g.us")) return;
    if (action !== "add" && action !== "join") return;

    if (!isOn(chat)) {
      console.log(`[WLC SKIP] Welcome OFF in ${chat}`);
      return;
    }

    for (const jid of update.participants) {
      if (!jid) continue;

      // Ignore the bot itself.
      const botIds = [
        sock.user?.id,
        sock.user?.lid
      ].filter(Boolean);

      if (botIds.some(id =>
        normalizeJid(id) === normalizeJid(jid)
      )) continue;

      await new Promise(resolve => setTimeout(resolve, 800));

      if (!isOn(chat)) break;

      await sendWelcome(sock, chat, jid);
    }
  } catch (error) {
    console.log("[WLC EVENT ERROR]", error.message);
  }
}

// Attach once for each bot socket/session.
function attach(sock) {
  if (!sock?.ev || attachedSockets.has(sock)) return;

  attachedSockets.add(sock);

  sock.ev.on("group-participants.update", update => {
    onGroupUpdate(sock, update);
  });

  console.log("[WELCOME] Automatic listener attached ✅");
}

module.exports = {
  name: "welcome",
  aliases: ["wlc", "wel"],
  desc: "Automatic group welcome messages",
  category: "Group",
  ownerOnly: false,

  attach,
  attachEngine: attach,

  execute: async ({
    sock,
    m,
    args = [],
    from,
    sender,
    reply,
    isOwner
  }) => {
    if (!reply) {
      reply = text =>
        sock.sendMessage(from, { text }, { quoted: m });
    }

    if (!from?.endsWith("@g.us")) {
      return reply("❌ This command only works in groups.");
    }

    let metadata;

    try {
      metadata = await sock.groupMetadata(from);
    } catch {
      return reply("❌ Cannot retrieve group information.");
    }

    const senderIds = [
      sender,
      m?.sender,
      m?.key?.participant,
      m?.key?.participantAlt
    ].filter(Boolean);

    const admin = metadata.participants.some(p => {
      if (p.admin !== "admin" && p.admin !== "superadmin") {
        return false;
      }

      return senderIds.some(id =>
        normalizeJid(id) === normalizeJid(p.id) ||
        (digits(id) && digits(id) === digits(p.id)) ||
        (p.lid && normalizeJid(id) === normalizeJid(p.lid)) ||
        (p.phoneNumber && digits(id) === digits(p.phoneNumber))
      );
    });

    const botOwner = Boolean(
      isOwner || m?.isOwner || m?.key?.fromMe
    );

    if (!admin && !botOwner) {
      return reply("⛔ Only group admins can change welcome settings.");
    }

    const sub = String(args[0] || "status").toLowerCase();
    const db = loadDB();

    if (sub === "on") {
      db[from] = true;
      saveDB(db);
      attach(sock);

      return reply(
        "✅ *WELCOME ACTIVATED*\n\n" +
        "New member joins → automatic welcome video + message.\n\n" +
        "👋 The bot will welcome the next person who joins."
      );
    }

    if (sub === "off") {
      db[from] = false;
      saveDB(db);

      return reply("❌ *WELCOME DEACTIVATED*\n\nAutomatic welcome messages are now OFF.");
    }

    if (sub === "test") {
      if (!isOn(from)) {
        return reply("❌ Welcome is OFF. Use .welcome on first.");
      }

      await sendWelcome(sock, from, sender);
      return reply("✅ Welcome test sent.");
    }

    return reply(
      `🎉 *WELCOME SETTINGS*\n\n` +
      `Status: ${isOn(from) ? "ON ✅" : "OFF ❌"}\n\n` +
      `.welcome on\n` +
      `.welcome off\n` +
      `.welcome test`
    );
  }
};
