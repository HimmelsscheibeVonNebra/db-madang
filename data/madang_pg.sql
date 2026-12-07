-- 마당서점(madang) 예제 데이터베이스 — PostgreSQL용
--
-- 도서(Book), 고객(Customer), 주문(Orders), 수입도서(Imported_Book) 네 테이블.
-- SQLite 실습의 madang.sql과 같은 데이터입니다. 이 파일을 다시 실행하면
-- 네 테이블이 처음 상태로 돌아갑니다(CASCADE: 이 테이블을 쓰는 뷰도 지움).
--
--   psql -f madang.sql                (셸에서, madang DB에)
--   \i madang.sql                     (psql 안에서)
--
-- 따옴표 없이 쓴 이름은 소문자로 바뀝니다: Book과 book은 같은 테이블입니다.

DROP TABLE IF EXISTS Orders CASCADE;
DROP TABLE IF EXISTS Book CASCADE;
DROP TABLE IF EXISTS Customer CASCADE;
DROP TABLE IF EXISTS Imported_Book CASCADE;

CREATE TABLE Book (
  bookid    INTEGER PRIMARY KEY,
  bookname  VARCHAR(40),
  publisher VARCHAR(40),
  price     INTEGER
);

CREATE TABLE Customer (
  custid  INTEGER PRIMARY KEY,
  name    VARCHAR(40),
  address VARCHAR(50),
  phone   VARCHAR(20)
);

CREATE TABLE Orders (
  orderid   INTEGER PRIMARY KEY,
  custid    INTEGER,
  bookid    INTEGER,
  saleprice INTEGER,
  orderdate DATE,
  FOREIGN KEY (custid) REFERENCES Customer(custid),
  FOREIGN KEY (bookid) REFERENCES Book(bookid)
);

-- Book과 같은 구조의 수입도서 (UNION 실습용)
CREATE TABLE Imported_Book (
  bookid    INTEGER,
  bookname  VARCHAR(40),
  publisher VARCHAR(40),
  price     INTEGER
);

BEGIN;

INSERT INTO Book VALUES (1, '축구의 역사', '굿스포츠', 7000);
INSERT INTO Book VALUES (2, '축구아는 여자', '나무수', 13000);
INSERT INTO Book VALUES (3, '축구의 이해', '대한미디어', 22000);
INSERT INTO Book VALUES (4, '골프 바이블', '대한미디어', 35000);
INSERT INTO Book VALUES (5, '피겨 교본', '굿스포츠', 8000);
INSERT INTO Book VALUES (6, '역도 단계별기술', '굿스포츠', 6000);
INSERT INTO Book VALUES (7, '야구의 추억', '이상미디어', 20000);
INSERT INTO Book VALUES (8, '야구를 부탁해', '이상미디어', 13000);
INSERT INTO Book VALUES (9, '올림픽 이야기', '삼성당', 7500);
INSERT INTO Book VALUES (10, 'Olympic Champions', 'Pearson', 13000);

INSERT INTO Customer VALUES (1, '박지성', '영국 맨체스타', '000-5000-0001');
INSERT INTO Customer VALUES (2, '김연아', '대한민국 서울', '000-6000-0001');
INSERT INTO Customer VALUES (3, '장미란', '대한민국 강원도', '000-7000-0001');
INSERT INTO Customer VALUES (4, '추신수', '미국 클리블랜드', '000-8000-0001');
INSERT INTO Customer VALUES (5, '박세리', '대한민국 대전', NULL);

-- orderdate는 DATE 타입: '2014-07-01' 같은 문자열이 날짜로 바뀌어 저장됩니다.
INSERT INTO Orders VALUES (1, 1, 1, 6000, '2014-07-01');
INSERT INTO Orders VALUES (2, 1, 3, 21000, '2014-07-03');
INSERT INTO Orders VALUES (3, 2, 5, 8000, '2014-07-03');
INSERT INTO Orders VALUES (4, 3, 6, 6000, '2014-07-04');
INSERT INTO Orders VALUES (5, 4, 7, 20000, '2014-07-05');
INSERT INTO Orders VALUES (6, 1, 2, 12000, '2014-07-07');
INSERT INTO Orders VALUES (7, 4, 8, 13000, '2014-07-07');
INSERT INTO Orders VALUES (8, 3, 10, 12000, '2014-07-08');
INSERT INTO Orders VALUES (9, 2, 10, 7000, '2014-07-09');
INSERT INTO Orders VALUES (10, 3, 8, 13000, '2014-07-10');

INSERT INTO Imported_Book VALUES (21, 'Zen Golf', 'Pearson', 12000);
INSERT INTO Imported_Book VALUES (22, 'Soccer Skills', 'Human Kinetics', 15000);

COMMIT;
