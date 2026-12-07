# DB 마당 — 브라우저에서 쓰는 SQLite, Flask, PostgreSQL 실습

웹브라우저에서 32비트 x86 Linux를 부팅해 마당서점 DB(Book, Customer, Orders, Imported_Book)로 실습하는 교육용 환경입니다. [Python Lab](../Python_lab)과 같은 구조(v86 에뮬레이터 + xterm.js + 정적 파일)이며, 정적 파일만으로 동작하므로 GitHub Pages에 그대로 배포됩니다. 모든 페이지는 영어/한국어를 고를 수 있으며 기본은 영어입니다(Python Lab과 같음).

배포: https://himmelsscheibevonnebra.github.io/db-madang/

| 페이지 | 가상 머신 | 내용 |
|---|---|---|
| `sqlite/` | **SQLite 이미지** — BusyBox + sqlite3 3.53 셸 + nano, 128 MB, 2.5 MB | sqlite3 명령줄 셸과 dot 명령, SELECT·집계·조인·부속질의, 변경·트랜잭션, 제약 조건·인덱스·뷰·트리거, 재귀 질의와 트리거, 로그와 장애 회복(롤백 저널, WAL), 공간 인덱스(R 트리), 파일·CSV·백업, 연습 문제 |
| `flask/` | **Flask 이미지** — Python Lab의 이미지 복사 + sqlite3 셸, 256 MB, 17 MB | 가장 작은 앱, 마당서점 웹 앱(Flask + sqlite3), 검색과 페이지 나누기, 도서 관리(CRUD), REST API(JSON), 로그인과 세션, 재고와 트랜잭션, SQL 주입과 XSS, 직접 만드는 앱, VS Code 연결 |
| `postgresql/` | **PostgreSQL 이미지** — BusyBox + PostgreSQL 17 서버와 psql + nano, 320 MB, 23 MB | psql 메타 명령, PostgreSQL다운 질의(DATE, ILIKE, string_agg, FETCH FIRST), 타입·제약 조건·스키마·권한, PL/pgSQL 함수·프로시저·트리거, 윈도 함수와 GROUPING SETS·crosstab, EXPLAIN ANALYZE와 B-tree·해시·부분 인덱스, 트랜잭션·잠금·격리 수준(두 번째 세션), 파일·페이지·WAL 들여다보기(pageinspect, pg_waldump, pg_buffercache), `\copy`·pg_dump, 연습 문제 |
| `index.html` | — | 세 실습 소개, "VS Code를 연결할 수 있나요?" |

- **▶ 버튼** — 단계마다 명령이 터미널에 입력됩니다. `sqlite>` 단계는 sqlite3 셸 안에서 실행되는 SQL·dot 명령이고, 셸(`$`)에 있을 때 누르면 페이지가 먼저 `sqlite3 madang.db`를 입력합니다. 반대로 `$` 단계를 sqlite3 안에서 누르면 `.quit`를 먼저 입력합니다(`js/lab.js`가 터미널의 마지막 프롬프트를 보고 판단). PostgreSQL 페이지는 같은 방식으로 `madang=#` 단계에 `psql madang`, `$` 단계에 `\q`를 씁니다(페이지의 `data-client="psql"`). 트랜잭션 안의 `madang=*#`, 오류 난 트랜잭션의 `madang=!#`도 psql 프롬프트로 봅니다.
- **한 페이지 = 가상 머신 하나** — 예제를 바꾸면 재부팅 없이 그 디렉터리로 `cd`합니다. 주소의 `#ex=<예제>`로 처음 예제를 고릅니다(예: `sqlite/#ex=join`).
- **살아 있는 소스, 앱 미리보기, 파일 올리기/받기** — Python Lab과 같습니다(`lab-srcwatch`, `web` 명령과 9p 다리, `/mnt/host`).
- **로컬 폴더 연결** — 내 컴퓨터의 폴더(VS Code에서 연 폴더)를 가상 머신의 `~/vscode`로 복사하고, 바뀔 때마다 다시 복사합니다. 아래 "VS Code 연결" 참고.

## 언어 (영어/한국어)

Python Lab과 같은 방식입니다. 모든 페이지는 두 언어를 함께 담고(`<span lang="en">`, `<span lang="ko">`), `js/lang.js`가 `<html data-lang>`으로 하나만 보입니다. 기본은 영어이고, 오른쪽 위의 EN/한국어 버튼으로 바꾼 선택은 그 브라우저에 저장됩니다(`db-madang-lang`). GitHub Pages에서는 Python Lab과 주소(origin)가 같으므로, 이 사이트에서 아직 고르지 않았으면 Python Lab에서 고른 언어(`python-lab-lang`)를 따릅니다. 터미널 상태 표시, 폴더 연결, 앱 미리보기의 메시지(`js/lab.js`)도 같은 선택을 따릅니다.

- 한국어 `content/<실습>.json`이 명령·테스트의 기준이고, `content/en/<실습>.json`에는 영어 문장(제목·요약·단계 설명)만 있습니다. 단계 수가 다르면 생성기가 멈춥니다. 실행 순서를 고치면 두 파일을 함께 고칩니다.
- 명령 요약은 `content/notes/<실습>.html`과 `content/notes/en/<실습>.html`.
- 영어 파일이 없는 부분도 생성은 되며(한국어가 두 언어 모두에 표시됨), 생성기가 마지막에 `no English yet:`으로 알려 줍니다.
- 마당서점 데이터(도서명, 고객 이름)와 웹 앱 화면, SQL 출력은 두 언어에서 같습니다(한국어). 영어 설명은 터미널에 나오는 값을 그대로 인용합니다. 가상 머신 안의 안내 파일(`sql/exercises.sql`의 질문, `my_app/README.md`, `madang_web/README.md`)은 두 언어로 적었습니다.

## 로컬 실행

```bash
python3 -m http.server 8000
# 브라우저에서 http://localhost:8000
```

`file://`로 직접 열면 WASM과 이미지를 불러오지 못하므로 반드시 HTTP 서버로 엽니다.

## 구성

```text
index.html, sqlite/, flask/,        생성된 페이지 (scripts/gen-pages.mjs)
  postgresql/
css/style.css, js/lab.js             스타일(Python Lab 기반), v86 + xterm.js + ▶ + 폴더 연결 + 미리보기
js/lang.js                           영어/한국어 선택 (Python Lab과 같은 방식)
build/, bios/, vendor/xterm/         v86, SeaBIOS/VGA BIOS, xterm.js        (Python Lab에서 복사)
images/bzImage                       Linux 6.12 i686 커널                    (Python Lab에서 복사)
images/sqlite/, flask/, postgresql/  게스트 이미지: rootfs.cpio.gz + 9p/      (scripts/build-images.py)
downloads/                           예제 폴더 zip (VS Code에서 열 프로젝트)  (scripts/build-images.py)

content/<실습>.json                   예제와 실행 순서, 한국어 (페이지와 테스트가 함께 씀)
content/en/*.json                    같은 내용의 영어 문장 (명령은 한국어 파일 것을 씀)
content/notes/[en/]*.html            페이지 아래의 명령 요약, 한국어/영어 (HTML 조각, 생성기가 태그 검사)
data/madang.sql                      마당서점 DB, SQLite 문법 (SQLite, Flask 이미지)
data/madang_pg.sql                   마당서점 DB, PostgreSQL 문법 (PostgreSQL 이미지의 ~/madang.sql)
rootfs/common/                       모든 이미지 공통: /init, inittab, 계정, lab-srcwatch, lab-sync
rootfs/<실습>/                        이미지별 파일: 호스트 이름, 프로필, web·flask 명령, reset-madang, /home/student
scripts/                             이미지 빌드, 페이지 생성, Alpine 서명 키, v86 9p 도구,
                                     make-pgdata.mjs (PostgreSQL 클러스터를 가상 머신 안에서 만듦)
tests/                               Node.js 헤드리스 테스트
```

## 게스트 환경

| 항목 | SQLite 이미지 | Flask 이미지 | PostgreSQL 이미지 |
|---|---|---|---|
| 커널 | Linux 6.12.40 i686, 단일 CPU (Python Lab과 같은 `bzImage`) | 같음 | 같음 |
| 메모리 | 128 MB | 256 MB | 320 MB (서버를 띄운 뒤 남는 메모리 약 180 MB) |
| 사용자 공간 | Alpine 3.24 x86: musl, BusyBox, sqlite 3.53.4(readline), nano | Python Lab의 이미지 그대로(Python 3.14 + 표준 라이브러리, nano) + sqlite 3.53.4 셸 | Alpine 3.24 x86: musl, BusyBox, nano, PostgreSQL 17.12 서버·클라이언트·contrib (`/usr/libexec/postgresql17`) |
| 9p (`/mnt/9p`) | `host`만 | `host` + `py/flask.zip` (Python Lab의 9p에서 꺼낸 것) | `host`만 |
| 홈 | `madang.db`, `madang.sql`, `sql/`, `data/`, `vscode/` | `flask_hello/`, `madang_web/`, `search_app/`, `crud_app/`, `rest_api/`, `login_app/`, `shop_app/`, `secure_app/`, `my_app/`, `vscode/` | `madang.sql`, `.psqlrc`, `sql/`, `data/`, `vscode/` |
| 프롬프트 | `student@sqlite-lab:~$` | `student@flask-lab:~$` | `student@postgresql-lab:~$`, psql은 `madang=#` |
| 부팅 | 약 3초 (처음 약 9 MB 내려받음) | 약 4초 (처음 약 25 MB, Flask는 첫 import 때) | 약 6초, 서버 시작 포함 (처음 약 23 MB) |

PostgreSQL 이미지는 로그인할 때 `/etc/profile.d/lab.sh`가 서버를 시작합니다(`pg_ctl start`, 로그 `/tmp/postgresql.log`). 서버는 `student` 계정으로 돌고 `student`가 슈퍼유저이며 인증은 `trust`입니다. 데이터 디렉터리는 `$PGDATA=/var/lib/postgresql/data`, 소켓은 `/run/postgresql`, 설정은 `postgresql.conf`가 포함하는 `/etc/postgresql/lab.conf`(shared_buffers 32 MB, 병렬 질의 끔, WAL 세그먼트 1 MB 등)입니다. `~/.psqlrc`가 페이저를 끄고 NULL을 `NULL`로 보입니다. `reset-madang`은 madang DB를 지우고 `~/madang.sql`로 다시 만듭니다. 수업 서버(PostgreSQL 16.4)와 버전이 다르지만 실습에 쓰는 문법과 기능은 같고, PostGIS는 없습니다.

SQLite 3.52부터 sqlite3 셸의 대화형 기본 출력이 머리글이 있는 `qbox`입니다(`.mode` → `qbox --quote relaxed`). 출력이 터미널이 아니면(파일, 파이프) `list` 모드입니다. 실습 내용은 이 동작에 맞춰 썼습니다.

### 마당서점 DB

`data/madang.sql`은 『데이터베이스 개론과 실습』의 마당서점 예제(Book, Customer, Orders, Imported_Book)를 SQLite 문법으로 옮긴 것입니다. 날짜는 `'YYYY-MM-DD'` 문자열이고 외래 키는 테이블 정의에 있습니다. 교재 판에 따라 고객 3번의 이름이나 주문 날짜가 다를 수 있으니, 수업에서 쓰는 판과 다르면 이 파일만 고치고 이미지를 다시 만듭니다(예제 단계의 설명 중 결과값을 말하는 부분도 함께 확인). 실습 중 DB를 처음 상태로 돌리려면:

```sh
rm -f madang.db && sqlite3 madang.db < madang.sql        # SQLite 실습
flask --app app init-db                                  # Flask 실습 (madang_web)
reset-madang                                             # PostgreSQL 실습
```

`data/madang_pg.sql`은 같은 데이터를 PostgreSQL 문법으로 옮긴 것입니다(`orderdate`가 `DATE`, `DROP TABLE ... CASCADE`). 둘을 고칠 때는 함께 고칩니다.

## VS Code 연결

**VS Code가 가상 머신에 직접 접속(Remote-SSH, Remote-Tunnels, 포트 포워딩)하는 것은 안 됩니다.**

1. 커널에 네트워크 카드 드라이버(ne2k, virtio-net)가 없어 게스트에는 `127.0.0.1`만 있습니다(Linux Lab 커널 설정: `CONFIG_NET`, 9p용 virtio만 있음). v86은 가상 NIC를 지원하지만 커널을 다시 빌드해야 합니다.
2. 가상 머신은 브라우저 탭 안에서 돕니다. 탭은 바깥에서 들어오는 TCP 연결을 받을 수 없고, v86의 네트워크(WebSocket 중계, `fetch`, wisp)도 탭에서 나가는 방향입니다. 들어오는 연결을 만들려면 내 PC에 중계 서버를 따로 띄워야 합니다.
3. Remote-SSH·Remote-Tunnels가 접속한 쪽에 설치하는 VS Code Server는 x64, arm64, armhf(Alpine은 x64, arm64)만 지원합니다. v86은 32비트 x86(i686)이므로 네트워크가 있어도 서버를 실행할 수 없습니다.

**대신 "로컬 폴더 연결"** 로 VS Code에서 고친 파일을 가상 머신에서 바로 실행합니다.

```text
VS Code에서 저장 ─▶ 페이지(js/lab.js)가 폴더를 1초마다 확인
                    └▶ /mnt/host/.sync/f<N>, index  (9p 공유 폴더)
                         └▶ 게스트 lab-sync가 1초마다 ~/vscode/<경로>로 복사
                              └▶ web start 중이면 파일 변경을 알아채고 앱 재시작 → 미리보기 갱신
```

- 페이지 쪽: Chrome·Edge는 `showDirectoryPicker()`로 폴더를 계속 지켜봅니다. Safari·Firefox는 `<input webkitdirectory>`로 폴더를 한 번 올립니다(고친 뒤 다시 누름).
- 게스트 쪽: `rootfs/common/usr/local/bin/lab-sync`(BusyBox 셸 스크립트, inittab에서 시작). 새 파일·바뀐 파일을 복사하고, 폴더에서 사라진 파일을 지웁니다.
- 한 방향(내 PC → VM)입니다. `.git`, `.venv`, `__pycache__`, `node_modules`, `instance`(Flask의 DB 폴더)는 건너뛰고, 8 MB가 넘는 파일도 건너뜁니다.
- 시작용 프로젝트: `downloads/madang_web.zip`, `downloads/madang_sqlite.zip` (각 페이지의 "VS Code 연결" 예제와 첫 페이지에 링크).
- 디버거까지 쓰려면 같은 프로젝트를 내 PC에서 직접 실행합니다(`madang_web/README.md`). 마당서점 앱은 macOS의 AirPlay가 쓰는 5000번을 피해 5050번을 씁니다.

## web 명령 (Flask 이미지)

Python Lab의 `web`을 복사해 다음을 더했습니다.

- `web post PATH 'name=value&...'` — 폼 제출(POST)을 터미널에서. 리다이렉트를 따라간 화면을 보여 줍니다.
- `web json METHOD PATH ['{...}']` — JSON API 호출. 상태 코드와 JSON 응답을 보기 좋게 출력합니다(`rest_api` 예제).
- 쿠키 — 앱이 보낸 쿠키(로그인 세션, `flash()` 메시지)를 `/tmp/web-server.cookies`에 두고 다음 요청에 보냅니다. `web` 명령과 미리보기 창이 같은 쿠키를 쓰므로 브라우저 하나처럼 동작합니다(`crud_app`, `login_app`, `shop_app` 예제). `web start`·`web stop`이 지웁니다.
- 한글 주소(`web get '/books?q=축구'`)를 UTF-8로 인코딩해 보냅니다.
- 파일을 저장해 앱이 다시 시작하는 동안 `web get`/`show`가 실패하지 않고 기다립니다. 앱이 오류로 멈춰 있으면 `web log`를 보라고 알려 줍니다.

## 이미지 빌드

**Docker가 필요 없습니다.** Python 3.14(zstd 내장)와 `openssl`만 있으면 됩니다.

```bash
scripts/build-images.py              # 모든 이미지
scripts/build-images.py sqlite       # 하나만 (sqlite, flask, postgresql)
```

- **SQLite 이미지**: Alpine 3.24 main/x86의 `APKINDEX.tar.gz`를 받아 서명을 `scripts/alpine-keys/`의 공개 키로 확인하고(`openssl dgst -verify`), 패키지(`musl busybox sqlite nano ncurses-terminfo-base`와 의존성)를 받아 색인의 체크섬(`Q1…`, `datahash`)으로 확인한 뒤 압축만 풀어 cpio를 만듭니다. 설치 스크립트는 실행하지 않으므로 BusyBox 명령 링크는 부팅할 때 `/init`이 만듭니다. 받은 패키지는 `.cache/`에 남습니다. 다른 Alpine 버전: `ALPINE_VERSION=3.23`.
- **Flask 이미지**: `../Python_lab/images/rootfs.cpio.gz`(다른 위치: `PYTHON_LAB=...`)를 풀어 `/home/student`와 이 저장소가 주는 파일(`rootfs/common`, `rootfs/flask`)을 바꾸고(마당서점 DB를 쓰는 앱 폴더마다 `data/madang.sql`과 `madang_web`의 `style.css`를 복사: `FLASK_DB_APPS`), pandas용 `lab-9p.pth`를 빼고, Alpine의 `sqlite` 패키지에서 `/usr/bin/sqlite3`를 더합니다. 9p에는 Python Lab의 9p에서 꺼낸 `flask.zip` 하나만 둡니다. Python Lab이 없으면 지금의 `images/flask`를 바탕으로 다시 만듭니다(overlay만 바꿀 때).
- **PostgreSQL 이미지**: 패키지는 SQLite 이미지와 같은 방식으로 받습니다(`postgresql17`, `-client`, `-contrib`와 의존성). 데이터베이스 클러스터는 두 단계로 만듭니다. (1) 클러스터 없는 이미지를 만들어 `scripts/make-pgdata.mjs`가 Node.js에서 v86으로 부팅하고, 가상 머신 안에서 `initdb`(UTF8, 로캘 없음, WAL 세그먼트 1 MB), madang DB 생성, `VACUUM ANALYZE`를 한 뒤 데이터 디렉터리를 9p로 꺼냅니다(1분 안쪽, 데이터 디렉터리 약 35 MB). (2) 그 tar를 넣어 최종 이미지를 만듭니다. tar는 `.cache/alpine-v3.24-x86/pgdata-<해시>.tar`에 남고, 해시는 패키지 버전, `data/madang_pg.sql`, `make-pgdata.mjs`로 정하므로 이것들이 그대로면 다시 만들지 않습니다.
- 9p 변환은 Python Lab과 같은 v86 도구(`scripts/v86/fs2json.py`, `copy-to-sha256.py`)를 씁니다. 파일은 각자의 수정 시각을 유지하고, 만들어진 항목은 입력 중 가장 최근 시각을 쓰므로 같은 입력이면 같은 결과가 나옵니다.

예제 파일(`rootfs/*/home/student`, `data/madang.sql`, `data/madang_pg.sql`)을 고친 뒤에도 이미지를 다시 만들어야 가상 머신에 반영됩니다. 그다음 페이지를 다시 생성합니다.

## 페이지 생성

```bash
node scripts/gen-pages.mjs
```

`content/<실습>.json`과 `content/en/<실습>.json`의 필드 설명은 `scripts/gen-pages.mjs` 맨 위에 있습니다. 단계는 `{"cmd": "..."}`(셸) 또는 `{"sql": "..."}`(SQL 프롬프트: 실습의 `client`가 `sqlite`면 sqlite>, `psql`이면 madang=#)이고, 여러 줄 SQL은 `\n`으로 씁니다. 소스 목록은 이미지에 들어가는 파일(`rootfs/<이미지>/home/student/...`, `madang.sql`은 `data/`)을 읽습니다.

## 테스트

```bash
node tests/steps-test.mjs            # 모든 예제의 실행 순서 (sqlite, flask, postgresql 또는 예제 이름으로 좁히기)
node tests/env-test.mjs              # 환경, 파일 주고받기, 폴더 연결(lab-sync), Flask 미리보기 다리, PostgreSQL 서버와 psql 프롬프트
```

브라우저 없이 v86으로 이미지를 부팅해 페이지와 같은 직렬 콘솔에 입력합니다. SQL 단계는 실제로 sqlite>나 psql 프롬프트에서 실행하고(▶와 같은 방식), 예제의 `expect` 문자열이 출력에 있는지 확인합니다. `VERBOSE=1`이면 게스트 콘솔이 보이고, 전체 기록은 `tests/out/<실습>.log`에 남습니다.

## GitHub Pages 배포

저장소 **Settings → Pages → Deploy from a branch → `main` / `(root)`**. 모든 경로가 상대 경로이고 `.nojekyll`이 있어 파일이 그대로 제공됩니다. `.cache/`, `tests/out/`은 올리지 않습니다(`.gitignore`). "로컬 폴더 연결"의 폴더 지켜보기(`showDirectoryPicker`)는 HTTPS 또는 localhost에서만 동작하는데, GitHub Pages는 HTTPS이므로 그대로 됩니다.

## 제약

- v86은 32비트 단일 코어 에뮬레이터라 실제 PC보다 수십 배 느립니다. Flask 앱 시작에 5~10초가 걸립니다. PostgreSQL에서 10만 행 테이블을 만드는 데 수 초, 인덱스가 없는 질의는 수백 ms가 걸립니다(인덱스 예제는 이 차이를 보여 줌).
- PostgreSQL의 데이터도 메모리(initramfs)에 있으므로 큰 테이블은 만들 수 없습니다. 실습 예제는 10만 행까지 씁니다.
- 네트워크가 없어 `pip install`, 외부 API 호출, 내 브라우저에서 Flask 서버 직접 접속은 할 수 없습니다(앱 미리보기 창으로 대신).
- 게스트 상태는 브라우저 메모리에만 있으며 새로 고치면 초기화됩니다. 남길 파일은 `/mnt/host`로 복사해 **받기**로 저장합니다.

## 라이선스 및 소스

`images/`에는 Alpine Linux 바이너리 패키지가 들어 있습니다: BusyBox(GPL-2.0), musl(MIT), SQLite(public domain), nano·readline(GPL-3.0), ncurses(MIT), PostgreSQL 이미지의 PostgreSQL(PostgreSQL License)과 의존 라이브러리(ICU, OpenSSL, libxml2, OpenLDAP, Cyrus SASL, gdbm, lz4, zstd, xz, zlib, tzdata), 그리고 Flask 이미지의 Python(PSF-2.0)과 Python Lab이 넣은 패키지들, `images/flask/9p`의 Flask·Werkzeug·Jinja2 등(BSD 계열). 대응 소스는 [Alpine aports](https://gitlab.alpinelinux.org/alpine/aports)의 3.24 브랜치와 Alpine 미러의 소스 패키지로 제공됩니다. `images/bzImage`는 Linux 커널(GPL-2.0)로 Linux Lab의 Buildroot 설정으로 재현할 수 있습니다. v86은 BSD-2-Clause(`build/LICENSE.v86`, `scripts/v86/LICENSE`), xterm.js는 MIT(`vendor/xterm/LICENSE`), SeaBIOS는 LGPL-3.0입니다.
