-- 고객별 주문 요약 보고서 / Orders per customer
--   셸에서 (from the shell):     psql -f sql/report.sql
--   psql 안에서 (inside psql):   \i sql/report.sql
\qecho '고객별 주문 요약 / Orders per customer'
SELECT c.name                        AS 고객,
       COUNT(o.orderid)              AS 주문수,
       COALESCE(SUM(o.saleprice), 0) AS 총구매액
FROM Customer c
LEFT JOIN Orders o ON o.custid = c.custid
GROUP BY c.custid, c.name
ORDER BY 총구매액 DESC;
