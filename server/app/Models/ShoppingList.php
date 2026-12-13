<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\BelongsToMany;
use Illuminate\Database\Eloquent\Relations\HasMany;

class ShoppingList extends Model
{
    public const VISIBILITIES = ['private', 'shared', 'public'];

    public function scopeAccessibleTo(Builder $query, User $user): Builder
    {
        return $query->where(function (Builder $query) use ($user): void {
            $query->where('created_by', $user->id)
                ->orWhere('visibility', 'public')
                ->orWhere(function (Builder $query) use ($user): void {
                    $query->where('visibility', 'shared')
                        ->whereHas('users', fn (Builder $query) => $query->whereKey($user->id));
                });
        });
    }

    public function isAccessibleTo(User $user): bool
    {
        return static::query()->accessibleTo($user)->whereKey($this->id)->exists();
    }

    public function scopeEligibleForFinance(Builder $query, User $user): Builder
    {
        return $query->where('status', 'closed')->where(function (Builder $query) use ($user): void {
            $query->where('created_by', $user->id)
                ->orWhere(function (Builder $query) use ($user): void {
                    $query->whereIn('visibility', ['shared', 'public'])
                        ->whereHas('users', fn (Builder $query) => $query->whereKey($user->id));
                });
        });
    }

    protected $fillable = [
        'name',
        'status',
        'created_by',
        'visibility',
        'closed_at',
    ];

    protected $casts = [
        'closed_at' => 'datetime',
    ];

    public function creator(): BelongsTo
    {
        return $this->belongsTo(User::class, 'created_by');
    }

    public function users(): BelongsToMany
    {
        return $this->belongsToMany(User::class, 'shopping_list_users')->withTimestamps();
    }

    public function expenseNotes(): HasMany
    {
        // A deleted Note still reserves the list/user registration slot.
        return $this->hasMany(ProjectProgressNote::class, 'shopping_list_id')->withTrashed();
    }

    public function recipes(): BelongsToMany
    {
        return $this->belongsToMany(Recipe::class, 'shopping_list_recipes')
            ->withPivot(['id', 'added_by'])
            ->withTimestamps();
    }

    public function items(): HasMany
    {
        return $this->hasMany(ShoppingListItem::class);
    }

    public function transactions(): HasMany
    {
        return $this->hasMany(Transaction::class);
    }
}
