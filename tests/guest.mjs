// Boots a lab image in v86 under Node.js and drives the guest shell over the
// serial port -- the same console the web pages attach xterm.js to.
//
//   const guest = await bootGuest("sqlite")          // or "flask"
//   const r = await guest.sh("ls -l")                // shell command
//   const s = await guest.sql(".tables")             // a line at the sqlite> prompt

import path from "node:path";
import { fileURLToPath } from "node:url";
import { V86 } from "../build/libv86.mjs";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const p = (rel) => path.join(root, rel);

// Same as the pages (scripts/gen-pages.mjs → js/lab.js)
export const IMAGES = {
  sqlite: { memory: 128 },
  flask: { memory: 256 },
};

const BOOT_TIMEOUT_MS = 240_000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// The serial log is kept one byte per character; programs print UTF-8.
const utf8 = (bytes) => Buffer.from(bytes, "latin1").toString("utf8").replace(/\r/g, "");
const stripAnsi = (s) => s.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, "");

// labDir: start directory under /home/student (data-lab-dir on the pages).
export async function bootGuest(image, labDir = "") {
  const conf = IMAGES[image];
  if (!conf) throw new Error(`unknown image ${image}`);
  const emulator = new V86({
    wasm_path: p("build/v86.wasm"),
    memory_size: conf.memory * 1024 * 1024,
    vga_memory_size: 2 * 1024 * 1024,
    bios: { url: p("bios/seabios.bin") },
    vga_bios: { url: p("bios/vgabios.bin") },
    bzimage: { url: p("images/bzImage") },
    initrd: { url: p(`images/${image}/rootfs.cpio.gz`) },
    // Same command line and 9p filesystem as js/lab.js
    cmdline: "console=ttyS0 rdinit=/init loglevel=1" + (labDir ? " lab.dir=" + labDir : ""),
    filesystem: {
      basefs: p(`images/${image}/9p/fs.json`),
      baseurl: p(`images/${image}/9p/base`) + "/",
    },
    autostart: true,
  });

  let serial = "";
  emulator.add_listener("serial0-output-byte", (byte) => {
    const ch = String.fromCharCode(byte);
    serial += ch;
    if (process.env.VERBOSE) process.stdout.write(ch);
  });

  async function waitFor(needle, timeoutMs, from = 0) {
    const started = Date.now();
    for (;;) {
      const idx = serial.indexOf(needle, from);
      if (idx !== -1) return idx;
      if (Date.now() - started > timeoutMs) {
        const err = new Error(`timeout waiting for ${JSON.stringify(needle)}`);
        err.tail = serial.slice(-1500);
        throw err;
      }
      await sleep(25);
    }
  }

  // Keystrokes as UTF-8, like the page's TextEncoder.
  const send = (text) => emulator.serial_send_bytes(0, Buffer.from(text, "utf8"));

  // What the console waits at: "shell", "sqlite" (sqlite> ), "more" (   ...> ) or "busy".
  // The same test as js/lab.js promptState().
  function mode() {
    const tail = stripAnsi(utf8(serial.slice(-400)));
    if (/\n[\w-]+@[\w-]+:[^\n]*\$ $/.test(tail)) return "shell";
    if (/(^|\n)sqlite> $/.test(tail)) return "sqlite";
    if (/(^|\n)[ (x\d'"`/*[\]]{0,8}\.\.\.> $/.test(tail)) return "more";
    return "busy";
  }

  let seq = 0;
  // Runs one command line in the guest's interactive shell.
  // Returns { out, status }; on timeout sends Ctrl+C and returns timedOut.
  async function sh(cmd, timeoutMs = 30_000) {
    if (mode() === "sqlite") await sql(".quit");
    const marker = `__DONE_${++seq}__`;
    const from = serial.length;
    // "prog &; echo" is a syntax error, "prog & echo" is fine.
    // A multi-line command (a heredoc ends with its EOF line) gets the
    // marker on a line of its own.
    const sep = cmd.includes("\n") ? "\n" : /&\s*$/.test(cmd) ? " " : "; ";
    send(`${cmd}${sep}echo ${marker}$?\n`);
    try {
      // The tty echoes the command line (marker followed by "$?"); the real
      // marker is followed by the exit status digit.
      let idx;
      for (let at = from; ; at = idx + 1) {
        idx = await waitFor(marker, timeoutMs, at);
        await waitFor("\n", 5_000, idx);
        if (/\d/.test(serial[idx + marker.length])) break;
      }
      const status = parseInt(serial.slice(idx + marker.length), 10);
      const echoEnd = serial.indexOf("\n", from) + 1;
      await waitIdle(10_000);
      return { out: utf8(serial.slice(echoEnd, idx)), status, timedOut: false };
    } catch (err) {
      emulator.serial0_send("\x03");
      await sleep(500);
      emulator.serial0_send("\x03\n");
      await sleep(1000);
      return { out: utf8(serial.slice(from)), status: -1, timedOut: true };
    }
  }

  // Waits until the console is back at a prompt and quiet for a moment.
  async function waitIdle(timeoutMs, want = ["shell", "sqlite", "more"]) {
    const started = Date.now();
    let len = -1;
    let still = 0;
    for (;;) {
      if (serial.length === len && want.includes(mode())) {
        if (++still >= 6) return true;       // ~150 ms without output
      } else {
        still = 0;
        len = serial.length;
      }
      if (Date.now() - started > timeoutMs) return false;
      await sleep(25);
    }
  }

  // Types one line (or several) at the sqlite> prompt, opening the shell
  // with "sqlite3 <db>" first when the console is at the shell prompt --
  // what the page's ▶ button does.  Returns { out, timedOut }.
  async function sql(text, { db = "madang.db", timeoutMs = 30_000 } = {}) {
    if (mode() === "shell") {
      send(`sqlite3 ${db}\n`);
      if (!(await waitIdle(15_000, ["sqlite"]))) throw new Error("sqlite3 did not start:\n" + utf8(serial.slice(-800)));
    }
    const from = serial.length;
    send(text + "\n");
    const done = text.trim() === ".quit" ? ["shell"] : ["sqlite", "more"];
    const ok = await waitIdle(timeoutMs, done);
    if (!ok) {
      emulator.serial0_send("\x03");
      await sleep(500);
    }
    return { out: stripAnsi(utf8(serial.slice(from))), timedOut: !ok };
  }

  const t0 = Date.now();
  await waitFor("Lab -- ", BOOT_TIMEOUT_MS);
  await waitIdle(10_000, ["shell"]);
  const bootSeconds = (Date.now() - t0) / 1000;

  return {
    emulator,
    sh,
    sql,
    send,
    mode,
    waitIdle,
    // Waits for text printed after `from` (a position from serialLength()).
    // The log holds raw bytes, so a UTF-8 needle is matched as its bytes.
    waitFor: (needle, timeoutMs = 30_000, from = 0) =>
      waitFor(Buffer.from(needle, "utf8").toString("latin1"), timeoutMs, from),
    serialLength: () => serial.length,
    output: (from = 0) => utf8(serial.slice(from)),
    bootSeconds,
    createFile: (name, data) => emulator.create_file(name, data),
    readFile: (name) => emulator.read_file(name),
    destroy: () => emulator.destroy(),
  };
}
