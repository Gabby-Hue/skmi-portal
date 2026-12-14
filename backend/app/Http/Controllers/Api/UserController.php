<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Support\JsonStore;
use App\Support\Repo;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Hash;
use Illuminate\Validation\Rule;

/** Pengguna, divisi, dan akses data per divisi (khusus admin). */
class UserController extends Controller
{
    public function index()
    {
        $st = Repo::settings();

        return [
            'users' => array_map([Repo::class, 'publicUser'], Repo::users()),
            'divisions' => $st['divisions'],
            'access' => (object) $st['access'],
        ];
    }

    public function store(Request $request)
    {
        $d = $request->validate([
            'name' => ['required', 'string', 'max:80'],
            'username' => ['required', 'string', 'min:3', 'max:40', 'regex:/^[a-z0-9._-]+$/'],
            'password' => ['required', 'string', 'min:6', 'max:200'],
            'division' => ['required', Rule::in(Repo::settings()['divisions'])],
            'admin' => ['nullable', 'boolean'],
        ], ['username.regex' => 'Username hanya huruf kecil, angka, titik, strip.']);
        abort_if(Repo::findUserByUsername($d['username']), 422, 'Username sudah dipakai.');

        $user = JsonStore::update('users', function ($users) use ($d) {
            $u = ['id' => Repo::newId('u'), 'name' => trim($d['name']), 'username' => $d['username'], 'password' => Hash::make($d['password']), 'division' => $d['division'], 'admin' => (bool) ($d['admin'] ?? false)];
            $users[] = $u;

            return [$users, $u];
        });

        return response()->json(['user' => Repo::publicUser($user)], 201);
    }

    public function update(Request $request, string $id)
    {
        $me = $request->attributes->get('portal_user');
        $d = $request->validate([
            'name' => ['sometimes', 'string', 'max:80'],
            'division' => ['sometimes', Rule::in(array_merge(Repo::settings()['divisions'], ['Semua divisi']))],
            'admin' => ['sometimes', 'boolean'],
            'password' => ['sometimes', 'string', 'min:6', 'max:200'],
        ]);
        abort_if($id === $me['id'] && array_key_exists('admin', $d) && ! $d['admin'], 422, 'Tidak bisa mencabut admin akun sendiri.');

        $user = JsonStore::update('users', function ($users) use ($id, $d) {
            foreach ($users as &$u) {
                if ($u['id'] !== $id) continue;
                if (isset($d['name'])) $u['name'] = trim($d['name']);
                if (isset($d['division'])) $u['division'] = $d['division'];
                if (array_key_exists('admin', $d)) $u['admin'] = $d['admin'];
                if (isset($d['password'])) $u['password'] = Hash::make($d['password']);

                return [$users, $u];
            }

            return [$users, null];
        });
        abort_if(! $user, 404, 'Pengguna tidak ditemukan.');

        return ['user' => Repo::publicUser($user)];
    }

    public function destroy(Request $request, string $id)
    {
        abort_if($id === $request->attributes->get('portal_user')['id'], 422, 'Tidak bisa menghapus akun sendiri.');
        $found = JsonStore::update('users', function ($users) use ($id) {
            $left = array_values(array_filter($users, fn ($u) => $u['id'] !== $id));

            return [$left, count($left) !== count($users)];
        });
        abort_if(! $found, 404, 'Pengguna tidak ditemukan.');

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
        $inUse = array_unique(array_column(array_filter(Repo::users(), fn ($u) => ! ($u['admin'] ?? false)), 'division'));
        $missing = array_diff($inUse, $divs);
        abort_if($missing, 422, 'Divisi masih dipakai pengguna: '.implode(', ', $missing));

        $access = [];
        foreach ($d['access'] as $src => $list) {
            if (in_array($src, $ids, true)) $access[$src] = array_values(array_intersect($divs, (array) $list));
        }

        $st = JsonStore::update('settings', fn ($old) => [$n = ['divisions' => $divs, 'access' => $access], $n]);

        return ['divisions' => $st['divisions'], 'access' => (object) $st['access']];
    }
}
