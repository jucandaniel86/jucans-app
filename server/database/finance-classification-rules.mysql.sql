CREATE TABLE `finance_classification_rules` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `user_id` BIGINT UNSIGNED NOT NULL,
    `provider` ENUM('ing', 'nexo') NOT NULL,
    `direction` ENUM('incoming', 'outgoing') NOT NULL,
    `counterparty` VARCHAR(255) NOT NULL,
    `tx_type` ENUM('credit', 'debit', 'exchange', 'transfer', 'fee') NOT NULL,
    `category_id` BIGINT UNSIGNED NULL,
    `created_at` TIMESTAMP NULL,
    `updated_at` TIMESTAMP NULL,
    PRIMARY KEY (`id`),
    KEY `finance_rules_user_provider_index` (`user_id`, `provider`),
    KEY `finance_rules_category_index` (`category_id`),
    CONSTRAINT `finance_classification_rules_user_id_foreign`
        FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE,
    CONSTRAINT `finance_classification_rules_category_id_foreign`
        FOREIGN KEY (`category_id`) REFERENCES `finance_categories` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

ALTER TABLE `transactions`
    ADD COLUMN `classification_source` ENUM('import', 'manual', 'rule') NULL DEFAULT NULL;
