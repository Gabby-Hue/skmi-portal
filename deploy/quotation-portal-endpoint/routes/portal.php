<?php

// Endpoint ringkasan untuk portal SKMI Group (baca-saja, angka saja, tanpa nama klien).
// File terpisah agar update api.php cukup menjaga satu baris require.
// Rumus sama dengan Api\DashboardController@index (dashboard admin). Nilai uang: rupiah saja, dolar tidak dijumlahkan.

use App\Models\Invoice;
use App\Models\InvoiceRequest;
use App\Models\Quotation;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Route;

Route::get('/portal/summary', function (Request $request) {
    $want = (string) config('services.portal.token');
    $got = (string) $request->header('X-Portal-Token', '');
    if (strlen($want) < 32 || ! hash_equals($want, $got)) {
        return response()->json(['error' => 'Token portal tidak valid.'], 401);
    }

    try {
        $today = now()->toDateString();
        $start = now()->startOfMonth()->toDateString();
        $end = now()->endOfMonth()->toDateString();
        $idr = fn ($q) => $q->whereRaw("COALESCE(currency, 'IDR') = 'IDR'");

        $open = $idr(Invoice::query()->where('status', Invoice::TERBIT))->get(['grand_total', 'due_date']);
        $late = $open->filter(fn ($i) => $i->due_date && $i->due_date->toDateString() < $today);

        $lockedHead = Quotation::query()->where('status', Quotation::TERKUNCI)->whereNull('replaced_by_id');
        $success = (clone $lockedHead)->whereHas('activeInvoices')->count();
        $lockedTotal = (clone $lockedHead)->count();

        $umur = ['belum_jatuh_tempo' => 0.0, 'lewat_1_30' => 0.0, 'lewat_31_60' => 0.0, 'lewat_60' => 0.0];
        foreach ($open as $i) {
            $days = $i->due_date ? (int) $i->due_date->diffInDays(now()->startOfDay(), false) : -1;
            $umur[$days <= 0 ? 'belum_jatuh_tempo' : ($days <= 30 ? 'lewat_1_30' : ($days <= 60 ? 'lewat_31_60' : 'lewat_60'))] += (float) $i->grand_total;
        }

        $bulan = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
        $tren = [];
        for ($k = 5; $k >= 0; $k--) {
            $m = now()->startOfMonth()->subMonths($k);
            $a = $m->toDateString();
            $b = $m->copy()->endOfMonth()->toDateString();
            $tren[] = [
                'bulan' => $bulan[$m->month - 1],
                'quotation' => (float) $idr(Quotation::query()->where('status', Quotation::TERKUNCI)->whereBetween('issue_date', [$a, $b]))->sum('total'),
                'tagihan' => (float) $idr(Invoice::query()->whereIn('status', [Invoice::TERBIT, Invoice::LUNAS])->whereBetween('issue_date', [$a, $b]))->sum('grand_total'),
                'lunas' => (float) $idr(Invoice::query()->where('status', Invoice::LUNAS)->whereBetween('paid_at', [$a, $b.' 23:59:59']))->sum('grand_total'),
            ];
        }

        return response()->json([
            'updated_at' => now()->toIso8601String(),
            'quotation_bulan_ini' => Quotation::query()->whereBetween('issue_date', [$start, $end])->where('status', '!=', Quotation::BATAL)->count(),
            'nilai_quotation_bulan_ini' => (float) $idr(Quotation::query()->whereBetween('issue_date', [$start, $end])->whereIn('status', [Quotation::TERKUNCI, Quotation::DRAFT]))->sum('total'),
            'quotation_sukses' => $success,
            'quotation_sukses_pct' => $lockedTotal > 0 ? round($success / $lockedTotal * 100, 1) : 0,
            'draft_quotation' => Quotation::query()->where('status', Quotation::DRAFT)->count(),
            'draft_invoice' => Invoice::query()->where('status', Invoice::DRAFT)->count(),
            'piutang' => (float) $open->sum('grand_total'),
            'piutang_count' => $open->count(),
            'lewat_tempo' => (float) $late->sum('grand_total'),
            'lewat_tempo_count' => $late->count(),
            'lunas_bulan_ini' => (float) $idr(Invoice::query()->where('status', Invoice::LUNAS)->whereBetween('paid_at', [$start, $end]))->sum('grand_total'), // sama persis dengan dashboard quotation
            'pengajuan_invoice' => InvoiceRequest::query()->where('status', InvoiceRequest::DIAJUKAN)->count(),
            'umur_piutang' => $umur,
            'tren_bulanan' => $tren,
        ]);
    } catch (\Throwable $e) {
        Log::error('portal summary gagal: '.$e->getMessage());

        return response()->json(['error' => 'Gagal menghitung ringkasan.'], 500);
    }
});
