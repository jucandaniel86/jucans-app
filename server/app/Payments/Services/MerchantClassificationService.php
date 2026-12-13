<?php

namespace App\Payments\Services;

use App\Models\FinanceMerchant;
use App\Models\Transaction;
use App\Models\User;
use Illuminate\Support\Str;

class MerchantClassificationService
{
    private ?array $aliases = null;

    public function match(?string $recipient, mixed $merchant = null): array
    {
        $names = [];
        foreach ([$recipient, $merchant] as $name) {
            if (is_string($name) && ($normalized = $this->normalize($name)) !== '') {
                $names[$normalized] = true;
            }
        }

        if ($names === []) {
            return [];
        }

        $matches = [];
        $aliases = $this->aliases ??= $this->loadAliases();
        foreach (array_keys($names) as $name) {
            $matches += $aliases['exact'][$name] ?? [];
            foreach ($aliases['prefix'] as $prefix => $merchants) {
                if ($name === $prefix || str_starts_with((string) $name, $prefix.' ')) {
                    $matches += $merchants;
                }
            }
        }

        return count($matches) === 1 ? reset($matches) : [];
    }

    public function classifyExisting(User $user): array
    {
        $unclassified = Transaction::query()->whereBelongsTo($user)->whereNull('merchant_id')->whereNull('category_id')
            ->where(fn ($query) => $query->whereNull('classification_source')->orWhere('classification_source', 'import'));
        $classified = 0;
        (clone $unclassified)->select(['uuid', 'to', 'details'])->chunkById(200, function ($rows) use ($unclassified, &$classified) {
            $groups = [];
            foreach ($rows as $row) {
                $match = $this->match($row->to, $row->details['merchant'] ?? null);
                if ($match !== []) {
                    $groups[$match['merchant_id']]['values'] = $match;
                    $groups[$match['merchant_id']]['ids'][] = $row->uuid;
                }
            }

            foreach ($groups as $group) {
                // Recheck ownership and blank classifications at write time.
                $classified += (clone $unclassified)->whereIn('uuid', $group['ids'])->update($group['values']);
            }
        }, 'uuid');

        return ['classified' => $classified, 'remaining' => $unclassified->count()];
    }

    private function normalize(string $name): string
    {
        return trim(preg_replace('/[^a-z0-9]+/', ' ', strtolower(Str::ascii($name))));
    }

    private function loadAliases(): array
    {
        $aliases = ['exact' => [], 'prefix' => []];
        foreach (FinanceMerchant::query()->get(['id', 'category_id', 'aliases']) as $merchant) {
            foreach ($merchant->aliases as $alias) {
                $alias = trim($alias);
                $prefix = str_ends_with($alias, '*');
                $name = $this->normalize($alias);
                if ($name !== '' && (! $prefix || strlen($name) >= 3)) {
                    $aliases[$prefix ? 'prefix' : 'exact'][$name][$merchant->id] = [
                        'merchant_id' => $merchant->id,
                        'category_id' => $merchant->category_id,
                    ];
                }
            }
        }

        return $aliases;
    }
}
