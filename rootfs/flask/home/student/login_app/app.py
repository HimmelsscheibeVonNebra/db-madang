"""회원 로그인 — 비밀번호 해시, 세션, 로그인해야 보이는 화면

    web start                 (가상 머신)
    python3 app.py            (내 PC) 브라우저에서 http://127.0.0.1:5054

시험용 계정: jisung / madang1 (박지성 고객),  yuna / madang2 (김연아 고객)

Member 테이블은 비밀번호 대신 해시를 저장하고, 고객(Customer) 한 명과 이어진다.
로그인하면 session["memberid"]가 서명된 쿠키로 브라우저에 저장되고,
@login_required가 붙은 화면은 로그인하지 않으면 /login으로 보낸다.
"""
import functools
import sqlite3
from pathlib import Path

from flask import Flask, flash, g, redirect, render_template, request, session, url_for
from werkzeug.security import check_password_hash, generate_password_hash

BASE = Path(__file__).resolve().parent
DATABASE = BASE / "instance" / "madang.db"

app = Flask(__name__)
# 세션 쿠키를 서명하는 키: 이 값을 아는 사람은 누구로든 로그인한 쿠키를 만들 수 있다.
# 실제 서비스에서는 길고 무작위인 값을 코드 밖(환경 변수 등)에 둔다.
app.config["SECRET_KEY"] = "dev-only-change-me"

# 이 에뮬레이터는 실제 PC보다 수십 배 느려서 해시 반복 횟수를 줄였다.
# 실제 서비스에서는 generate_password_hash(password)의 기본값을 쓴다.
HASH_METHOD = "pbkdf2:sha256:20000"

MEMBER_SQL = """
DROP TABLE IF EXISTS Member;
CREATE TABLE Member (
  memberid      INTEGER PRIMARY KEY,
  username      TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  custid        INTEGER NOT NULL UNIQUE REFERENCES Customer(custid)
);
"""
DEMO_MEMBERS = [("jisung", "madang1", 1), ("yuna", "madang2", 2)]


def init_db():
    DATABASE.parent.mkdir(exist_ok=True)
    con = sqlite3.connect(DATABASE)
    con.executescript((BASE / "madang.sql").read_text(encoding="utf-8"))
    con.executescript(MEMBER_SQL)
    with con:
        con.executemany(
            "INSERT INTO Member (username, password_hash, custid) VALUES (?, ?, ?)",
            [(u, generate_password_hash(p, HASH_METHOD), c) for u, p, c in DEMO_MEMBERS])
    con.close()


@app.cli.command("init-db")
def init_db_command():
    """DB를 처음 상태로 만든다 (시험용 계정 두 개 포함)."""
    init_db()
    print("Initialized the database: instance/madang.db")


def get_db():
    if "db" not in g:
        if not DATABASE.exists():
            init_db()
        g.db = sqlite3.connect(DATABASE)
        g.db.row_factory = sqlite3.Row
        g.db.execute("PRAGMA foreign_keys = ON")
    return g.db


@app.teardown_appcontext
def close_db(exc):
    db = g.pop("db", None)
    if db is not None:
        db.close()


@app.before_request
def load_member():
    """요청마다 세션 쿠키의 memberid로 로그인한 회원을 g.member에 둔다."""
    g.member = None
    if "memberid" in session:
        g.member = get_db().execute("""
            SELECT m.memberid, m.username, c.custid, c.name
            FROM Member m JOIN Customer c ON c.custid = m.custid
            WHERE m.memberid = ?""", (session["memberid"],)).fetchone()


def login_required(view):
    """로그인하지 않았으면 로그인 화면으로 보내고, 로그인한 뒤 원래 주소로 돌아온다."""
    @functools.wraps(view)
    def wrapped(**kwargs):
        if g.member is None:
            flash("로그인이 필요합니다.", "error")
            return redirect(url_for("login", next=request.path))
        return view(**kwargs)
    return wrapped


@app.get("/")
def index():
    return render_template("index.html")


@app.route("/login", methods=["GET", "POST"])
def login():
    username = ""
    if request.method == "POST":
        username = request.form.get("username", "").strip()
        password = request.form.get("password", "")
        row = get_db().execute("SELECT memberid, password_hash FROM Member WHERE username = ?",
                               (username,)).fetchone()
        if row is None or not check_password_hash(row["password_hash"], password):
            # 아이디와 비밀번호 가운데 어느 쪽이 틀렸는지는 알려 주지 않는다
            flash("아이디 또는 비밀번호가 틀렸습니다.", "error")
        else:
            session.clear()
            session["memberid"] = row["memberid"]
            nxt = request.args.get("next", "")
            # 다른 사이트로 보내는 next(//evil.example)는 따르지 않는다
            ok = nxt.startswith("/") and not nxt.startswith("//")
            return redirect(nxt if ok else url_for("my_orders"), code=303)
    return render_template("login.html", username=username)


@app.get("/logout")
def logout():
    session.clear()
    flash("로그아웃했습니다.")
    return redirect(url_for("index"))


@app.route("/register", methods=["GET", "POST"])
def register():
    form, errors = request.form, []
    if request.method == "POST":
        username, password = form.get("username", "").strip(), form.get("password", "")
        name, address = form.get("name", "").strip(), form.get("address", "").strip()
        if not username:
            errors.append("아이디를 입력하세요.")
        if len(password) < 6:
            errors.append("비밀번호는 6자 이상이어야 합니다.")
        if not name:
            errors.append("이름을 입력하세요.")
        if not errors:
            db = get_db()
            try:
                # 고객과 회원을 한 트랜잭션으로 넣는다: 둘 다 들어가거나, 둘 다 안 들어간다
                with db:
                    cur = db.execute("INSERT INTO Customer (name, address) VALUES (?, ?)", (name, address))
                    cur = db.execute(
                        "INSERT INTO Member (username, password_hash, custid) VALUES (?, ?, ?)",
                        (username, generate_password_hash(password, HASH_METHOD), cur.lastrowid))
            except sqlite3.IntegrityError:        # username UNIQUE
                errors.append(f"이미 있는 아이디입니다: {username}")
            else:
                session.clear()
                session["memberid"] = cur.lastrowid
                flash(f"가입했습니다. 반갑습니다, {name}님!")
                return redirect(url_for("my_orders"), code=303)
    return render_template("register.html", form=form, errors=errors), (400 if errors else 200)


@app.get("/my/orders")
@login_required
def my_orders():
    orders = get_db().execute("""
        SELECT o.orderid, o.orderdate, b.bookname, o.saleprice
        FROM Orders o JOIN Book b ON b.bookid = o.bookid
        WHERE o.custid = ?
        ORDER BY o.orderdate, o.orderid""", (g.member["custid"],)).fetchall()
    return render_template("orders.html", orders=orders, total=sum(o["saleprice"] for o in orders))


if __name__ == "__main__":
    app.run(host="127.0.0.1", port=5054)
