-- Manual alternative to 2026_12_27_000001_create_notes_tables.php.
-- Select the application database first. Requires users.id BIGINT UNSIGNED.
-- Stop on any error. MySQL may commit each CREATE TABLE independently.

CREATE TABLE `note_categories` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `title` VARCHAR(255) NOT NULL,
  `icon` VARCHAR(255) NULL DEFAULT NULL,
  `color` VARCHAR(255) NULL DEFAULT NULL,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `notes` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `author_id` BIGINT UNSIGNED NOT NULL,
  `title` VARCHAR(255) NULL DEFAULT NULL,
  `content` LONGTEXT NOT NULL,
  `category_id` BIGINT UNSIGNED NULL DEFAULT NULL,
  `created_at` TIMESTAMP NULL DEFAULT NULL,
  `updated_at` TIMESTAMP NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `notes_author_id_foreign` (`author_id`),
  KEY `notes_category_id_foreign` (`category_id`),
  CONSTRAINT `notes_author_id_foreign` FOREIGN KEY (`author_id`)
    REFERENCES `users` (`id`),
  CONSTRAINT `notes_category_id_foreign` FOREIGN KEY (`category_id`)
    REFERENCES `note_categories` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

SHOW CREATE TABLE `note_categories`;
SHOW CREATE TABLE `notes`;

-- After verifying BOTH tables, run the following separately while other
-- deployments are paused. This records the migration once in a new batch.
-- INSERT INTO `migrations` (`migration`, `batch`)
-- SELECT '2026_12_27_000001_create_notes_tables', COALESCE(MAX(`batch`), 0) + 1
-- FROM `migrations`
-- HAVING COUNT(CASE WHEN `migration` = '2026_12_27_000001_create_notes_tables' THEN 1 END) = 0;
-- Confirm with php artisan migrate:status before running further migrations.
