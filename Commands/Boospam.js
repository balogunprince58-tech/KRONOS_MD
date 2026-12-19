// Commands/boomspam.js
// .boom + .spam + .hidetag
// ONLY BOT OWNER

const config = require("../config");

async function reply(sock, msg, text) {
  await sock.sendMessage(
    msg.key.remoteJid,
    { text },
    { quoted: msg }
  );
}

function cleanNum(jid) {
  return String(jid || "")
    .split("@")[0]
    .split(":")[0]
    .replace(/[^0-9]/g, "");
}

function isBotOwner(sock, msg) {
  if (msg.key.fromMe) return true;

  const sender = cleanNum(
    msg.key.participant || msg.key.remoteJid || ""
  );

  if (!sender) return false;

  if (sock?._sessionOwner &&
      cleanNum(sock._sessionOwner) === sender) return true;

  if (sock?._sessionId &&
      cleanNum(sock._sessionId) === sender) return true;

  if (sock?.user?.id &&
      cleanNum(sock.user.id) === sender) return true;

  return false;
}

async function doBoomSpam(sock, msg, args) {
  const jid = msg.key.remoteJid;

  if (!jid.endsWith("@g.us"))
    return reply(sock, msg, "❌ Use in group");

  if (!isBotOwner(sock, msg))
    return reply(sock, msg, "❌ Only Bot Owner can use this");

  const count = parseInt(args[0], 10);

  if (!Number.isInteger(count) || count < 1)
    return reply(sock, msg, "Usage:\n.boom 5 hello\n.spam 5 hello");

  // Safety limit
  if (count > 20)
    return reply(sock, msg, "❌ Maximum count is 20.");

  const text = args.slice(1).join(" ");

  if (!text)
    return reply(sock, msg, "Usage:\n.boom 5 hello\n.spam 5 hello");

  const meta = await sock.groupMetadata(jid);
  const mentions = meta.participants.map(p => p.id);

  // No artificial delay between messages
  for (let i = 0; i < count; i++) {
    await sock.sendMessage(jid, {
      text,
      mentions
    });
  }
}

async function doHidetag(sock, msg, args) {
  const jid = msg.key.remoteJid;

  if (!jid.endsWith("@g.us"))
    return reply(sock, msg, "❌ Use in group");

  if (!isBotOwner(sock, msg))
    return reply(sock, msg, "❌ Only Bot Owner can use .hidetag");

  const text = args.join(" ");

  if (!text)
    return reply(sock, msg, "Usage: .hidetag hello everyone");

  const meta = await sock.groupMetadata(jid);
  const mentions = meta.participants.map(p => p.id);

  await sock.sendMessage(jid, {
    text,
    mentions
  });
}

module.exports = {
  category: "BOOM / SPAM / HIDETAG",

  commands: {
    boom: async (sock, msg, args) =>
      doBoomSpam(sock, msg, args),

    spam: async (sock, msg, args) =>
      doBoomSpam(sock, msg, args),

    hidetag: async (sock, msg, args) =>
      doHidetag(sock, msg, args),

    htag: async (sock, msg, args) =>
      doHidetag(sock, msg, args),

    tagall: async (sock, msg, args) =>
      doHidetag(sock, msg, args)
  }
};

  
