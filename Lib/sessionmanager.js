const fs = require("fs-extra");
const path = require("path");
const pino = require("pino");
const config = require("../config");
const { loadCommands, getCommand, getAllCommands } = require("./loadCommands");
// AntiGroupStatus is handled directly in this sessionManager.
let antilink = null; try { antilink = require("../Commands/antilink"); } catch { console.log("⚠️ antilink.js missing - skipping"); }
loadCommands().catch(e => console.log("[CMD LOAD]", e.message));

let Baileys = null;
async function getBaileys() {
  if (Baileys) return Baileys;
  Baileys = await import("@whiskeysockets/baileys");
  return Baileys;
}

const sessions = new Map();
const SESSION_DIR = path.resolve(config.sessionDir || "./faceless_sessions");
const pairingCooldown = new Map();
const PAIRING_COOLDOWN_MS = 60 * 1000;
const RATE_LIMIT_WAIT_MS = 30 * 60 * 1000;
const reconnectAttempts = new Map();

function digits(v) { return String(v || "").split(":")[0].replace(/\D/g, ""); }

// ===== ANTIGROUPSTATUS HANDLER - Toxic style, Faceless branding =====
const AGS_DIR = path.join(__dirname, "..", "database");
const AGS_fmt = (msg) => `╭─❏ 「 ANTIGROUPSTATUS」\n│ ${msg}\n╰───────────────\n> ©𝐏𝐨𝐰𝐞𝐫𝐞𝐝 𝐁𝐲 𝐅𝐚𝐜𝐞𝐥𝐞𝐬𝐬`;
function AGS_load(botId){
  try{
    const f = path.join(AGS_DIR, `antigroupstatus_${digits(botId)}.json`);
    if(!fs.existsSync(f)) return {};
    return JSON.parse(fs.readFileSync(f,"utf8"));
  }catch{ return {}; }
}
function AGS_save(botId, d){
  fs.ensureDirSync(AGS_DIR);
  fs.writeFileSync(path.join(AGS_DIR, `antigroupstatus_${digits(botId)}.json`), JSON.stringify(d,null,2));
}
function AGS_unwrap(msg){
  if(!msg||typeof msg!=="object") return null;
  let cur=msg, d=0;
  while(cur && d<8){
    if(cur.ephemeralMessage?.message){ cur=cur.ephemeralMessage.message; d++; continue; }
    if(cur.viewOnceMessage?.message){ cur=cur.viewOnceMessage.message; d++; continue; }
    if(cur.viewOnceMessageV2?.message){ cur=cur.viewOnceMessageV2.message; d++; continue; }
    if(cur.editedMessage?.message){ cur=cur.editedMessage.message; d++; continue; }
    break;
  }
  return cur;
}
function AGS_isGroupStatus(m){
  if(!m) return false;
  if(m.isGroupStatus===true) return true;
  const inner = AGS_unwrap(m.message||{});
  if(!inner) return false;
  if(inner.groupStatusMessageV2 || inner.groupStatusMessage) return true;
  for(const k of Object.keys(inner)){
    const v=inner[k];
    if(v && typeof v==="object" && v.contextInfo?.isGroupStatus) return true;
  }
  return false;
}
async function AGS_isAdmin(sock, groupJid, senderJid){
  try{
    const meta = await sock.groupMetadata(groupJid);
    const s = digits(senderJid);
    const p = meta.participants.find(x => digits(x.id)===s || digits(x.phoneNumber)===s || digits(x.lid)===s);
    return !!(p && (p.admin==="admin" || p.admin==="superadmin"));
  }catch{ return false; }
}
async function handleAntiGroupStatus(sock, m){
  try{
    if(!m || m.key?.fromMe) return;
    if(!AGS_isGroupStatus(m)) return;
    const group = m.key?.remoteJid;
    if(!group || !group.endsWith("@g.us")) return;
    const botId = digits(sock?.sessionBotId || sock?.user?.id);
    if(!botId) return;
    const db = AGS_load(botId);
    const mode = db[group]?.mode || 'off';
    if(mode==='off') return;
    const senderJid = m.key?.participant || m.key?.remoteJid;
    if(await AGS_isAdmin(sock, group, senderJid)) return;
    if(!(await AGS_isAdmin(sock, group, sock.user?.id))) return;
    console.log(`[AGS] GroupStatus from ${senderJid} in ${group} mode=${mode}`);
    try{ await sock.sendMessage(group, { delete: m.key }, { groupStatus: true }); }
    catch(e){ try{ await sock.sendMessage(group, { delete: m.key }); }catch(e2){ console.log("[AGS] DELETE FAIL", e2.message); return; } }
    console.log(`[AGS] Deleted ✅`);
    const userNum = digits(senderJid);
    if(mode==='delete') return;
    if(mode==='warn'){
      db[group].warns = db[group].warns || {};
      db[group].warns[userNum] = (db[group].warns[userNum]||0)+1;
      AGS_save(botId, db);
      const warns = db[group].warns[userNum], limit = 3;
      if(warns >= limit){
        db[group].warns[userNum]=0; AGS_save(botId, db);
        await sock.sendMessage(group, { text: AGS_fmt(`@${userNum} reached ${limit} warns for posting group status. Kicking...`), mentions:[senderJid] });
        await sock.groupParticipantsUpdate(group, [senderJid], "remove");
      } else {
        await sock.sendMessage(group, { text: AGS_fmt(`⚠️ @${userNum} do not post group status! Warn ${warns}/${limit}`), mentions:[senderJid] });
      }
      return;
    }
    if(mode==='kick'){
      await sock.sendMessage(group, { text: AGS_fmt(`🚫 @${userNum} posted group status. Instant kick.`), mentions:[senderJid] });
      await sock.groupParticipantsUpdate(group, [senderJid], "remove");
    }
  }catch(e){ console.log("[AGS HANDLER]", e.message); }
}
// ===== END ANTIGROUPSTATUS HANDLER =====

// SESSIONS = sessions to auto-start on boot. NOT a whitelist.
// Anyone can link a new number, it is NOT required to be in this list.
// Example: SESSIONS=2348012345678,2348098765432,2348034567890
function getStartupSessions() {
  const listStr = process.env.SESSIONS || process.env.SESSION_NUMBERS || config.sessionNumbers || config.sessions || "";
  return String(listStr).split(",").map(s => s.replace(/[^0-9]/g, "").trim()).filter(Boolean);
}

function resolveSender(m, sock) {
  if (!m || !m.key) return null;
  const p = m.key.participant;
  const pAlt = m.key.participantAlt || m.key.participantPn;
  const r = m.key.remoteJid;
  const rAlt = m.key.remoteJidAlt;
  if (p) {
    if (String(p).endsWith("@lid") && pAlt) return pAlt;
    if (String(p).endsWith("@lid") && sock?._lidToJid?.get(p)) return sock._lidToJid.get(p);
    if (String(p).endsWith("@lid") && sock?._ownerLid === String(p)) return sock._sessionOwnerJid || sock._sessionOwner;
    return p;
  }
  if (r) {
    if (String(r).endsWith("@lid") && rAlt) return rAlt;
    if (String(r).endsWith("@lid") && sock?._lidToJid?.get(r)) return sock._lidToJid.get(r);
    return r;
  }
  return null;
}

function matchesOwner(sender, ownerStored, sock) {
  if (!sender || !ownerStored) return false;
  if (digits(sender) === digits(ownerStored)) return true;
  if (sock && sock._ownerLid && String(sender) === String(sock._ownerLid)) return true;
  if (sock && sock._ownerLid && digits(sock._ownerLid) === digits(sender)) return true;
  if (sock?._lidToJid) {
    const mapped = sock._lidToJid.get(String(sender));
    if (mapped && digits(mapped) === digits(ownerStored)) return true;
  }
  return false;
}

// Owner rule: Whoever linked THIS session = owner of THIS session.
// Session 1 owner CANNOT control Session 2. Each person controls his own session only.
function isSessionOwnerCheck(sender, sock, sessionNumber) {
  // 1. Session number itself
  if (digits(sender) === digits(sessionNumber)) return true;
  if (matchesOwner(sender, sessionNumber, sock)) return true;
  // 2. Real paired number for THIS session (sock.user.id / lid)
  if (sock?.user?.id && matchesOwner(sender, sock.user.id, sock)) return true;
  if (sock?.user?.lid && matchesOwner(sender, sock.user.lid, sock)) return true;
  // 3. Real botId saved on session (actual paired number, if different from requested)
  if (sock?.sessionBotId && digits(sender) === digits(sock.sessionBotId)) return true;
  return false;
}

function isSudoCheck(sender, botId, sock) {
  const sudo = loadSudo(botId);
  return sudo.some(n => matchesOwner(sender, n, sock) || digits(sender) === digits(n));
}

function loadMode(botId) {
  try {
    const f = path.join("./database", `mode_${digits(botId)}.json`);
    if (!fs.existsSync(f)) return "public";
    return JSON.parse(fs.readFileSync(f, "utf8")).mode || "public";
  } catch { return "public"; }
}

// Prefix PER SESSION - One person changes prefix, it does NOT change for another person
function loadPrefix(botId) {
  try {
    const f = path.join("./database", `prefix_${digits(botId)}.json`);
    if (fs.existsSync(f)) return JSON.parse(fs.readFileSync(f, "utf8")).prefix || config.prefix || ".";
  } catch {}
  return config.prefix || ".";
}

function loadSudo(botId) {
  try {
    const f = path.join("./database", `sudo_${digits(botId)}.json`);
    if (!fs.existsSync(f)) return [];
    return JSON.parse(fs.readFileSync(f, "utf8")).sudo || [];
  } catch { return []; }
}

function loadBanned(botId) {
  try {
    const f = path.join("./database", `banned.json`);
    if (fs.existsSync(f)) {
      const all = JSON.parse(fs.readFileSync(f, "utf8"));
      if (Array.isArray(all)) return all;
      return all[digits(botId)] || [];
    }
  } catch {}
  return [];
}

function getDisconnectCode(lastDisconnect) {
  const err = lastDisconnect?.error;
  if (!err) return "unknown";
  return err?.output?.statusCode || err?.data?.statusCode || err?.statusCode || err?.message || "unknown";
}

async function startBotForNumber(number) {
  number = String(number).replace(/[^0-9]/g, "").trim();
  if (!number) throw new Error("Invalid number");
  // NO whitelist check here. Anyone can link any number.

  if (sessions.has(number)) return sessions.get(number);

  const { default: makeWASocket, useMultiFileAuthState, DisconnectReason, Browsers, fetchLatestBaileysVersion, makeCacheableSignalKeyStore } = await getBaileys();

  await fs.ensureDir(SESSION_DIR);
  const sessionPath = path.join(SESSION_DIR, number);
  await fs.ensureDir(sessionPath);

  const { state, saveCreds } = await useMultiFileAuthState(sessionPath);
  const { version } = await fetchLatestBaileysVersion();

  const sock = makeWASocket({
    auth: { creds: state.creds, keys: makeCacheableSignalKeyStore(state.keys, pino({ level: "silent" })) },
    version,
    logger: pino({ level: "silent" }),
    printQRInTerminal: false,
    browser: Browsers.macOS("Chrome"),
    markOnlineOnConnect: true,
    syncFullHistory: false,
    connectTimeoutMs: 60000,
    keepAliveIntervalMs: 25000,
    retryRequestDelayMs: 2000,
    maxMsgRetryCount: 3,
    getMessage: async () => undefined,
  });

  // ✅ ADDED - Antilink engine, per-sock
  try { antilink?.attachEngine?.(sock, config); } catch(e) { console.log("[ANTILINK ATTACH]", e.message); }
  // ✅ ADDED - Antigroupstatus engine, per-sock (same pattern as antilink)
  try { antigroupstatus?.attachEngine?.(sock, config); } catch(e) { console.log("[AGS ATTACH]", e.message); }

  sock._lidToJid = new Map();
  sock._ownerLid = null;
  sock._sessionOwner = number;
  sock._sessionOwnerJid = number + "@s.whatsapp.net";
  sock.sessionBotId = digits(number);

  const session = {
    number, owner: number, botId: digits(number), sock, state,
    status: "connecting", pairingCode: null,
    connected: false, pairingRequested: false,
    ready: false, readyPromise: null, readyResolve: null
  };
  session.readyPromise = new Promise((res) => { session.readyResolve = res; });
  sessions.set(number, session);

  sock.ev.on("creds.update", saveCreds);

  sock.ev.on("connection.update", async (update) => {
    const { connection, lastDisconnect } = update;

    if (connection === "connecting") {
      session.status = "connecting";
      setTimeout(() => { if (!session.ready) { session.ready = true; session.readyResolve(); } }, 1500);
    }

    if (connection === "open") {
      session.status = "online";
      session.connected = true;
      session.ready = true;
      session.pairingCode = null;
      session.readyResolve();
      reconnectAttempts.set(number, 0);

      // ✅ ADDED - Re-attach after open, now sock.user.id exists so botId is correct
      try { antilink?.attachEngine?.(sock, config); } catch {}
      try { antigroupstatus?.attachEngine?.(sock, config); } catch {}

      if (sock.user?.id && String(sock.user.id).endsWith("@lid")) {
        sock._ownerLid = sock.user.id;
        if (sock.user?.jid) sock._sessionOwnerJid = sock.user.jid;
      } else if (sock.user?.id) {
        sock._sessionOwnerJid = sock.user.id;
      }

      // Real paired number becomes the botId / owner for THIS session
      const realBotId = digits(sock.user?.id || sock.user?.lid || number);
      if (realBotId) {
        session.botId = realBotId;
        session.owner = realBotId;
        sock.sessionBotId = realBotId;
        sock._sessionOwner = realBotId;
      }
      console.log(`[FACELESS] ${number} ONLINE ✅ as ${sock.user?.id} | Prefix: ${loadPrefix(session.botId)} | Mode: ${loadMode(session.botId)}`);
    }

    if (connection === "close") {
      const code = getDisconnectCode(lastDisconnect);
      const codeNum = lastDisconnect?.error?.output?.statusCode;
      console.log(`[FACELESS] ${number} closed, code: ${code} (${codeNum})`);

      if (!session.connected && !state.creds.registered) {
        session.connected = false;
        session.status = "waiting-pair";
        session.ready = false;
        session.pairingRequested = false;
        session.readyPromise = new Promise((res) => { session.readyResolve = res; });
        return;
      }

      const isLoggedOut = codeNum === DisconnectReason.loggedOut || code === "loggedOut" || String(code).includes("loggedOut");
      session.connected = false;
      session.status = isLoggedOut ? "loggedOut" : "offline";

      // loggedOut = keep folder, user can re-pair same folder. Do NOT delete folder.
      if (!isLoggedOut) {
        const attempts = (reconnectAttempts.get(number) || 0) + 1;
        reconnectAttempts.set(number, attempts);
        const delay = Math.min(5000 * attempts, 30000);
        console.log(`[FACELESS] ${number} reconnecting in ${delay}ms (attempt ${attempts})`);
        setTimeout(async () => {
          try {
            sessions.delete(number);
            await startBotForNumber(number).catch(e => console.log(`[RECONNECT FAIL ${number}]`, e.message));
          } catch {}
        }, delay);
      } else {
        console.log(`[FACELESS] ${number} LOGGED OUT - session folder kept, user can re-pair. NOT deleting.`);
        session.status = "loggedOut";
      }
    }
  });

  // Keep alive - prevent offline after minutes
  if (sock._keepAlive) clearInterval(sock._keepAlive);
  sock._keepAlive = setInterval(async () => {
    try { await sock.sendPresenceUpdate('available'); } catch {}
  }, 25000);

  sock.ev.on("connection.update", ({ connection }) => {
    if (connection === "close" && sock._keepAlive) { clearInterval(sock._keepAlive); sock._keepAlive = null; }
  });

  sock.ev.on("messages.upsert", async ({ messages }) => {
    try {
      for (const m of messages) {
        // ✅ ADDED - Antigroupstatus FIRST, before any filters (status@broadcast / no-message filters below would skip group status)
        try { await handleAntiGroupStatus(sock, m); } catch {}
        if (!m || !m.message) continue;
        const from = m.key.remoteJid;
        if (from === "status@broadcast") continue;

        if (m.key.participant && m.key.participantAlt) sock._lidToJid.set(m.key.participant, m.key.participantAlt);
        if (m.key.participant && m.key.participantPn) sock._lidToJid.set(m.key.participant, m.key.participantPn);
        if (m.key.remoteJid && m.key.remoteJidAlt) sock._lidToJid.set(m.key.remoteJid, m.key.remoteJidAlt);
        if (m.key.fromMe && m.key.participant && String(m.key.participant).endsWith("@lid")) sock._ownerLid = m.key.participant;

        const resolved = resolveSender(m, sock);
        const rawSender = m.key.participant || m.key.remoteJid || from;
        const sender = digits(resolved || rawSender);
        const senderJid = resolved || rawSender;

        // BotId for THIS session = real paired number, fallback to requested number
        const botId = digits(session.botId || sock.sessionBotId || number);

        // Owner = whoever linked THIS session. Not global, not other sessions.
        const isSessionOwner = isSessionOwnerCheck(senderJid, sock, botId) || isSessionOwnerCheck(rawSender, sock, botId) || isSessionOwnerCheck(senderJid, sock, number) || isSessionOwnerCheck(rawSender, sock, number);
        const isSudo = isSudoCheck(senderJid, botId, sock) || isSudoCheck(rawSender, botId, sock);
        const isOwner = isSessionOwner || isSudo;
        const isMainOwner = isSessionOwner;

        if (m.key.fromMe && !isOwner) continue;

        const text = m.message.conversation || m.message.extendedTextMessage?.text || m.message.imageMessage?.caption || m.message.videoMessage?.caption || "";

        try {
          if (from.endsWith("@g.us")) {
            const aFile = path.join("./database", `activity_${digits(botId)}.json`);
            let aDb = {};
            if (fs.existsSync(aFile)) aDb = JSON.parse(fs.readFileSync(aFile, "utf8"));
            if (!aDb[from]) aDb[from] = {};
            aDb[from][sender] = Date.now();
            await fs.ensureDir("./database");
            fs.writeFileSync(aFile, JSON.stringify(aDb, null, 2));
          }
        } catch {}

        // Per-session config - prefix / mode / owner for THIS session only
        const sessionConfig = { ...config, prefix: loadPrefix(botId), mainOwner: [botId], botId, sessionNumber: botId };

        for (const c of getAllCommands()) {
          if (typeof c.onMessage === "function") {
            try { await c.onMessage({ sock, m, from, sender, senderLid: rawSender, text, number: botId, isOwner, isSessionOwner, isMainOwner, config: sessionConfig }); } catch {}
          }
        }

        // Prefix PER SESSION
        const prefix = loadPrefix(botId);
        if (!text.startsWith(prefix)) continue;
        const args = text.slice(prefix.length).trim().split(/ +/);
        const cmdName = args.shift().toLowerCase();
        const cmd = getCommand(cmdName);
        if (!cmd) continue;

        const banned = loadBanned(botId).map(digits);
        if (banned.includes(sender) && !isSessionOwner) continue;

        const mode = loadMode(botId);
        if ((mode === "private" || mode === "self") && !isOwner) continue;

        if (cmd.ownerOnly && !isOwner) {
          await sock.sendMessage(from, { text: "🔐 Owner only." }, { quoted: m });
          continue;
        }

        const reply = (txt, opts = {}) => sock.sendMessage(from, { text: txt, ...opts }, { quoted: m });
        await cmd.execute({ sock, m, from, sender, senderLid: rawSender, senderJid, args, cmdName, text: args.join(" "), number: botId, isOwner, isSessionOwner, isMainOwner, isSudo, config: sessionConfig, reply });
      }
    } catch (e) { console.log("msg error:", e.message); }
  });

  return session;
}

async function getPairingCode(number) {
  number = String(number).replace(/[^0-9]/g, "").trim();
   // NO whitelist check here. Anyone can link any number.

  if (sessions.has(number)) return sessions.get(number);

  const { default: makeWASocket, useMultiFileAuthState, DisconnectReason, Browsers, fetchLatestBaileysVersion, makeCacheableSignalKeyStore } = await getBaileys();

  await fs.ensureDir(SESSION_DIR);
  const sessionPath = path.join(SESSION_DIR, number);
  await fs.ensureDir(sessionPath);

  const { state, saveCreds } = await useMultiFileAuthState(sessionPath);
  const { version } = await fetchLatestBaileysVersion();

  const sock = makeWASocket({
    auth: { creds: state.creds, keys: makeCacheableSignalKeyStore(state.keys, pino({ level: "silent" })) },
    version,
    logger: pino({ level: "silent" }),
    printQRInTerminal: false,
    browser: Browsers.macOS("Chrome"),
    markOnlineOnConnect: true,
    syncFullHistory: false,
    connectTimeoutMs: 60000,
    keepAliveIntervalMs: 25000,
    retryRequestDelayMs: 2000,
    maxMsgRetryCount: 3,
    getMessage: async () => undefined,
  });

  // ✅ ADDED - Antilink engine, per-sock
  try { antilink?.attachEngine?.(sock, config); } catch(e) { console.log("[ANTILINK ATTACH]", e.message); }
  // ✅ ADDED - Antigroupstatus engine, per-sock (same pattern as antilink)
  try { antigroupstatus?.attachEngine?.(sock, config); } catch(e) { console.log("[AGS ATTACH]", e.message); }

  sock._lidToJid = new Map();
  sock._ownerLi
