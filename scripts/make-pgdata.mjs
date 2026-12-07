// Makes the PostgreSQL lab's database cluster inside the guest itself
// (initdb has to run on the image's own x86 binaries) and saves it as a tar:
//
//   node scripts/make-pgdata.mjs OUT.tar      (run by scripts/build-images.py postgresql)
//
// Boots images/postgresql (built without a cluster), runs initdb as student,
// creates the madang database from ~/madang.sql, stops the server cleanly
// and tars /var/lib/postgresql/data through the 9p share.

import fs from "node:fs";
import { bootGuest } from "../tests/guest.mjs";

const out = process.argv[2];
if (!out) {
  console.error("usage: node scripts/make-pgdata.mjs OUT.tar");
  process.exit(2);
}

const guest = await bootGuest("postgresql");
console.log(`  booted in ${guest.bootSeconds.toFixed(1)}s`);
async function run(cmd, timeoutMs = 600_000) {
  const t0 = Date.now();
  const r = await guest.sh(cmd, timeoutMs);
  const secs = ((Date.now() - t0) / 1000).toFixed(1);
  console.log(`  $ ${cmd.split("\n")[0]}   (${secs}s, exit ${r.status})`);
  if (r.status !== 0) {
    console.error(r.out);
    process.exit(1);
  }
  return r.out;
}

// UTF-8, C collation (musl has no locales), trust for local connections,
// 1 MB WAL segments (the files live in RAM); lab.conf holds the rest.
await run("initdb -E UTF8 --no-locale --auth=trust --wal-segsize=1 >/tmp/initdb.log 2>&1 || { cat /tmp/initdb.log; false; }");
await run("echo \"include '/etc/postgresql/lab.conf'\" >> $PGDATA/postgresql.conf");
await run("pg_ctl -l /tmp/postgresql.log -w -t 300 start || { cat /tmp/postgresql.log; false; }");
await run("createdb madang && psql -q -v ON_ERROR_STOP=1 -f ~/madang.sql 2>&1 | grep -v NOTICE; psql -c 'SELECT COUNT(*) FROM Book'");
await run("psql -d postgres -c 'VACUUM' && psql -c 'VACUUM ANALYZE'");
await run("pg_ctl -m fast -w stop && du -sh $PGDATA");
await run("tar -C / -cf /mnt/host/pgdata.tar var/lib/postgresql/data && ls -l /mnt/host/pgdata.tar");
const data = await guest.readFile("/host/pgdata.tar");
fs.writeFileSync(out, data);
console.log(`  ${out}: ${(data.length / 2 ** 20).toFixed(1)} MB`);
await guest.destroy();
process.exit(0);
