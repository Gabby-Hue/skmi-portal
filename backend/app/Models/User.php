<?php

namespace App\Models;

use App\Support\Repo;
use Database\Factories\UserFactory;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\Relations\HasOne;
use Illuminate\Foundation\Auth\User as Authenticatable;
use Illuminate\Notifications\Notifiable;

class User extends Authenticatable
{
    /** @use HasFactory<UserFactory> */
    use HasFactory, Notifiable;

    protected $fillable = [
        'name',
        'username',
        'email',
        'division',
        'is_admin',
        'password',
    ];

    protected $hidden = [
        'password',
        'remember_token',
    ];

    protected function casts(): array
    {
        return [
            'email_verified_at' => 'datetime',
            'is_admin' => 'boolean',
            'password' => 'hashed',
        ];
    }

    public function portalTokens(): HasMany
    {
        return $this->hasMany(PortalToken::class);
    }

    public function portalSpace(): HasOne
    {
        return $this->hasOne(PortalSpace::class);
    }

    /** Akses per divisi diatur admin di halaman Pengguna & akses (tabel portal_settings). */
    public function canSeeSource(string $source): bool
    {
        $s = Repo::findSource($source);

        return $s !== null && Repo::canSee($this, $s);
    }

    public function toPortalArray(): array
    {
        return [
            'id' => (string) $this->id,
            'name' => $this->name,
            'username' => $this->username,
            'division' => $this->division,
            'admin' => (bool) $this->is_admin,
        ];
    }
}
