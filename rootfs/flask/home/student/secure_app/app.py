"""SQL 주입과 XSS — 위험한 코드와 안전한 코드를 나란히 두고 직접 공격해 보는 Flask 앱

    web start                 (가상 머신)
    python3 app.py            (내 PC) 브라우저에서 http://127.0.0.1:5056

교재 9장 9.8절(응용 보안). 같은 기능을 두 벌 만들었다.
  /bad/...   입력을 SQL 문자열이나 HTML에 그대로 이어 붙인다. 따라 하면 안 되는 코드다.
  /good/...  값은 ? 자리표시자로 따로 넘기고, 화면에 낼 때는 Jinja2가 이스케이프한다.

시험용 계정: admin / madang-admin,  jisung / madang1,  yuna / madang1
BadMember는 비밀번호를 그대로, Member는 솔트를 넣은 해시로 저장한다(/members에서 비교).
"""
import sqlite3
from pathlib import Path

from flask import Flask, g, redirect, render_template, request, url_for
from werkzeug.security import check_password_hash, generate_password_hash

BASE = Path(__file__).resolve().parent
DATABASE = BASE / "instance" / "madang.db"

app = Flask(__name__)

# 이 에뮬레이터는 실제 PC보다 수십 배 느려서 해시 반복 횟수를 줄였다.
# 실제 서비스에서는 generate_password_hash(password)의 기본값을 쓴다.
HASH_METHOD = "pbkdf2:sha256:20000"

EXTRA_SQL = """
DROP TABLE IF EXISTS BadMember;
DROP TABLE IF EXISTS Member;
DROP TABLE IF EXISTS Review;
CREATE TABLE BadMember (username TEXT PRIMARY KEY, password TEXT NOT NULL);
CREATE TABLE Member (username TEXT PRIMARY KEY, password_hash TEXT NOT NULL);
CREATE TABLE Review (reviewid INTEGER PRIMARY KEY, name TEXT NOT NULL, body TEXT NOT NULL);
INSERT INTO Review (name, body) VALUES ('박지성', '사진이 많아서 아이와 함께 읽기 좋았어요.');
"""
DEMO_MEMBERS = [("admin", "madang-admin"), ("jisung", "madang1"), ("yuna", "madang1")]


def init_db():
    DATABASE.parent.mkdir(exist_ok=True)
    con = sqlite3.connect(DATABASE)
    con.executescript((BASE / "madang.sql").read_text(encoding="utf-8") + EXTRA_SQL)
    con.executemany("INSERT INTO BadMember VALUES (?, ?)", DEMO_MEMBERS)
    con.executemany("INSERT INTO Member VALUES (?, ?)",
                    [(u, generate_password_hash(p, HASH_METHOD)) for u, p in DEMO_MEMBERS])
    con.commit()
    con.close()


@app.cli.command("init-db")
def init_db_command():
    """DB를 처음 상태로 만든다."""
    init_db()
    print("Initialized the database: instance/madang.db")


def get_db():
    if "db" not in g:
        if not DATABASE.exists():
            init_db()                      # 처음 실행할 때 DB를 만든다
        g.db = sqlite3.connect(DATABASE)
        g.db.row_factory = sqlite3.Row
    return g.db


@app.teardown_appcontext
def close_db(exc):
    db = g.pop("db", None)
    if db is not None:
        db.close()


def run(sql, values=()):
    """SQL을 실행해 (행 목록, 오류 메시지)를 돌려준다. 오류도 화면에 그대로 보여 준다."""
    try:
        return get_db().execute(sql, values).fetchall(), None
    except sqlite3.Error as e:
        return [], f"{type(e).__name__}: {e}"


@app.get("/")
def index():
    return render_template("index.html")


# ---------------------------------------------------------------- 1. 검색: SQL 주입

@app.get("/bad/search")
def bad_search():
    q = request.args.get("q", "")
    # 위험: 입력을 SQL 문자열에 그대로 이어 붙인다. 따옴표 하나로 SQL의 뜻이 바뀐다.
    sql = f"SELECT bookid, bookname, publisher, price FROM Book WHERE bookname LIKE '%{q}%'"
    rows, error = run(sql)
    return render_template("search.html", mode="bad", q=q, sql=sql, values=None,
                           rows=rows, error=error)


@app.get("/good/search")
def good_search():
    q = request.args.get("q", "")
    # 안전: SQL은 고정하고, 값은 ? 자리로 따로 넘긴다. 무엇을 넣어도 값으로만 쓰인다.
    sql = "SELECT bookid, bookname, publisher, price FROM Book WHERE bookname LIKE ?"
    values = [f"%{q}%"]
    rows, error = run(sql, values)
    return render_template("search.html", mode="good", q=q, sql=sql, values=values,
                           rows=rows, error=error)


# ---------------------------------------------------------------- 2. 로그인: SQL 주입과 비밀번호 저장

@app.route("/bad/login", methods=["GET", "POST"])
def bad_login():
    sql = error = user = None
    username = request.form.get("username", "")
    if request.method == "POST":
        password = request.form.get("password", "")
        # 위험: 이어 붙인 SQL + 비밀번호를 그대로 저장한 테이블
        sql = (f"SELECT username FROM BadMember "
               f"WHERE username = '{username}' AND password = '{password}'")
        rows, error = run(sql)
        user = rows[0]["username"] if rows else None
    return render_template("login.html", mode="bad", sql=sql, values=None, error=error,
                           tried=request.method == "POST", user=user, username=username)


@app.route("/good/login", methods=["GET", "POST"])
def good_login():
    sql = values = error = user = None
    username = request.form.get("username", "")
    if request.method == "POST":
        password = request.form.get("password", "")
        # 안전: 아이디는 ? 로 넘기고, 비밀번호는 저장된 해시와 비교한다
        sql = "SELECT username, password_hash FROM Member WHERE username = ?"
        values = [username]
        rows, error = run(sql, values)
        if rows and check_password_hash(rows[0]["password_hash"], password):
            user = rows[0]["username"]
    return render_template("login.html", mode="good", sql=sql, values=values, error=error,
                           tried=request.method == "POST", user=user, username=username)


@app.get("/members")
def members():
    """DB 파일이 새어 나갔다면 공격자가 보게 될 것"""
    bad = get_db().execute("SELECT * FROM BadMember").fetchall()
    good = get_db().execute("SELECT * FROM Member").fetchall()
    return render_template("members.html", bad=bad, good=good)


# ---------------------------------------------------------------- 3. 서평: XSS

@app.get("/bad/reviews")
def bad_reviews():
    rows = get_db().execute("SELECT * FROM Review ORDER BY reviewid").fetchall()
    return render_template("reviews.html", mode="bad", reviews=rows)


@app.get("/good/reviews")
def good_reviews():
    rows = get_db().execute("SELECT * FROM Review ORDER BY reviewid").fetchall()
    return render_template("reviews.html", mode="good", reviews=rows)


@app.post("/reviews")
def add_review():
    # 저장은 두 화면이 같다(? 로 안전하게). 차이는 화면에 낼 때다(reviews.html).
    name = request.form.get("name", "").strip() or "손님"
    body = request.form.get("body", "").strip()
    if body:
        db = get_db()
        db.execute("INSERT INTO Review (name, body) VALUES (?, ?)", (name, body))
        db.commit()
    back = "good_reviews" if request.form.get("back") == "good" else "bad_reviews"
    return redirect(url_for(back))


if __name__ == "__main__":
    app.run(host="127.0.0.1", port=5056)
