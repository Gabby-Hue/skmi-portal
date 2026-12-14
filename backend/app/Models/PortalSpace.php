<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class PortalSpace extends Model
{
    protected $fillable = [
        'user_id',
        'menus',
    ];

    protected function casts(): array
    {
        return [
            'menus' => 'array',
        ];
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }
}
