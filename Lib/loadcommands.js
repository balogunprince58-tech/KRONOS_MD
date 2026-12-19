const fs = require("fs-extra");
const path = require("path");

let commands = new Map();

async function loadOneFile(filePath) {
  // FIX: Use dynamic import - works for BOTH require() and export default (ESM)
  // Add ?v= timestamp to bust cache on reload
  const importUrl = pathToFileURL(filePath).href + `?v=${Date.now()}`;
  const mod = await import(importUrl);
  // Support: module.exports = {...} OR export default {...} OR exports.xxx
  const cmd = mod.default || mod;
  return cmd;
}

// Node's pathToFileURL for Windows + Linux
function pathToFileURL(p) {
  const { pathToFileURL } = require("url");
  return pathToFileURL(p);
}

// Convert { commands: { video: fn, vmute: fn } } format -> individual commands
function registerCommandModule(cmd, file) {
  // FORMAT 1: { name, execute } - e.g. mute.js
  if (cmd.name && typeof cmd.execute === "function") {
    commands.set(cmd.name.toLowerCase(), cmd);
    if (Array.isArray(cmd.aliases)) {
      for (const a of cmd.aliases) commands.set(String(a).toLowerCase(), cmd);
    }
    console.log(`[CMD] Loaded .${cmd.name} from ${file}`);
    return;
  }

  // FORMAT 2: { category, commands: { video: fn, vmute: fn } } - e.g. videoediting.js, tools.js, ai.js
  if (cmd.commands && typeof cmd.commands === "object") {
    let count = 0;
    for (const [name, fn] of Object.entries(cmd.commands)) {
      if (typeof fn !== "function") continue;
      // Wrap it so sessionManager can call cmd.execute({ sock, m, ... })
      const wrapped = {
        name: name.toLowerCase(),
        category: cmd.category || "GENERAL",
        ownerOnly: cmd.ownerOnly || false,
        // Keep original onMessage if the module has one
        onMessage: cmd.onMessage,
        execute: async (ctx) => {
          // sessionManager passes { sock, m, args, ... } - old commands expect (sock, msg, args)
          // Support both: if fn expects 3 args, call fn(sock, m, args)
          // If fn is from ai/tools style, it already expects (sock, msg, args)
          return await fn(ctx.sock, ctx.m, ctx.args || []);
        }
      };
      commands.set(name.toLowerCase(), wrapped);
      count++;
    }
    console.log(`[CMD] Loaded ${count} commands from ${file} (${cmd.category || "GENERAL"})`);
    return;
  }

  // FORMAT 3: { name, commands: { ... } } with top-level name but no execute - handled above
  console.log(`[CMD] Skip ${file} - no name/execute or commands{} found`);
}

async function loadCommands() {
  commands.clear();
  const dir = path.join(__dirname, "..", "commands");
  await fs.ensureDir(dir);
  const files = (await fs.readdir(dir)).filter(f => f.endsWith(".js"));

  for (const file of files) {
    try {
      const filePath = path.join(dir, file);
      const cmd = await loadOneFile(filePath);
      registerCommandModule(cmd, file);
    } catch (e) {
      console.log(`[CMD] Failed ${file}: ${e.message}`);
    }
  }
  return commands;
}

function getCommand(name) {
  if (!name) return null;
  return commands.get(String(name).toLowerCase());
}

function getAllCommands() {
  // unique only
  return [...new Set(commands.values())];
}

module.exports = { loadCommands, getCommand, getAllCommands };
