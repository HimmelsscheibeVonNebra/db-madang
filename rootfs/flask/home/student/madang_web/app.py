"""마당서점 웹 앱 — Flask + SQLite (표준 라이브러리 sqlite3)

    flask --app app init-db     madang.sql로 instance/madang.db를 새로 만든다
    web start                   (가상 머신) 서버를 띄우고 미리보기 창에서 본다
    python3 app.py              (내 PC) 브라우저에서 http://127.0.0.1:5050

주소(라우트)
    /                    요약과 최근 주문
    /books?q=&sort=      도서 목록과 검색         SELECT … WHERE … LIKE ? ORDER BY
    /books/<bookid>      도서 한 권과 그 주문     JOIN
    /customers           고객별 주문 수와 금액    LEFT JOIN + GROUP BY
    /customers/<custid>  고객 한 명의 주문
    /orders/new          주문 추가 (폼, POST)     INSERT + 트랜잭션
    /stats               출판사별 판매            GROUP BY + 집계 함수
    /api/books           도서 목록 JSON
"""
import sqlite3
from datetime import date
from pathlib import Path

import click
from flask import Flask, abort, g, jsonify, redirect, render_template, request, url_for

BASE = Path(__file__).resolve().parent
DATABASE = BASE / "instance" / "madang.db"

app = Flask(__name__)
app.json.ensure_ascii = False      # JSON에서 한글을 \uXXXX가 아니라 글자 그대로
app.json.sort_keys = False         # 열 순서 그대로 (bookid, bookname, publisher, price)


@app.template_filter("won")
def won(value):
    """템플릿에서 {{ price|won }} → 13,000원"""
    return "-" if value is None else f"{int(value):,}원"


# ---------------------------------------------------------------- DB 연결

def get_db():
    """요청 하나에 연결 하나. g에 두었다가 요청이 끝나면 close_db()가 닫는다."""
    if "db" not in g:
        if not DATABASE.exists():
            abort(500, description="DB가 없습니다. 먼저 터미널에서 flask --app app init-db 를 실행하세요.")
        g.db = sqlite3.connect(DATABASE)
        g.db.row_factory = sqlite3.Row          # row["bookname"]처럼 열 이름으로 꺼낸다
        g.db.execute("PRAGMA foreign_keys = ON")  # SQLite는 연결마다 켜야 외래 키를 검사한다
    return g.db


@app.teardown_appcontext
def close_db(exc):
    db = g.pop("db", None)
    if db is not None:
        db.close()


@app.cli.command("init-db")
def init_db():
    """madang.sql을 실행해 DB를 처음 상태로 만든다."""
    DATABASE.parent.mkdir(exist_ok=True)
    con = sqlite3.connect(DATABASE)
    con.executescript((BASE / "madang.sql").read_text(encoding="utf-8"))
    con.close()
    click.echo(f"Initialized the database: {DATABASE.relative_to(BASE)}")


# ---------------------------------------------------------------- 화면

@app.get("/")
def index():
    db = get_db()
    counts = {t: db.execute(f"SELECT COUNT(*) FROM {t}").fetchone()[0]
              for t in ("Book", "Customer", "Orders")}
    recent = db.execute("""
        SELECT o.orderid, o.orderdate, c.custid, c.name, b.bookid, b.bookname, o.saleprice
        FROM Orders o
        JOIN Customer c ON c.custid = o.custid
        JOIN Book b     ON b.bookid = o.bookid
        ORDER BY o.orderdate DESC, o.orderid DESC
        LIMIT 5""").fetchall()
    return render_template("index.html", counts=counts, recent=recent)


# 정렬 기준은 사용자가 고르지만 SQL에는 이 표에 있는 문장만 들어간다.
# (열 이름·ORDER BY는 ? 자리표시자로 넘길 수 없으므로 화이트리스트로 막는다.)
SORTS = {"id": "bookid", "name": "bookname", "price": "price DESC, bookid"}


@app.get("/books")
def books():
    q = request.args.get("q", "").strip()
    sort = request.args.get("sort", "id")
    order = SORTS.get(sort, SORTS["id"])
    rows = get_db().execute(
        f"SELECT * FROM Book WHERE bookname LIKE ? OR publisher LIKE ? ORDER BY {order}",
        (f"%{q}%", f"%{q}%"),
    ).fetchall()
    return render_template("books.html", books=rows, q=q, sort=sort)


@app.get("/books/<int:bookid>")
def book(bookid):
    db = get_db()
    row = db.execute("SELECT * FROM Book WHERE bookid = ?", (bookid,)).fetchone()
    if row is None:
        abort(404)
    orders = db.execute("""
        SELECT o.orderid, o.orderdate, o.saleprice, c.custid, c.name
        FROM Orders o JOIN Customer c ON c.custid = o.custid
        WHERE o.bookid = ?
        ORDER BY o.orderdate, o.orderid""", (bookid,)).fetchall()
    return render_template("book.html", book=row, orders=orders)


@app.get("/customers")
def customers():
    rows = get_db().execute("""
        SELECT c.custid, c.name, c.address, c.phone,
               COUNT(o.orderid)            AS orders,
               IFNULL(SUM(o.saleprice), 0) AS total
        FROM Customer c
        LEFT JOIN Orders o ON o.custid = c.custid
        GROUP BY c.custid
        ORDER BY c.custid""").fetchall()
    return render_template("customers.html", customers=rows)


@app.get("/customers/<int:custid>")
def customer(custid):
    db = get_db()
    row = db.execute("SELECT * FROM Customer WHERE custid = ?", (custid,)).fetchone()
    if row is None:
        abort(404)
    orders = db.execute("""
        SELECT o.orderid, o.orderdate, o.saleprice, b.bookid, b.bookname, b.price
        FROM Orders o JOIN Book b ON b.bookid = o.bookid
        WHERE o.custid = ?
        ORDER BY o.orderdate, o.orderid""", (custid,)).fetchall()
    total = sum(o["saleprice"] for o in orders)
    return render_template("customer.html", customer=row, orders=orders, total=total)


@app.route("/orders/new", methods=["GET", "POST"])
def new_order():
    db = get_db()
    error = None
    form = request.form if request.method == "POST" else {}
    if request.method == "POST":
        try:
            custid = int(form["custid"])
            bookid = int(form["bookid"])
            saleprice = int(form["saleprice"])
            orderdate = form.get("orderdate") or date.today().isoformat()
            date.fromisoformat(orderdate)              # 2024-07-11 꼴인지 검사
            if saleprice <= 0:
                raise ValueError("판매가는 0보다 커야 합니다")
        except (KeyError, ValueError) as e:
            error = f"입력이 올바르지 않습니다: {e}"
        else:
            try:
                with db:   # 트랜잭션: 블록이 끝나면 commit, 예외가 나면 rollback
                    db.execute(
                        "INSERT INTO Orders (custid, bookid, saleprice, orderdate) VALUES (?, ?, ?, ?)",
                        (custid, bookid, saleprice, orderdate),
                    )
            except sqlite3.IntegrityError as e:          # 없는 고객·도서 (외래 키)
                error = f"저장하지 못했습니다: {e}"
            else:
                # Post/Redirect/Get: 새로 고쳐도 같은 주문이 두 번 들어가지 않는다
                return redirect(url_for("customer", custid=custid), code=303)
    customers = db.execute("SELECT custid, name FROM Customer ORDER BY custid").fetchall()
    books = db.execute("SELECT bookid, bookname, price FROM Book ORDER BY bookid").fetchall()
    page = render_template("order_form.html", customers=customers, books=books,
                           form=form, error=error, today=date.today().isoformat())
    return page, (400 if error else 200)


@app.get("/stats")
def stats():
    rows = get_db().execute("""
        SELECT b.publisher,
               COUNT(DISTINCT b.bookid)    AS books,
               COUNT(o.orderid)            AS orders,
               IFNULL(SUM(o.saleprice), 0) AS sales,
               ROUND(AVG(o.saleprice))     AS average
        FROM Book b
        LEFT JOIN Orders o ON o.bookid = b.bookid
        GROUP BY b.publisher
        ORDER BY sales DESC, b.publisher""").fetchall()
    return render_template("stats.html", rows=rows)


# ---------------------------------------------------------------- JSON API

@app.get("/api/books")
def api_books():
    rows = get_db().execute("SELECT * FROM Book ORDER BY bookid").fetchall()
    return jsonify([dict(r) for r in rows])


@app.errorhandler(404)
def not_found(e):
    return render_template("error.html", code=404, message="없는 주소입니다."), 404


@app.errorhandler(500)
def server_error(e):
    message = getattr(e, "description", None) or "서버 오류"
    return render_template("error.html", code=500, message=message), 500


if __name__ == "__main__":
    app.run(host="127.0.0.1", port=5050)
