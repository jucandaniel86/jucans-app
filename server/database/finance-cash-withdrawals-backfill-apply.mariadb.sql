-- Use the same reviewed legacy UUIDs as in the preview.
SET @reviewed_legacy_uuids = JSON_ARRAY();

START TRANSACTION;

-- Same category upsert as finance-cash-withdrawals.mariadb.sql.
INSERT INTO `finance_categories` (`name`, `icon`, `color`, `is_income`, `created_at`, `updated_at`)
VALUES ('Cash Withdrawals', 'tag', '#657389', 0, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
ON DUPLICATE KEY UPDATE `is_income` = 0;

SET @cash_withdrawals_category_id = (
    SELECT id FROM finance_categories WHERE name = 'Cash Withdrawals'
);

UPDATE transactions AS t
SET t.tx_type = 'debit',
    t.category_id = @cash_withdrawals_category_id,
    t.classification_source = 'import'
WHERE @cash_withdrawals_category_id IS NOT NULL
  AND t.provider = 'ing'
  AND t.tx_type = 'transfer'
  AND t.deleted_at IS NULL
  AND (t.classification_source = 'import'
       OR (t.classification_source IS NULL
           AND JSON_CONTAINS(@reviewed_legacy_uuids, JSON_QUOTE(t.uuid), '$') = 1))
  AND BINARY JSON_UNQUOTE(JSON_EXTRACT(t.details, '$.original_type')) = 'Retragere numerar'
  AND BINARY JSON_UNQUOTE(JSON_EXTRACT(t.details, '$.direction')) = 'outgoing';

SET @cash_withdrawals_updated = ROW_COUNT();

SELECT @cash_withdrawals_category_id AS cash_withdrawals_category_id,
       @cash_withdrawals_updated AS transactions_updated,
       COUNT(*) AS remaining_eligible_transfers
FROM transactions AS t
WHERE t.provider = 'ing'
  AND t.tx_type = 'transfer'
  AND t.deleted_at IS NULL
  AND (t.classification_source = 'import'
       OR (t.classification_source IS NULL
           AND JSON_CONTAINS(@reviewed_legacy_uuids, JSON_QUOTE(t.uuid), '$') = 1))
  AND BINARY JSON_UNQUOTE(JSON_EXTRACT(t.details, '$.original_type')) = 'Retragere numerar'
  AND BINARY JSON_UNQUOTE(JSON_EXTRACT(t.details, '$.direction')) = 'outgoing';

COMMIT;
