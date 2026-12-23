<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\PortalSpace;
use App\Models\User;
use App\Support\Repo;
use App\Support\Store;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class SpaceController extends Controller
{
    public function show(Request $request, ?string $userId = null): JsonResponse
    {
        /** @var User $me */
        $me = $request->attributes->get('portal_user');
        $targetId = $userId !== null ? (int) $userId : $me->id;

        if ($targetId !== $me->id && ! $me->is_admin) {
            return response()->json(['error' => 'Anda tidak punya akses melihat portal akun lain.'], 403);
        }

        $target = $targetId === $me->id ? $me : User::find($targetId);
        if (! $target) {
            return response()->json(['error' => 'Akun tidak ditemukan.'], 404);
        }

        $space = PortalSpace::firstOrCreate(
            ['user_id' => $target->id],
            ['menus' => []]
        );

        $menus = $space->menus ?? [];
        if ($target->id === $me->id && ! $me->is_admin) {
            $hidden = Repo::settings()['user_hidden_menus'][(string) $me->id] ?? [];
            if ($hidden) {
                $menus = array_values(array_filter($menus, fn ($m) => ! in_array($m['id'] ?? '', $hidden, true)));
            }
        }

        return response()->json([
            'menus' => $menus,
            'read_only' => $target->id !== $me->id,
        ]);
    }

    public function update(Request $request): JsonResponse
    {
        /** @var User $me */
        $me = $request->attributes->get('portal_user');
        $data = $request->validate([
            'menus' => ['present', 'array'],
        ]);

        $menus = $data['menus'];
        if (! $me->is_admin) {
            $hidden = Repo::settings()['user_hidden_menus'][(string) $me->id] ?? [];
            if ($hidden) {
                $existing = PortalSpace::where('user_id', $me->id)->value('menus') ?? [];
                $incomingIds = array_column($menus, 'id');
                foreach ($existing as $oldMenu) {
                    $oldId = $oldMenu['id'] ?? '';
                    if (in_array($oldId, $hidden, true) && ! in_array($oldId, $incomingIds, true)) {
                        $menus[] = $oldMenu;
                    }
                }
            }
        }

        $space = PortalSpace::updateOrCreate(
            ['user_id' => $me->id],
            ['menus' => $menus]
        );

        $visible = $space->menus ?? [];
        if (! $me->is_admin) {
            $hidden = Repo::settings()['user_hidden_menus'][(string) $me->id] ?? [];
            if ($hidden) {
                $visible = array_values(array_filter($visible, fn ($m) => ! in_array($m['id'] ?? '', $hidden, true)));
            }
        }

        return response()->json(['menus' => $visible]);
    }

    /** Ruang bersama (folder Drive & halaman standar per divisi/perusahaan), dikelola admin. */
    public function sharedIndex(Request $request): JsonResponse
    {
        /** @var User $me */
        $me = $request->attributes->get('portal_user');
        $all = Store::read('shared_spaces');
        $settings = Repo::settings();
        $custom = $settings['user_shared_menus'][(string) $me->id] ?? null;

        if ($me->is_admin) {
            $menus = $all;
        } else {
            if (is_array($custom)) {
                $menus = array_values(array_filter($all, fn ($m) => in_array($m['id'] ?? '', $custom, true)));
            } else {
                $menus = array_values(array_filter($all, function ($m) use ($me) {
                    $divs = array_values(array_filter((array) ($m['divisions'] ?? [])));
                    $users = array_values(array_filter(array_map('strval', (array) ($m['users'] ?? []))));
                    if (empty($divs) && empty($users)) {
                        return true;
                    }

                    return in_array($me->division, $divs, true) || in_array((string) $me->id, $users, true);
                }));
            }

            $subMap = $settings['user_shared_submenus'][(string) $me->id] ?? [];
            $menus = self::filterSubmenus($menus, is_array($subMap) ? $subMap : []);

            // Menu dari Portal Saya milik admin yang dibagikan khusus ke pengguna ini.
            $adminMenuIds = array_map('strval', (array) ($settings['user_admin_menus'][(string) $me->id] ?? []));
            if ($adminMenuIds) {
                $existingIds = array_map(fn ($m) => (string) ($m['id'] ?? ''), $menus);
                $adminIds = User::where('is_admin', true)->orderBy('id')->pluck('id');
                $adminSpaces = PortalSpace::whereIn('user_id', $adminIds)->get();
                $adminMenus = [];
                foreach ($adminSpaces as $sp) {
                    foreach ($sp->menus ?? [] as $am) {
                        $mid = (string) ($am['id'] ?? '');
                        if ($mid !== '' && in_array($mid, $adminMenuIds, true) && ! in_array($mid, $existingIds, true)) {
                            $adminMenus[] = $am;
                            $existingIds[] = $mid;
                        }
                    }
                }
                $adminSubMap = $settings['user_admin_submenus'][(string) $me->id] ?? [];
                $menus = array_merge($menus, self::filterSubmenus($adminMenus, is_array($adminSubMap) ? $adminSubMap : []));
            }
        }

        return response()->json([
            'menus' => $menus,
            'can_edit' => (bool) $me->is_admin,
        ]);
    }

    private static function filterSubmenus(array $menus, array $subMap): array
    {
        if (! $subMap) {
            return $menus;
        }

        return array_map(function ($m) use ($subMap) {
            $mid = (string) ($m['id'] ?? '');
            if (array_key_exists($mid, $subMap) && is_array($subMap[$mid])) {
                $allowed = array_map('strval', $subMap[$mid]);
                $m['pages'] = array_values(array_filter($m['pages'] ?? [], fn ($p) => in_array((string) ($p['id'] ?? ''), $allowed, true)));
            }

            return $m;
        }, $menus);
    }

    public function sharedUpdate(Request $request): JsonResponse
    {
        $data = $request->validate([
            'menus' => ['present', 'array'],
        ]);

        $saved = Store::update('shared_spaces', fn () => [$data['menus'], $data['menus']]);

        return response()->json([
            'menus' => $saved,
            'can_edit' => true,
        ]);
    }
}
