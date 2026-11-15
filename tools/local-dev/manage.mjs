// macOS development services, independent of the terminal that starts them.
// Uses existing runtimes/scripts; never creates tables or changes user data.
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFile, chmod, mkdir, writeFile } from "node:fs/promises";
import { request } from "node:http";
import { createConnection } from "node:net";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const execute = promisify(execFile);
const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const runtime = join(root, "application-backend/.local-data/dev-services");
const domain = `gui/${process.getuid?.()}`;
const prefix = `vn.lingualive.local.${createHash("sha256").update(root).digest("hex").slice(0, 10)}`;
const jobs = [
  { name: "db", port: 8000, script: "dev-db" },
  { name: "ocr-ja", port: 8080, script: "dev-ocr", health: "/health", language: "ja" },
  { name: "ocr-zh", port: 8083, script: "dev-ocr-zh", health: "/health", language: "zh" },
  { name: "api", port: 8081, script: "dev-local-api", health: "/health/live" },
  { name: "web", port: 8443, health: "/" },
].map(job => ({ ...job, label: `${prefix}.${job.name}`, log: join(runtime, `${job.name}.log`) }));
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const escapeXml = value => String(value).replace(/[<>&"']/g, c => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&apos;" })[c]);

async function launchctl(...args) {
  return execute("/bin/launchctl", args, { timeout: 10000, maxBuffer: 1024 * 1024 });
}

async function inspect(job) {
  try {
    const { stdout } = await launchctl("print", `${domain}/${job.label}`);
    const pid = stdout.match(/^\s*pid = (\d+)/m);
    const lastExit = stdout.match(/^\s*last exit code = (\d+)/m);
    return { loaded: true, pid: pid ? Number(pid[1]) : null, last_exit: lastExit ? Number(lastExit[1]) : null };
  } catch (error) {
    // Missing jobs are normal. Permission/domain errors must not look stopped.
    if (/Could not find service|Could not find specified service/i.test(error.stderr || "")) return { loaded: false, pid: null, last_exit: null };
    throw new Error(`Cannot inspect ${job.name}: ${error.stderr?.trim() || error.message}`);
  }
}

function portOpen(port) {
  return new Promise(resolve => {
    const socket = createConnection({ host: "127.0.0.1", port });
    const finish = open => { socket.destroy(); resolve(open); };
    socket.setTimeout(1000);
    socket.once("connect", () => finish(true));
    socket.once("error", () => finish(false));
    socket.once("timeout", () => finish(false));
  });
}

function healthy(job) {
  if (!job.health) return portOpen(job.port);
  return new Promise(resolve => {
    const req = request({ hostname: "127.0.0.1", port: job.port, path: job.health, timeout: 1500 }, response => {
      let text = "";
      response.on("data", chunk => {
        text += chunk;
        if (text.length > 65536) req.destroy(new Error("Health response too large"));
      });
      response.once("error", () => resolve(false));
      response.once("end", () => {
        if (response.statusCode !== 200) return resolve(false);
        if (job.name === "web") return resolve(text.includes('id="root"'));
        try {
          const data = JSON.parse(text);
          resolve(job.language ? data.ready === true && data.languages?.includes(job.language) : data.data?.status === "alive");
        } catch { resolve(false); }
      });
    });
    req.once("timeout", () => req.destroy(new Error("Health timeout")));
    req.once("error", () => resolve(false));
    req.end();
  });
}

function plist(job) {
  const args = job.script ? ["/bin/sh", join(root, "scripts", job.script)] : [process.execPath, join(root, "node_modules/vite/bin/vite.js"), "--host", "127.0.0.1", "--port", "8443", "--strictPort"];
  // DB gets one launch only: startup failure/timeout requires diagnosis, not retries.
  const keepAlive = job.name === "db" ? "<false/>" : "<dict><key>SuccessfulExit</key><false/></dict>";
  const path = [dirname(process.execPath), "/opt/homebrew/bin", "/usr/local/bin", "/usr/bin", "/bin", "/usr/sbin", "/sbin"].join(":");
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>Label</key><string>${job.label}</string>
<key>ProgramArguments</key><array>${args.map(arg => `<string>${escapeXml(arg)}</string>`).join("")}</array>
<key>WorkingDirectory</key><string>${escapeXml(root)}</string>
<key>EnvironmentVariables</key><dict><key>PATH</key><string>${escapeXml(path)}</string></dict>
<key>RunAtLoad</key><true/>
<key>KeepAlive</key>${keepAlive}
<key>ThrottleInterval</key><integer>10</integer>
<key>ExitTimeOut</key><integer>30</integer>
<key>Umask</key><integer>63</integer>
<key>StandardOutPath</key><string>${escapeXml(job.log)}</string>
<key>StandardErrorPath</key><string>${escapeXml(job.log)}</string>
</dict></plist>\n`;
}

async function waitReady(job) {
  const deadline = Date.now() + 30000;
  while (Date.now() < deadline) {
    const state = await inspect(job);
    if (state.pid && await healthy(job)) return state.pid;
    if (!state.loaded || (job.name === "db" && !state.pid && state.last_exit !== null)) {
      throw new Error(`${job.name} exited. Diagnose ${job.log} before another launch.`);
    }
    await delay(400);
  }
  throw new Error(`${job.name}: startup UNCONFIRMED after 30s. Job is left intact; no relaunch. Inspect ${job.log} and run status.`);
}

async function start() {
  // Inspect all ports before changing anything; never replace an existing server.
  for (const job of jobs) {
    if (!(await inspect(job)).loaded && await portOpen(job.port)) {
      throw new Error(`Port ${job.port} is in use outside this manager. No process was stopped; inspect that service first.`);
    }
  }
  await mkdir(runtime, { recursive: true, mode: 0o700 });
  await chmod(runtime, 0o700);
  for (const job of jobs) {
    const state = await inspect(job);
    if (!state.loaded) {
      await appendFile(job.log, `\n[dev-local ${new Date().toISOString()}] start ${job.name}\n`, { mode: 0o600 });
      await chmod(job.log, 0o600);
      const file = join(runtime, `${job.name}.plist`);
      await writeFile(file, plist(job), { mode: 0o600 });
      await execute("/usr/bin/plutil", ["-lint", file]);
      await launchctl("bootstrap", domain, file);
    } else if (job.name === "db" && !state.pid) {
      throw new Error(`DB is registered but not running. Inspect ${job.log}; start does not retry a failed DB launch.`);
    }
    const pid = await waitReady(job);
    if (job.name === "db") {
      // Read-only storage health, using the real adapter; never init/reset/seed.
      const { stdout } = await execute("/bin/sh", [join(root, "scripts/db-admin"), "check"], { cwd: root, timeout: 10000 });
      const health = JSON.parse(stdout);
      if (health.database !== "ready" || health.object_storage !== "ready") throw new Error("Existing storage is not ready. No init/reset was performed.");
    }
    console.log(`${job.name.padEnd(7)} ready  port=${job.port} pid=${pid}`);
  }
  console.log("http://127.0.0.1:8443/ — managed by macOS launchd");
}

async function status() {
  const states = await Promise.all(jobs.map(async job => {
    const state = await inspect(job);
    const ready = Boolean(state.pid) && await healthy(job);
    return { service: job.name, port: job.port, ...state, ready, log: job.log };
  }));
  console.log(JSON.stringify({ manager: "macOS launchd", services: states }, null, 2));
  if (!states.every(state => state.ready)) process.exitCode = 1;
}

async function stop() {
  // Remove only this checkout's registered jobs; never kill by port or PID file.
  for (const job of [...jobs].reverse()) {
    if (!(await inspect(job)).loaded) continue;
    await launchctl("bootout", `${domain}/${job.label}`);
    const deadline = Date.now() + 35000;
    while (await portOpen(job.port)) {
      if (Date.now() > deadline) throw new Error(`${job.name}: port still in use after stop. No other process was killed.`);
      await delay(250);
    }
    console.log(`${job.name} stopped`);
  }
}

try {
  if (process.platform !== "darwin") throw new Error("This manager uses macOS launchd. Other platforms can use the existing per-service scripts.");
  const action = process.argv[2] || "status";
  if (process.argv.length > 3 || !["start", "status", "stop", "logs"].includes(action)) throw new Error("Usage: ./scripts/dev-local start|status|stop|logs");
  if (action === "start") await start();
  if (action === "status") await status();
  if (action === "stop") await stop();
  if (action === "logs") console.log(jobs.map(job => `${job.name}: ${job.log}`).join("\n"));
} catch (error) {
  console.error(`dev-local: ${error.message}`);
  process.exitCode = 1;
}
