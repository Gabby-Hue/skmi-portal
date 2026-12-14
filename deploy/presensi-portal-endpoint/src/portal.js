// Ringkasan untuk portal SKMI Group. File terpisah agar update index.js cukup menjaga satu baris register().
const crypto = require('crypto');

function portalTokenOk(req) {
  const want = process.env.PORTAL_TOKEN || '';
  const got = String(req.get('X-Portal-Token') || '');
  if (want.length < 32 || got.length !== want.length) return false;
  return crypto.timingSafeEqual(Buffer.from(got), Buffer.from(want));
}

// Hadir (luring/daring, bukan izin) mengalahkan izin; izin [TELAT]/[LEMBUR] bukan izin; ditolak diabaikan.
function portalDayStatus(employeeIds, rows) {
  const valid = rows.filter((a) => a.approval_status !== 'rejected');
  const present = new Set(valid.filter((a) => (a.type === 'luring' || a.type === 'daring') && a.session_type !== 'izin_sakit').map((a) => a.user_id));
  const isLeave = (a) => (a.type === 'izin_sakit' || a.session_type === 'izin_sakit') && !/\[(LEMBUR\]|TELAT)/.test(a.reason || '');
  const leave = new Set(valid.filter((a) => isLeave(a) && !present.has(a.user_id)).map((a) => a.user_id));
  return {
    hadir: employeeIds.filter((id) => present.has(id)).length,
    izin_sakit: employeeIds.filter((id) => leave.has(id)).length,
    belum_absen: employeeIds.filter((id) => !present.has(id) && !leave.has(id)).length,
  };
}

{
  const r = portalDayStatus([1, 2, 3, 4], [
    { user_id: 1, type: 'luring', session_type: 'masuk' },
    { user_id: 1, type: 'izin_sakit', session_type: 'izin_sakit', reason: 'sakit' },
    { user_id: 2, type: 'izin_sakit', session_type: 'izin_sakit', reason: 'cuti' },
    { user_id: 3, type: 'izin_sakit', session_type: 'izin_sakit', reason: '[TELAT 09:30]' },
    { user_id: 4, type: 'daring', session_type: 'masuk', approval_status: 'rejected' },
  ]);
  console.assert(r.hadir === 1 && r.izin_sakit === 1 && r.belum_absen === 2, 'portalDayStatus', r);
}

module.exports.register = (app, pool, { todayWIB, addDays, wibNowNaive }) => {
  // Kontrak: skmi-portal/docs/kontrak-endpoint.md. Aturan hitung sama dengan src/utils/dayCount.ts.
  app.get('/api/portal/summary', async (req, res) => {
    if (!portalTokenOk(req)) return res.status(401).json({ error: 'Token portal tidak valid.' });
    try {
      const today = todayWIB();
      const from = addDays(today, -6);
      const [emps] = await pool.query("SELECT id, department FROM users WHERE role = 'employee'");
      const ids = emps.map((e) => e.id);
      const [rows] = await pool.query(
        `SELECT a.user_id, a.date, a.type, a.session_type, a.reason, a.approval_status, a.clock_in_time,
                COALESCE(o.late_deadline, '10:00') AS late_deadline
           FROM attendances a
           LEFT JOIN users u ON u.id = a.user_id
           LEFT JOIN office_settings o ON o.office_name = a.office_name AND o.company_id <=> u.company_id
          WHERE a.date BETWEEN ? AND ?`,
        [from, today]
      );
      const [[{ pending }]] = await pool.query("SELECT COUNT(*) AS pending FROM attendances WHERE approval_status = 'pending'");

      const todayRows = rows.filter((a) => a.date.slice(0, 10) === today);
      const day = portalDayStatus(ids, todayRows);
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
        ...day,
        terlambat: ids.filter((id) => late.has(id)).length,
        menunggu_persetujuan: Number(pending),
        per_departemen: [...depts].map(([nama, list]) => ({ nama, hadir: portalDayStatus(list, todayRows).hadir, total: list.length }))
          .sort((a, b) => b.total - a.total),
        tren_7_hari: [...Array(7)].map((_, i) => {
          const tanggal = addDays(from, i);
          return { tanggal, hadir: portalDayStatus(ids, rows.filter((a) => a.date.slice(0, 10) === tanggal)).hadir };
        }),
      });
    } catch (err) {
      console.error('portal summary error:', err);
      res.status(500).json({ error: 'Gagal menghitung ringkasan.' });
    }
  });
};
module.exports.portalDayStatus = portalDayStatus;
