# Recipe views and orders

## Shared hosting deployment

1. Put the production API into maintenance mode and let in-flight requests
   finish. With Laravel's file-based maintenance mode, use the hosting File
   Manager to create `storage/framework/down` containing `{"status":503}` in
   the deployed app. Confirm the API returns HTTP 503 before proceeding. Keep
   all list-closure paths paused, including legacy active-list close and
   expense registration with `close_list=true`.
2. Select the production application database in phpMyAdmin and execute
   [recipe-popularity-schema.sql](sql/recipe-popularity-schema.sql) once.
   The existing `recipes` and `users` tables must use InnoDB and unsigned BIGINT
   IDs. On installations with Artisan, the two `2026_11_27` recipe popularity
   migrations are the alternative. Manual SQL does not update Laravel's migration
   ledger, so keep those migrations from being applied a second time later.
3. While requests are still paused, execute
   [recipe-orders-reconcile.sql](sql/recipe-orders-reconcile.sql). It overwrites
   every recipe's total from closed lists, including writing zero when no rows
   match. It leaves views alone.
4. Deploy the updated backend before resuming traffic. If the deployment uses a
   Laravel route cache, clear or replace it so the new recipe-open route is
   registered. With the default cache path, the old route cache file is
   `bootstrap/cache/routes-v7.php`.
5. Resume API traffic. If you created the maintenance file in step 1, remove it
   now. Release the updated frontend after the backend is live.

Keep the closure endpoints paused from before reconciliation until the new
backend serves all requests. This prevents an old worker from closing a list
without incrementing its recipe counters after reconciliation has finished.

## Reconciliation

For future reconciliation, pause incoming closures, wait for active requests to
finish, and pause any manual changes to recipe associations or list status. Run
the reconciliation SQL, then resume traffic. The application has no flow that
permanently deletes or reopens a closed shopping list. The retained
`shopping_list_recipes` rows define the order totals, so a direct database change
to closed lists or their associations requires another reconciliation. Deleted
history cannot be recovered from the current schema.
