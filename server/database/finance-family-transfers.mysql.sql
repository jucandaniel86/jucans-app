INSERT INTO `finance_categories` (`name`, `icon`, `color`, `expense_group`, `created_at`, `updated_at`)
VALUES ('Family Transfers', 'heart', '#356095', 'family', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
ON DUPLICATE KEY UPDATE `expense_group` = 'family';
