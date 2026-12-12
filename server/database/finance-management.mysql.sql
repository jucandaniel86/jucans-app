-- Phase 1. Apply once if transactions.deleted_at has not already been added.
ALTER TABLE `transactions`
    ADD COLUMN `deleted_at` TIMESTAMP NULL DEFAULT NULL;

-- Phase 2. Add the merchant catalog and transaction references.
CREATE TABLE `finance_categories` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `name` VARCHAR(255) NOT NULL,
    `icon` VARCHAR(32) NOT NULL,
    `color` VARCHAR(7) NOT NULL,
    `created_at` TIMESTAMP NULL DEFAULT NULL,
    `updated_at` TIMESTAMP NULL DEFAULT NULL,
    PRIMARY KEY (`id`),
    UNIQUE KEY `finance_categories_name_unique` (`name`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `finance_merchants` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `name` VARCHAR(255) NOT NULL,
    `category_id` BIGINT UNSIGNED NOT NULL,
    `aliases` JSON NOT NULL,
    `logo` VARCHAR(255) NULL,
    `created_at` TIMESTAMP NULL DEFAULT NULL,
    `updated_at` TIMESTAMP NULL DEFAULT NULL,
    PRIMARY KEY (`id`),
    UNIQUE KEY `finance_merchants_name_unique` (`name`),
    CONSTRAINT `finance_merchants_category_id_foreign`
        FOREIGN KEY (`category_id`) REFERENCES `finance_categories` (`id`) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

ALTER TABLE `transactions`
    ADD COLUMN `merchant_id` BIGINT UNSIGNED NULL,
    ADD COLUMN `category_id` BIGINT UNSIGNED NULL,
    ADD CONSTRAINT `transactions_merchant_id_foreign`
        FOREIGN KEY (`merchant_id`) REFERENCES `finance_merchants` (`id`) ON DELETE SET NULL,
    ADD CONSTRAINT `transactions_category_id_foreign`
        FOREIGN KEY (`category_id`) REFERENCES `finance_categories` (`id`) ON DELETE SET NULL;

-- Initial catalog. Existing entries are preserved on repeat runs.
INSERT IGNORE INTO `finance_categories` (`name`, `icon`, `color`, `created_at`, `updated_at`) VALUES
    ('Supermarket', 'cart', '#27806A', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
    ('Restaurants & Food Delivery', 'food', '#A65B39', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
    ('Utilities', 'bolt', '#856718', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
    ('Housing', 'home', '#5C6D9E', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
    ('Health', 'heart', '#A44966', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
    ('Transport', 'car', '#3B769F', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
    ('Clothing', 'shirt', '#875D9A', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
    ('Entertainment', 'play', '#7954A1', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
    ('Subscriptions', 'repeat', '#526FA8', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
    ('Software & Services', 'code', '#307986', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
    ('Education', 'book', '#6359A3', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
    ('Shopping', 'bag', '#9D5E4A', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
    ('Bank Fees', 'percent', '#875810', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
    ('Other', 'tag', '#657389', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);

INSERT IGNORE INTO `finance_merchants` (`name`, `category_id`, `aliases`, `created_at`, `updated_at`)
SELECT 'Mega Image', `id`, JSON_ARRAY('MEGAIMAGE *', 'MEGA IMAGE *'), CURRENT_TIMESTAMP, CURRENT_TIMESTAMP FROM `finance_categories` WHERE `name` = 'Supermarket'
UNION ALL SELECT 'Lidl', `id`, JSON_ARRAY('LIDL *'), CURRENT_TIMESTAMP, CURRENT_TIMESTAMP FROM `finance_categories` WHERE `name` = 'Supermarket'
UNION ALL SELECT 'Help Farm', `id`, JSON_ARRAY('HELP FARM *'), CURRENT_TIMESTAMP, CURRENT_TIMESTAMP FROM `finance_categories` WHERE `name` = 'Health'
UNION ALL SELECT 'Apple', `id`, JSON_ARRAY('APPLE.COM/BILL'), CURRENT_TIMESTAMP, CURRENT_TIMESTAMP FROM `finance_categories` WHERE `name` = 'Subscriptions'
UNION ALL SELECT 'PlayStation', `id`, JSON_ARRAY('PLAYSTATION'), CURRENT_TIMESTAMP, CURRENT_TIMESTAMP FROM `finance_categories` WHERE `name` = 'Entertainment'
UNION ALL SELECT 'Apa Bolintin', `id`, JSON_ARRAY('SC STYLE CONSTRUCT SRL'), CURRENT_TIMESTAMP, CURRENT_TIMESTAMP FROM `finance_categories` WHERE `name` = 'Utilities';
