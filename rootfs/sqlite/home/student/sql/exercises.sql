-- 마당서점 질의 연습: 각 질문 아래에 SQL을 써 넣고 실행합니다.
--   nano sql/exercises.sql      (저장 Ctrl+O, 종료 Ctrl+X)
--   sqlite3 -box madang.db < sql/exercises.sql
-- VS Code에서 고치려면 페이지의 "로컬 폴더 연결"을 쓰세요 (~/vscode로 복사됨).

-- Q1. 도서번호가 1인 도서의 이름
SELECT bookname FROM Book WHERE bookid = 1;

-- Q2. 가격이 20,000원 이상인 도서의 이름

-- Q3. 박지성의 총 구매액

-- Q4. 박지성이 구매한 도서의 수

-- Q5. 박지성이 구매한 도서의 출판사 수

-- Q6. 마당서점 도서의 총 개수

-- Q7. 출판사의 총 개수

-- Q8. 2014년 7월 4일 ~ 7월 7일 사이에 주문받은 도서를 제외한 주문의 주문번호

-- Q9. 성이 '김'씨인 고객의 이름과 주소

-- Q10. 주문하지 않은 고객의 이름 (부속질의 사용)
