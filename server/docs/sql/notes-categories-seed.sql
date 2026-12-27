-- Optional UTF-8 seed. Existing categories with matching titles are preserved.
SET NAMES utf8mb4 COLLATE utf8mb4_unicode_ci;

INSERT INTO `note_categories` (`title`, `icon`, `color`)
SELECT seed.title, seed.icon, seed.color
FROM (
  SELECT 'Sănătate' AS title, 'heart' AS icon, '#E85D75' AS color
  UNION ALL SELECT 'Mâncare', 'food', '#E9A23B'
  UNION ALL SELECT 'Familie', 'heart', '#8B5CF6'
  UNION ALL SELECT 'Idei', 'bolt', '#EAB308'
  UNION ALL SELECT 'Casă', 'home', '#0D9488'
  UNION ALL SELECT 'Financiar', 'percent', '#16A34A'
  UNION ALL SELECT 'General', 'book', '#64748B'
) AS seed
LEFT JOIN `note_categories` AS existing ON existing.title = seed.title
WHERE existing.id IS NULL;
