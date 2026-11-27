"""마당서점 REST API — JSON으로 도서를 읽고(GET) 만들고(POST) 고치고(PUT) 지운다(DELETE)

    web start                                   (가상 머신) 서버 시작
    web json GET /api/books                     JSON 요청을 보내고 응답을 보기 좋게 출력
    python3 client.py                           파이썬 프로그램에서 부르기 (urllib)
    python3 app.py                              (내 PC) http://127.0.0.1:5053/api/books

GET    /api/books[?publisher=]      도서 목록                    200
GET    /api/books/<id>              도서 하나                    200, 404
POST   /api/books                   새 도서 (JSON 본문)          201 + Location, 400
PUT    /api/books/<id>              도서 고치기 (JSON 본문)      200, 400, 404
DELETE /api/books/<id>              도서 지우기                  204, 404, 409(주문이 있음)
GET    /api/customers/<id>/orders   고객의 주문 (JOIN)           200, 404
"""
import sqlite3
from pathlib import Path

from flask import Flask, g, jsonify, request, url_for

BASE = Path(__file__).resolve().parent
DATABASE = BASE / "instance" / "madang.db"

app = Flask(__name__)
app.json.ensure_ascii = False      # 한글을 \uXXXX가 아니라 글자 그대로
app.json.sort_keys = False         # 열 순서 그대로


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
        g.db.execute("PRAGMA foreign_keys = ON")
    return g.db


@app.teardown_appcontext
def close_db(exc):
    db = g.pop("db", None)
    if db is not None:
        db.close()


def book_json(row):
    """DB의 행 하나 → JSON 객체. url은 이 자원의 주소다."""
    return {"bookid": row["bookid"], "bookname": row["bookname"], "publisher": row["publisher"],
            "price": row["price"], "url": url_for("get_book", bookid=row["bookid"])}


def error(status, message, **detail):
    return jsonify({"error": message, **detail}), status


def read_book():
    """요청 본문(JSON)을 검사한다: (도서, 틀린 필드)"""
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        return None, {"body": "JSON 객체가 필요합니다"}
    bad = {}
    name, publisher, price = data.get("bookname"), data.get("publisher", ""), data.get("price")
    if not isinstance(name, str) or not name.strip():
        bad["bookname"] = "비어 있지 않은 문자열이어야 합니다"
    if not isinstance(publisher, str):
        bad["publisher"] = "문자열이어야 합니다"
    if not isinstance(price, int) or isinstance(price, bool) or price <= 0:
        bad["price"] = "0보다 큰 정수여야 합니다"
    if bad:
        return None, bad
    return {"bookname": name.strip(), "publisher": publisher.strip(), "price": price}, {}


@app.get("/")
def index():
    return jsonify({"books": url_for("list_books"), "book": "/api/books/<bookid>",
                    "customer_orders": "/api/customers/<custid>/orders"})


@app.get("/api/books")
def list_books():
    sql, params = "SELECT * FROM Book", []
    if request.args.get("publisher"):
        sql += " WHERE publisher = ?"
        params.append(request.args["publisher"])
    rows = get_db().execute(sql + " ORDER BY bookid", params).fetchall()
    return jsonify([book_json(r) for r in rows])


@app.get("/api/books/<int:bookid>")
def get_book(bookid):
    row = get_db().execute("SELECT * FROM Book WHERE bookid = ?", (bookid,)).fetchone()
    if row is None:
        return error(404, f"{bookid}번 도서가 없습니다")
    return jsonify(book_json(row))


@app.post("/api/books")
def create_book():
    book, bad = read_book()
    if bad:
        return error(400, "도서 정보가 올바르지 않습니다", fields=bad)
    db = get_db()
    with db:
        cur = db.execute("INSERT INTO Book (bookname, publisher, price) VALUES (?, ?, ?)",
                         (book["bookname"], book["publisher"], book["price"]))
    row = db.execute("SELECT * FROM Book WHERE bookid = ?", (cur.lastrowid,)).fetchone()
    # 201 Created: 새로 만든 자원의 주소를 Location 헤더로 알려 준다
    return jsonify(book_json(row)), 201, {"Location": url_for("get_book", bookid=cur.lastrowid)}


@app.put("/api/books/<int:bookid>")
def replace_book(bookid):
    book, bad = read_book()
    if bad:
        return error(400, "도서 정보가 올바르지 않습니다", fields=bad)
    db = get_db()
    with db:
        cur = db.execute("UPDATE Book SET bookname = ?, publisher = ?, price = ? WHERE bookid = ?",
                         (book["bookname"], book["publisher"], book["price"], bookid))
    if cur.rowcount == 0:                     # 바뀐 행이 없다 = 그런 도서가 없다
        return error(404, f"{bookid}번 도서가 없습니다")
    return get_book(bookid)


@app.delete("/api/books/<int:bookid>")
def delete_book(bookid):
    db = get_db()
    try:
        with db:
            cur = db.execute("DELETE FROM Book WHERE bookid = ?", (bookid,))
    except sqlite3.IntegrityError:            # 주문(Orders)이 이 도서를 가리킨다
        n = db.execute("SELECT COUNT(*) FROM Orders WHERE bookid = ?", (bookid,)).fetchone()[0]
        return error(409, f"{bookid}번 도서에 주문이 {n}건 있어 지울 수 없습니다")
    if cur.rowcount == 0:
        return error(404, f"{bookid}번 도서가 없습니다")
    return "", 204                            # 204 No Content: 성공, 돌려줄 본문 없음


@app.get("/api/customers/<int:custid>/orders")
def customer_orders(custid):
    db = get_db()
    cust = db.execute("SELECT custid, name FROM Customer WHERE custid = ?", (custid,)).fetchone()
    if cust is None:
        return error(404, f"{custid}번 고객이 없습니다")
    rows = db.execute("""
        SELECT o.orderid, o.orderdate, o.saleprice, b.bookid, b.bookname
        FROM Orders o JOIN Book b ON b.bookid = o.bookid
        WHERE o.custid = ?
        ORDER BY o.orderid""", (custid,)).fetchall()
    return jsonify({
        "custid": cust["custid"],
        "name": cust["name"],
        "total": sum(r["saleprice"] for r in rows),
        "orders": [{"orderid": r["orderid"], "orderdate": r["orderdate"], "saleprice": r["saleprice"],
                    "book": {"bookid": r["bookid"], "bookname": r["bookname"]}} for r in rows],
    })


@app.errorhandler(404)
def not_found(e):
    return error(404, "없는 주소입니다")


@app.errorhandler(405)
def not_allowed(e):
    return error(405, f"이 주소는 {request.method}을(를) 받지 않습니다")


if __name__ == "__main__":
    app.run(host="127.0.0.1", port=5053)
