INSERT INTO `finance_categories` (`name`, `icon`, `color`, `is_income`, `created_at`, `updated_at`)
VALUES ('Cash Withdrawals', 'tag', '#657389', 0, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
ON DUPLICATE KEY UPDATE `is_income` = 0;
