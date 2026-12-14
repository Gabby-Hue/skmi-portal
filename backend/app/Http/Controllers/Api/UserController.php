<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\PortalSpace;
use App\Models\User;
use App\Support\Repo;
use App\Support\Store;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

/** Pengguna, divisi, dan akses data per divisi (khusus admin). */
class UserController extends Controller
{
    public function index()
    {
        $st = Repo::settings();

        return [
            'users' => User::orderBy('id')->get()->map(fn (User $u) => $u->toPortalArray())->values(),
            'divisions' => $st['divisions'],
            'access' => (object) $st['access'],
        ];
    }

    public function store(Request $request)
    {
        $d = $request->validate([
            'name' => ['required', 'string', 'max:80'],
            'username' => ['required', 'string', 'min:3', 'max:40', 'regex:/^[a-z0-9._-]+$/', Rule::unique('users', 'username')],
            'password' => ['required', 'string', 'min:6', 'max:200'],
            'division' => ['required', Rule::in(Repo::settings()['divisions'])],
            'admin' => ['nullable', 'boolean'],
        ], ['username.regex' => 'Username hanya huruf kecil, angka, titik, strip.', 'username.unique' => 'Username sudah dipakai.']);

        $user = User::create([
            'name' => trim($d['name']), 'username' => $d['username'], 'email' => $d['username'].'@skmi.local',
            'division' => $d['division'], 'is_admin' => (bool) ($d['admin'] ?? false), 'password' => $d['password'],
        ]);
        PortalSpace::create(['user_id' => $user->id, 'menus' => []]);

        return response()->json(['user' => $user->toPortalArray()], 201);
    }

    public function update(Request $request, string $id)
    {
        $me = $request->attributes->get('portal_user');
        $user = User::find($id);
        abort_if(! $user, 404, 'Pengguna tidak ditemukan.');
        $d = $request->validate([
            'name' => ['sometimes', 'string', 'max:80'],
            'division' => ['sometimes', Rule::in(array_merge(Repo::settings()['divisions'], ['Semua divisi']))],
            'admin' => ['sometimes', 'boolean'],
            'password' => ['sometimes', 'string', 'min:6', 'max:200'],
        ]);
        abort_if($user->id === $me->id && array_key_exists('admin', $d) && ! $d['admin'], 422, 'Tidak bisa mencabut admin akun sendiri.');

        if (isset($d['name'])) $user->name = trim($d['name']);
        if (isset($d['division'])) $user->division = $d['division'];
        if (array_key_exists('admin', $d)) $user->is_admin = $d['admin'];
        if (isset($d['password'])) {
            $user->password = $d['password'];
            // Ganti password: sesi lain akun itu ikut keluar (sesi admin yang sedang mengubah tetap).
            $keep = $user->id === $me->id ? $request->attributes->get('portal_token')?->id : null;
            $user->portalTokens()->when($keep, fn ($q) => $q->where('id', '!=', $keep))->delete();
        }
        $user->save();

        return ['user' => $user->toPortalArray()];
    }

    public function destroy(Request $request, string $id)
    {
        $user = User::find($id);
        abort_if(! $user, 404, 'Pengguna tidak ditemukan.');
        abort_if($user->id === $request->attributes->get('portal_user')->id, 422, 'Tidak bisa menghapus akun sendiri.');
        $user->delete(); // token dan susunan menu ikut terhapus (cascade)

        return ['ok' => true];
    }

    /** Simpan daftar divisi dan akses sumber per divisi sekaligus. */
    public function access(Request $request)
    {
        $ids = array_column(Repo::sources(), 'id');
        $d = $request->validate([
            'divisions' => ['required', 'array', 'max:50'],
            'divisions.*' => ['required', 'string', 'max:60', 'distinct'],
            'access' => ['present', 'array'],
            'access.*' => ['array'],
        ]);
        $divs = array_values(array_unique(array_map('trim', $d['divisions'])));
        $inUse = User::where('is_admin', false)->distinct()->pluck('division')->all();
        $missing = array_diff($inUse, $divs);
        abort_if($missing, 422, 'Divisi masih dipakai pengguna: '.implode(', ', $missing));

        $access = [];
        foreach ($d['access'] as $src => $list) {
            if (in_array($src, $ids, true)) $access[$src] = array_values(array_intersect($divs, (array) $list));
        }

        $st = Store::update('settings', fn ($old) => [$n = ['divisions' => $divs, 'access' => $access], $n]);

        return ['divisions' => $st['divisions'], 'access' => (object) $st['access']];
    }
}
