-- Apply after the users and projects tables exist.
-- Manual alternative to 2026_11_28_000001_create_project_import_requests_table.
-- Reconcile Laravel's migration history before running artisan migrate afterward.
CREATE TABLE `project_import_requests` (
  `user_id` BIGINT UNSIGNED NOT NULL,
  `request_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `payload_hash` CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `project_id` BIGINT UNSIGNED NULL,
  `task_ids` JSON NULL,
  `created_at` DATETIME(6) NOT NULL,
  PRIMARY KEY (`user_id`, `request_id`),
  KEY `project_import_requests_project_id_index` (`project_id`),
  CONSTRAINT `project_import_requests_user_id_foreign`
    FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE,
  CONSTRAINT `project_import_requests_project_id_foreign`
    FOREIGN KEY (`project_id`) REFERENCES `projects` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
