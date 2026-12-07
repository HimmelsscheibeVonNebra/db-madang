// Headless checks of the guest images beyond the example steps:
// the environment, file exchange with the page, the folder sync used for
// VS Code (lab-sync), the Flask app preview bridge (web) and the PostgreSQL
// server with the psql prompts js/lab.js reads.
//
//   node tests/env-test.mjs [sqlite|flask|postgresql]   (VERBOSE=1 shows the console)
//
// The page side is played here with emulator.create_file / read_file, the
// same calls js/lab.js makes.

import { bootGuest } from "./guest.mjs";

let failures = 0;
function check(name, ok, detail = "") {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}`);
  if (!ok) {
    failures++;
    if (detail) console.log(String(detail).trim().split("\n").map((l) => "      " + l).join("\n"));
  }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const enc = new TextEncoder();
const dec = new TextDecoder();

// What js/lab.js writes for a folder: blobs first, then the index.
async function syncFolder(guest, files, mtime) {
  const lines = [];
  for (const [i, [path, text]] of files.entries()) {
    const data = enc.encode(text);
    await guest.createFile(`/host/.sync/f${i + 1}`, data);
    lines.push(`${i + 1} ${mtime}.${data.length} ${path}`);
  }
  await guest.createFile("/host/.sync/index", enc.encode(lines.join("\n") + "\n"));
}
async function waitAck(guest, before, ms = 10_000) {
  for (const until = Date.now() + ms; Date.now() < until; await sleep(250)) {
    try {
      const ack = dec.decode(await guest.readFile("/host/.sync/ack")).trim();
      if (ack !== before) return ack;
    } catch (e) { /* not yet */ }
  }
  return null;
}
const readAck = async (guest) => {
  try { return dec.decode(await guest.readFile("/host/.sync/ack")).trim(); } catch (e) { return null; }
};

async function testSync(guest) {
  let ack = await readAck(guest);
  await syncFolder(guest, [["a.sql", "SELECT 'synced' AS v;\n"], ["sub dir/q.sql", "SELECT 2;\n"]], 1795600000);
  ack = await waitAck(guest, ack);
  let r = await guest.sh("ls -l ~/vscode ~/vscode/'sub dir'; cat ~/vscode/a.sql; stat -c '%U' ~/vscode/'sub dir'/q.sql");
  check("lab-sync: files (and a folder with a space) appear in ~/vscode, owned by student",
    ack && ack.startsWith("2 ") && r.out.includes("SELECT 'synced' AS v;") && /q\.sql/.test(r.out) && /^student$/m.test(r.out), r.out);

  await syncFolder(guest, [["a.sql", "SELECT 'changed' AS v;\n"]], 1795600100);
  ack = await waitAck(guest, ack);
  r = await guest.sh("cat ~/vscode/a.sql; ls ~/vscode/'sub dir'/q.sql 2>&1");
  check("lab-sync: a changed file is copied again, a removed file is deleted",
    ack && r.out.includes("'changed'") && /No such file/.test(r.out), r.out);
  return ack;
}

const which = process.argv[2];

if (!which || which === "sqlite") {
  console.log("== sqlite image");
  const guest = await bootGuest("sqlite");
  const { sh, sql } = guest;
  console.log(`booted to shell in ${guest.bootSeconds.toFixed(1)}s`);

  let r = await sh("id -un; pwd; uname -m; command -v python3 || echo no-python");
  check("student shell in /home/student on i686, no Python",
    /^student$/m.test(r.out) && /^\/home\/student$/m.test(r.out) && /^i686$/m.test(r.out) && r.out.includes("no-python"), r.out);

  r = await sh("sqlite3 --version; ls -l madang.db madang.sql");
  check("sqlite3 3.53 and madang.db/madang.sql in the home", /^3\.53\./m.test(r.out) && r.out.includes("madang.db"), r.out);

  r = await sql("SELECT '가나다' || '라' AS 한글, length('마당') AS n;");
  check("Korean typed at the sqlite> prompt (readline, UTF-8)", r.out.includes("가나다라") && /│\s+2\s+│/.test(r.out), r.out);

  r = await sql("SELECT 1\n");
  check("an unfinished statement shows the continuation prompt", guest.mode() === "more", r.out);
  await sql(";");
  r = await sql("SELECT (1\n");
  check("... also inside parentheses: (x1...>", guest.mode() === "more", r.out);
  await sql(");");
  await sql(".quit");

  await guest.createFile("/host/up.sql", enc.encode("SELECT 6 * 7 AS answer;\n"));
  r = await sh("sqlite3 madang.db < /mnt/host/up.sql");
  check("an uploaded .sql file runs from /mnt/host", /│\s+42\s+│/.test(r.out), r.out);

  r = await sh(`sqlite3 -csv -header madang.db "SELECT * FROM Customer" > /mnt/host/c.csv`);
  const csv = dec.decode(await guest.readFile("/host/c.csv"));
  check("a file written to /mnt/host can be downloaded by the page", csv.startsWith("custid,name,address,phone") && csv.includes("박지성"), csv);

  await testSync(guest);

  r = await sh("sleep 2; ls -a /mnt/host/.src/ && cat /mnt/host/.src/index 2>/dev/null; echo ok");
  check("lab-srcwatch is running (shared .src folder exists)", r.out.includes("ok") && r.out.includes("."), r.out);
  await guest.destroy();
}

if (!which || which === "flask") {
  console.log("== flask image");
  const guest = await bootGuest("flask", "madang_web");
  const { sh } = guest;
  console.log(`booted to shell in ${guest.bootSeconds.toFixed(1)}s`);

  let r = await sh("pwd; python3 -V; sqlite3 --version; ls /opt/py", 60_000);
  check("Python 3.14, sqlite3 shell and /opt/py/flask.zip",
    r.out.includes("/home/student/madang_web") && /Python 3\.14/.test(r.out) && /^3\.53\./m.test(r.out) && r.out.includes("flask.zip"), r.out);

  r = await sh("flask --app app init-db && web start", 240_000);
  check("madang_web: init-db and web start", r.out.includes("Initialized the database") && r.out.includes("Ready: http://127.0.0.1:5050"), r.out);

  // The page's side of the preview bridge (js/lab.js navigate())
  const readJson = async (f) => { try { return JSON.parse(dec.decode(await guest.readFile(f))); } catch { return null; } };
  let server = null;
  for (let i = 0; i < 60 && !server; i++) { await sleep(500); server = await readJson("/host/.web/server.json"); }
  check("bridge announces the app (server.json)", server && server.port === 5050 && server.state === "running", JSON.stringify(server));
  async function ask(id, req) {
    await guest.createFile(`/host/.web/req-${id}.json`, enc.encode(JSON.stringify(req)));
    for (let i = 0; i < 200; i++) {
      await sleep(250);
      const res = await readJson(`/host/.web/res-${id}.json`);
      if (res) return res;
    }
    return null;
  }
  let res = await ask("t1", { method: "GET", path: "/books?q=%EC%B6%95%EA%B5%AC" });
  check("preview: GET with a Korean query (as the browser encodes it)",
    res && res.status === 200 && res.body.includes("검색어 “축구”") && res.body.includes("<style>"), res && res.body.slice(0, 300));
  res = await ask("t2", { method: "POST", path: "/orders/new", body: "custid=2&bookid=7&saleprice=19000&orderdate=2014-07-12", type: "application/x-www-form-urlencoded" });
  check("preview: a form POST follows the redirect (Post/Redirect/Get)",
    res && res.status === 200 && res.path === "/customers/2" && res.body.includes("19,000원"), res && JSON.stringify({ status: res.status, path: res.path }));
  r = await sh("web stop");

  // VS Code workflow: sync a folder, run it, change a file -> the app restarts
  let ack = await readAck(guest);
  const app = (msg) => `from flask import Flask\napp = Flask(__name__)\n\n@app.get("/")\ndef home():\n    return "${msg}"\n\nif __name__ == "__main__":\n    app.run(host="127.0.0.1", port=8100)\n`;
  await syncFolder(guest, [["app.py", app("from VS Code v1")]], 1795600000);
  ack = await waitAck(guest, ack);
  r = await sh("cd ~/vscode && web start && web get /", 240_000);
  check("synced app runs from ~/vscode", ack && r.out.includes("from VS Code v1"), r.out);
  await syncFolder(guest, [["app.py", app("from VS Code v2")]], 1795600200);
  ack = await waitAck(guest, ack);
  r = await sh("sleep 3; web get /; web log | grep -c 'changed: restarting'", 240_000);
  check("saving in VS Code (a new sync) restarts the app with the new code", ack && r.out.includes("from VS Code v2"), r.out);
  await sh("web stop");
  await guest.destroy();
}

if (!which || which === "postgresql") {
  console.log("== postgresql image");
  const guest = await bootGuest("postgresql");
  const { sh } = guest;
  const sql = (text, timeoutMs) => guest.sql(text, { db: "madang", timeoutMs });
  console.log(`booted to shell in ${guest.bootSeconds.toFixed(1)}s (server started by the login profile)`);

  let r = await sh("pg_ctl status | head -n 1; postgres -V; psql -X -tA -c 'SELECT current_user, current_database(), usesuper FROM pg_user WHERE usename = current_user'");
  check("PostgreSQL 17 is running; psql connects to madang as the superuser student",
    r.out.includes("server is running") && /postgres \(PostgreSQL\) 17\./.test(r.out) && /^student\|madang\|t$/m.test(r.out), r.out);

  r = await sh("psql -X -tA -c 'SELECT (SELECT count(*) FROM book), (SELECT count(*) FROM customer), (SELECT count(*) FROM orders), (SELECT count(*) FROM imported_book)'");
  check("madang has Book 10, Customer 5, Orders 10, Imported_Book 2", /^10\|5\|10\|2$/m.test(r.out), r.out);

  r = await sql("SELECT '가나다' || '라' AS 한글, length('마당') AS n;");
  check("Korean typed at the madang=# prompt (readline, UTF-8)", r.out.includes("가나다라") && /\|\s+2\s*$/m.test(r.out), r.out);

  r = await sql("SELECT name FROM Customer WHERE phone IS NULL;");
  check("~/.psqlrc: no pager", r.out.includes("박세리") && !/--More--|\(END\)/.test(r.out), r.out);
  r = await sql("SELECT phone FROM Customer WHERE custid = 5;");
  check("~/.psqlrc: NULL is printed as NULL", /^\s*NULL\s*$/m.test(r.out), r.out);

  r = await sql("SELECT 1\n");
  check("an unfinished statement shows the continuation prompt (madang-#)", guest.mode() === "more" && /madang-# $/.test(r.out), r.out);
  await sql(";");
  r = await sql("SELECT (1\n");
  check("... also inside parentheses (madang(#)", guest.mode() === "more" && /madang\(# $/.test(r.out), r.out);
  await sql(");");
  r = await sql("BEGIN;");
  check("inside a transaction the prompt is madang=*# and still counts as the SQL prompt", guest.mode() === "sql" && /madang=\*# $/.test(r.out), r.out);
  r = await sql("SELECT 1/0;");
  check("after an error in a transaction: madang=!#", guest.mode() === "sql" && /division by zero/.test(r.out) && /madang=!# $/.test(r.out), r.out);
  r = await sql("ROLLBACK;");
  check("ROLLBACK returns to madang=#", /madang=# $/.test(r.out), r.out);

  await guest.createFile("/host/up.sql", enc.encode("SELECT 6 * 7 AS answer;\n"));
  r = await sql("\\i /mnt/host/up.sql");
  check("an uploaded .sql file runs with \\i", /^\s*42\s*$/m.test(r.out), r.out);
  r = await sql("\\copy (SELECT * FROM Customer ORDER BY custid) TO '/mnt/host/c.csv' WITH (FORMAT csv, HEADER)");
  await sql("\\q");
  check("psql left with \\q goes back to the shell", guest.mode() === "shell", r.out);
  const csv = dec.decode(await guest.readFile("/host/c.csv"));
  check("\\copy TO /mnt/host: the page can download it", csv.startsWith("custid,name,address,phone") && csv.includes("박지성"), csv);
  r = await sh("psql -f /mnt/host/up.sql");
  check("psql -f runs an uploaded file from the shell", /^\s*42\s*$/m.test(r.out), r.out);

  r = await sh("psql -X -q -c 'DELETE FROM orders' && reset-madang && psql -X -tA -c 'SELECT count(*) FROM orders'", 120_000);
  check("reset-madang rebuilds the database", r.out.includes("madang: reset") && /^10$/m.test(r.out) && r.status === 0, r.out);

  await testSync(guest);
  r = await sh("psql -X -f ~/vscode/a.sql");
  check("a synced .sql file runs with psql -f", r.out.includes("changed"), r.out);

  r = await sh("sleep 2; ls -a /mnt/host/.src/ && cat /mnt/host/.src/index 2>/dev/null; echo ok");
  check("lab-srcwatch is running (shared .src folder exists)", r.out.includes("ok") && r.out.includes("."), r.out);
  await guest.destroy();
}

console.log(failures ? `\n${failures} check(s) failed` : "\nall checks passed");
process.exit(failures ? 1 : 0);
