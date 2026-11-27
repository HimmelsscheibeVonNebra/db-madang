"""rest_api를 부르는 클라이언트 — 표준 라이브러리 urllib만 쓴다.

    (먼저 서버를 띄운다: web start)
    python3 client.py

내 PC에서는 requests 패키지로 더 짧게 쓸 수 있다:
    requests.post(BASE + "/api/books", json={...}).json()
"""
import json
import urllib.error
import urllib.parse
import urllib.request

BASE = "http://127.0.0.1:5053"


def call(method, path, data=None):
    """JSON 요청 하나: (상태 코드, JSON 응답 또는 None)"""
    body = None if data is None else json.dumps(data).encode("utf-8")
    req = urllib.request.Request(BASE + path, data=body, method=method,
                                 headers={"Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req) as res:
            status, text = res.status, res.read().decode("utf-8")
    except urllib.error.HTTPError as e:       # 4xx·5xx도 JSON 응답이 있다
        status, text = e.code, e.read().decode("utf-8")
    return status, (json.loads(text) if text else None)


status, books = call("GET", "/api/books?publisher=" + urllib.parse.quote("이상미디어"))
print("GET   ", status, [b["bookname"] for b in books])

status, book = call("POST", "/api/books", {"bookname": "야구 교실", "publisher": "이상미디어", "price": 16000})
print("POST  ", status, book)

status, book = call("PUT", book["url"], {"bookname": "야구 교실", "publisher": "이상미디어", "price": 15000})
print("PUT   ", status, book["price"])

status, body = call("DELETE", book["url"])
print("DELETE", status, body)

status, body = call("GET", book["url"])
print("GET   ", status, body)
