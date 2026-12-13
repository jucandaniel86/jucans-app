ALTER TABLE `transactions`
    MODIFY COLUMN `tx_type` ENUM('credit', 'debit', 'exchange', 'transfer', 'fee', 'refund') NOT NULL;
