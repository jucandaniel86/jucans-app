<?php

namespace App\Payments\Resources;

class ParserResource
{
    /**
     * @param  'ing'|'nexo'  $provider
     * @param  list<array<string, mixed>>  $transactions  Normalized rows for TransactionService.
     * @param  list<string>  $errors
     */
    public function __construct(
        public readonly string $provider,
        public readonly array $transactions,
        public readonly array $errors,
        public readonly int $consolidated = 0,
        public readonly array $rejected = [],
        public readonly array $pending = [],
        public readonly array $unsupported = [],
    ) {}
}
