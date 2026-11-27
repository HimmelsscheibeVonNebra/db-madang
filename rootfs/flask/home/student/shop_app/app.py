"""재고와 주문 — 여러 권을 한 트랜잭션으로 주문하기

    web start                 (가상 머신)
    python3 app.py            (내 PC) 브라우저에서 http://127.0.0.1:5055

주문 하나에 도서가 여러 권 있을 때, 한 권이라도 재고가 모자라면 아무것도 바뀌지
않아야 한다(원자성). with db: 블록 안에서 예외가 나면 그때까지의 UPDATE와 INSERT가
모두 취소(ROLLBACK)된다. 앱이 재고 확인을 빠뜨려도 Stock 테이블의 CHECK (qty >= 0)가
마지막으로 막는다.
"""
import sqlite3
from pathlib import Path

from flask import Flask, flash, g, redirect, render_template, request, url_for

BASE = Path(__file__).resolve().parent
DATABASE = BASE / "instance" / "madang.db"

app = Flask(__name__)
app.config["SECRET_KEY"] = "dev-only-change-me"   # flash 메시지(세션 쿠키) 서명용

# 재고: 도서마다 한 행. 20,000원 이상인 도서는 1권, 나머지는 3권으로 시작한다.
STOCK_SQL = """
DROP TABLE IF EXISTS Stock;
CREATE TABLE Stock (
  bookid INTEGER PRIMARY KEY REFERENCES Book(bookid),
  qty    INTEGER NOT NULL CHECK (qty >= 0)
);
INSERT INTO Stock (bookid, qty)
SELECT bookid, CASE WHEN price >= 20000 THEN 1 ELSE 3 END FROM Book;
"""


def init_db():
    DATABASE.parent.mkdir(exist_ok=True)
    con = sqlite3.connect(DATABASE)
    con.executescript((BASE / "madang.sql").read_text(encoding="utf-8"))
    con.executescript(STOCK_SQL)
    con.close()


@app.cli.command("init-db")
def init_db_command():
    """DB를 처음 상태로 만든다 (재고 포함)."""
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


class OutOfStock(Exception):
    pass


def shop_page(error=None, status=200):
    db = get_db()
    books = db.execute("""
        SELECT b.bookid, b.bookname, b.price, s.qty
        FROM Book b JOIN Stock s ON s.bookid = b.bookid
        ORDER BY b.bookid""").fetchall()
    customers = db.execute("SELECT custid, name FROM Customer ORDER BY custid").fetchall()
    return render_template("index.html", books=books, customers=customers, error=error), status


@app.get("/")
def index():
    return shop_page()


@app.post("/checkout")
def checkout():
    form = request.form
    custid = form.get("custid", type=int)
    safe = form.get("safe", "1") != "0"        # safe=0: 앱의 재고 확인을 끈다 (실험용)
    try:
        items = [(int(k[4:]), int(v)) for k, v in form.items()
                 if k.startswith("qty-") and v.strip() not in ("", "0")]
    except ValueError:
        return shop_page("수량은 정수로 입력하세요.", 400)
    if custid is None or not items or any(qty < 0 for _, qty in items):
        return shop_page("고객과 1권 이상의 수량을 고르세요.", 400)

    db = get_db()
    order_ids = []
    try:
        with db:                               # BEGIN … 모두 성공하면 COMMIT, 예외면 ROLLBACK
            for bookid, qty in items:
                book = db.execute("SELECT bookname, price FROM Book WHERE bookid = ?", (bookid,)).fetchone()
                if book is None:
                    raise OutOfStock(f"없는 도서입니다: {bookid}번")
                if safe:
                    # 재고가 충분할 때만 줄인다. 줄인 행이 없으면(rowcount 0) 모자란 것이다.
                    cur = db.execute("UPDATE Stock SET qty = qty - ? WHERE bookid = ? AND qty >= ?",
                                     (qty, bookid, qty))
                    if cur.rowcount == 0:
                        left = db.execute("SELECT qty FROM Stock WHERE bookid = ?", (bookid,)).fetchone()[0]
                        raise OutOfStock(f"재고가 모자랍니다: {book['bookname']} (주문 {qty}권, 재고 {left}권)")
                else:
                    # 확인 없이 줄이면 qty가 음수가 되려는 순간 DB의 CHECK가 거절한다
                    db.execute("UPDATE Stock SET qty = qty - ? WHERE bookid = ?", (qty, bookid))
                cur = db.execute(
                    "INSERT INTO Orders (custid, bookid, saleprice, orderdate) "
                    "VALUES (?, ?, ?, date('now', 'localtime'))",
                    (custid, bookid, book["price"] * qty))
                order_ids.append(cur.lastrowid)
    except OutOfStock as e:
        return shop_page(f"{e} — 주문 전체를 취소했습니다(ROLLBACK).", 409)
    except sqlite3.IntegrityError as e:
        return shop_page(f"DB가 거절했습니다: {e} — 주문 전체를 취소했습니다(ROLLBACK).", 409)
    flash(f"주문했습니다: 주문번호 {', '.join(map(str, order_ids))}")
    return redirect(url_for("orders"), code=303)


@app.get("/orders")
def orders():
    rows = get_db().execute("""
        SELECT o.orderid, o.orderdate, c.name, b.bookname, o.saleprice
        FROM Orders o
        JOIN Customer c ON c.custid = o.custid
        JOIN Book b ON b.bookid = o.bookid
        ORDER BY o.orderid DESC
        LIMIT 5""").fetchall()
    return render_template("orders.html", orders=rows)


if __name__ == "__main__":
    app.run(host="127.0.0.1", port=5055)
