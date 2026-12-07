-- 마당서점 질의 연습: 각 질문 아래에 SQL을 써 넣고 실행합니다.
-- Madang bookstore exercises: write SQL under each question and run the file.
--   nano sql/exercises.sql      (저장/save Ctrl+O, 종료/quit Ctrl+X)
--   psql -f sql/exercises.sql          (psql 안에서 / inside psql: \i sql/exercises.sql)
--   psql -e -f sql/exercises.sql       (-e: 실행하는 SQL도 보여 줌 / echo each query)

-- Q1. 도서번호가 1인 도서의 이름
--     The name of book no. 1
SELECT bookname FROM Book WHERE bookid = 1;

-- Q2. 가격이 20,000원 이상인 도서의 이름
--     Names of the books priced 20,000 won or more

-- Q3. 박지성의 총 구매액
--     Total purchases of 박지성

-- Q4. 박지성이 구매한 도서의 수
--     Number of books 박지성 bought

-- Q5. 박지성이 구매한 도서의 출판사 수
--     Number of publishers of the books 박지성 bought

-- Q6. 마당서점 도서의 총 개수
--     Total number of books in the store

-- Q7. 출판사의 총 개수
--     Total number of publishers

-- Q8. 2014년 7월 4일 ~ 7월 7일 사이에 주문받은 도서를 제외한 주문의 주문번호
--     Order numbers of the orders not placed between July 4 and July 7, 2014

-- Q9. 성이 '김'씨인 고객의 이름과 주소
--     Names and addresses of the customers whose family name is '김' (Kim)

-- Q10. 주문하지 않은 고객의 이름 (부속질의 사용)
--      Names of the customers without orders (use a subquery)
