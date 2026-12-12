// Makes the PostgreSQL data directory the labs start from: the madang
// bookstore database with PostGIS and the GIS tables (data/madang_pg.sql,
// data/gis.sql), on a server configured with data/pg-lab.conf.
//
//   node scripts/pg-bake.mjs <image dir> <out.tar> <conf> [<sql> ...]
//
// <image dir> holds rootfs.cpio.gz and 9p/ (fs.json, base/) of the
// PostgreSQL image before the data directory exists.  The files -- the
// settings that go at the end of postgresql.conf, then the SQL scripts, run in
// that order on the madang database -- are copied in through the 9p share
// (/mnt/host/bake), and the stopped data directory comes back the same way,
// as a tar of "pgdata" (what "pg start" unpacks into the student's home).
//
// The image is booted in v86 under Node.js, driven over the serial console
// like tests/guest.mjs does, because initdb takes 90 seconds inside it and
// the i386 binaries do not run on the build machine.  scripts/build-images.py
// calls this once and keeps the result (.cache/pgdata-<key>.tar).

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { V86 } from "../build/libv86.mjs";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const [imageDir, out, conf, ...scripts] = process.argv.slice(2);
if (!out || !conf) {
  console.error("usage: node scripts/pg-bake.mjs <image dir> <out.tar> <conf> [<sql> ...]");
  process.exit(2);
}
const share = "/mnt/host/bake";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const seconds = () => new Date().toISOString().slice(11, 19);

const emulator = new V86({
  wasm_path: path.join(ROOT, "build/v86.wasm"),
  memory_size: 256 * 1024 * 1024,
  vga_memory_size: 2 * 1024 * 1024,
  bios: { url: path.join(ROOT, "bios/seabios.bin") },
  vga_bios: { url: path.join(ROOT, "bios/vgabios.bin") },
  bzimage: { url: path.join(ROOT, "images/bzImage") },
  initrd: { url: path.join(imageDir, "rootfs.cpio.gz") },
  cmdline: "console=ttyS0 rdinit=/init loglevel=1",
  filesystem: {
    basefs: path.join(imageDir, "9p/fs.json"),
    baseurl: path.join(imageDir, "9p/base") + "/",
  },
  autostart: true,
});

let serial = "";
emulator.add_listener("serial0-output-byte", (byte) => {
  serial += String.fromCharCode(byte);
  if (process.env.VERBOSE) process.stdout.write(String.fromCharCode(byte));
});
const utf8 = (bytes) => Buffer.from(bytes, "latin1").toString("utf8").replace(/\r/g, "");
const stripAnsi = (s) => s.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, "");
const send = (text) => emulator.serial_send_bytes(0, Buffer.from(text, "utf8"));

function fail(msg) {
  console.error(`${msg}\n--- console tail ---\n${utf8(serial.slice(-3000))}`);
  emulator.destroy();
  process.exit(1);
}

async function waitFor(needle, timeoutMs, from = 0) {
  const started = Date.now();
  for (;;) {
    const idx = serial.indexOf(needle, from);
    if (idx !== -1) return idx;
    if (Date.now() - started > timeoutMs) fail(`timeout waiting for ${JSON.stringify(needle)}`);
    await sleep(25);
  }
}

function mode() {                 // the same tests as tests/guest.mjs
  const tail = stripAnsi(utf8(serial.slice(-400)));
  if (/\n[\w-]+@[\w-]+:[^\n]*\$ $/.test(tail)) return "shell";
  if (/(^|\n)[\w$]+=[#>] $/.test(tail)) return "psql";
  return "busy";
}

async function waitIdle(timeoutMs) {
  const started = Date.now();
  let len = -1;
  let still = 0;
  for (;;) {
    if (serial.length === len && mode() === "shell") {
      if (++still >= 6) return true;        // ~150 ms without output
    } else {
      still = 0;
      len = serial.length;
    }
    if (Date.now() - started > timeoutMs) return false;
    await sleep(25);
  }
}

// One command line in the guest's shell: { out, status }.
let seq = 0;
async function sh(cmd, timeoutMs = 60_000) {
  const marker = `__DONE_${++seq}__`;
  const from = serial.length;
  send(`${cmd}; echo ${marker}$?\n`);
  try {
    let idx;
    for (let at = from; ; at = idx + 1) {
      idx = await waitFor(marker, timeoutMs, at);
      await waitFor("\n", 10_000, idx);
      if (/\d/.test(serial[idx + marker.length])) break;      // not the echoed command
    }
    const status = parseInt(serial.slice(idx + marker.length), 10);
    const echoEnd = serial.indexOf("\n", from) + 1;
    await waitIdle(10_000);
    return { out: utf8(serial.slice(echoEnd, idx)), status };
  } catch (err) {
    fail(`the command did not finish: ${cmd.slice(0, 80)}\n${err.message}`);
  }
}

const steps = [
  ["initdb -D pgdata --wal-segsize=1 --no-data-checksums -A trust -U student --encoding=UTF8 "
   + "--locale=C > initdb.log 2>&1 || { tail -n 20 initdb.log; false; }", 600_000, "initdb"],
  [`cat ${share}/${conf} >> pgdata/postgresql.conf`, 30_000, "postgresql.conf"],
  ["pg_ctl -D pgdata -l pg.log -w start", 120_000, "server start"],
  ["createdb madang", 60_000, "createdb madang"],
  ...scripts.map((s) => [`psql -d madang -v ON_ERROR_STOP=1 -q -f ${share}/${s}`, 900_000, s]),
  ["psql -d madang -v ON_ERROR_STOP=1 -q -c 'VACUUM (ANALYZE)'", 300_000, "VACUUM ANALYZE"],
  ["psql -d madang -At -c \"select 'books: ' || count(*) from book\" -c \"select 'branches: ' || count(*) "
   + "from branch\" -c \"select 'stations: ' || count(*) from station\" -c \"select 'postgis: ' "
   + "|| extversion from pg_extension where extname = 'postgis'\"", 120_000, "check"],
  ["pg_ctl -D pgdata -w stop -m fast", 120_000, "server stop"],
  [`tar -cf ${share}/pgdata.tar pgdata`, 300_000, "tar"],
];

const t0 = Date.now();
await waitFor("Lab -- ", 300_000);
await waitIdle(10_000);
console.log(`${seconds()} booted in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
// The share's folder is made by the guest, as the pages' do for their bridge files.
if ((await sh("mkdir -p /mnt/host/bake")).status !== 0) fail("cannot make /mnt/host/bake (no 9p share?)");
for (const name of [conf, ...scripts]) {
  emulator.create_file(`/host/bake/${name}`, new Uint8Array(fs.readFileSync(name)));
}
for (const [cmd, timeoutMs, name] of steps) {
  const t = Date.now();
  const r = await sh(cmd, timeoutMs);
  console.log(`${seconds()} ${name}: ${((Date.now() - t) / 1000).toFixed(1)} s${r.out.trim() ? `\n${r.out.trim()}` : ""}`);
  if (r.status !== 0) fail(`${name} failed (exit ${r.status})`);
}
const tar = await emulator.read_file("/host/bake/pgdata.tar");
if (!tar) fail("pgdata.tar did not come back through the share");
fs.writeFileSync(out, Buffer.from(tar));
console.log(`${seconds()} ${out}: ${(tar.length / 2**20).toFixed(1)} MB`);
emulator.destroy();
