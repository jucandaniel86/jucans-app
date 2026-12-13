-- Older imports have no classification provenance. Add only UUIDs confirmed to
-- be unclassified, and use the same list in the apply script.
SET @reviewed_legacy_uuids = JSON_ARRAY();

WITH candidates AS (
    SELECT t.user_id, DATE_FORMAT(t.transaction_date, '%Y-%m') AS booking_month,
           t.amount_ron,
           CASE WHEN t.classification_source = 'import'
                  OR JSON_CONTAINS(@reviewed_legacy_uuids, JSON_QUOTE(t.uuid), '$') = 1
                THEN 1 ELSE 0 END AS eligible
    FROM transactions AS t
    WHERE t.provider = 'ing'
      AND t.tx_type = 'transfer'
      AND t.deleted_at IS NULL
      AND (t.classification_source = 'import' OR t.classification_source IS NULL)
      AND BINARY JSON_UNQUOTE(JSON_EXTRACT(t.details, '$.original_type')) = 'Retragere numerar'
      AND BINARY JSON_UNQUOTE(JSON_EXTRACT(t.details, '$.direction')) = 'outgoing'
)
SELECT user_id, booking_month,
       SUM(eligible) AS eligible_count,
       SUM(CASE WHEN eligible = 1 THEN amount_ron END) AS eligible_total_ron,
       SUM(CASE WHEN eligible = 1 AND amount_ron IS NULL THEN 1 ELSE 0 END) AS eligible_missing_ron,
       COUNT(*) - SUM(eligible) AS legacy_needs_review_count,
       SUM(CASE WHEN eligible = 0 THEN amount_ron END) AS legacy_needs_review_total_ron
FROM candidates
GROUP BY user_id, booking_month
ORDER BY user_id, booking_month;

SELECT t.uuid, t.user_id, t.transaction_date, t.amount, t.currency, t.amount_ron,
       t.category_id, t.merchant_id, t.classification_source,
       CASE WHEN t.classification_source = 'import'
              OR JSON_CONTAINS(@reviewed_legacy_uuids, JSON_QUOTE(t.uuid), '$') = 1
            THEN 'eligible' ELSE 'review legacy' END AS backfill_status
FROM transactions AS t
WHERE t.provider = 'ing'
  AND t.tx_type = 'transfer'
  AND t.deleted_at IS NULL
  AND (t.classification_source = 'import' OR t.classification_source IS NULL)
  AND BINARY JSON_UNQUOTE(JSON_EXTRACT(t.details, '$.original_type')) = 'Retragere numerar'
  AND BINARY JSON_UNQUOTE(JSON_EXTRACT(t.details, '$.direction')) = 'outgoing'
ORDER BY t.user_id, t.transaction_date, t.uuid;
