// Generates the static site from content/ and the files in the guest images.
// Every page carries both languages; js/lang.js shows one (English by
// default, the reader's choice is remembered) -- as in Python Lab.
//
//   index.html            hub: the three labs, how they work, VS Code question
//   sqlite/index.html     SQLite CLI lab   (content/sqlite.json,     images/sqlite)
//   postgresql/index.html PostgreSQL lab  (content/postgresql.json, images/postgresql)
//   flask/index.html      Flask lab       (content/flask.json,      images/flask)
//
//   node scripts/gen-pages.mjs
//
// Korean (the source of truth for commands and tests): content/<lab>.json
//   {
//     "id": "sqlite", "image": "sqlite", "memory": 128,   page dir, images/<image>, MB
//     "nav": "...", "title": "...", "eyebrow": "...", "lead": "...",
//     "db": "madang.db",              database an SQL step opens (sqlite3 <db>, psql -d <db>)
//     "host": "pgsql-lab",            (optional) the guest's host name (default: <image>-lab)
//     "madang": "data/madang_pg.sql", (optional) the file shown for the source madang.sql
//     "notes": "content/notes/sqlite.html",   reference under the page
//     "examples": [{
//       "name": "start",              #ex=<name>
//       "title": "시작하기",           picker label
//       "dir": "",                    start directory under /home/student
//       "db": "madang.db",            (optional) overrides the page's db
//       "source": "madang.sql",       shown under 소스 (path under /home/student)
//       "also": ["sql/report.sql"],   more files to show
//       "summary": "...",
//       "steps": [
//         { "cmd": "ls -l", "note": "..." },          typed at the shell prompt
//         { "sql": ".tables", "note": "..." },        typed at the sqlite> prompt
//         { "psql": "\\dt", "note": "..." },           typed at the <db>=# prompt (psql)
//         { "cmd": "nano x", "manual": true }         the test does not run it
//       ],
//       "expect": "text" | ["text", ...],  must appear in the output (tests)
//       "manual": false,     true: needs the reader (the test skips the example)
//       "slow": false,       true: loads Flask (longer timeout, note shown)
//       "notes": "..."       callout under the steps
//     }]
//   }
//
// English (text only; commands come from the Korean file): content/en/<lab>.json
//   { "nav", "title", "eyebrow", "lead",
//     "examples": { "<name>": { "title", "summary", "notes",
//                               "steps": ["note of step 1", ...] } } }
//   "steps" has one entry per Korean step (null where the step has no note).
//   content/notes/en/<lab>.html   the reference notes in English
// A missing English text falls back to the Korean one (listed at the end).
//
// Files shown under 소스 are read from rootfs/<image>/home/student/<path>;
// madang.sql comes from data/madang.sql (or the lab's "madang" file), which
// scripts/build-images.py copies.
// All text is plain text (escaped here), except the notes, which are HTML
// fragments checked against a short list of tags.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");
const exists = (rel) => fs.existsSync(path.join(ROOT, rel));
const SITE = { en: "DB Madang", ko: "DB 마당" };

function write(rel, content) {
  const file = path.join(ROOT, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}

const esc = (s) =>
  String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

// ---------------------------------------------------------------- languages

// Both languages of one piece of text, as HTML.  t = { en, ko } (HTML, already
// escaped).  Identical texts are written once.
function both(t, tag = "span") {
  if (t.en === t.ko) return t.ko;
  return `<${tag} lang="en">${t.en}</${tag}><${tag} lang="ko">${t.ko}</${tag}>`;
}
// Same, from plain text (English falls back to Korean).
const bothText = (en, ko, tag) => both({ en: esc(en ?? ko), ko: esc(ko) }, tag);
const txt = (en, ko) => ({ en: en ?? ko, ko });

const untranslated = [];

function loadLab(id) {
  const lab = JSON.parse(read(`content/${id}.json`));
  const rel = `content/en/${id}.json`;
  const en = exists(rel) ? JSON.parse(read(rel)) : null;
  const missing = [];
  if (!en) missing.push("meta");
  lab.en = en || {};
  const enExamples = lab.en.examples || {};
  for (const name of Object.keys(enExamples)) {
    if (!lab.examples.some((ex) => ex.name === name)) throw new Error(`${rel}: unknown example "${name}"`);
  }
  for (const ex of lab.examples) {
    ex.en = enExamples[ex.name] || {};
    if (en && !enExamples[ex.name]) missing.push(`example ${ex.name}`);
    const notes = ex.en.steps || [];
    if (enExamples[ex.name] && notes.length !== ex.steps.length) {
      throw new Error(`${rel}: ${ex.name} has ${notes.length} step notes, the Korean file has ${ex.steps.length} steps`);
    }
    if (ex.notes && enExamples[ex.name] && !ex.en.notes) missing.push(`${ex.name} notes`);
  }
  lab.notesEn = lab.notes.replace(/^content\/notes\//, "content/notes/en/");
  if (!exists(lab.notesEn)) missing.push("notes");
  if (missing.length) untranslated.push(`${id} (${missing.join(", ")})`);
  return lab;
}

const labs = ["sqlite", "postgresql", "flask"].map(loadLab);

// The file as the guest has it under /home/student
function homeFile(lab, rel) {
  const p = `rootfs/${lab.image}/home/student/${rel}`;
  if (exists(p)) return p;
  if (path.posix.basename(rel) === "madang.sql") return lab.madang || "data/madang.sql";
  throw new Error(`${lab.id}: no ${p}`);
}

// ---------------------------------------------------------------- templates

function topbar(root, current) {
  return `  <div class="topbar">
    <div class="topbar-inner">
      <a class="brand" href="${root}index.html"><span class="logo" aria-hidden="true">DB</span>${bothText(SITE.en, SITE.ko)}</a>
      <nav class="chapnav" aria-label="Labs / 실습">
${labs
  .map((l) => `        <a href="${root}${l.id}/index.html"${l.id === current ? ' aria-current="page"' : ""}>${bothText(l.en.nav, l.nav)}</a>`)
  .join("\n")}
        <a href="${root}index.html#vscode">${bothText("VS Code", "VS Code 연결")}</a>
      </nav>
      <div class="lang-switch" role="group" aria-label="Language / 언어">
        <button type="button" data-set-lang="en" aria-pressed="true">EN</button><button type="button" data-set-lang="ko" aria-pressed="false">한국어</button>
      </div>
    </div>
  </div>`;
}

// title: { en, ko } plain text.
function layout({ title, root, current, body, lab }) {
  const full = (lang) => (title[lang] === SITE[lang] ? SITE[lang] : `${title[lang]} · ${SITE[lang]}`);
  const labAttrs = lab
    ? ` data-image="${esc(lab.image)}" data-memory="${lab.memory}" data-lab-dir="${esc(lab.examples[0].dir || "")}"${lab.db ? ` data-db="${esc(lab.db)}"` : ""}`
    : "";
  return `<!DOCTYPE html>
<html lang="en" data-lang="en" data-title-en="${esc(full("en"))}" data-title-ko="${esc(full("ko"))}">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${esc(full("en"))}</title>
  <link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='7' fill='%232b4f3a'/%3E%3Ctext x='4' y='22' font-family='monospace' font-size='15' font-weight='700' fill='%23f3d35b'%3EDB%3C/text%3E%3C/svg%3E">
  <script src="${root}js/lang.js"></script>
  <link rel="stylesheet" href="${root}css/style.css">
${lab ? `  <link rel="stylesheet" href="${root}vendor/xterm/xterm.css">
  <script src="${root}vendor/xterm/xterm.js"></script>
  <script src="${root}build/libv86.js"></script>
` : ""}</head>
<body data-root="${root}"${labAttrs}>
${topbar(root, current)}
  <div class="page">
${body}
  </div>
${lab ? `  <script src="${root}js/lab.js"></script>\n` : ""}</body>
</html>
`;
}

function machine(lab, hint) {
  const host = `student@${lab.host || lab.image}-lab`;
  return `    <section class="machine">
      <div class="toolbar">
        <button id="reset" type="button">${bothText("Reboot", "재부팅")}</button>
        <label class="upload">${bothText("Upload files", "파일 올리기")}<input id="upload" type="file" multiple hidden></label>
        <form id="download-form" class="download">
          <input id="download-name" type="text" placeholder="/mnt/host/file name" aria-label="File to download (in /mnt/host)" spellcheck="false" autocomplete="off">
          <button type="submit">${bothText("Download", "받기")}</button>
        </form>
        <span id="status" role="status">${bothText("Loading…", "준비 중…")}</span>
      </div>
      <div class="syncbar">
        <button id="sync-folder" type="button" title="Copy a folder on your computer (the one open in VS Code) to ~/vscode, and again whenever it changes / 내 컴퓨터의 폴더(VS Code에서 연 폴더)를 ~/vscode로 복사하고, 바뀔 때마다 다시 복사합니다">${bothText("Connect local folder", "로컬 폴더 연결")}</button>
        <input id="sync-input" type="file" webkitdirectory multiple hidden>
        <button id="sync-stop" type="button" hidden>${bothText("Disconnect", "연결 끊기")}</button>
        <span id="sync-status" class="muted" role="status">${both({
          en: "Copies the folder open in VS Code to <code>~/vscode</code> (again on every save)",
          ko: "VS Code에서 연 폴더를 <code>~/vscode</code>로 복사합니다 (저장할 때마다 다시)",
        })}</span>
      </div>
      <div class="term-window">
        <div class="term-bar" aria-hidden="true"><span class="dots"><i></i><i></i><i></i></span><span>${host}</span></div>
        <div class="terminal-wrap"><div id="terminal"></div></div>
      </div>
${lab.image === "flask" ? `      <section id="preview" class="preview" hidden>
        <form id="preview-form" class="preview-bar">
          <strong>${bothText("App preview", "앱 미리보기")}</strong>
          <span id="preview-port" class="muted"></span>
          <input id="preview-path" type="text" value="/" aria-label="Path / 주소" spellcheck="false" autocomplete="off">
          <button type="submit">${bothText("Open", "열기")}</button>
          <span id="preview-info" class="muted" role="status"></span>
        </form>
        <iframe id="preview-frame" title="App preview / 앱 미리보기" sandbox="allow-same-origin allow-forms"></iframe>
      </section>
` : ""}      <p class="hint">${both(hint)}</p>
    </section>`;
}

const COMMON_HINT = {
  en:
    "Editors: <code>nano</code> (save <kbd>Ctrl</kbd>+<kbd>O</kbd>, quit <kbd>Ctrl</kbd>+<kbd>X</kbd>) and <code>vi</code>. " +
    "Uploaded files appear in <code>/mnt/host</code>. To save a result to your computer, run <code>cp file /mnt/host/</code>, type its name in the box above and press <b>Download</b>. " +
    "Reloading or rebooting returns the machine to its original state.",
  ko:
    "편집기는 <code>nano</code>(저장 <kbd>Ctrl</kbd>+<kbd>O</kbd>, 종료 <kbd>Ctrl</kbd>+<kbd>X</kbd>)와 <code>vi</code>입니다. " +
    "올린 파일은 <code>/mnt/host</code>에 나타나고, 결과 파일은 <code>cp 파일 /mnt/host/</code> 후 이름을 입력하고 <b>받기</b>를 누르면 내 컴퓨터에 저장됩니다. " +
    "새로 고치거나 재부팅하면 처음 상태로 돌아갑니다.",
};

// steps: [{ cmd | sql | psql, note: { en, ko } | undefined, manual }]
// db: the database psql steps open, for the prompt shown (madang=#)
function stepsHtml(steps, db) {
  return `<ol class="steps">
${steps
  .map((s) => {
    const where = s.sql !== undefined ? "sql" : s.psql !== undefined ? "psql" : "shell";
    const text = s.sql ?? s.psql ?? s.cmd;
    const prompt = where === "sql" ? "sqlite&gt;" : where === "psql" ? `${esc(db)}=#` : "$";
    return `          <li${s.manual ? ' class="manual"' : ""}>
            <div class="cmd"><button type="button" data-cmd="${esc(text)}"${where === "shell" ? "" : ` data-where="${where}"`} title="Run in the terminal / 터미널에서 실행" aria-label="Run: ${esc(text)}">▶</button><code><span class="where ${where}" aria-hidden="true">${prompt}</span>${esc(text)}</code></div>
${s.note ? `            <p>${bothText(s.note.en, s.note.ko)}</p>\n` : ""}          </li>`;
  })
  .join("\n")}
        </ol>`;
}

// path: the file in the guest (/home/student/...).  js/lab.js redraws the
// listing when the file is edited there (lab-srcwatch in the guest).
function sourceHtml(name, text, open, guestPath) {
  const lines = text.replace(/\n$/, "").split("\n");
  return `    <details class="source"${open ? " open" : ""} data-path="${esc(guestPath)}">
      <summary>${esc(name)} <span class="muted src-lines">${bothText(`${lines.length} lines`, `${lines.length}줄`)}</span><span class="src-edited" hidden>${bothText("edited in the terminal", "터미널에서 수정됨")}</span></summary>
      <pre class="code"><code>${lines.map((l) => `<span class="ln">${esc(l) || " "}</span>`).join("\n")}</code></pre>
    </details>`;
}

const callout = (t) => `        <p class="callout">${both(t)}</p>\n`;

// ---------------------------------------------------------------- notes

// content/notes/[en/]<lab>.html is an HTML fragment inlined into the page.
// Because it is inlined as-is, check it: allowed tags only, properly nested.
const NOTE_TAGS = new Set(
  "h2 h3 p ul ol li pre code table thead tbody tr th td strong em a blockquote br kbd".split(" ")
);

function loadNotes(rel) {
  const html = read(rel).trim();
  const problems = [];
  const stack = [];
  for (const m of html.matchAll(/<(\/?)([a-zA-Z][a-zA-Z0-9]*)([^>]*)>/g)) {
    const [, close, rawTag, attrs] = m;
    const tag = rawTag.toLowerCase();
    if (!NOTE_TAGS.has(tag)) {
      problems.push(`tag <${tag}> not allowed`);
      continue;
    }
    if (tag === "br") continue;
    if (close) {
      const open = stack.pop();
      if (open !== tag) problems.push(`</${tag}> closes <${open ?? "nothing"}>`);
      continue;
    }
    stack.push(tag);
    const attrText = attrs.trim();
    if (tag === "a") {
      if (!/^href="(https?:\/\/[^"]+|#[\w-]+|\.\.\/[\w/.#-]+)"$/.test(attrText)) problems.push(`<a> must have only href: ${attrText}`);
    } else if (attrText) {
      problems.push(`<${tag}> has attributes: ${attrText}`);
    }
  }
  if (stack.length) problems.push(`unclosed: ${stack.join(", ")}`);
  const text = html.replace(/<\/?[a-zA-Z][^>]*>/g, "");
  if (/</.test(text)) problems.push('unescaped "<" in text');
  if (/&(?!(amp|lt|gt|quot|#\d+|#x[0-9a-fA-F]+);)/.test(text)) problems.push('unescaped "&" in text');
  if (problems.length) throw new Error(`${rel}:\n  ${[...new Set(problems)].slice(0, 12).join("\n  ")}`);
  return html;
}

// ---------------------------------------------------------------- lab pages

const ZIPS = { sqlite: "madang_sqlite.zip", postgresql: "madang_postgresql.zip", flask: "madang_web.zip" };

// What a SQL step of the lab opens at the shell prompt, and the callout that explains it
const CLIENTS = {
  sqlite: (db) => ({
    open: `sqlite3 ${db}`,
    quit: ".quit",
    prompt: '<span class="where sql">sqlite&gt;</span>',
    en: "steps run inside the sqlite3 shell.",
    ko: "단계는 sqlite3 셸 안에서 실행됩니다.",
  }),
  psql: (db) => ({
    open: `pg start && psql -d ${db}`,
    quit: "\\q",
    prompt: `<span class="where psql">${esc(db)}=#</span>`,
    en: "steps run inside psql. The first one starts the PostgreSQL server if it is not running (the first start makes <code>~/pgdata</code> from the lab's ready-made copy and takes a few seconds).",
    ko: "단계는 psql 안에서 실행됩니다. 서버가 꺼져 있으면 첫 단계에서 시작합니다(처음 시작할 때는 실습용 준비본에서 <code>~/pgdata</code>를 만들어 몇 초 걸립니다).",
  }),
};

function examplePanel(lab, ex, first) {
  const dir = ex.dir || "";
  const db = ex.db || lab.db || "";
  const extraDb = ex.db && ex.db !== lab.db ? ` data-db="${esc(ex.db)}"` : "";
  const zip = ZIPS[lab.id];
  const steps = ex.steps.map((s, k) => ({ ...s, note: s.note ? txt((ex.en.steps || [])[k], s.note) : undefined }));
  const callouts = ["sql", "psql"]
    .filter((kind) => ex.steps.some((s) => s[kind] !== undefined))
    .map((kind) => {
      const c = CLIENTS[kind](db);
      return callout({
        en: `${c.prompt} ${c.en} At the shell prompt ($), ▶ first types <code>${esc(c.open)}</code>; a <span class="where shell">$</span> step inside it first types <code>${esc(c.quit)}</code>.`,
        ko: `${c.prompt} ${c.ko} 셸($)에 있으면 ▶가 먼저 <code>${esc(c.open)}</code>를 입력하고, <span class="where shell">$</span> 단계는 반대로 <code>${esc(c.quit)}</code>를 먼저 입력합니다.`,
      });
    })
    .join("");
  const panel = `      <section class="ex-panel" data-ex="${esc(ex.name)}" data-dir="${esc(dir)}"${extraDb}${first ? "" : " hidden"}>
        <h2>${bothText(ex.en.title, ex.title)} <span class="muted">~${dir ? "/" + esc(dir) : ""}</span></h2>
        <p>${bothText(ex.en.summary, ex.summary)}</p>
${ex.name === "vscode" ? `        <p class="download-zip"><a class="btn primary" href="../downloads/${zip}" download>${bothText(`Download ${zip}`, `${zip} 받기`)}</a> <span class="muted">${bothText("the example folder, to open in VS Code", "예제 폴더 (VS Code로 열기)")}</span></p>\n` : ""}        <h3>${bothText("Steps", "실행 순서")}</h3>
        ${stepsHtml(steps, db)}
        ${callouts}${ex.manual || ex.steps.some((s) => s.manual) ? callout({
  en: "Some steps need your own typing, or happen outside the page. Click the terminal and type (stop: <kbd>Ctrl</kbd>+<kbd>C</kbd>).",
  ko: "직접 입력하거나 페이지 밖에서 해야 하는 단계가 있습니다. 터미널을 클릭한 뒤 입력하세요 (중단: <kbd>Ctrl</kbd>+<kbd>C</kbd>).",
}) : ""}${ex.slow ? callout({
  en: "Flask is downloaded the first time it is used, and loading it inside the emulator takes 5–10 seconds. Wait until the prompt comes back.",
  ko: "Flask는 처음 쓸 때 필요한 파일을 내려받고, 에뮬레이터 안에서 불러오는 데 5~10초가 걸립니다. 프롬프트가 다시 나올 때까지 기다리세요.",
}) : ""}${ex.notes ? `        <p class="callout">${bothText(ex.en.notes, ex.notes)}</p>\n` : ""}      </section>`;
  const files = [ex.source, ...(ex.also || [])].filter(Boolean);
  const sources = `    <div class="ex-sources" data-ex="${esc(ex.name)}"${first ? "" : " hidden"}>
${files.map((f, k) => sourceHtml(f, read(homeFile(lab, f)), k === 0, `/home/student/${f}`)).join("\n")}
    </div>`;
  return { panel, sources };
}

function labPage(lab) {
  const names = new Set();
  for (const ex of lab.examples) {
    if (names.has(ex.name)) throw new Error(`${lab.id}: two examples named ${ex.name}`);
    names.add(ex.name);
    if (ex.dir && ex.dir !== "vscode" && !exists(`rootfs/${lab.image}/home/student/${ex.dir}`)) throw new Error(`${lab.id}/${ex.name}: no ~/${ex.dir} in the image`);
    for (const s of ex.steps) {
      const kinds = ["cmd", "sql", "psql"].filter((k) => s[k] !== undefined);
      if (kinds.length !== 1) throw new Error(`${lab.id}/${ex.name}: a step needs one of "cmd", "sql", "psql" (${kinds.join(", ") || "none"})`);
    }
  }
  const built = lab.examples.map((ex, i) => examplePanel(lab, ex, i === 0));
  const picker = `      <nav class="ex-picker" aria-label="Examples / 예제">
        <h2>${bothText("Examples", "예제")}</h2>
        <div class="ex-buttons">
${lab.examples.map((ex, i) => `          <button type="button" data-pick="${esc(ex.name)}" aria-pressed="${i === 0}">${bothText(ex.en.title, ex.title)}</button>`).join("\n")}
        </div>
      </nav>`;
  const n = lab.examples.length;
  const steps = lab.examples.reduce((k, ex) => k + ex.steps.length, 0);
  const eyebrow = txt(lab.en.eyebrow, lab.eyebrow);
  return layout({
    title: txt(lab.en.title, lab.title),
    root: "../",
    current: lab.id,
    lab,
    body: `  <header class="page-head">
    <p class="eyebrow">${bothText(`${eyebrow.en} · ${n} examples · ${steps} steps`, `${eyebrow.ko} · 예제 ${n}개 · 단계 ${steps}개`)}</p>
    <h1>${bothText(lab.en.title, lab.title)}</h1>
    <p class="lead">${bothText(lab.en.lead, lab.lead)} <a href="#notes">${bothText("Reference ↓", "명령 요약 ↓")}</a></p>
  </header>
  <main>
${machine(lab, {
  en: `One machine for the whole page: choosing another example runs <code>cd</code> to its directory in the same terminal, and the files you changed stay as they are. ${COMMON_HINT.en}`,
  ko: `이 페이지의 예제는 모두 한 가상 머신에서 실행합니다. 다른 예제를 고르면 같은 터미널에서 그 디렉터리로 <code>cd</code>하며, 고친 파일은 그대로 남습니다. ${COMMON_HINT.ko}`,
})}
    <aside class="guide">
${picker}
${built.map((b) => b.panel).join("\n")}
    </aside>
  </main>
  <section class="sources">
    <h2>${bothText("Source", "소스")}</h2>
${built.map((b) => b.sources).join("\n")}
  </section>
  <article class="notes" id="notes">
${both({ en: `\n${loadNotes(exists(lab.notesEn) ? lab.notesEn : lab.notes)}\n`, ko: `\n${loadNotes(lab.notes)}\n` }, "div")}
  </article>`,
  });
}

for (const lab of labs) write(`${lab.id}/index.html`, labPage(lab));

// ---------------------------------------------------------------- hub

const TAGS = { sqlite: "SQL", postgresql: "PG", flask: "Py" };

const card = (lab, blurb, meta) => `      <article class="chapter-card">
        <a class="chapter-card-head" href="${lab.id}/index.html">
          <span class="ch-num">${TAGS[lab.image]}</span>
          <span class="ch-name">${bothText(lab.en.title, lab.title)}<small>${bothText(lab.en.eyebrow, lab.eyebrow)}</small></span>
          <span class="ch-go" aria-hidden="true">→</span>
        </a>
        <p class="ch-sum">${both(blurb)}</p>
        <ul class="chips">
${lab.examples.map((ex) => `          <li><a href="${lab.id}/index.html#ex=${esc(ex.name)}">${bothText(ex.en.title, ex.title)}</a></li>`).join("\n")}
        </ul>
        <p class="ch-short">${both(meta)}</p>
      </article>`;

const [sqliteLab, postgresqlLab, flaskLab] = labs;
const vscodeNotes = {
  en: `
    <h2 class="notes-title">Can VS Code connect?</h2>
    <p><strong>VS Code cannot connect to the virtual machine directly (Remote-SSH, port forwarding).</strong> Instead, <strong>Connect local folder</strong> lets the virtual machine run the files you edit in VS Code right away.</p>
    <h3>Why a direct connection does not work</h3>
    <ol>
      <li>This kernel has no network card driver, so the guest has only <code>127.0.0.1</code>.</li>
      <li>The virtual machine runs inside a browser tab, and programs outside cannot open a TCP connection into the tab. v86's virtual network also only goes out of the tab (a WebSocket relay, fetch).</li>
      <li>VS Code Server, which Remote-SSH and Remote-Tunnels install, supports only x64, arm64 and armhf. v86 is 32-bit x86 (i686), so the server could not run even with a network.</li>
    </ol>
    <h3>Connect local folder</h3>
    <ol>
      <li>Download an example folder, unzip it and open it in VS Code: <a href="downloads/madang_web.zip">madang_web.zip</a> (Flask) · <a href="downloads/madang_postgresql.zip">madang_postgresql.zip</a> (PostgreSQL) · <a href="downloads/madang_sqlite.zip">madang_sqlite.zip</a> (SQLite)</li>
      <li>On a lab page, press <strong>[Connect local folder]</strong> above the terminal and choose that folder.</li>
      <li>The page reads the folder and copies it to <code>~/vscode</code> in the virtual machine, then checks every second and copies changed files again.</li>
      <li>Flask: <code>cd ~/vscode &amp;&amp; flask --app app init-db &amp;&amp; web start</code>. From then on, every save in VS Code restarts the app and redraws the preview panel.</li>
    </ol>
    <p>Chrome and Edge keep watching the folder (File System Access API). Safari and Firefox upload the folder once, so press it again after editing. Copies go one way, from your computer to the virtual machine, skipping the <code>.git</code>, <code>.venv</code>, <code>__pycache__</code> and <code>instance</code> folders. For the debugger too, run the same project on your own computer (<a href="flask/index.html#notes">'Running on your own computer' on the Flask page</a>).</p>
  `,
  ko: `
    <h2 class="notes-title">VS Code를 연결할 수 있나요?</h2>
    <p><strong>VS Code가 가상 머신에 직접 접속하는 방식(Remote-SSH, 포트 포워딩)은 안 됩니다.</strong> 대신 <strong>로컬 폴더 연결</strong>로 VS Code에서 고친 파일을 가상 머신에서 바로 실행할 수 있습니다.</p>
    <h3>직접 접속이 안 되는 이유</h3>
    <ol>
      <li>이 커널에는 네트워크 카드 드라이버가 없어 게스트에는 <code>127.0.0.1</code>만 있습니다.</li>
      <li>가상 머신은 브라우저 탭 안에서 돌기 때문에 바깥 프로그램이 탭 안으로 TCP 연결을 걸 수 없습니다. v86의 가상 네트워크도 탭에서 바깥으로 나가는 방향(WebSocket 중계, fetch)뿐입니다.</li>
      <li>Remote-SSH·Remote-Tunnels가 설치하는 VS Code Server는 x64, arm64, armhf만 지원합니다. v86은 32비트 x86(i686)이므로 네트워크가 있어도 서버를 실행할 수 없습니다.</li>
    </ol>
    <h3>로컬 폴더 연결</h3>
    <ol>
      <li>예제 폴더를 받아 풀고 VS Code로 엽니다: <a href="downloads/madang_web.zip">madang_web.zip</a> (Flask) · <a href="downloads/madang_postgresql.zip">madang_postgresql.zip</a> (PostgreSQL) · <a href="downloads/madang_sqlite.zip">madang_sqlite.zip</a> (SQLite)</li>
      <li>실습 페이지의 터미널 위에 있는 <strong>[로컬 폴더 연결]</strong>을 누르고 그 폴더를 고릅니다.</li>
      <li>페이지가 폴더를 읽어 가상 머신의 <code>~/vscode</code>로 복사하고, 1초마다 확인해 바뀐 파일을 다시 복사합니다.</li>
      <li>Flask: <code>cd ~/vscode &amp;&amp; flask --app app init-db &amp;&amp; web start</code>. 이후 VS Code에서 저장하면 앱이 저절로 다시 시작하고 미리보기 창이 새로 그려집니다.</li>
    </ol>
    <p>Chrome·Edge에서는 폴더를 계속 지켜봅니다(File System Access API). Safari·Firefox에서는 폴더를 한 번 올리는 방식이라 고친 뒤 다시 누릅니다. 복사는 내 컴퓨터 → 가상 머신 한 방향이고, <code>.git</code>, <code>.venv</code>, <code>__pycache__</code>, <code>instance</code> 폴더는 건너뜁니다. 디버거까지 쓰려면 같은 프로젝트를 내 PC에서 직접 실행하세요(<a href="flask/index.html#notes">Flask 페이지의 '내 PC에서 실행하기'</a>).</p>
  `,
};

write(
  "index.html",
  layout({
    title: SITE,
    root: "",
    current: "home",
    body: `  <header class="hero">
    <div class="hero-text">
      <p class="eyebrow">${bothText("Database lab · the madang bookstore database", "데이터베이스 실습 · 마당서점 DB")}</p>
      <h1>${bothText("SQLite, PostgreSQL and Flask, right in your browser", "브라우저에서 바로 쓰는 SQLite·PostgreSQL·Flask")}</h1>
      <p class="lead">${bothText(
        "Nothing to install. A small x86 Linux boots inside your browser: query the madang bookstore database with the sqlite3 shell or on a PostgreSQL server (psql, PostGIS), or build and run a Flask web app on it. Pick an example and press ▶ to type its commands into the terminal.",
        "설치할 것이 없습니다. 페이지를 열면 브라우저 안에서 작은 x86 Linux가 부팅되고, sqlite3 셸이나 PostgreSQL 서버(psql, PostGIS)로 마당서점 DB에 질의하거나 Flask로 그 DB를 쓰는 웹 앱을 만들어 실행합니다. 예제를 고르고 ▶를 누르면 명령이 터미널에 입력됩니다."
      )}</p>
      <div class="hero-actions">
        <a class="btn primary" href="sqlite/index.html">${bothText("SQLite CLI lab", "SQLite CLI 실습")}</a>
        <a class="btn" href="postgresql/index.html">${bothText("PostgreSQL lab", "PostgreSQL 실습")}</a>
        <a class="btn" href="flask/index.html">${bothText("Flask web lab", "Flask 웹 실습")}</a>
      </div>
    </div>
    <div class="hero-term" aria-hidden="true">
      <div class="term-bar"><span class="dots"><i></i><i></i><i></i></span><span>student@sqlite-lab</span></div>
      <pre><span class="p">student@sqlite-lab:~$</span> sqlite3 madang.db
sqlite&gt; .mode column
sqlite&gt; SELECT custid, COUNT(*) AS orders, SUM(saleprice) AS total
   ...&gt; FROM Orders GROUP BY custid;
custid  orders  total
------  ------  -----
     1       3  39000
     2       2  15000
     3       3  31000
     4       2  33000
sqlite&gt; <span class="cursor"> </span></pre>
    </div>
  </header>

  <main class="list">
    <div class="chapter-grid two">
${card(sqliteLab, {
  en: "Open the madang bookstore database with the sqlite3 command-line shell: dot commands (.tables, .schema, .mode, .import, .dump, .backup), SELECT, aggregates, joins and subqueries, changing data and transactions, constraints, indexes, views and triggers, step by step.",
  ko: "sqlite3 명령줄 셸로 마당서점 DB를 엽니다. dot 명령(.tables, .schema, .mode, .import, .dump, .backup), SELECT·집계·조인·부속질의, 데이터 변경과 트랜잭션, 제약 조건·인덱스·뷰·트리거를 단계별로 실행합니다.",
}, { en: "BusyBox + sqlite 3.53 · 128 MB · about 9 MB download", ko: "BusyBox + sqlite 3.53 · 128 MB · 약 9 MB 내려받기" })}
${card(postgresqlLab, {
  en: "The same bookstore database on a real PostgreSQL server, right in the browser: start the server (pg start) and use psql and its meta-commands (\\dt, \\d, \\x, \\timing, \\copy); the SQL of the SQLite lab and what PostgreSQL adds to it (IDENTITY columns, RETURNING, ON CONFLICT, window functions, EXPLAIN); users and privileges; backup with pg_dump. With PostGIS, the first GIS steps in SQL too: geometry columns, distances, spatial indexes and GeoJSON.",
  ko: "같은 마당서점 DB를 브라우저 안의 진짜 PostgreSQL 서버로 다룹니다. 서버를 시작하고(pg start) psql과 메타 명령(\\dt, \\d, \\x, \\timing, \\copy)을 쓰고, SQLite 실습의 SQL에 PostgreSQL이 더하는 것(IDENTITY 열, RETURNING, ON CONFLICT, 윈도우 함수, EXPLAIN)과 사용자·권한, pg_dump 백업을 실행합니다. PostGIS로 SQL 안에서 GIS도 시작합니다: geometry 열, 거리, 공간 인덱스, GeoJSON.",
}, { en: "PostgreSQL 18 + PostGIS 3.6 · 256 MB · about 28 MB download", ko: "PostgreSQL 18 + PostGIS 3.6 · 256 MB · 약 28 MB 내려받기" })}
${card(flaskLab, {
  en: "Python Lab's Flask virtual machine plus the sqlite3 shell. From the smallest app to a web app on the bookstore database (list, search, new orders, statistics, a JSON API), GIS pages on PostgreSQL + PostGIS (a map with Leaflet, the nearest branch, subway stations around it) and an app of your own: start the server and see it in the app preview panel.",
  ko: "Python Lab의 Flask 가상 머신에 sqlite3 셸을 더했습니다. 가장 작은 앱부터 마당서점 DB를 쓰는 웹 앱(목록·검색·주문 추가·통계·JSON API), PostgreSQL + PostGIS를 쓰는 GIS 페이지(Leaflet 지도, 가까운 지점, 주변 지하철역), 직접 만드는 앱까지 서버를 띄우고 앱 미리보기 창에서 확인합니다.",
}, { en: "Python 3.14 + Flask · 384 MB · about 25 MB download (+ 20 MB for the GIS examples)", ko: "Python 3.14 + Flask · 384 MB · 약 25 MB 내려받기 (GIS 예제는 + 20 MB)" })}
    </div>
  </main>

  <section class="howto" aria-label="How to use / 사용법">
    <ol>
      <li><span class="n">1</span><div><strong>${bothText("Pick a lab", "실습 고르기")}</strong><p>${bothText(
        "SQLite CLI and PostgreSQL are about SQL, with the sqlite3 shell and with psql on a server; Flask web is web programming on the same database.",
        "SQLite CLI와 PostgreSQL 실습은 SQL입니다(sqlite3 셸로, 서버를 둔 psql로). Flask 웹은 그 DB를 쓰는 웹 프로그래밍입니다."
      )}</p></div></li>
      <li><span class="n">2</span><div><strong>${bothText("Press ▶", "▶ 누르기")}</strong><p>${both({
        en: 'Each step\'s command is typed into the terminal. <span class="where sql">sqlite&gt;</span> steps run inside the sqlite3 shell, <span class="where psql">madang=#</span> steps inside psql, <span class="where shell">$</span> steps at the shell.',
        ko: '단계마다 명령이 터미널에 입력됩니다. <span class="where sql">sqlite&gt;</span> 단계는 sqlite3 셸 안에서, <span class="where psql">madang=#</span> 단계는 psql 안에서, <span class="where shell">$</span> 단계는 셸에서 실행됩니다.',
      })}</p></div></li>
      <li><span class="n">3</span><div><strong>${bothText("Change things", "고쳐 보기")}</strong><p>${both({
        en: "Edit with <code>nano</code>, or in VS Code on your computer with [Connect local folder]. The source listing follows your edits.",
        ko: "<code>nano</code>로 고치거나, [로컬 폴더 연결]로 내 컴퓨터의 VS Code에서 고칩니다. 아래 소스 목록도 고친 대로 바뀝니다.",
      })}</p></div></li>
    </ol>
  </section>

  <article class="notes" id="vscode">${both(vscodeNotes, "div")}
  </article>`,
  })
);

console.log(`generated index.html, ${labs.map((l) => `${l.id}/index.html (${l.examples.length} examples)`).join(", ")}`);
if (untranslated.length) console.log(`no English yet: ${untranslated.join("; ")}`);
