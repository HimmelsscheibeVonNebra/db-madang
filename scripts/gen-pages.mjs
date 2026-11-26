// Generates the static site from content/ and the files in the guest images.
//
//   index.html            hub: the two labs, how they work, VS Code question
//   sqlite/index.html     SQLite CLI lab   (content/sqlite.json, images/sqlite)
//   flask/index.html      Flask lab        (content/flask.json,  images/flask)
//
//   node scripts/gen-pages.mjs
//
// content/<lab>.json
//   {
//     "id": "sqlite", "image": "sqlite", "memory": 128,   page dir, images/<image>, MB
//     "nav": "...", "title": "...", "eyebrow": "...", "lead": "...",
//     "db": "madang.db",              database an SQL step opens (sqlite3 <db>)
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
//         { "cmd": "nano x", "manual": true }         the test does not run it
//       ],
//       "expect": "text" | ["text", ...],  must appear in the output (tests)
//       "manual": false,     true: needs the reader (the test skips the example)
//       "slow": false,       true: loads Flask (longer timeout, note shown)
//       "notes": "..."       callout under the steps
//     }]
//   }
//
// Files shown under 소스 are read from rootfs/<image>/home/student/<path>;
// madang.sql comes from data/madang.sql (scripts/build-images.py copies it).
// All text is plain text (escaped here), except the notes, which are HTML
// fragments checked against a short list of tags.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");
const exists = (rel) => fs.existsSync(path.join(ROOT, rel));
const SITE = "DB 마당";

function write(rel, content) {
  const file = path.join(ROOT, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}

const esc = (s) =>
  String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const labs = ["sqlite", "flask"].map((id) => JSON.parse(read(`content/${id}.json`)));

// The file as the guest has it under /home/student
function homeFile(lab, rel) {
  const p = `rootfs/${lab.image}/home/student/${rel}`;
  if (exists(p)) return p;
  if (path.posix.basename(rel) === "madang.sql") return "data/madang.sql";
  throw new Error(`${lab.id}: no ${p}`);
}

// ---------------------------------------------------------------- templates

function topbar(root, current) {
  return `  <div class="topbar">
    <div class="topbar-inner">
      <a class="brand" href="${root}index.html"><span class="logo" aria-hidden="true">DB</span><span>${SITE}</span></a>
      <nav class="chapnav" aria-label="실습">
${labs
  .map((l) => `        <a href="${root}${l.id}/index.html"${l.id === current ? ' aria-current="page"' : ""}>${esc(l.nav)}</a>`)
  .join("\n")}
        <a href="${root}index.html#vscode"${current === "vscode" ? ' aria-current="page"' : ""}>VS Code 연결</a>
      </nav>
    </div>
  </div>`;
}

function layout({ title, root, current, body, lab }) {
  const full = title === SITE ? SITE : `${title} · ${SITE}`;
  const labAttrs = lab
    ? ` data-image="${esc(lab.image)}" data-memory="${lab.memory}" data-lab-dir="${esc(lab.examples[0].dir || "")}"${lab.db ? ` data-db="${esc(lab.db)}"` : ""}`
    : "";
  return `<!DOCTYPE html>
<html lang="ko">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${esc(full)}</title>
  <link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='7' fill='%232b4f3a'/%3E%3Ctext x='4' y='22' font-family='monospace' font-size='15' font-weight='700' fill='%23f3d35b'%3EDB%3C/text%3E%3C/svg%3E">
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
  const host = `student@${lab.image}-lab`;
  return `    <section class="machine">
      <div class="toolbar">
        <button id="reset" type="button">재부팅</button>
        <label class="upload">파일 올리기<input id="upload" type="file" multiple hidden></label>
        <form id="download-form" class="download">
          <input id="download-name" type="text" placeholder="/mnt/host/파일 이름" aria-label="받을 파일 이름 (/mnt/host 안)" spellcheck="false" autocomplete="off">
          <button type="submit">받기</button>
        </form>
        <span id="status" role="status">준비 중…</span>
      </div>
      <div class="syncbar">
        <button id="sync-folder" type="button" title="내 컴퓨터의 폴더(VS Code에서 연 폴더)를 ~/vscode로 복사하고, 바뀔 때마다 다시 복사합니다">로컬 폴더 연결</button>
        <input id="sync-input" type="file" webkitdirectory multiple hidden>
        <button id="sync-stop" type="button" hidden>연결 끊기</button>
        <span id="sync-status" class="muted" role="status">VS Code에서 연 폴더를 <code>~/vscode</code>로 복사합니다 (저장할 때마다 다시)</span>
      </div>
      <div class="term-window">
        <div class="term-bar" aria-hidden="true"><span class="dots"><i></i><i></i><i></i></span><span>${host}</span></div>
        <div class="terminal-wrap"><div id="terminal"></div></div>
      </div>
${lab.image === "flask" ? `      <section id="preview" class="preview" hidden>
        <form id="preview-form" class="preview-bar">
          <strong>앱 미리보기</strong>
          <span id="preview-port" class="muted"></span>
          <input id="preview-path" type="text" value="/" aria-label="주소" spellcheck="false" autocomplete="off">
          <button type="submit">열기</button>
          <span id="preview-info" class="muted" role="status"></span>
        </form>
        <iframe id="preview-frame" title="앱 미리보기" sandbox="allow-same-origin allow-forms"></iframe>
      </section>
` : ""}      <p class="hint">${hint}</p>
    </section>`;
}

const COMMON_HINT =
  "편집기는 <code>nano</code>(저장 <kbd>Ctrl</kbd>+<kbd>O</kbd>, 종료 <kbd>Ctrl</kbd>+<kbd>X</kbd>)와 <code>vi</code>입니다. " +
  "올린 파일은 <code>/mnt/host</code>에 나타나고, 결과 파일은 <code>cp 파일 /mnt/host/</code> 후 이름을 입력하고 <b>받기</b>를 누르면 내 컴퓨터에 저장됩니다. " +
  "새로 고치거나 재부팅하면 처음 상태로 돌아갑니다.";

// steps: [{ cmd | sql, note, manual }]
function stepsHtml(steps) {
  return `<ol class="steps">
${steps
  .map((s) => {
    const where = s.sql !== undefined ? "sql" : "shell";
    const text = s.sql ?? s.cmd;
    const prompt = where === "sql" ? "sqlite&gt;" : "$";
    return `          <li${s.manual ? ' class="manual"' : ""}>
            <div class="cmd"><button type="button" data-cmd="${esc(text)}"${where === "sql" ? ' data-where="sql"' : ""} title="터미널에서 실행" aria-label="실행: ${esc(text)}">▶</button><code><span class="where ${where}" aria-hidden="true">${prompt}</span>${esc(text)}</code></div>
${s.note ? `            <p>${esc(s.note)}</p>\n` : ""}          </li>`;
  })
  .join("\n")}
        </ol>`;
}

// path: the file in the guest (/home/student/...).  js/lab.js redraws the
// listing when the file is edited there (lab-srcwatch in the guest).
function sourceHtml(name, text, open, guestPath) {
  const lines = text.replace(/\n$/, "").split("\n");
  return `    <details class="source"${open ? " open" : ""} data-path="${esc(guestPath)}">
      <summary>${esc(name)} <span class="muted src-lines">${lines.length}줄</span><span class="src-edited" hidden>터미널에서 수정됨</span></summary>
      <pre class="code"><code>${lines.map((l) => `<span class="ln">${esc(l) || " "}</span>`).join("\n")}</code></pre>
    </details>`;
}

const callout = (html) => `        <p class="callout">${html}</p>\n`;

// ---------------------------------------------------------------- notes

// content/notes/<lab>.html is an HTML fragment inlined into the page.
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

const ZIPS = { sqlite: "madang_sqlite.zip", flask: "madang_web.zip" };

function examplePanel(lab, ex, first) {
  const dir = ex.dir || "";
  const db = ex.db && ex.db !== lab.db ? ` data-db="${esc(ex.db)}"` : "";
  const hasSql = ex.steps.some((s) => s.sql !== undefined);
  const zip = ZIPS[lab.id];
  const panel = `      <section class="ex-panel" data-ex="${esc(ex.name)}" data-dir="${esc(dir)}"${db}${first ? "" : " hidden"}>
        <h2>${esc(ex.title)} <span class="muted">~${dir ? "/" + esc(dir) : ""}</span></h2>
        <p>${esc(ex.summary)}</p>
${ex.name === "vscode" ? `        <p class="download-zip"><a class="btn primary" href="../downloads/${zip}" download>${zip} 받기</a> <span class="muted">예제 폴더 (VS Code로 열기)</span></p>\n` : ""}        <h3>실행 순서</h3>
        ${stepsHtml(ex.steps)}
${hasSql ? callout("<span class=\"where sql\">sqlite&gt;</span> 단계는 sqlite3 셸 안에서 실행됩니다. 셸($)에 있으면 ▶가 먼저 <code>sqlite3 " + esc(ex.db || lab.db) + "</code>를 입력하고, <span class=\"where shell\">$</span> 단계는 반대로 <code>.quit</code>를 먼저 입력합니다.") : ""}${ex.manual || ex.steps.some((s) => s.manual) ? callout("직접 입력하거나 페이지 밖에서 해야 하는 단계가 있습니다. 터미널을 클릭한 뒤 입력하세요 (중단: <kbd>Ctrl</kbd>+<kbd>C</kbd>).") : ""}${ex.slow ? callout("Flask는 처음 쓸 때 필요한 파일을 내려받고, 에뮬레이터 안에서 불러오는 데 5~10초가 걸립니다. 프롬프트가 다시 나올 때까지 기다리세요.") : ""}${ex.notes ? callout(esc(ex.notes)) : ""}      </section>`;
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
      if ((s.cmd === undefined) === (s.sql === undefined)) throw new Error(`${lab.id}/${ex.name}: a step needs "cmd" or "sql"`);
    }
  }
  const built = lab.examples.map((ex, i) => examplePanel(lab, ex, i === 0));
  const picker = `      <nav class="ex-picker" aria-label="예제">
        <h2>예제</h2>
        <div class="ex-buttons">
${lab.examples.map((ex, i) => `          <button type="button" data-pick="${esc(ex.name)}" aria-pressed="${i === 0}">${esc(ex.title)}</button>`).join("\n")}
        </div>
      </nav>`;
  const steps = lab.examples.reduce((n, ex) => n + ex.steps.length, 0);
  return layout({
    title: lab.title,
    root: "../",
    current: lab.id,
    lab,
    body: `  <header class="page-head">
    <p class="eyebrow">${esc(lab.eyebrow)} · 예제 ${lab.examples.length}개 · 단계 ${steps}개</p>
    <h1>${esc(lab.title)}</h1>
    <p class="lead">${esc(lab.lead)} <a href="#notes">명령 요약 ↓</a></p>
  </header>
  <main>
${machine(lab, `이 페이지의 예제는 모두 한 가상 머신에서 실행합니다. 다른 예제를 고르면 같은 터미널에서 그 디렉터리로 <code>cd</code>하며, 고친 파일은 그대로 남습니다. ${COMMON_HINT}`)}
    <aside class="guide">
${picker}
${built.map((b) => b.panel).join("\n")}
    </aside>
  </main>
  <section class="sources">
    <h2>소스</h2>
${built.map((b) => b.sources).join("\n")}
  </section>
  <article class="notes" id="notes">
${loadNotes(lab.notes)}
  </article>`,
  });
}

for (const lab of labs) write(`${lab.id}/index.html`, labPage(lab));

// ---------------------------------------------------------------- hub

const card = (lab, blurb, chips) => `      <article class="chapter-card">
        <a class="chapter-card-head" href="${lab.id}/index.html">
          <span class="ch-num">${lab.image === "sqlite" ? "SQL" : "Py"}</span>
          <span class="ch-name">${esc(lab.title)}<small>${esc(lab.eyebrow)}</small></span>
          <span class="ch-go" aria-hidden="true">→</span>
        </a>
        <p class="ch-sum">${blurb}</p>
        <ul class="chips">
${lab.examples.map((ex) => `          <li><a href="${lab.id}/index.html#ex=${esc(ex.name)}">${esc(ex.title)}</a></li>`).join("\n")}
        </ul>
        <p class="ch-short">${chips}</p>
      </article>`;

const [sqliteLab, flaskLab] = labs;
write(
  "index.html",
  layout({
    title: SITE,
    root: "",
    current: "home",
    body: `  <header class="hero">
    <div class="hero-text">
      <p class="eyebrow">데이터베이스 실습 · 마당서점 DB</p>
      <h1>브라우저에서 바로 쓰는 SQLite와 Flask</h1>
      <p class="lead">설치할 것이 없습니다. 페이지를 열면 브라우저 안에서 작은 x86 Linux가 부팅되고, sqlite3 셸로 마당서점 DB에 질의하거나 Flask로 그 DB를 쓰는 웹 앱을 만들어 실행합니다. 예제를 고르고 ▶를 누르면 명령이 터미널에 입력됩니다.</p>
      <div class="hero-actions">
        <a class="btn primary" href="sqlite/index.html">SQLite CLI 실습</a>
        <a class="btn" href="flask/index.html">Flask 웹 실습</a>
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
${card(sqliteLab, "sqlite3 명령줄 셸로 마당서점 DB를 엽니다. dot 명령(.tables, .schema, .mode, .import, .dump, .backup), SELECT·집계·조인·부속질의, 데이터 변경과 트랜잭션, 제약 조건·인덱스·뷰·트리거를 단계별로 실행합니다.", "BusyBox + sqlite 3.53 · 128 MB · 약 9 MB 내려받기")}
${card(flaskLab, "Python Lab의 Flask 가상 머신에 sqlite3 셸을 더했습니다. 가장 작은 앱부터 마당서점 DB를 쓰는 웹 앱(목록·검색·주문 추가·통계·JSON API), 직접 만드는 앱까지 서버를 띄우고 앱 미리보기 창에서 확인합니다.", "Python 3.14 + Flask · 256 MB · 약 25 MB 내려받기")}
    </div>
  </main>

  <section class="howto" aria-label="사용법">
    <ol>
      <li><span class="n">1</span><div><strong>실습 고르기</strong><p>SQLite CLI는 SQL과 sqlite3 셸 명령, Flask 웹은 그 DB를 쓰는 웹 프로그래밍입니다.</p></div></li>
      <li><span class="n">2</span><div><strong>▶ 누르기</strong><p>단계마다 명령이 터미널에 입력됩니다. <span class="where sql">sqlite&gt;</span> 단계는 sqlite3 셸 안에서, <span class="where shell">$</span> 단계는 셸에서 실행됩니다.</p></div></li>
      <li><span class="n">3</span><div><strong>고쳐 보기</strong><p><code>nano</code>로 고치거나, [로컬 폴더 연결]로 내 컴퓨터의 VS Code에서 고칩니다. 아래 소스 목록도 고친 대로 바뀝니다.</p></div></li>
    </ol>
  </section>

  <article class="notes" id="vscode">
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
      <li>예제 폴더를 받아 풀고 VS Code로 엽니다: <a href="downloads/madang_web.zip">madang_web.zip</a> (Flask) · <a href="downloads/madang_sqlite.zip">madang_sqlite.zip</a> (SQLite)</li>
      <li>실습 페이지의 터미널 위에 있는 <strong>[로컬 폴더 연결]</strong>을 누르고 그 폴더를 고릅니다.</li>
      <li>페이지가 폴더를 읽어 가상 머신의 <code>~/vscode</code>로 복사하고, 1초마다 확인해 바뀐 파일을 다시 복사합니다.</li>
      <li>Flask: <code>cd ~/vscode &amp;&amp; flask --app app init-db &amp;&amp; web start</code>. 이후 VS Code에서 저장하면 앱이 저절로 다시 시작하고 미리보기 창이 새로 그려집니다.</li>
    </ol>
    <p>Chrome·Edge에서는 폴더를 계속 지켜봅니다(File System Access API). Safari·Firefox에서는 폴더를 한 번 올리는 방식이라 고친 뒤 다시 누릅니다. 복사는 내 컴퓨터 → 가상 머신 한 방향이고, <code>.git</code>, <code>.venv</code>, <code>__pycache__</code>, <code>instance</code> 폴더는 건너뜁니다. 디버거까지 쓰려면 같은 프로젝트를 내 PC에서 직접 실행하세요(<a href="flask/index.html#notes">Flask 페이지의 '내 PC에서 실행하기'</a>).</p>
  </article>`,
  })
);

console.log(`generated index.html, ${labs.map((l) => `${l.id}/index.html (${l.examples.length} examples)`).join(", ")}`);
