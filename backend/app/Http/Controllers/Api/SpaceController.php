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
        $custom = Repo::settings()['user_shared_menus'][(string) $me->id] ?? null;

        if ($me->is_admin) {
            $menus = $all;
        } elseif (is_array($custom)) {
            $menus = array_values(array_filter($all, fn ($m) => in_array($m['id'] ?? '', $custom, true)));
        } else {
            $menus = array_values(array_filter($all, function ($m) use ($me) {
                $divs = $m['divisions'] ?? [];

                return empty($divs) || in_array($me->division, (array) $divs, true);
            }));
        }

        return response()->json([
            'menus' => $menus,
            'can_edit' => (bool) $me->is_admin,
        ]);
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
