-- Apply once as the manual equivalent of the income-categories migration.
ALTER TABLE `finance_categories`
    ADD COLUMN `is_income` TINYINT(1) NOT NULL DEFAULT 0;

INSERT INTO `finance_categories` (`name`, `icon`, `color`, `is_income`, `created_at`, `updated_at`)
VALUES
    ('Salary', 'bag', '#27806A', 1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
    ('Social Benefits', 'heart', '#356095', 1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
    ('Other Income', 'tag', '#657389', 1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
ON DUPLICATE KEY UPDATE `is_income` = 1;
