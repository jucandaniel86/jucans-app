-- Run once in phpMyAdmin on the application database.
-- Equivalent to the two 2026_11_27 recipe popularity migrations.
ALTER TABLE recipes
  ADD COLUMN views BIGINT UNSIGNED NOT NULL DEFAULT 0,
  ADD COLUMN orders BIGINT UNSIGNED NOT NULL DEFAULT 0;

CREATE TABLE recipe_views (
  recipe_id BIGINT UNSIGNED NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  viewed_on DATE NOT NULL,
  UNIQUE KEY recipe_views_recipe_id_user_id_viewed_on_unique (recipe_id, user_id, viewed_on),
  KEY recipe_views_user_id_index (user_id),
  CONSTRAINT recipe_views_recipe_id_foreign
    FOREIGN KEY (recipe_id) REFERENCES recipes (id) ON DELETE CASCADE,
  CONSTRAINT recipe_views_user_id_foreign
    FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB;
