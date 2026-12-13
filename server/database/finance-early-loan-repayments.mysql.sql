INSERT INTO `finance_categories` (`name`, `icon`, `color`, `expense_group`, `created_at`, `updated_at`)
VALUES ('Early Loan Repayments', 'repeat', '#315EB7', 'loan', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
ON DUPLICATE KEY UPDATE `expense_group` = 'loan';
