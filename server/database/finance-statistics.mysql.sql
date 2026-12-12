-- Apply once to an existing Finance catalog.
ALTER TABLE `finance_categories`
    ADD COLUMN `expense_group` ENUM('living', 'loan', 'tax', 'family', 'fee') NOT NULL DEFAULT 'living';

UPDATE `finance_categories`
SET `expense_group` = CASE `name`
    WHEN 'Loan Repayments' THEN 'loan'
    WHEN 'Taxes & Duties' THEN 'tax'
    WHEN 'Family Transfers' THEN 'family'
    WHEN 'Bank Fees' THEN 'fee'
    ELSE 'living'
END
WHERE `name` IN ('Loan Repayments', 'Taxes & Duties', 'Family Transfers', 'Bank Fees');
