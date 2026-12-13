-- Replace NULL with the target numeric user ID. With NULL, only the category is ensured.
-- Run the preview SELECT first and review it before running the transaction below.
SET @target_user_id = NULL;
SET @loan_description_pattern = _utf8mb4'^[[:space:]]*rat[aă][[:space:]]+credit([[:space:][:punct:]]|$)';

SELECT t.uuid, t.transaction_date, t.merchant_id
FROM transactions AS t
WHERE t.user_id = @target_user_id
  AND t.provider = 'ing'
  AND t.tx_type = 'debit'
  AND t.category_id IS NULL
  AND t.deleted_at IS NULL
  AND CAST(JSON_UNQUOTE(JSON_EXTRACT(t.details, '$.original_type')) AS BINARY)
    = CAST('Transfer Home''Bank' AS BINARY)
  AND LOWER(JSON_UNQUOTE(JSON_EXTRACT(t.details, '$.description'))) REGEXP @loan_description_pattern
ORDER BY t.transaction_date, t.uuid;

START TRANSACTION;

INSERT INTO finance_categories (name, icon, color, expense_group, created_at, updated_at)
VALUES ('Loan Repayments', 'repeat', '#315EB7', 'loan', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
ON DUPLICATE KEY UPDATE expense_group = 'loan';

UPDATE transactions AS t
JOIN finance_categories AS c ON c.name = 'Loan Repayments' AND c.expense_group = 'loan'
SET t.category_id = c.id
WHERE t.user_id = @target_user_id
  AND t.provider = 'ing'
  AND t.tx_type = 'debit'
  AND t.category_id IS NULL
  AND t.deleted_at IS NULL
  AND CAST(JSON_UNQUOTE(JSON_EXTRACT(t.details, '$.original_type')) AS BINARY)
    = CAST('Transfer Home''Bank' AS BINARY)
  AND LOWER(JSON_UNQUOTE(JSON_EXTRACT(t.details, '$.description'))) REGEXP @loan_description_pattern;

SELECT ROW_COUNT() AS transactions_updated;
COMMIT;
