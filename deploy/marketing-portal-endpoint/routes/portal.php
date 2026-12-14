<?php

// Endpoint ringkasan untuk portal SKMI Group (baca-saja, angka saja).
// File terpisah agar update api.php cukup menjaga satu baris require.
// Kontrak: skmi-portal/docs/kontrak-endpoint.md. Rumus sama dengan DashboardController@admin (scope admin).
// ?periode=semua (default, sama dengan dashboard admin tanpa filter) | tahun | bulan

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
        $periode = in_array($request->query('periode'), ['bulan', 'tahun'], true) ? $request->query('periode') : 'semua';
        $from = $periode === 'bulan' ? $now->copy()->startOfMonth() : ($periode === 'tahun' ? $now->copy()->startOfYear() : null);
        $period = fn ($q) => $from ? $q->where('created_at', '>=', $from->toDateTimeString()) : $q;
        $valid = ['deal', 'finish', 'close'];
        $isRejected = fn ($s) => in_array(strtolower($s ?? ''), ['ditolak', 'rejected'], true);

        $trx = $period(DB::table('transactions'))->select('marketing_id', 'product_id', 'status', 'transaction_value')->get()
            ->map(fn ($t) => (object) ['mid' => $t->marketing_id, 'pid' => $t->product_id, 'st' => strtolower($t->status ?? 'deal'), 'val' => (float) $t->transaction_value]);
        $validTrx = $trx->filter(fn ($t) => in_array($t->st, $valid, true));
        $omset = $validTrx->sum('val');
        $realisasi = $trx->where('st', 'finish')->sum('val');

        // HPP + overhead per transaksi valid (seperti dashboard admin).
        $products = DB::table('products')->select('id', 'hpp', 'overhead')->get()->keyBy('id');
        $hppOverhead = $validTrx->sum(fn ($t) => isset($products[$t->pid]) ? (float) $products[$t->pid]->hpp + (float) $products[$t->pid]->overhead : 0);

        $fees = $period(DB::table('fees'))->select('type', 'status', 'amount', 'paid_amount')->get();
        $validFees = $fees->filter(fn ($f) => ! $isRejected($f->status));
        $komisi = $validFees->filter(fn ($f) => strtolower($f->type ?? '') !== 'reimbursement')->sum(fn ($f) => (float) $f->amount);
        $feeTotal = $validFees->sum(fn ($f) => (float) $f->amount);
        $feeMenunggu = $fees->filter(fn ($f) => strtolower($f->status ?? '') === 'menunggu')->sum(fn ($f) => (float) $f->amount);
        // Dibayar = paid_amount bila ada, selain itu amount untuk status dibayar (sama dengan dashboard).
        $feeDibayar = $fees->sum(fn ($f) => (float) $f->paid_amount > 0 ? (float) $f->paid_amount : (strtolower($f->status ?? '') === 'dibayar' ? (float) $f->amount : 0));

        $exp = $period(DB::table('activity_expenses'))->select('status', 'operational_cost', 'unexpected_cost', 'total_cost')->get();
        $cost = fn ($e) => $e->total_cost !== null ? (float) $e->total_cost : (float) $e->operational_cost + (float) $e->unexpected_cost;
        $expValid = $exp->filter(fn ($e) => ! $isRejected($e->status));
        $expApprovedRows = $exp->filter(fn ($e) => in_array(strtolower($e->status ?? ''), ['disetujui', 'approved'], true));
        $expApproved = $expApprovedRows->sum($cost);
        $expPending = $exp->filter(fn ($e) => in_array(strtolower($e->status ?? ''), ['menunggu', 'menunggu_manager', 'menunggu_keuangan', 'menunggu_direktur'], true))->sum($cost);

        // Target: personal menang atas global. Periode semua/tahun = target tahun ini (sama dengan dashboard admin tanpa filter bulan).
        $targets = DB::table('sales_targets')->where('year', $now->year)->when($periode === 'bulan', fn ($q) => $q->where('month', $now->month))->select('marketing_id', 'target_omset')->get();
        $personal = $targets->filter(fn ($t) => ! empty($t->marketing_id));
        $targetOmset = ($personal->isNotEmpty() ? $personal : $targets)->sum(fn ($t) => (float) $t->target_omset);
        $targetBy = $personal->groupBy('marketing_id')->map(fn ($g) => $g->sum(fn ($t) => (float) $t->target_omset));

        $profiles = DB::table('profiles')->select('id', 'name', 'role', 'status', 'branch_id', 'provider_id')->get()->keyBy('id');
        $salesRows = $profiles->filter(fn ($p) => in_array($p->role, ['sales_marketing', 'marketing'], true));
        $top = $validTrx->filter(fn ($t) => $t->mid)->groupBy('mid')
            ->map(fn ($g, $mid) => [
                'nama' => $profiles[$mid]->name ?? 'Tanpa nama',
                'omset' => $g->sum('val'),
                'capaian_pct' => ($targetBy[$mid] ?? 0) > 0 ? round($g->sum('val') / $targetBy[$mid] * 100, 1) : 0,
            ])->sortByDesc('omset')->take(5)->values();

        // Omset per cabang dan per PT: lewat cabang profil sales.
        $branches = DB::table('branches')->select('id', 'name', 'provider_id')->get()->keyBy('id');
        $providers = DB::table('providers')->pluck('name', 'id');
        $cabangOf = fn ($mid) => $branches[$profiles[$mid]->branch_id ?? ''] ?? null;
        $group = fn ($key) => $validTrx->groupBy($key)->map(fn ($g, $nama) => ['nama' => $nama, 'omset' => $g->sum('val')])->sortByDesc('omset')->values();
        $perCabang = $group(fn ($t) => $cabangOf($t->mid)->name ?? 'Tanpa cabang');
        $perPt = $group(fn ($t) => $providers[$profiles[$t->mid]->provider_id ?? ($cabangOf($t->mid)->provider_id ?? '')] ?? 'Tanpa PT');

        $cust = $period(DB::table('customers'))->select('source_type')->get();
        $linkIds = DB::table('affiliate_links')->pluck('id');
        $klik = $linkIds->isEmpty() ? 0 : $period(DB::table('affiliate_clicks'))->whereIn('affiliate_link_id', $linkIds)->count();

        $tren = [];
        $bulan = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
        for ($i = 5; $i >= 0; $i--) {
            $m = $now->copy()->startOfMonth()->subMonths($i);
            $inMonth = fn ($q) => $q->where('created_at', '>=', $m->toDateTimeString())->where('created_at', '<', $m->copy()->addMonth()->toDateTimeString());
            $tren[] = [
                'bulan' => $bulan[$m->month - 1],
                'omset' => (float) $inMonth(DB::table('transactions')->whereIn(DB::raw('LOWER(status)'), $valid))->sum('transaction_value'),
                'realisasi' => (float) $inMonth(DB::table('transactions')->whereRaw('LOWER(status) = ?', ['finish']))->sum('transaction_value'),
            ];
        }

        return response()->json([
            'updated_at' => $now->toIso8601String(),
            'periode' => $periode,
            'omset' => $omset,
            'realisasi' => $realisasi,
            'belum_lunas' => max(0, $omset - $realisasi),
            'terbayar_pct' => $omset > 0 ? round($realisasi / $omset * 100, 1) : 0,
            'target_omset' => $targetOmset,
            'capaian_pct' => $targetOmset > 0 ? round($omset / $targetOmset * 100, 1) : 0,
            'transaksi_per_status' => (object) $trx->countBy('st')->all(),
            'transaksi_deal' => $trx->whereIn('st', ['deal', 'close'])->count(),
            'transaksi_finish' => $trx->where('st', 'finish')->count(),
            'sales_total' => $salesRows->count(),
            'sales_aktif' => $salesRows->filter(fn ($p) => strtolower($p->status ?? 'active') === 'active')->count(),
            'customer_baru' => $cust->count(),
            'customer_direct' => $cust->where('source_type', 'direct')->count(),
            'customer_affiliate' => $cust->where('source_type', 'affiliate')->count(),
            'klik_affiliate' => $klik,
            'aktivitas' => $period(DB::table('activities'))->count(),
            'fee_total' => $feeTotal,
            'fee_dibayar' => $feeDibayar,
            'fee_dibayar_pct' => $feeTotal > 0 ? round($feeDibayar / $feeTotal * 100, 1) : 0,
            'fee_menunggu' => $feeMenunggu,
            'biaya_total' => $expValid->sum($cost),
            'biaya_pengajuan' => $exp->count(),
            'biaya_menunggu' => $expPending,
            'biaya_disetujui' => $expApproved,
            'biaya_klaim_disetujui' => $expApprovedRows->count(),
            // Operasional & tak terduga: semua pengajuan yang tidak ditolak, sama dengan kartu Reimbursement di dashboard.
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
