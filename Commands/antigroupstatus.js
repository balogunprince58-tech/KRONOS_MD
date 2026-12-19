const fs = require("fs");
const path = require("path");

const DIR = path.join(__dirname, "..", "database");

function digits(v) {
    return String(v || "").split(":")[0].replace(/\D/g, "");
}

function getFile(botId) {
    return path.join(DIR, `antigroupstatus_${digits(botId)}.json`);
}

function load(botId) {
    try {
        const file = getFile(botId);
        if (!fs.existsSync(file)) return {};
        return JSON.parse(fs.readFileSync(file, "utf8"));
    } catch {
        return {};
    }
}

function save(botId, data) {
    fs.mkdirSync(DIR, { recursive: true });
    fs.writeFileSync(getFile(botId), JSON.stringify(data, null, 2));
}

function fmt(msg) {
    return `╭─❏ 「 ANTIGROUPSTATUS」
│ ${msg}
╰───────────────
> ©𝐏𝐨𝐰𝐞𝐫𝐞𝐝 𝐁𝐲 𝐅𝐚𝐜𝐞𝐥𝐞𝐬𝐬`;
}

const validModes = ["off", "warn", "kick", "delete"];

function resolveBotId(sock, extra = {}) {
    return (
        digits(sock?.sessionBotId) ||
        digits(extra.botId) ||
        digits(extra.number) ||
        digits(extra.config?.botId) ||
        digits(sock?.user?.id)
    );
}

async function isGroupAdmin(sock, group, senderJid) {
    try {
        const metadata = await sock.groupMetadata(group);
        const senderNumber = digits(senderJid);

        const participant = metadata.participants.find(p =>
            p.id === senderJid ||
            p.phoneNumber === senderJid ||
            p.lid === senderJid ||
            digits(p.id) === senderNumber ||
            digits(p.phoneNumber) === senderNumber ||
            digits(p.lid) === senderNumber
        );

        return !!(
            participant &&
            ["admin", "superadmin"].includes(participant.admin)
        );
    } catch {
        return false;
    }
}

module.exports = {
    name: "antigroupstatus",
    aliases: [
        "antigcstatus",
        "ags",
        "nogroupstatus",
        "blockgcstatus"
    ],

    description: "Protect groups against unwanted Group Status updates.",

    execute: async ({
        sock,
        m,
        from,
        sender,
        senderJid,
        args,
        number,
        botId,
        isOwner,
        isSessionOwner,
        config,
        reply,
        prefix
    }) => {
        try {
            const chat = from || m?.key?.remoteJid;
            const pfx = prefix || ".";

            if (!chat?.endsWith("@g.us")) {
                return reply(fmt("This command is for groups only."));
            }

            const myBotId = resolveBotId(sock, {
                botId,
                number,
                config
            });

            if (!myBotId) {
                return reply(fmt("Bot identity unavailable."));
            }

            // Only group admins and this session's owner can configure it.
            const owner = !!(isOwner || isSessionOwner);

            if (!owner && !(await isGroupAdmin(sock, chat, senderJid))) {
                return reply(fmt("Only group admins or the bot owner can use this command."));
            }

            const db = load(myBotId);
            const current = db[chat]?.mode || "off";
            const val = String(args?.[0] || "").toLowerCase();

            const normalised =
                ["on", "enable", "enabled", "activate", "true", "1", "yes"].includes(val)
                    ? "delete"
                    : ["disable", "disabled", "deactivate", "false", "0", "no", "stop"].includes(val)
                        ? "off"
                        : val;

            if (!normalised) {
                const modeLabel = {
                    warn: "WARN ⚠️",
                    kick: "KICK 🚫",
                    delete: "DELETE 🗑️",
                    off: "OFF ❌"
                }[current] || "OFF ❌";

                return reply(fmt(
                    `Status: *${modeLabel}*

│ Usage:
│ *${pfx}antigroupstatus on*
│ *${pfx}antigroupstatus delete*
│ *${pfx}antigroupstatus warn*
│ *${pfx}antigroupstatus kick*
│ *${pfx}antigroupstatus off*
│ *${pfx}antigroupstatus status*

│ DELETE: Delete only.
│ WARN: Warn members.
│ KICK: Kick offending members.
│ OFF: Disable protection.`
                ));
            }

            if (normalised === "status") {
                return reply(fmt(`Current mode: *${current.toUpperCase()}*`));
            }

            if (!validModes.includes(normalised)) {
                return reply(fmt(
                    `Invalid option: *${val}*
│ Use: on, delete, warn, kick, or off.`
                ));
            }

            if (current === normalised) {
                return reply(fmt(
                    `AntiGroupStatus is already *${normalised.toUpperCase()}*.`
                ));
            }

            db[chat] = {
                ...(db[chat] || {}),
                mode: normalised,
                enabled: normalised !== "off"
            };

            save(myBotId, db);

            const descriptions = {
                off: "AntiGroupStatus DISABLED ❌\n│ Group protection is off.",
                delete: "AntiGroupStatus DELETE 🗑️\n│ Delete-only mode selected.",
                warn: "AntiGroupStatus WARN ⚠️\n│ Warning mode selected.",
                kick: "AntiGroupStatus KICK 🚫\n│ Kick mode selected."
            };

            return reply(fmt(descriptions[normalised]));

        } catch (error) {
            console.error("[AGS COMMAND]", error);
            return reply(fmt("Command failed. Check the bot logs."));
        }
    }
};

      
