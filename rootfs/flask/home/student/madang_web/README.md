# 마당서점 웹 앱 (Flask + SQLite)

## 웹 실습(가상 머신)에서

```sh
flask --app app init-db     # madang.sql → instance/madang.db
web start                   # 서버 시작, 터미널 아래 미리보기 창에 표시
web get /books              # 화면을 글자로
web stop
```

## 내 PC(VS Code)에서

```sh
python3 -m venv .venv
source .venv/bin/activate           # Windows: .venv\Scripts\activate
pip install -r requirements.txt
flask --app app init-db
python3 app.py                      # http://127.0.0.1:5050
```

VS Code에서 고친 파일을 웹 실습의 가상 머신에서 바로 실행하려면, 실습 페이지의
**로컬 폴더 연결**로 이 폴더를 고르세요. 파일이 `~/vscode`로 복사되고, 저장할 때마다
다시 복사됩니다. (`cd ~/vscode && flask --app app init-db && web start`)

## 파일

| 파일 | 내용 |
|---|---|
| `app.py` | 라우트(주소 → 함수), DB 연결(`get_db`), `init-db` 명령 |
| `madang.sql` | 테이블 정의와 예제 데이터 (SQLite 실습과 같은 파일) |
| `templates/` | Jinja 템플릿 (`base.html`을 나머지가 상속) |
| `static/style.css` | 화면 스타일 |
| `instance/madang.db` | `init-db`가 만드는 DB 파일 (제출하지 않음) |

---

# The madang bookstore web app (Flask + SQLite)

**In the web lab (virtual machine):** `flask --app app init-db` (madang.sql → instance/madang.db), then `web start`; the app appears in the preview panel under the terminal. `web get /books` shows a page as text, `web stop` stops it.

**On your computer (VS Code):**

```sh
python3 -m venv .venv
source .venv/bin/activate           # Windows: .venv\Scripts\activate
pip install -r requirements.txt
flask --app app init-db
python3 app.py                      # http://127.0.0.1:5050
```

To run files edited in VS Code in the lab's virtual machine, choose this folder with **Connect local folder** on the lab page. The files are copied to `~/vscode`, and again on every save (`cd ~/vscode && flask --app app init-db && web start`).

Files: `app.py` (routes, the database connection `get_db`, the `init-db` command), `madang.sql` (tables and sample data, the same file as in the SQLite lab), `templates/` (Jinja templates extending `base.html`), `static/style.css`, `instance/madang.db` (made by `init-db`, not submitted).
