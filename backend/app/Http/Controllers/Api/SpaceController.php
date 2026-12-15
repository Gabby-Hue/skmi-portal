<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\PortalSpace;
use App\Models\User;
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

        return response()->json([
            'menus' => $space->menus ?? [],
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

        $space = PortalSpace::updateOrCreate(
            ['user_id' => $me->id],
            ['menus' => $data['menus']]
        );

        return response()->json(['menus' => $space->menus ?? []]);
    }

    /** Ruang bersama (folder Drive & halaman standar per divisi/perusahaan), dikelola admin. */
    public function sharedIndex(Request $request): JsonResponse
    {
        /** @var User $me */
        $me = $request->attributes->get('portal_user');
        $all = Store::read('shared_spaces');
        $menus = $me->is_admin
            ? $all
            : array_values(array_filter($all, function ($m) use ($me) {
                $divs = $m['divisions'] ?? [];

                return empty($divs) || in_array($me->division, (array) $divs, true);
            }));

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
