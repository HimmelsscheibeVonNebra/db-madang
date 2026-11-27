"""도서 관리 — 추가(INSERT)·수정(UPDATE)·삭제(DELETE)와 flash 메시지

    web start                 (가상 머신)
    python3 app.py            (내 PC) 브라우저에서 http://127.0.0.1:5052

/                         도서 목록 (주문 수와 함께)
/books/new                새 도서 (GET: 폼, POST: INSERT)
/books/<id>/edit          수정     (GET: 폼, POST: UPDATE)
/books/<id>/delete        삭제     (POST만: DELETE. 주문이 있으면 외래 키가 막는다)
"""
import sqlite3
from pathlib import Path

from flask import Flask, abort, flash, g, redirect, render_template, request, url_for

BASE = Path(__file__).resolve().parent
DATABASE = BASE / "instance" / "madang.db"

app = Flask(__name__)
# flash()는 메시지를 세션 쿠키에 담아 다음 요청(리다이렉트한 화면)으로 넘긴다.
# 쿠키는 이 키로 서명된다. 실제 서비스에서는 길고 무작위인 비밀 값을 쓴다.
app.config["SECRET_KEY"] = "dev-only-change-me"


def init_db():
    DATABASE.parent.mkdir(exist_ok=True)
    con = sqlite3.connect(DATABASE)
    con.executescript((BASE / "madang.sql").read_text(encoding="utf-8"))
    con.close()


@app.cli.command("init-db")
def init_db_command():
    """DB를 처음 상태로 만든다."""
    init_db()
    print("Initialized the database: instance/madang.db")


def get_db():
    if "db" not in g:
        if not DATABASE.exists():
            init_db()
        g.db = sqlite3.connect(DATABASE)
        g.db.row_factory = sqlite3.Row
        g.db.execute("PRAGMA foreign_keys = ON")   # 주문이 있는 도서를 지우지 못하게
    return g.db


@app.teardown_appcontext
def close_db(exc):
    db = g.pop("db", None)
    if db is not None:
        db.close()


def read_form():
    """폼의 값을 검사해 (도서, 오류 목록)을 돌려준다."""
    book = {k: request.form.get(k, "").strip() for k in ("bookname", "publisher", "price")}
    errors = []
    if not book["bookname"]:
        errors.append("도서명을 입력하세요.")
    try:
        book["price"] = int(book["price"])
        if book["price"] <= 0:
            raise ValueError
    except ValueError:
        errors.append("가격은 0보다 큰 정수로 입력하세요.")
    return book, errors


def find_book(bookid):
    row = get_db().execute("SELECT * FROM Book WHERE bookid = ?", (bookid,)).fetchone()
    if row is None:
        abort(404)
    return row


@app.get("/")
def index():
    books = get_db().execute("""
        SELECT b.*, COUNT(o.orderid) AS orders
        FROM Book b LEFT JOIN Orders o ON o.bookid = b.bookid
        GROUP BY b.bookid
        ORDER BY b.bookid""").fetchall()
    return render_template("index.html", books=books)


@app.route("/books/new", methods=["GET", "POST"])
def create():
    form = dict(title="새 도서", action=url_for("create"))
    if request.method == "GET":
        return render_template("form.html", book={}, errors=[], **form)
    book, errors = read_form()
    if errors:
        return render_template("form.html", book=book, errors=errors, **form), 400
    db = get_db()
    with db:                                  # 성공하면 commit
        cur = db.execute("INSERT INTO Book (bookname, publisher, price) VALUES (?, ?, ?)",
                         (book["bookname"], book["publisher"], book["price"]))
    # bookid를 주지 않으면 INTEGER PRIMARY KEY가 번호를 매긴다 (cur.lastrowid)
    flash(f"추가했습니다: {book['bookname']} ({cur.lastrowid}번)")
    return redirect(url_for("index"), code=303)


@app.route("/books/<int:bookid>/edit", methods=["GET", "POST"])
def edit(bookid):
    old = find_book(bookid)
    form = dict(title=f"{bookid}번 도서 수정", action=url_for("edit", bookid=bookid))
    if request.method == "GET":
        return render_template("form.html", book=old, errors=[], **form)
    book, errors = read_form()
    if errors:
        return render_template("form.html", book=book, errors=errors, **form), 400
    db = get_db()
    with db:
        db.execute("UPDATE Book SET bookname = ?, publisher = ?, price = ? WHERE bookid = ?",
                   (book["bookname"], book["publisher"], book["price"], bookid))
    flash(f"고쳤습니다: {book['bookname']} ({old['price']:,}원 → {book['price']:,}원)")
    return redirect(url_for("index"), code=303)


@app.post("/books/<int:bookid>/delete")
def delete(bookid):
    book = find_book(bookid)
    db = get_db()
    try:
        with db:
            db.execute("DELETE FROM Book WHERE bookid = ?", (bookid,))
    except sqlite3.IntegrityError as e:       # 이 도서를 가리키는 주문이 있다
        flash(f"지울 수 없습니다: {book['bookname']}에 주문이 있습니다 ({e})", "error")
    else:
        flash(f"지웠습니다: {book['bookname']}")
    return redirect(url_for("index"), code=303)


if __name__ == "__main__":
    app.run(host="127.0.0.1", port=5052)
