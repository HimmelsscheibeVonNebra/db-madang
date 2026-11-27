"""도서 검색과 페이지 나누기 — 주어진 조건만으로 WHERE 절을 만드는 Flask 앱

    web start                 (가상 머신)
    python3 app.py            (내 PC) 브라우저에서 http://127.0.0.1:5051

검색어·출판사·가격 범위 가운데 입력된 것만 WHERE에 넣고, 값은 모두 ? 로 넘긴다.
정렬은 SORTS 표에 있는 것만 쓰고, LIMIT ? OFFSET ? 으로 한 쪽(PER_PAGE권)씩 보여 준다.
화면 아래에 실제로 실행한 SQL과 값을 보여 준다.
"""
import math
import sqlite3
from pathlib import Path

from flask import Flask, g, render_template, request

BASE = Path(__file__).resolve().parent
DATABASE = BASE / "instance" / "madang.db"
PER_PAGE = 4

app = Flask(__name__)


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
            init_db()                      # 처음 실행할 때 DB를 만든다
        g.db = sqlite3.connect(DATABASE)
        g.db.row_factory = sqlite3.Row
    return g.db


@app.teardown_appcontext
def close_db(exc):
    db = g.pop("db", None)
    if db is not None:
        db.close()


# 정렬: 화면에 보일 이름과 SQL. 사용자가 고른 키로 이 표에서만 꺼낸다.
SORTS = {
    "id": ("번호순", "bookid"),
    "name": ("이름순", "bookname, bookid"),
    "price": ("싼 순", "price, bookid"),
    "price_desc": ("비싼 순", "price DESC, bookid"),
}


def number(name, problems):
    """?min_price=abc 처럼 숫자가 아니면 조건에서 빼고 알린다."""
    text = request.args.get(name, "").strip()
    if not text:
        return None
    try:
        return int(text)
    except ValueError:
        problems.append(f"{name}={text}: 숫자가 아니라서 뺐습니다")
        return None


@app.get("/")
def search():
    db = get_db()
    problems = []
    q = request.args.get("q", "").strip()
    publisher = request.args.get("publisher", "").strip()
    min_price = number("min_price", problems)
    max_price = number("max_price", problems)
    sort = request.args.get("sort", "id")
    if sort not in SORTS:
        problems.append(f"sort={sort}: 모르는 정렬이라 번호순으로 보여 줍니다")
        sort = "id"
    page = max(number("page", problems) or 1, 1)

    # 입력된 조건만 모은다. SQL 조각(where)과 값(params)을 따로.
    where, params = [], []
    if q:
        where.append("bookname LIKE ?")
        params.append(f"%{q}%")
    if publisher:
        where.append("publisher = ?")
        params.append(publisher)
    if min_price is not None:
        where.append("price >= ?")
        params.append(min_price)
    if max_price is not None:
        where.append("price <= ?")
        params.append(max_price)
    where_sql = " WHERE " + " AND ".join(where) if where else ""

    total = db.execute("SELECT COUNT(*) FROM Book" + where_sql, params).fetchone()[0]
    pages = max(math.ceil(total / PER_PAGE), 1)
    page = min(page, pages)
    sql = f"SELECT * FROM Book{where_sql} ORDER BY {SORTS[sort][1]} LIMIT ? OFFSET ?"
    values = params + [PER_PAGE, (page - 1) * PER_PAGE]
    books = db.execute(sql, values).fetchall()

    publishers = [r[0] for r in db.execute("SELECT DISTINCT publisher FROM Book ORDER BY publisher")]
    # 쪽 번호 링크가 지금의 검색 조건을 그대로 가지고 가도록
    keep = {k: v for k, v in request.args.items() if k != "page" and v}
    return render_template("search.html", books=books, total=total, page=page, pages=pages,
                           sql=sql, values=values, problems=problems, publishers=publishers,
                           sorts=SORTS, sort=sort, keep=keep, q=q, publisher=publisher,
                           min_price=min_price, max_price=max_price)


if __name__ == "__main__":
    app.run(host="127.0.0.1", port=5051)
