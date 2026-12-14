<?php

// Endpoint ringkasan untuk portal SKMI Group (baca-saja, angka saja).
// File terpisah agar update api.php cukup menjaga satu baris require.
// Kontrak: skmi-portal/docs/kontrak-endpoint.md. Rumus sama dengan DashboardController@admin (scope admin, bulan berjalan).

use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Route;

Route::get('/portal/summary', function (Request $request) {
    $want = (string) config('services.portal.token');
    $got = (string) $request->header('X-Portal-Token', '');
    if (strlen($want) < 32 || ! hash_equals($want, $got)) {
        return response()->json(['error' => 'Token portal tidak valid.'], 401);
    }

    try {
        $now = now();
        $start = $now->copy()->startOfMonth()->toDateTimeString();
        $end = $now->copy()->startOfMonth()->addMonth()->toDateTimeString();
        $month = fn ($q) => $q->where('created_at', '>=', $start)->where('created_at', '<', $end);
        $valid = ['deal', 'finish', 'close'];

        $trx = $month(DB::table('transactions'))->select('marketing_id', 'product_id', 'status', 'transaction_value')->get()
            ->map(fn ($t) => (object) ['mid' => $t->marketing_id, 'pid' => $t->product_id, 'st' => strtolower($t->status ?? 'deal'), 'val' => (float) $t->transaction_value]);
        $validTrx = $trx->filter(fn ($t) => in_array($t->st, $valid, true));
        $omset = $validTrx->sum('val');
        $realisasi = $trx->where('st', 'finish')->sum('val');

        // HPP + overhead per transaksi valid (seperti dashboard admin).
        $products = DB::table('products')->select('id', 'hpp', 'overhead')->get()->keyBy('id');
        $hppOverhead = $validTrx->sum(fn ($t) => isset($products[$t->pid]) ? (float) $products[$t->pid]->hpp + (float) $products[$t->pid]->overhead : 0);

        $fees = $month(DB::table('fees'))->select('type', 'status', 'amount', 'paid_amount')->get();
        $isRejected = fn ($s) => in_array(strtolower($s ?? ''), ['ditolak', 'rejected'], true);
        $komisi = $fees->filter(fn ($f) => ! $isRejected($f->status) && strtolower($f->type ?? '') !== 'reimbursement')->sum(fn ($f) => (float) $f->amount);
        $feeMenunggu = $fees->filter(fn ($f) => strtolower($f->status ?? '') === 'menunggu')->sum(fn ($f) => (float) $f->amount);
        $feeTotal = $fees->filter(fn ($f) => ! $isRejected($f->status))->sum(fn ($f) => (float) $f->amount);
        // Dibayar = paid_amount bila ada, selain itu amount untuk status dibayar (sama dengan dashboard).
        $feeDibayar = $fees->sum(fn ($f) => (float) $f->paid_amount > 0 ? (float) $f->paid_amount : (strtolower($f->status ?? '') === 'dibayar' ? (float) $f->amount : 0));

        $exp = $month(DB::table('activity_expenses'))->select('status', 'operational_cost', 'unexpected_cost', 'total_cost')->get();
        $cost = fn ($e) => $e->total_cost !== null ? (float) $e->total_cost : (float) $e->operational_cost + (float) $e->unexpected_cost;
        $expApproved = $exp->filter(fn ($e) => in_array(strtolower($e->status ?? ''), ['disetujui', 'approved'], true))->sum($cost);
        $expValid = $exp->filter(fn ($e) => ! $isRejected($e->status));
        $expPending = $exp->filter(fn ($e) => in_array(strtolower($e->status ?? ''), ['menunggu', 'menunggu_manager', 'menunggu_keuangan', 'menunggu_direktur'], true))->sum($cost);

        // Target: personal menang atas global (sama dengan dashboard admin).
        $targets = DB::table('sales_targets')->where('year', $now->year)->where('month', $now->month)->select('marketing_id', 'target_omset')->get();
        $personal = $targets->filter(fn ($t) => ! empty($t->marketing_id));
        $targetOmset = ($personal->isNotEmpty() ? $personal : $targets)->sum(fn ($t) => (float) $t->target_omset);
        $targetBy = $personal->groupBy('marketing_id')->map(fn ($g) => $g->sum(fn ($t) => (float) $t->target_omset));

        $names = DB::table('profiles')->whereIn('id', $validTrx->pluck('mid')->filter()->unique())->pluck('name', 'id');
        $top = $validTrx->filter(fn ($t) => $t->mid)->groupBy('mid')
            ->map(fn ($g, $mid) => [
                'nama' => $names[$mid] ?? 'Tanpa nama',
                'omset' => $g->sum('val'),
                'capaian_pct' => ($targetBy[$mid] ?? 0) > 0 ? round($g->sum('val') / $targetBy[$mid] * 100, 1) : 0,
            ])->sortByDesc('omset')->take(5)->values();

        // Omset per cabang dan per PT: lewat cabang profil sales.
        $sales = DB::table('profiles')->whereIn('id', $validTrx->pluck('mid')->filter()->unique())->select('id', 'branch_id', 'provider_id')->get()->keyBy('id');
        $branches = DB::table('branches')->select('id', 'name', 'provider_id')->get()->keyBy('id');
        $providers = DB::table('providers')->pluck('name', 'id');
        $cabangOf = fn ($mid) => $branches[$sales[$mid]->branch_id ?? ''] ?? null;
        $group = fn ($key) => $validTrx->groupBy($key)->map(fn ($g, $nama) => ['nama' => $nama, 'omset' => $g->sum('val')])->sortByDesc('omset')->values();
        $perCabang = $group(fn ($t) => $cabangOf($t->mid)->name ?? 'Tanpa cabang');
        $perPt = $group(fn ($t) => $providers[$sales[$t->mid]->provider_id ?? ($cabangOf($t->mid)->provider_id ?? '')] ?? 'Tanpa PT');

        $cust = $month(DB::table('customers'))->select('source_type')->get();
        $linkIds = DB::table('affiliate_links')->pluck('id');
        $klik = $linkIds->isEmpty() ? 0 : $month(DB::table('affiliate_clicks'))->whereIn('affiliate_link_id', $linkIds)->count();

        $tren = [];
        $bulan = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
        for ($i = 5; $i >= 0; $i--) {
            $m = $now->copy()->startOfMonth()->subMonths($i);
            $tren[] = [
                'bulan' => $bulan[$m->month - 1],
                'omset' => (float) DB::table('transactions')->whereIn(DB::raw('LOWER(status)'), $valid)
                    ->where('created_at', '>=', $m->toDateTimeString())->where('created_at', '<', $m->copy()->addMonth()->toDateTimeString())
                    ->sum('transaction_value'),
                'realisasi' => (float) DB::table('transactions')->whereRaw('LOWER(status) = ?', ['finish'])
                    ->where('created_at', '>=', $m->toDateTimeString())->where('created_at', '<', $m->copy()->addMonth()->toDateTimeString())
                    ->sum('transaction_value'),
            ];
        }

        return response()->json([
            'updated_at' => $now->toIso8601String(),
            'omset' => $omset,
            'realisasi' => $realisasi,
            'belum_lunas' => max(0, $omset - $realisasi),
            'target_omset' => $targetOmset,
            'capaian_pct' => $targetOmset > 0 ? round($omset / $targetOmset * 100, 1) : 0,
            'transaksi_per_status' => (object) $trx->countBy('st')->all(),
            'customer_baru' => $cust->count(),
            'customer_direct' => $cust->where('source_type', 'direct')->count(),
            'customer_affiliate' => $cust->where('source_type', 'affiliate')->count(),
            'klik_affiliate' => $klik,
            'aktivitas' => $month(DB::table('activities'))->count(),
            'fee_total' => $feeTotal,
            'fee_dibayar' => $feeDibayar,
            'fee_dibayar_pct' => $feeTotal > 0 ? round($feeDibayar / $feeTotal * 100, 1) : 0,
            'fee_menunggu' => $feeMenunggu,
            'biaya_menunggu' => $expPending,
            'biaya_disetujui' => $expApproved,
            'biaya_operasional' => $expValid->sum(fn ($e) => (float) $e->operational_cost),
            'biaya_tak_terduga' => $expValid->sum(fn ($e) => (float) $e->unexpected_cost),
            // Tanpa max(0): periode rugi tampil negatif, sama dengan dashboard admin.
            'laba_bersih' => $omset - $hppOverhead - $komisi - $expApproved,
            'top_marketing' => $top,
            'omset_per_cabang' => $perCabang,
            'omset_per_pt' => $perPt,
            'tren_bulanan' => $tren,
        ]);
    } catch (\Throwable $e) {
        Log::error('portal summary gagal: '.$e->getMessage());

        return response()->json(['error' => 'Gagal menghitung ringkasan.'], 500);
    }
});
