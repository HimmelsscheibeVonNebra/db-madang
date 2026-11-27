-- 고객별 주문 요약 보고서 / Orders per customer
--   셸에서 (from the shell):           sqlite3 madang.db < sql/report.sql
--   sqlite3 셸에서 (in the sqlite3 shell): .read sql/report.sql
.headers on
.mode box
SELECT c.name               AS 고객,
       COUNT(o.orderid)     AS 주문수,
       IFNULL(SUM(o.saleprice), 0) AS 총구매액
FROM Customer c
LEFT JOIN Orders o ON o.custid = c.custid
GROUP BY c.custid
ORDER BY 총구매액 DESC;
