// Runs the steps of every example exactly as a student pressing ▶ would:
// one boot per lab (the page's machine), each example starting in its
// directory, shell steps typed at the shell prompt, SQL steps at the SQL
// prompt (opening "sqlite3 <db>" or "psql <db>" first when at the shell,
// like js/lab.js).
//
//   node tests/steps-test.mjs [sqlite|flask|postgresql] [example ...]   (VERBOSE=1 shows the console)
//
// An example passes when no step hangs and every "expect" text appears in
// its output.  Examples marked "manual" and steps marked "manual" are not
// run.  Full transcripts go to tests/out/<lab>.log.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { bootGuest } from "./guest.mjs";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const outDir = path.join(root, "tests/out");
fs.mkdirSync(outDir, { recursive: true });

const args = process.argv.slice(2);
const LABS = ["sqlite", "flask", "postgresql"];
const labIds = LABS.filter((id) => !args.length || args.includes(id) || !args.some((a) => LABS.includes(a)));
const only = args.filter((a) => !LABS.includes(a));

const results = [];
for (const id of labIds) {
  const lab = JSON.parse(fs.readFileSync(path.join(root, `content/${id}.json`), "utf8"));
  const examples = lab.examples.filter((ex) => !only.length || only.includes(ex.name));
  if (!examples.length) continue;
  const guest = await bootGuest(lab.image, examples[0].dir || "");
  console.log(`== ${id}: booted in ${guest.bootSeconds.toFixed(1)}s`);
  let log = "";
  for (const ex of examples) {
    if (ex.manual) {
      console.log(`MANUAL  ${id}/${ex.name}`);
      results.push("MANUAL");
      continue;
    }
    const t0 = Date.now();
    const dir = "~" + (ex.dir ? "/" + ex.dir : "");
    let out = "";
    const problems = [];
    await guest.sh(`${lab.image === "flask" ? "web stop >/dev/null 2>&1; " : ""}cd ${dir}`);
    for (const step of ex.steps) {
      if (step.manual) continue;
      const timeout = ex.slow ? 240_000 : 60_000;
      let r;
      if (step.sql !== undefined) {
        r = await guest.sql(step.sql, { db: ex.db || lab.db, timeoutMs: timeout });
        out += `SQL> ${step.sql}\n${r.out}\n`;
      } else if (/^(sqlite3|psql) [^\s<>|;&'"-][^\s<>|;&'"]*$/.test(step.cmd)) {
        // "sqlite3 madang.db", "psql madang": opens the interactive shell (no exit status to wait for)
        if (guest.mode() === "sql") await guest.sql(guest.client.quit);
        const from = guest.serialLength();
        guest.send(step.cmd + "\n");
        const ok = await guest.waitIdle(15_000, ["sql"]);
        r = { out: guest.output(from), timedOut: !ok };
        out += `$ ${step.cmd}\n${r.out}\n`;
      } else {
        r = await guest.sh(step.cmd, timeout);
        out += `$ ${step.cmd}\n${r.out}\n`;
      }
      if (r.timedOut) problems.push(`step timed out: ${(step.sql ?? step.cmd).split("\n")[0]}`);
    }
    if (guest.mode() === "sql") await guest.sql(guest.client.quit);
    for (const want of [].concat(ex.expect || [])) {
      if (!out.includes(want)) problems.push(`missing ${JSON.stringify(want)}`);
    }
    if (/Traceback \(most recent call last\)/.test(out)) problems.push("Python traceback in the output");
    const secs = ((Date.now() - t0) / 1000).toFixed(1);
    log += `\n######## ${ex.name} (${secs}s)\n${out}`;
    if (problems.length) {
      console.log(`FAIL    ${id}/${ex.name} (${secs}s)\n        ${problems.join("\n        ")}`);
      results.push("FAIL");
    } else {
      console.log(`PASS    ${id}/${ex.name} (${secs}s)`);
      results.push("PASS");
    }
  }
  fs.writeFileSync(path.join(outDir, `${id}.log`), log);
  await guest.destroy();
}

const count = (s) => results.filter((r) => r === s).length;
console.log(`\n${results.length} examples: ${count("PASS")} passed, ${count("MANUAL")} manual (not run), ${count("FAIL")} failed`);
process.exit(count("FAIL") ? 1 : 0);
