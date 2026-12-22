// Ringkasan untuk portal SKMI Group. File terpisah agar update index.js cukup menjaga satu baris register().
const crypto = require('crypto');

function portalTokenOk(req) {
  const want = process.env.PORTAL_TOKEN || '';
  const got = String(req.get('X-Portal-Token') || '');
  if (want.length < 32 || got.length !== want.length) return false;
  return crypto.timingSafeEqual(Buffer.from(got), Buffer.from(want));
}

// Hadir (luring/daring, bukan izin) mengalahkan izin; izin [TELAT]/[LEMBUR] bukan izin; ditolak diabaikan.
function dayBreakdown(employeeIds, rows) {
  const empSet = new Set(employeeIds);
  const valid = rows.filter((a) => empSet.has(a.user_id) && a.approval_status !== 'rejected');
  const present = new Set(valid.filter((a) => (a.type === 'luring' || a.type === 'daring') && a.session_type !== 'izin_sakit').map((a) => a.user_id));
  const isLeave = (a) => (a.type === 'izin_sakit' || a.session_type === 'izin_sakit') && !/\[(LEMBUR\]|TELAT)/.test(a.reason || '');
  const leaveByUser = new Map();
  for (const a of valid) {
    if (isLeave(a) && !present.has(a.user_id) && !leaveByUser.has(a.user_id)) {
      leaveByUser.set(a.user_id, a);
    }
  }
  return {
    hadir: employeeIds.filter((id) => present.has(id)).length,
    izin_sakit: employeeIds.filter((id) => leaveByUser.has(id)).length,
    belum_absen: employeeIds.filter((id) => !present.has(id) && !leaveByUser.has(id)).length,
    leaveRows: [...leaveByUser.values()],
  };
}

function portalDayStatus(employeeIds, rows) {
  const { hadir, izin_sakit, belum_absen } = dayBreakdown(employeeIds, rows);
  return { hadir, izin_sakit, belum_absen };
}

{
  const r = dayBreakdown([1, 2, 3, 4], [
    { user_id: 1, type: 'luring', session_type: 'masuk' },
    { user_id: 1, type: 'izin_sakit', session_type: 'izin_sakit', reason: 'sakit' },
    { user_id: 2, type: 'izin_sakit', session_type: 'izin_sakit', reason: 'cuti', approval_status: 'pending' },
    { user_id: 3, type: 'izin_sakit', session_type: 'izin_sakit', reason: '[TELAT 09:30]' },
    { user_id: 4, type: 'daring', session_type: 'masuk', approval_status: 'rejected' },
  ]);
  console.assert(r.hadir === 1 && r.izin_sakit === 1 && r.belum_absen === 2, 'portalDayStatus', r);
  console.assert(r.leaveRows.length === 1 && r.leaveRows[0].user_id === 2 && r.leaveRows[0].reason === 'cuti', 'leaveRows', r.leaveRows);
}

// Baris yang berlaku di tanggal d: absen di tanggal itu, atau izin/sakit beberapa hari yang rentangnya mencakup d
// (izin 12-16 tercatat dengan date = tanggal pengajuan, start_date/end_date = rentang izinnya).
const day10 = (v) => (v == null ? '' : String(v).slice(0, 10));
function rowsOn(rows, d) {
  return rows.filter((a) => day10(a.date) === d
    || ((a.type === 'izin_sakit' || a.session_type === 'izin_sakit') && a.start_date && a.end_date && day10(a.start_date) <= d && day10(a.end_date) >= d));
}

{
  const rows = [
    { user_id: 1, date: '2026-12-12', type: 'izin_sakit', session_type: 'izin_sakit', reason: 'cuti', start_date: '2026-12-12', end_date: '2026-12-16' },
    { user_id: 2, date: '2026-12-14', type: 'luring', session_type: 'masuk' },
  ];
  const r = portalDayStatus([1, 2, 3], rowsOn(rows, '2026-12-14'));
  console.assert(r.hadir === 1 && r.izin_sakit === 1 && r.belum_absen === 1, 'rowsOn izin beberapa hari', r);
  console.assert(rowsOn(rows, '2026-12-17').length === 0, 'rowsOn di luar rentang');
}

module.exports.register = (app, pool, { todayWIB, addDays, wibNowNaive }) => {
  // Kontrak: skmi-portal/docs/kontrak-endpoint.md. Aturan hitung sama dengan src/utils/dayCount.ts.
  app.get('/api/portal/summary', async (req, res) => {
    if (!portalTokenOk(req)) return res.status(401).json({ error: 'Token portal tidak valid.' });
    try {
      const today = todayWIB();
      const from = addDays(today, -6);
      const [emps] = await pool.query("SELECT id, full_name, department FROM users WHERE role = 'employee'");
      const ids = emps.map((e) => e.id);
      const empById = new Map(emps.map((e) => [e.id, {
        nama: e.full_name || 'Tanpa nama',
        departemen: !e.department || e.department === 'None' ? 'Tanpa departemen' : e.department,
      }]));
      const [rows] = await pool.query(
        `SELECT a.user_id, a.date, a.type, a.session_type, a.reason, a.approval_status, a.clock_in_time, a.start_date, a.end_date,
                COALESCE(o.late_deadline, '10:00') AS late_deadline
           FROM attendances a
           LEFT JOIN users u ON u.id = a.user_id
           LEFT JOIN office_settings o ON o.office_name = a.office_name AND o.company_id <=> u.company_id
          WHERE a.date BETWEEN ? AND ?
             OR ((a.type = 'izin_sakit' OR a.session_type = 'izin_sakit') AND a.start_date <= ? AND a.end_date >= ?)`,
        [from, today, today, from]
      );
      const [[{ pending }]] = await pool.query("SELECT COUNT(*) AS pending FROM attendances WHERE approval_status = 'pending'");

      const todayRows = rowsOn(rows, today);
      const day = dayBreakdown(ids, todayRows);
      const approvalLabel = (st) => (st === 'approved' ? 'Disetujui' : st === 'pending' ? 'Menunggu' : (st || '-'));
      const daftar_izin = day.leaveRows.map((a) => {
        const emp = empById.get(a.user_id) || { nama: 'Tanpa nama', departemen: 'Tanpa departemen' };
        return {
          nama: emp.nama,
          departemen: emp.departemen,
          alasan: String(a.reason || '').trim() || '-',
          status: approvalLabel(a.approval_status),
        };
      });
      // Terlambat: absen masuk sesudah batas telat kantor (jam disimpan WIB tanpa zona).
      const late = new Set(todayRows
        .filter((a) => a.session_type === 'masuk' && a.approval_status !== 'rejected' && a.clock_in_time
          && a.clock_in_time.slice(11, 16) > String(a.late_deadline).slice(0, 5).padStart(5, '0'))
        .map((a) => a.user_id));

      const depts = new Map();
      for (const e of emps) {
        const name = !e.department || e.department === 'None' ? 'Tanpa departemen' : e.department;
        if (!depts.has(name)) depts.set(name, []);
        depts.get(name).push(e.id);
      }

      res.json({
        updated_at: wibNowNaive().replace(' ', 'T') + '+07:00',
        total_karyawan: ids.length,
        hadir: day.hadir,
        izin_sakit: day.izin_sakit,
        belum_absen: day.belum_absen,
        terlambat: ids.filter((id) => late.has(id)).length,
        menunggu_persetujuan: Number(pending),
        daftar_izin,
        per_departemen: [...depts].map(([nama, list]) => ({ nama, hadir: portalDayStatus(list, todayRows).hadir, total: list.length }))
          .sort((a, b) => b.total - a.total),
        tren_7_hari: [...Array(7)].map((_, i) => {
          const tanggal = addDays(from, i);
          return { tanggal, hadir: portalDayStatus(ids, rowsOn(rows, tanggal)).hadir };
        }),
      });
    } catch (err) {
      console.error('portal summary error:', err);
      res.status(500).json({ error: 'Gagal menghitung ringkasan.' });
    }
  });
};
module.exports.portalDayStatus = portalDayStatus;
module.exports.rowsOn = rowsOn;
