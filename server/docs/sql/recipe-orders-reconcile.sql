-- Pause list closures and wait for in-flight requests to finish before running.
-- Safe to rerun with writers paused. Each total is assigned from retained history.
UPDATE recipes AS recipe
LEFT JOIN (
  SELECT association.recipe_id, COUNT(*) AS total_orders
  FROM shopping_list_recipes AS association
  INNER JOIN shopping_lists AS shopping_list ON shopping_list.id = association.shopping_list_id
  WHERE shopping_list.status = 'closed'
  GROUP BY association.recipe_id
) AS totals ON totals.recipe_id = recipe.id
SET recipe.orders = COALESCE(totals.total_orders, 0);
