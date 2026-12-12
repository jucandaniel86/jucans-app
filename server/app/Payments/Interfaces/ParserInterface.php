<?php

namespace App\Payments\Interfaces;

use App\Payments\Resources\ParserResource;

interface ParserInterface
{
    public function parse(string $csv): ParserResource;
}
