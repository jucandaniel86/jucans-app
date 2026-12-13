-- Run as one script on the Finance database. No permanent schema changes.
-- The catalog entry is ensured on every run. Set this flag to 1 to backfill transactions.
SET @wonderland_apply_backfill = 0;
-- Older blank classifications have no provenance. List only UUIDs reviewed as unclassified.
SET @wonderland_reviewed_legacy_uuids = JSON_ARRAY();
SET @wonderland_alias = _utf8mb4'GRADINITA WONDERLAND' COLLATE utf8mb4_unicode_ci;
SET @wonderland_name = _utf8mb4'Grădinița Wonderland' COLLATE utf8mb4_unicode_ci;
SET @wonderland_separators = _utf8mb4'(*UCP)[^[:alnum:]]+';

DROP TEMPORARY TABLE IF EXISTS `finance_wonderland_candidates`;
CREATE TEMPORARY TABLE `finance_wonderland_candidates` (
    `uuid` CHAR(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci PRIMARY KEY
) ENGINE=InnoDB;

START TRANSACTION;

INSERT INTO `finance_categories` (`name`, `icon`, `color`, `created_at`, `updated_at`)
VALUES ('Education', 'book', '#6359A3', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
ON DUPLICATE KEY UPDATE `name` = `name`;

SET @wonderland_category_id = (SELECT `id` FROM `finance_categories` WHERE `name` = 'Education');

INSERT INTO `finance_merchants` (`name`, `category_id`, `aliases`, `logo`, `created_at`, `updated_at`)
VALUES (@wonderland_name, @wonderland_category_id, JSON_ARRAY(@wonderland_alias),
        'images/merchants/wonderland.webp', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
ON DUPLICATE KEY UPDATE
    `updated_at` = CASE
        WHEN BINARY `name` <> BINARY VALUES(`name`)
          OR `category_id` <> VALUES(`category_id`)
          OR NOT (`logo` <=> VALUES(`logo`))
          OR JSON_CONTAINS(`aliases`, JSON_QUOTE(@wonderland_alias), '$') = 0
        THEN CURRENT_TIMESTAMP ELSE `updated_at` END,
    `name` = VALUES(`name`),
    `category_id` = VALUES(`category_id`),
    `logo` = VALUES(`logo`),
    `aliases` = IF(JSON_CONTAINS(`aliases`, JSON_QUOTE(@wonderland_alias), '$') = 1,
        `aliases`, JSON_ARRAY_APPEND(`aliases`, '$', @wonderland_alias));

SET @wonderland_merchant_id = (SELECT `id` FROM `finance_merchants` WHERE `name` = @wonderland_name);

-- Match the existing classifier's two sources and ignore collisions with other catalog merchants.
-- Comparisons ignore case and Romanian diacritics after replacing punctuation and spacing.
INSERT INTO `finance_wonderland_candidates` (`uuid`)
WITH RECURSIVE alias_positions(pos) AS (
    SELECT 0
    UNION ALL
    SELECT pos + 1 FROM alias_positions
    WHERE pos + 1 < (SELECT COALESCE(MAX(JSON_LENGTH(`aliases`)), 0) FROM `finance_merchants`)
),
catalog_entries AS (
    SELECT m.id, TRIM(JSON_UNQUOTE(JSON_EXTRACT(m.aliases, CONCAT('$[', p.pos, ']')))) AS alias_text
    FROM finance_merchants AS m
    JOIN alias_positions AS p ON p.pos < JSON_LENGTH(m.aliases)
),
catalog_aliases AS (
    SELECT id, RIGHT(alias_text, 1) = '*' AS prefix_match,
           TRIM(REGEXP_REPLACE(CONVERT(alias_text USING utf8mb4), @wonderland_separators, ' '))
             COLLATE utf8mb4_unicode_ci AS normalized
    FROM catalog_entries
),
uncategorized AS (
    SELECT t.uuid,
           TRIM(REGEXP_REPLACE(CONVERT(COALESCE(t.`to`, '') USING utf8mb4), @wonderland_separators, ' '))
             COLLATE utf8mb4_unicode_ci AS recipient,
           TRIM(REGEXP_REPLACE(CONVERT(
               CASE WHEN JSON_TYPE(JSON_EXTRACT(t.details, '$.merchant')) = 'STRING'
                    THEN JSON_UNQUOTE(JSON_EXTRACT(t.details, '$.merchant')) ELSE '' END
               USING utf8mb4), @wonderland_separators, ' ')) COLLATE utf8mb4_unicode_ci AS merchant
    FROM transactions AS t
    WHERE t.merchant_id IS NULL AND t.category_id IS NULL AND t.deleted_at IS NULL
      AND (t.classification_source = 'import' OR t.classification_source IS NULL)
),
target_matches AS (
    SELECT uuid, recipient, merchant FROM uncategorized
    WHERE recipient = @wonderland_alias OR merchant = @wonderland_alias
),
match_names AS (
    SELECT uuid, recipient AS normalized FROM target_matches WHERE recipient <> ''
    UNION ALL
    SELECT uuid, merchant AS normalized FROM target_matches WHERE merchant <> ''
)
SELECT n.uuid
FROM match_names AS n
JOIN catalog_aliases AS a
  ON a.normalized <> ''
 AND ((NOT a.prefix_match AND n.normalized = a.normalized)
      OR (a.prefix_match AND CHAR_LENGTH(a.normalized) >= 3
          AND (n.normalized = a.normalized
               OR LEFT(n.normalized, CHAR_LENGTH(a.normalized) + 1) = CONCAT(a.normalized, ' '))))
GROUP BY n.uuid
HAVING COUNT(DISTINCT a.id) = 1 AND MAX(a.id) = @wonderland_merchant_id;

SELECT t.uuid, t.transaction_date, t.classification_source,
       CASE WHEN t.classification_source = 'import'
                  OR JSON_CONTAINS(@wonderland_reviewed_legacy_uuids, JSON_QUOTE(t.uuid), '$') = 1
            THEN 1 ELSE 0 END AS eligible_for_backfill
FROM finance_wonderland_candidates AS c
JOIN transactions AS t ON t.uuid = c.uuid
ORDER BY t.transaction_date, t.uuid;

UPDATE transactions AS t
JOIN finance_wonderland_candidates AS c ON c.uuid = t.uuid
SET t.merchant_id = @wonderland_merchant_id, t.category_id = @wonderland_category_id
WHERE @wonderland_apply_backfill = 1
  AND t.merchant_id IS NULL AND t.category_id IS NULL AND t.deleted_at IS NULL
  AND (t.classification_source = 'import'
       OR (t.classification_source IS NULL
           AND JSON_CONTAINS(@wonderland_reviewed_legacy_uuids, JSON_QUOTE(t.uuid), '$') = 1));

SELECT ROW_COUNT() AS transactions_updated;
COMMIT;
DROP TEMPORARY TABLE `finance_wonderland_candidates`;
