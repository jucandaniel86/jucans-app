<?php

namespace Database\Seeders;

use App\Models\FinanceCategory;
use App\Models\FinanceMerchant;
use Illuminate\Database\Seeder;

class FinanceCatalogSeeder extends Seeder
{
    public const CATEGORIES = [
        ['Supermarket', 'cart', '#27806A'],
        ['Restaurants & Food Delivery', 'food', '#A65B39'],
        ['Utilities', 'bolt', '#856718'],
        ['Housing', 'home', '#5C6D9E'],
        ['Health', 'heart', '#A44966'],
        ['Transport', 'car', '#3B769F'],
        ['Clothing', 'shirt', '#875D9A'],
        ['Entertainment', 'play', '#7954A1'],
        ['Subscriptions', 'repeat', '#526FA8'],
        ['Software & Services', 'code', '#307986'],
        ['Education', 'book', '#6359A3'],
        ['Shopping', 'bag', '#9D5E4A'],
        ['Bank Fees', 'percent', '#875810'],
        ['Other', 'tag', '#657389'],
    ];

    public const MERCHANTS = [
        ['Mega Image', 'Supermarket', ['MEGAIMAGE *', 'MEGA IMAGE *']],
        ['Lidl', 'Supermarket', ['LIDL *']],
        ['Help Farm', 'Health', ['HELP FARM *']],
        ['Apple', 'Subscriptions', ['APPLE.COM/BILL']],
        ['PlayStation', 'Entertainment', ['PLAYSTATION']],
        ['Apa Bolintin', 'Utilities', ['SC STYLE CONSTRUCT SRL']],
        [
            'Grădinița Wonderland',
            'Education',
            ['GRADINITA WONDERLAND'],
            'images/merchants/wonderland.webp',
        ],
    ];

    public function run(): void
    {
        foreach (self::CATEGORIES as [$name, $icon, $color]) {
            FinanceCategory::firstOrCreate(['name' => $name], [
                'icon' => $icon,
                'color' => $color,
                'expense_group' => $name === 'Bank Fees' ? 'fee' : 'living',
            ]);
        }

        $categoryIds = FinanceCategory::query()->pluck('id', 'name');
        foreach (self::MERCHANTS as $merchant) {
            [$name, $category, $aliases, $logo] = $merchant + [3 => null];
            FinanceMerchant::firstOrCreate(['name' => $name], [
                'category_id' => $categoryIds[$category],
                'aliases' => $aliases,
                'logo' => $logo,
            ]);
        }
    }
}
