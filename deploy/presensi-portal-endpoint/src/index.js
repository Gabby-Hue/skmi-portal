// E-Presensi API - Express + MySQL/MariaDB. Pengganti Supabase.
// Alur: Expo App -> API ini -> MySQL Laragon (db epresensi).
require('dotenv').config();
const express = require('express');
const cors = require('cors');
const path = require('path');
const fs = require('fs');
const multer = require('multer');
const pool = require('./db');
const {
  signToken,
  authRequired,
  adminOnly,
  superOnly,
  hashPassword,
  verifyPassword,
  publicUser,
  publicAttendance,
  publicOffice,
  cleanDeviceId,
} = require('./auth');
const reminders = require('./reminders');
const notifications = require('./notifications');
const { isDate, isOffDay, earlyCheckinError, leaveRequestError, leaveOverlapError, leaveKind, distanceMeters, isHalfDay } = require('./rules');

const app = express();
app.set('trust proxy', 1);
const PORT = Number(process.env.PORT || 3001);

app.use(cors());
app.use((req, res, next) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  next();
});
app.use(express.json({ limit: '5mb' }));

if (process.env.SANDBOX_MODE) require('./sandbox').mount(app, express);

// ---- File upload (pengganti Supabase Storage) ----
const uploadDir = process.env.UPLOAD_DIR || path.join(__dirname, '..', 'uploads');
fs.mkdirSync(uploadDir, { recursive: true });
app.use('/uploads', express.static(uploadDir));

const KIND_DIRS = { avatar: 'avatar', photo: 'photo', document: 'document' };
Object.values(KIND_DIRS).forEach((d) => {
  fs.mkdirSync(path.join(uploadDir, d), { recursive: true });
});

const storage = multer.memoryStorage();
const ALLOWED_MIME = {
  avatar: ['image/jpeg', 'image/png', 'image/webp'],
  photo: ['image/jpeg', 'image/png', 'image/webp'],
  document: ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'],
};

const upload = multer({
  storage,
  limits: { fileSize: 15 * 1024 * 1024 }, // Batas aman 15MB
  fileFilter: (req, file, cb) => {
    const kind = req.params?.kind;
    const allowed = ALLOWED_MIME[kind] || ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];
    if (allowed.includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error(`Tipe file ${file.mimetype} tidak diizinkan. Hanya menerima format JPG, PNG, WEBP, atau PDF.`));
    }
  },
});

// ---- Helper datetime: semua waktu disimpan sebagai WIB (UTC+7) tanpa offset ----
function wibNowNaive() {
  const w = new Date(Date.now() + 7 * 3600 * 1000);
  return w.toISOString().slice(0, 19).replace('T', ' ');
}

function todayWIB() {
  const w = new Date(Date.now() + 7 * 3600 * 1000);
  return w.toISOString().slice(0, 10);
}
const addDays = (date, n) => new Date(Date.parse(date + 'T00:00:00Z') + n * 86400e3).toISOString().slice(0, 10);

// ---- Audit Trail Logger (Log Aktivitas Admin Cabang & Superadmin) ----
async function logActivity(userId, userName, userRole, companyId, action, description) {
  try {
    await pool.query(
      'INSERT INTO audit_logs (user_id, user_name, user_role, company_id, action, description) VALUES (?,?,?,?,?,?)',
      [userId, userName || 'User', userRole || 'admin', companyId || null, action, description || null]
    );
  } catch (err) {
    console.error('Audit log error:', err.message);
  }
}

// ---- Root & Health ----
app.get('/', (req, res) => {
  res.json({
    name: 'E-Presensi API',
    status: 'running',
    health: '/health'
  });
});

app.get('/health', async (req, res) => {
  try {
    const [r] = await pool.query('SELECT 1 AS ok');
    res.json({ ok: true, db: r[0].ok === 1 });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

// ================= AUTH =================
// Register: akun PERTAMA harus superadmin dan boleh tanpa token (bootstrap).
// Setelah itu: superadmin bisa buat superadmin/admin/employee di PT mana pun,
// admin hanya bisa buat admin/employee di PT-nya sendiri.
app.post('/auth/register', async (req, res) => {
  try {
    const { email, password, fullName, role, department, phoneNumber, companyId, company_id } = req.body || {};
    if (!email || !password || !fullName) {
      return res.status(400).json({ error: 'email, password, fullName wajib diisi' });
    }
    if (String(password).length < 6) {
      return res.status(400).json({ error: 'Kata sandi minimal 6 karakter.' });
    }
    const wantRole = role === 'superadmin' ? 'superadmin' : role === 'admin' ? 'admin' : 'employee';
    const [[c]] = await pool.query('SELECT COUNT(*) AS n FROM users');
    let createdBy = null;
    let targetCompany = companyId ?? company_id ?? null;
    if (c.n === 0) {
      if (wantRole !== 'superadmin') {
        return res.status(400).json({ error: 'Akun pertama harus superadmin.' });
      }
      // PT pertama: pakai yang sudah ada atau buat baru
      const [[co]] = await pool.query('SELECT id FROM companies ORDER BY id LIMIT 1');
      targetCompany = co ? co.id : null;
      if (!targetCompany) {
        const [cr] = await pool.query('INSERT INTO companies (name) VALUES (?)', ['PT SKMI']);
        targetCompany = cr.insertId;
      }
    } else {
      const h = req.headers.authorization || '';
      if (!h.startsWith('Bearer ')) {
        return res.status(401).json({ error: 'Hanya admin yang boleh mendaftarkan akun.' });
      }
      const jwt = require('jsonwebtoken');
      let p;
      try {
        p = jwt.verify(h.slice(7), process.env.JWT_SECRET || 'dev-secret-change-me');
      } catch {
        return res.status(401).json({ error: 'Token tidak valid.' });
      }
      const [[creator]] = await pool.query('SELECT * FROM users WHERE id=?', [p.id]);
      if (!creator || (creator.role !== 'admin' && creator.role !== 'superadmin')) {
        return res.status(403).json({ error: 'Hanya admin yang boleh mendaftarkan akun.' });
      }
      createdBy = creator.id;
      if (creator.role === 'superadmin') {
        if (wantRole === 'superadmin' && !targetCompany) targetCompany = creator.company_id;
      } else {
        // admin biasa: tidak boleh buat superadmin, PT dikunci ke PT-nya
        if (wantRole === 'superadmin') {
          return res.status(403).json({ error: 'Hanya superadmin yang boleh membuat superadmin.' });
        }
        targetCompany = creator.company_id;
      }
      if ((wantRole === 'admin' || wantRole === 'employee') && !targetCompany) {
        return res.status(400).json({ error: 'PT (company) wajib dipilih.' });
      }
    }
    const userDept = (department && String(department).trim()) || 'None';
    const hash = await hashPassword(password);
    let r;
    try {
      const [resIns] = await pool.query(
        'INSERT INTO users (email, password_hash, full_name, role, department, phone_number, created_by, company_id, plain_password) VALUES (?,?,?,?,?,?,?,?,?)',
        [String(email).trim().toLowerCase(), hash, String(fullName).trim(), wantRole, userDept, phoneNumber || null, createdBy, targetCompany, String(password)]
      );
      r = resIns;
    } catch (e) {
      const [resIns] = await pool.query(
        'INSERT INTO users (email, password_hash, full_name, role, department, phone_number, created_by, company_id) VALUES (?,?,?,?,?,?,?,?)',
        [String(email).trim().toLowerCase(), hash, String(fullName).trim(), wantRole, userDept, phoneNumber || null, createdBy, targetCompany]
      );
      r = resIns;
    }
    const [[row]] = await pool.query(
      'SELECT u.*, c.name AS company_name FROM users u LEFT JOIN companies c ON c.id=u.company_id WHERE u.id=?', [r.insertId]);
    res.status(201).json({ user: publicUser(row) });
  } catch (e) {
    if (e.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: 'Email ini sudah terdaftar.' });
    res.status(500).json({ error: e.message });
  }
});

// Login + device lock (admin bebas, employee dikunci ke device pertama)
app.post('/auth/login', async (req, res) => {
  try {
    const { email, password, deviceModel, deviceId } = req.body || {};
    if (!email || !password) return res.status(400).json({ error: 'Email dan kata sandi wajib diisi.' });
    const rawLogin = String(email).trim();
    let [[row]] = await pool.query('SELECT * FROM users WHERE email=?', [rawLogin.toLowerCase()]);
    // Fallback: izinkan login memakai nama lengkap atau awalan email (username)
    if (!row) {
      const rawLocal = rawLogin.includes('@') ? rawLogin.split('@')[0] : rawLogin;
      const [[matched]] = await pool.query(
        "SELECT * FROM users WHERE LOWER(full_name)=LOWER(?) OR LOWER(full_name)=LOWER(?) OR LOWER(SUBSTRING_INDEX(email,'@',1))=LOWER(?) LIMIT 1",
        [rawLogin, rawLocal, rawLocal]
      );
      row = matched || null;
    }
    if (!row || !(await verifyPassword(password, row.password_hash))) {
      return res.status(401).json({ error: 'Email atau kata sandi salah.' });
    }
    const isAdmin = row.role === 'admin' || row.role === 'superadmin';
    if (!isAdmin) {
      const incomingId = cleanDeviceId(deviceId);
      const boundId = cleanDeviceId(row.device_id);
      const model = String(deviceModel || '').trim().slice(0, 100) || null;

      // Wajib ada ID perangkat. Tanpa ini, akun tidak boleh login sama sekali
      // (sebelumnya login tanpa deviceId bisa melewati kunci perangkat).
      if (!incomingId) {
        return res.status(400).json({
          error:
            'Perangkat tidak dikenali. Perbarui aplikasi E-Presensi lalu login ulang. ' +
            'Jika memakai browser, jangan gunakan mode incognito/private yang memblokir penyimpanan.',
        });
      }

      if (boundId && boundId !== incomingId) {
        return res.status(403).json({
          error: `Akun ini terkunci di perangkat ${row.device_model || 'lain'}. Hubungi admin untuk mereset kunci perangkat.`,
        });
      }

      if (!boundId) {
        // Kunci ke perangkat ini. Kondisi WHERE mencegah dua login bersamaan
        // dari perangkat berbeda sama-sama berhasil mengikat akun.
        const [upd] = await pool.query(
          "UPDATE users SET device_model=?, device_id=? WHERE id=? AND (device_id IS NULL OR device_id='')",
          [model, incomingId, row.id]
        );
        if (upd.affectedRows === 0) {
          const [[fresh]] = await pool.query('SELECT device_id, device_model FROM users WHERE id=?', [row.id]);
          if (!fresh || cleanDeviceId(fresh.device_id) !== incomingId) {
            return res.status(403).json({
              error: `Akun ini barusan terkunci di perangkat ${fresh?.device_model || 'lain'}. Hubungi admin untuk mereset kunci perangkat.`,
            });
          }
        }
        row.device_model = model;
        row.device_id = incomingId;
      } else {
        row.device_id = boundId;
      }

      void logActivity(
        row.id,
        row.full_name,
        row.role,
        row.company_id,
        'login',
        `Masuk ke sistem dari ${row.device_model || 'perangkat terdaftar'}`
      );
    } else {
      // Admin & Superadmin bebas device lock total
      row.device_model = null;
      row.device_id = null;
      void logActivity(
        row.id,
        row.full_name,
        row.role,
        row.company_id,
        'login',
        `Masuk ke sistem (${deviceModel || 'Web Client'})`
      );
    }
    res.json({ token: signToken(row), user: publicUser(row) });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.get('/me', authRequired, async (req, res) => {
  const [[row]] = await pool.query(
    'SELECT u.*, c.name AS company_name FROM users u LEFT JOIN companies c ON c.id=u.company_id WHERE u.id=?', [req.auth.id]);
  if (!row) return res.status(404).json({ error: 'Akun tidak ditemukan.' });
  res.json({ user: publicUser(row) });
});

app.patch('/me/avatar', authRequired, async (req, res) => {
  const { avatarUrl } = req.body || {};
  if (!avatarUrl) return res.status(400).json({ error: 'avatarUrl wajib diisi.' });
  await pool.query('UPDATE users SET avatar_url=? WHERE id=?', [avatarUrl, req.auth.id]);
  const [[row]] = await pool.query('SELECT * FROM users WHERE id=?', [req.auth.id]);
  res.json({ user: publicUser(row) });
});

// Info pribadi, diisi sendiri lewat layar Profil. Kosong = dihapus.
app.patch('/me/info', authRequired, async (req, res) => {
  const text = (v, max) => String(v ?? '').trim().slice(0, max) || null;
  const phone = text(req.body?.phoneNumber, 30);
  const birth = text(req.body?.birthDate, 10);
  if (phone && !/^\+?[0-9 -]{8,16}$/.test(phone)) return res.status(400).json({ error: 'No. HP tidak valid. Isi 8-16 digit angka.' });
  const notifEmail = text(req.body?.notificationEmail, 255)?.toLowerCase() || null;
  if (notifEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(notifEmail)) return res.status(400).json({ error: 'Email notifikasi tidak valid. Contoh: nama@gmail.com' });
  if (birth && (!isDate(birth) || birth > todayWIB())) return res.status(400).json({ error: 'Tanggal lahir tidak valid. Gunakan format TTTT-BB-HH.' });
  try {
    await pool.query('UPDATE users SET phone_number=?, birth_date=?, address=?, emergency_contact=? WHERE id=?', [
      phone, birth, text(req.body?.address, 500), text(req.body?.emergencyContact, 255), req.auth.id,
    ]);
    // Terpisah: klien lama yang tidak mengirim field ini tidak ikut menghapusnya
    if (req.body?.notificationEmail !== undefined) {
      await pool.query('UPDATE users SET notification_email=? WHERE id=?', [notifEmail, req.auth.id]);
    }
    const [[row]] = await pool.query(
      'SELECT u.*, c.name AS company_name FROM users u LEFT JOIN companies c ON c.id=u.company_id WHERE u.id=?', [req.auth.id]);
    res.json({ user: publicUser(row) });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// Data peringkat bulan berjalan satu PT. Tanpa alasan, foto, lokasi, dan kontak rekan kerja.
app.get('/leaderboard', authRequired, async (req, res) => {
  try {
    // Bulan ini + 12 bulan ke belakang untuk riwayat juara
    const t = todayWIB();
    const from = new Date(Date.UTC(Number(t.slice(0, 4)), Number(t.slice(5, 7)) - 1 - 12, 1)).toISOString().slice(0, 10);
    const [users] = await pool.query(
      "SELECT id, full_name, role, department, company_id, avatar_url, created_at FROM users WHERE role='employee' AND company_id <=> ?",
      [req.auth.company_id]
    );
    const [rows] = await pool.query(
      `SELECT id, user_id, date, type, session_type, status, approval_status, clock_in_time, start_date, end_date,
              CASE WHEN reason LIKE '%[LEMBUR]%' THEN '[LEMBUR]'
                   WHEN reason LIKE '%[TELAT%' THEN '[TELAT]'
                   WHEN reason LIKE '%setengah hari%' THEN 'SETENGAH HARI'
                   WHEN session_type='masuk' AND reason LIKE '%terlambat%' THEN 'Terlambat' END AS reason
         FROM attendances WHERE company_id <=> ? AND (date >= ? OR end_date >= ?)`,
      [req.auth.company_id, from, from]
    );
    res.json({ users: users.map((u) => publicUser(u)), attendances: rows.map(publicAttendance) });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// ================= COMPANIES (PT / cabang beda PT) =================
// Hanya superadmin yang boleh kelola daftar PT.
app.get('/companies', authRequired, adminOnly, async (req, res) => {
  const [rows] = await pool.query('SELECT * FROM companies ORDER BY name');
  res.json({ companies: rows.map((c) => ({ id: c.id, name: c.name, createdAt: c.created_at })) });
});

app.post('/companies', authRequired, superOnly, async (req, res) => {
  const name = String(req.body?.name || '').trim();
  if (!name) return res.status(400).json({ error: 'Nama PT wajib diisi.' });
  try {
    const [r] = await pool.query('INSERT INTO companies (name) VALUES (?)', [name]);
    const [[row]] = await pool.query('SELECT * FROM companies WHERE id=?', [r.insertId]);

    res.status(201).json({ company: { id: row.id, name: row.name, createdAt: row.created_at } });
  } catch (e) {
    if (e.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: 'PT ini sudah ada.' });
    res.status(500).json({ error: e.message });
  }
});

app.patch('/companies/:id', authRequired, superOnly, async (req, res) => {
  const name = String(req.body?.name || '').trim();
  if (!name) return res.status(400).json({ error: 'Nama PT wajib diisi.' });
  await pool.query('UPDATE companies SET name=? WHERE id=?', [name, req.params.id]);
  const [[row]] = await pool.query('SELECT * FROM companies WHERE id=?', [req.params.id]);
  if (!row) return res.status(404).json({ error: 'PT tidak ditemukan.' });
  res.json({ company: { id: row.id, name: row.name, createdAt: row.created_at } });
});

app.delete('/companies/:id', authRequired, superOnly, async (req, res) => {
  try {
    const [[targetComp]] = await pool.query('SELECT * FROM companies WHERE id=?', [req.params.id]);
    if (!targetComp) return res.status(404).json({ error: 'PT tidak ditemukan.' });

    const isForce = String(req.query?.force) === 'true';
    const [[empCount]] = await pool.query(
      "SELECT COUNT(*) AS n FROM users WHERE company_id=? AND role='employee'",
      [req.params.id]
    );

    if (empCount.n > 0 && !isForce) {
      return res.status(400).json({
        error: `PT ${targetComp.name} masih memiliki ${empCount.n} karyawan aktif. Pindahkan karyawan terlebih dahulu sebelum menghapus PT.`,
      });
    }

    // Jika force atau karyawan sudah 0:
    if (empCount.n > 0) {
      await pool.query('UPDATE users SET company_id=NULL WHERE company_id=? AND role="employee"', [req.params.id]);
    }
    await pool.query('DELETE FROM users WHERE company_id=? AND role="admin"', [req.params.id]);
    await pool.query('DELETE FROM office_settings WHERE company_id=?', [req.params.id]);
    await pool.query('DELETE FROM companies WHERE id=?', [req.params.id]);

    const [[me]] = await pool.query('SELECT * FROM users WHERE id=?', [req.auth.id]);
    void logActivity(
      req.auth.id,
      me ? me.full_name : 'Superadmin',
      'superadmin',
      null,
      'delete_company',
      `Menghapus entitas PT: ${targetComp.name} (ID: ${req.params.id})`
    );

    res.json({ ok: true, message: `PT ${targetComp.name} berhasil dihapus.` });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// Helper: PT milik peminta (admin dikunci ke PT-nya, superadmin bebas + filter ?company_id=)
async function requesterCompany(req) {
  const [[me]] = await pool.query('SELECT * FROM users WHERE id=?', [req.auth.id]);
  if (!me) return { me: null, companyId: null };
  if (me.role === 'superadmin') {
    const q = req.query?.company_id ? Number(req.query.company_id) : null;
    return { me, companyId: q || null, isSuper: true };
  }
  return { me, companyId: me.company_id, isSuper: false };
}

// Batas absen masuk lebih awal per PT (menit sebelum jam masuk, null = tanpa batas).
app.get('/settings/early-checkin', authRequired, async (req, res) => {
  try {
    const { companyId } = await requesterCompany(req);
    const [[c]] = await pool.query('SELECT early_checkin_minutes AS m FROM companies WHERE id=?', [companyId]);
    res.json({ minutes: c ? c.m : 30 });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.patch('/settings/early-checkin', authRequired, adminOnly, async (req, res) => {
  const minutes = req.body?.minutes;
  if (minutes !== null && (!Number.isInteger(minutes) || minutes < 0 || minutes > 720)) {
    return res.status(400).json({ error: 'Batas harus 0 sampai 720 menit.' });
  }
  try {
    const { companyId } = await requesterCompany(req);
    if (!companyId) return res.status(400).json({ error: 'Akun admin belum terhubung ke PT.' });
    await pool.query('UPDATE companies SET early_checkin_minutes=? WHERE id=?', [minutes, companyId]);
    res.json({ minutes });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// ================= USERS =================
app.get('/users', authRequired, adminOnly, async (req, res) => {
  const { companyId, isSuper } = await requesterCompany(req);
  let where = '';
  const args = [];
  if (!isSuper) {
    where = 'WHERE u.company_id=?';
    args.push(companyId);
  } else if (req.query.company_id) {
    where = 'WHERE u.company_id=?';
    args.push(Number(req.query.company_id));
  }
  if (req.query.role) {
    where += (where ? ' AND' : 'WHERE') + ' u.role=?';
    args.push(req.query.role);
  }
  const [rows] = await pool.query(
    `SELECT u.*, c.name AS company_name FROM users u LEFT JOIN companies c ON c.id=u.company_id ${where} ORDER BY u.full_name`, args);
  res.json({ users: rows.map((r) => publicUser(r, { includePlainPassword: true })) });
});

// Update data profil / user (admin bisa edit siapapun, user biasa bisa edit diri sendiri seperti avatar)
app.patch('/users/:id', authRequired, async (req, res) => {
  const targetId = Number(req.params.id);
  const isSelf = targetId === req.auth.id;
  const isAdmin = req.auth.role === 'admin' || req.auth.role === 'superadmin';

  if (!isSelf && !isAdmin) {
    return res.status(403).json({ error: 'Tidak memiliki izin mengubah data pengguna ini.' });
  }
  // Admin biasa tidak boleh menyentuh akun PT lain
  if (!isSelf && req.auth.role === 'admin') {
    const [[t]] = await pool.query('SELECT company_id, role FROM users WHERE id=?', [targetId]);
    const [[s]] = await pool.query('SELECT company_id FROM users WHERE id=?', [req.auth.id]);
    if (!t || t.company_id !== s.company_id) {
      return res.status(403).json({ error: 'Akun ini milik PT lain.' });
    }
    if (t.role === 'superadmin') return res.status(403).json({ error: 'Akun superadmin tidak bisa diubah admin cabang.' });
  }

  // Pindah PT: hanya superadmin, hanya akun karyawan, PT tujuan harus ada. Dicek sebelum mengubah apa pun.
  let moveTo = null;
  if (req.body?.companyId !== undefined) {
    if (isSelf || req.auth.role !== 'superadmin') return res.status(403).json({ error: 'PT akun hanya bisa dipindah oleh superadmin.' });
    const [[target]] = await pool.query('SELECT role FROM users WHERE id=?', [targetId]);
    const [[company]] = await pool.query('SELECT id FROM companies WHERE id=?', [Number(req.body.companyId)]);
    if (!target || target.role !== 'employee') return res.status(400).json({ error: 'Hanya akun karyawan yang bisa dipindah PT.' });
    if (!company) return res.status(400).json({ error: 'PT tujuan tidak ditemukan.' });
    moveTo = company.id;
  }

  const { fullName, department, phoneNumber, avatarUrl, password, leaveQuota, workMinutes } = req.body || {};
  // Kuota cuti & lama kerja hanya bisa diubah admin
  const extra = [];
  if (isAdmin && leaveQuota !== undefined) {
    if (!Number.isInteger(leaveQuota) || leaveQuota < 0 || leaveQuota > 365) {
      return res.status(400).json({ error: 'Kuota cuti harus 0 sampai 365 hari.' });
    }
    extra.push(['leave_quota', leaveQuota]);
  }
  if (isAdmin && workMinutes !== undefined) {
    if (workMinutes !== null && (!Number.isInteger(workMinutes) || workMinutes < 60 || workMinutes > 960)) {
      return res.status(400).json({ error: 'Lama kerja harus 1 sampai 16 jam.' });
    }
    extra.push(['work_minutes', workMinutes]);
  }
  if (isAdmin && typeof req.body?.allowOutside === 'boolean') extra.push(['allow_outside', req.body.allowOutside ? 1 : 0]);
  // Karyawan biasa tidak boleh mengubah departemen dirinya sendiri!
  const targetDept = isAdmin ? (department || null) : null;
  let updatePasswordSql = '';
  const updateArgs = [fullName || null, targetDept, phoneNumber || null, avatarUrl || null];
  if (password && String(password).length >= 6) {
    const hash = await hashPassword(password);
    updatePasswordSql = ', password_hash=?, plain_password=?';
    updateArgs.push(hash, String(password));
  }
  updateArgs.push(targetId);

  try {
    await pool.query(
      `UPDATE users SET full_name=COALESCE(?,full_name), department=COALESCE(?,department), phone_number=COALESCE(?,phone_number), avatar_url=COALESCE(?,avatar_url)${updatePasswordSql} WHERE id=?`,
      updateArgs
    );
  } catch (e) {
    if (password && String(password).length >= 6) {
      await pool.query(
        'UPDATE users SET full_name=COALESCE(?,full_name), department=COALESCE(?,department), phone_number=COALESCE(?,phone_number), avatar_url=COALESCE(?,avatar_url), password_hash=? WHERE id=?',
        [fullName || null, targetDept, phoneNumber || null, avatarUrl || null, await hashPassword(password), targetId]
      );
    } else {
      await pool.query(
        'UPDATE users SET full_name=COALESCE(?,full_name), department=COALESCE(?,department), phone_number=COALESCE(?,phone_number), avatar_url=COALESCE(?,avatar_url) WHERE id=?',
        [fullName || null, targetDept, phoneNumber || null, avatarUrl || null, targetId]
      );
    }
  }
  for (const [col, val] of extra) await pool.query(`UPDATE users SET ${col}=? WHERE id=?`, [val, targetId]);
  if (moveTo) await pool.query('UPDATE users SET company_id=? WHERE id=?', [moveTo, targetId]);
  const [[row]] = await pool.query('SELECT * FROM users WHERE id=?', [targetId]);
  res.json({ user: publicUser(row, { includePlainPassword: isAdmin }) });
});

// Buka kunci perangkat karyawan (ganti reset device di Supabase)
app.patch('/users/:id/reset-device', authRequired, adminOnly, async (req, res) => {
  const targetId = Number(req.params.id);
  const [[target]] = await pool.query('SELECT * FROM users WHERE id=?', [targetId]);
  if (!target) return res.status(404).json({ error: 'Pengguna tidak ditemukan.' });
  if (target.role === 'admin' || target.role === 'superadmin') {
    return res.status(400).json({ error: 'Akun admin tidak memakai kunci perangkat.' });
  }
  // Admin biasa hanya boleh mereset karyawan di PT-nya sendiri.
  if (req.auth.role !== 'superadmin' && target.company_id !== req.auth.company_id) {
    return res.status(403).json({ error: 'Akun ini milik PT lain.' });
  }

  await pool.query('UPDATE users SET device_model=NULL, device_id=NULL WHERE id=?', [targetId]);
  const [[row]] = await pool.query('SELECT * FROM users WHERE id=?', [targetId]);
  void logActivity(
    req.auth.id,
    req.auth.role === 'superadmin' ? 'Superadmin' : 'Admin',
    req.auth.role,
    row ? row.company_id : null,
    'reset_device',
    `Mereset kunci perangkat karyawan: ${row ? row.full_name : ''} (${row ? row.email : ''})`
  );
  res.json({
    user: publicUser(row, { includePlainPassword: true }),
    message: `Kunci perangkat ${row ? row.full_name : 'karyawan'} direset. Karyawan bisa login dari perangkat baru, dan sesi lama otomatis tidak berlaku.`,
  });
});

app.delete('/users/:id', authRequired, adminOnly, async (req, res) => {
  if (Number(req.params.id) === req.auth.id) {
    return res.status(400).json({ error: 'Tidak bisa menghapus akun sendiri.' });
  }
  const [[targetUser]] = await pool.query('SELECT * FROM users WHERE id=?', [req.params.id]);
  if (!targetUser) return res.status(404).json({ error: 'Pengguna tidak ditemukan.' });

  // Admin biasa tidak boleh menghapus admin lain / akun PT lain
  if (req.auth.role !== 'superadmin') {
    if (targetUser.role === 'admin' || targetUser.role === 'superadmin') {
      return res.status(403).json({ error: 'Hanya superadmin yang boleh menghapus akun admin.' });
    }
    const [[me]] = await pool.query('SELECT company_id FROM users WHERE id=?', [req.auth.id]);
    if (targetUser.company_id !== me.company_id) {
      return res.status(403).json({ error: 'Akun ini milik PT lain.' });
    }
  }

  await pool.query('DELETE FROM users WHERE id=?', [req.params.id]);

  const [[me]] = await pool.query('SELECT * FROM users WHERE id=?', [req.auth.id]);
  void logActivity(
    req.auth.id,
    me ? me.full_name : 'Admin',
    req.auth.role,
    targetUser.company_id,
    'delete_user',
    `Menghapus akun ${targetUser.role === 'admin' ? 'Admin Cabang' : 'Karyawan'}: ${targetUser.full_name} (${targetUser.email})`
  );

  res.json({ ok: true, message: 'Akun berhasil dihapus.' });
});

// ================= DEPARTMENTS =================
app.get('/departments', authRequired, async (req, res) => {
  try {
    const { companyId, isSuper } = await requesterCompany(req);
    let targetCompany = !isSuper ? companyId : (req.query.company_id ? Number(req.query.company_id) : companyId);
    if (!targetCompany) {
      const [[firstCo]] = await pool.query('SELECT id FROM companies ORDER BY id LIMIT 1');
      targetCompany = firstCo ? firstCo.id : 1;
    }

    let [rows] = await pool.query(
      `SELECT d.id, d.name, d.company_id, d.created_at,
              COUNT(u.id) AS employee_count
       FROM departments d
       LEFT JOIN users u ON u.company_id = d.company_id AND u.department = d.name AND u.role = 'employee'
       WHERE d.company_id = ?
       GROUP BY d.id
       ORDER BY d.name ASC`,
      [targetCompany]
    );

    // Auto-seed default 3 departemen fisik jika cabang baru belum memiliki departemen sama sekali
    if (rows.length === 0) {
      // Pastikan belum pernah ada audit log penghapusan departemen di cabang ini
      const [[delLog]] = await pool.query(
        "SELECT id FROM audit_logs WHERE company_id = ? AND action = 'delete_department' LIMIT 1",
        [targetCompany]
      );
      if (!delLog) {
        await pool.query(
          "INSERT IGNORE INTO departments (name, company_id) VALUES ('HR', ?), ('Engineering', ?), ('Sales', ?)",
          [targetCompany, targetCompany, targetCompany]
        );
        const [seededRows] = await pool.query(
          `SELECT d.id, d.name, d.company_id, d.created_at,
                  COUNT(u.id) AS employee_count
           FROM departments d
           LEFT JOIN users u ON u.company_id = d.company_id AND u.department = d.name AND u.role = 'employee'
           WHERE d.company_id = ?
           GROUP BY d.id
           ORDER BY d.name ASC`,
          [targetCompany]
        );
        rows = seededRows;
      }
    }

    const items = rows.map((r) => ({
      id: String(r.id),
      name: r.name,
      companyId: r.company_id != null ? String(r.company_id) : null,
      employeeCount: Number(r.employee_count) || 0,
      createdAt: r.created_at,
    }));

    const list = items.map((i) => i.name);
    res.json({ departments: list, items });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.post('/departments', authRequired, adminOnly, async (req, res) => {
  try {
    const { companyId, isSuper } = await requesterCompany(req);
    let targetCompany = !isSuper ? companyId : (req.body?.companyId ? Number(req.body.companyId) : companyId);
    if (!targetCompany) {
      const [[firstCo]] = await pool.query('SELECT id FROM companies ORDER BY id LIMIT 1');
      targetCompany = firstCo ? firstCo.id : 1;
    }

    const name = String(req.body?.name || '').trim();
    if (!name) return res.status(400).json({ error: 'Nama departemen tidak boleh kosong.' });

    const [[existing]] = await pool.query(
      'SELECT id FROM departments WHERE company_id = ? AND LOWER(name) = LOWER(?)',
      [targetCompany, name]
    );
    if (existing) {
      return res.status(409).json({ error: `Departemen "${name}" sudah ada di cabang ini.` });
    }

    const [r] = await pool.query(
      'INSERT INTO departments (name, company_id) VALUES (?, ?)',
      [name, targetCompany]
    );

    const [[created]] = await pool.query('SELECT * FROM departments WHERE id = ?', [r.insertId]);

    const [[me]] = await pool.query('SELECT * FROM users WHERE id = ?', [req.auth.id]);
    void logActivity(
      req.auth.id,
      me ? me.full_name : 'Admin',
      req.auth.role,
      targetCompany,
      'create_department',
      `Menambah departemen baru: ${name}`
    );

    const item = {
      id: String(created.id),
      name: created.name,
      companyId: String(created.company_id),
      employeeCount: 0,
      createdAt: created.created_at,
    };

    const [allRows] = await pool.query('SELECT name FROM departments WHERE company_id = ? ORDER BY name ASC', [targetCompany]);

    res.status(201).json({
      ok: true,
      message: `Departemen "${name}" berhasil ditambahkan.`,
      department: item,
      departments: allRows.map((r) => r.name),
    });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.patch('/departments/:id', authRequired, adminOnly, async (req, res) => {
  try {
    const { companyId, isSuper } = await requesterCompany(req);
    const [[dept]] = await pool.query('SELECT * FROM departments WHERE id = ?', [req.params.id]);
    if (!dept) return res.status(404).json({ error: 'Departemen tidak ditemukan.' });
    if (!isSuper && dept.company_id !== companyId) {
      return res.status(403).json({ error: 'Departemen ini milik cabang lain.' });
    }

    const newName = String(req.body?.name || '').trim();
    if (!newName) return res.status(400).json({ error: 'Nama baru departemen wajib diisi.' });

    const oldName = dept.name;
    if (oldName.toLowerCase() !== newName.toLowerCase()) {
      const [[dup]] = await pool.query(
        'SELECT id FROM departments WHERE company_id = ? AND LOWER(name) = LOWER(?) AND id != ?',
        [dept.company_id, newName, dept.id]
      );
      if (dup) return res.status(409).json({ error: `Departemen "${newName}" sudah ada.` });
    }

    await pool.query('UPDATE departments SET name = ? WHERE id = ?', [newName, dept.id]);

    // Cascade update seluruh user dengan departemen lama
    const [uRes] = await pool.query(
      'UPDATE users SET department = ? WHERE company_id = ? AND department = ?',
      [newName, dept.company_id, oldName]
    );

    const [[me]] = await pool.query('SELECT * FROM users WHERE id = ?', [req.auth.id]);
    void logActivity(
      req.auth.id,
      me ? me.full_name : 'Admin',
      req.auth.role,
      dept.company_id,
      'rename_department',
      `Mengubah nama departemen dari "${oldName}" menjadi "${newName}" (${uRes.affectedRows} karyawan terupdate)`
    );

    res.json({
      ok: true,
      message: `Departemen berhasil diubah menjadi "${newName}".`,
      department: { id: String(dept.id), name: newName, companyId: String(dept.company_id) },
    });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.post('/departments/reassign', authRequired, adminOnly, async (req, res) => {
  try {
    const { companyId, isSuper } = await requesterCompany(req);
    const targetCompany = !isSuper ? companyId : (req.body?.companyId ? Number(req.body.companyId) : companyId);
    const fromDept = String(req.body?.fromDepartment || req.body?.from || '').trim();
    const toDept = String(req.body?.toDepartment || req.body?.to || '').trim();

    if (!fromDept || !toDept) {
      return res.status(400).json({ error: 'Departemen asal dan tujuan wajib diisi.' });
    }
    if (fromDept.toLowerCase() === toDept.toLowerCase()) {
      return res.status(400).json({ error: 'Departemen tujuan harus berbeda dari asal.' });
    }

    const [[targetExists]] = await pool.query(
      'SELECT id, name FROM departments WHERE company_id = ? AND LOWER(name) = LOWER(?)',
      [targetCompany, toDept]
    );
    if (!targetExists) {
      return res.status(404).json({ error: `Departemen tujuan "${toDept}" tidak ditemukan.` });
    }

    const [r] = await pool.query(
      'UPDATE users SET department = ? WHERE company_id = ? AND department = ? AND role = "employee"',
      [targetExists.name, targetCompany, fromDept]
    );

    const [[me]] = await pool.query('SELECT * FROM users WHERE id = ?', [req.auth.id]);
    void logActivity(
      req.auth.id,
      me ? me.full_name : 'Admin',
      req.auth.role,
      targetCompany,
      'reassign_department',
      `Memindahkan ${r.affectedRows} karyawan dari "${fromDept}" ke "${targetExists.name}"`
    );

    res.json({
      ok: true,
      message: `Berhasil memindahkan ${r.affectedRows} karyawan dari "${fromDept}" ke "${targetExists.name}".`,
      affectedRows: r.affectedRows,
    });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.delete('/departments/:id', authRequired, adminOnly, async (req, res) => {
  try {
    const { companyId, isSuper } = await requesterCompany(req);
    const [[dept]] = await pool.query('SELECT * FROM departments WHERE id = ?', [req.params.id]);
    if (!dept) return res.status(404).json({ error: 'Departemen tidak ditemukan.' });

    const deptCompanyId = dept.company_id || companyId;
    if (!isSuper && dept.company_id && dept.company_id !== companyId) {
      return res.status(403).json({ error: 'Departemen ini milik cabang lain.' });
    }

    // Cek total pengguna di departemen ini (karyawan dan admin)
    const [[userCountRow]] = await pool.query(
      'SELECT COUNT(*) AS n FROM users WHERE company_id = ? AND department = ?',
      [deptCompanyId, dept.name]
    );
    const totalUsers = Number(userCountRow?.n || 0);

    const action = String(req.query?.action || req.body?.action || '').trim().toLowerCase();
    const reassignTo = String(req.query?.reassignTo || req.body?.reassignTo || '').trim();

    if (totalUsers > 0) {
      if (action === 'reassign' && reassignTo) {
        // Validasi target departemen
        const [[targetExists]] = await pool.query(
          'SELECT id, name FROM departments WHERE company_id = ? AND LOWER(name) = LOWER(?) AND id != ?',
          [deptCompanyId, reassignTo, dept.id]
        );
        if (!targetExists) {
          return res.status(400).json({ error: `Departemen tujuan "${reassignTo}" tidak valid.` });
        }

        // Pindahkan seluruh user di departemen ini ke target baru
        await pool.query(
          'UPDATE users SET department = ? WHERE company_id = ? AND department = ?',
          [targetExists.name, deptCompanyId, dept.name]
        );
      } else {
        // Opsi Hybrid Default (action === 'unassign' atau tanpa reassignTo):
        // Lepas user menjadi Tanpa Departemen (NULL), zero deadlock!
        await pool.query(
          'UPDATE users SET department = NULL WHERE company_id = ? AND department = ?',
          [deptCompanyId, dept.name]
        );
      }
    }

    await pool.query('DELETE FROM departments WHERE id = ?', [dept.id]);

    const [[me]] = await pool.query('SELECT * FROM users WHERE id = ?', [req.auth.id]);
    void logActivity(
      req.auth.id,
      me ? me.full_name : 'Admin',
      req.auth.role,
      deptCompanyId,
      'delete_department',
      `Menghapus departemen: "${dept.name}" (${totalUsers} pengguna dialihkan ke ${action === 'reassign' && reassignTo ? `"${reassignTo}"` : 'Tanpa Departemen'})`
    );

    res.json({
      ok: true,
      message: totalUsers > 0
        ? (action === 'reassign' && reassignTo
            ? `Departemen "${dept.name}" berhasil dihapus. ${totalUsers} pengguna dipindahkan ke "${reassignTo}".`
            : `Departemen "${dept.name}" berhasil dihapus. ${totalUsers} pengguna kini berstatus Tanpa Departemen (Unassigned).`)
        : `Departemen "${dept.name}" berhasil dihapus.`,
    });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// ================= OFFICES =================
app.get('/offices', authRequired, async (req, res) => {
  const { companyId, isSuper } = await requesterCompany(req);
  let where = '';
  const args = [];
  if (!isSuper) {
    where = 'WHERE company_id=?';
    args.push(companyId);
  } else if (req.query.company_id) {
    where = 'WHERE company_id=?';
    args.push(Number(req.query.company_id));
  }
  const [rows] = await pool.query(`SELECT * FROM office_settings ${where} ORDER BY id`, args);
  res.json({ offices: rows.map(publicOffice) });
});

// Helper migrasi kolom otomatis yang kebal versi MySQL & MariaDB
async function ensureColumn(table, column, definition) {
  try {
    const [cols] = await pool.query(
      `SELECT COLUMN_NAME FROM information_schema.COLUMNS 
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?`,
      [table, column]
    );
    if (cols.length === 0) {
      await pool.query(`ALTER TABLE \`${table}\` ADD COLUMN \`${column}\` ${definition}`);
      console.log(`[Migration] Berhasil menambahkan kolom \`${column}\` ke tabel \`${table}\`.`);
    }
  } catch (err) {
    console.error(`[Migration Error] Kolom \`${column}\` pada \`${table}\`:`, err.message);
  }
}

// Auto-migration kolom jam kerja kantor & plain_password & departments jika belum ada
(async () => {
  try {
    await ensureColumn('office_settings', 'work_start_time', "VARCHAR(8) DEFAULT '08:00'");
    await ensureColumn('office_settings', 'work_end_time', "VARCHAR(8) DEFAULT '17:00'");
    await ensureColumn('office_settings', 'late_deadline', "VARCHAR(8) DEFAULT '10:00'");
    await ensureColumn('office_settings', 'address', "TEXT NULL");
    await ensureColumn('office_settings', 'allow_outside', 'TINYINT(1) NOT NULL DEFAULT 0');
    await ensureColumn('users', 'plain_password', "VARCHAR(255) NULL");
    await ensureColumn('users', 'birth_date', 'DATE NULL');
    await ensureColumn('users', 'address', 'TEXT NULL');
    await ensureColumn('users', 'emergency_contact', 'VARCHAR(255) NULL');
    // Email login banyak yang dummy; pengingat hanya dikirim ke email asli yang diisi karyawan sendiri
    await ensureColumn('users', 'notification_email', 'VARCHAR(255) NULL');
    await ensureColumn('users', 'leave_quota', 'INT NULL');
    await ensureColumn('users', 'work_minutes', 'INT NULL');
    await ensureColumn('users', 'allow_outside', 'TINYINT(1) NOT NULL DEFAULT 0');
    await installDupTrigger();
    await ensureColumn('companies', 'early_checkin_minutes', 'INT NULL DEFAULT 30');
    await ensureColumn('departments', 'company_id', "INT NULL");
    try { await pool.query("ALTER TABLE departments DROP INDEX name"); } catch {}
    try { await pool.query("ALTER TABLE departments ADD UNIQUE KEY uk_comp_dept (company_id, name)"); } catch {}
    // Tabel log pengingat email presensi (masuk/pulang)
    try {
      await reminders.ensureTable(pool);
    } catch (e) {
      console.error('[Migration Error] reminder_logs:', e.message);
    }
    try {
      await notifications.ensureTables(pool);
    } catch (e) {
      console.error('[Migration Error] notifications:', e.message);
    }
  } catch (e) {
    console.error('[Migration Error]', e.message);
  }
})();

// Trigger anti dobel absen. Izin/sakit, lembur, dan izin telat dihitung terpisah: masing-masing boleh ada di tanggal yang sama.
async function installDupTrigger() {
  const kind = (t) => `(CASE WHEN ${t}.reason LIKE '%[LEMBUR]%' THEN 'L' WHEN ${t}.reason LIKE '%[TELAT%' THEN 'T' ELSE 'I' END)`;
  try {
    await pool.query('DROP TRIGGER IF EXISTS trg_no_dup_absen');
    await pool.query(`
      CREATE TRIGGER trg_no_dup_absen BEFORE INSERT ON attendances FOR EACH ROW
      BEGIN
        DECLARE v_count INT;
        IF NEW.session_type IN ('masuk', 'pulang') THEN
          SELECT COUNT(*) INTO v_count FROM attendances
           WHERE user_id = NEW.user_id AND date = NEW.date AND session_type = NEW.session_type;
          IF v_count > 0 THEN
            SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Presensi sesi ini pada tanggal ini sudah tersimpan. Tidak bisa absen dua kali.';
          END IF;
        ELSEIF NEW.session_type = 'izin_sakit' AND NEW.approval_status = 'pending' THEN
          SELECT COUNT(*) INTO v_count FROM attendances a
           WHERE a.user_id = NEW.user_id AND a.session_type = 'izin_sakit' AND a.approval_status = 'pending'
             AND a.start_date = NEW.start_date AND a.end_date = NEW.end_date AND ${kind('a')} = ${kind('NEW')};
          IF v_count > 0 THEN
            SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Pengajuan sejenis untuk tanggal ini sudah menunggu persetujuan admin.';
          END IF;
        END IF;
      END`);
  } catch (e) {
    console.error('[Migration Error] trigger trg_no_dup_absen:', e.message);
  }
}

const badCoords = (lat, lng) => !(Math.abs(Number(lat)) <= 90 && Math.abs(Number(lng)) <= 180); // NaN ikut ditolak
const COORDS_ERROR = 'Koordinat tidak valid. Latitude -90 sampai 90, longitude -180 sampai 180.';

app.post('/offices', authRequired, adminOnly, async (req, res) => {
  const { companyId, isSuper, me } = await requesterCompany(req);
  const targetCompany = isSuper ? (Number(req.body?.companyId ?? req.body?.company_id) || me.company_id) : companyId;
  if (!targetCompany) return res.status(400).json({ error: 'PT (company) wajib dipilih.' });
  const { officeName, latitude, longitude, radiusMeters, color, workStartTime, workEndTime, lateDeadline, address } = req.body || {};
  if (badCoords(latitude, longitude)) return res.status(400).json({ error: COORDS_ERROR });
  let r;
  try {
    const [resInsert] = await pool.query(
      'INSERT INTO office_settings (office_name, latitude, longitude, radius_meters, color, company_id, work_start_time, work_end_time, late_deadline, address) VALUES (?,?,?,?,?,?,?,?,?,?)',
      [officeName || 'Kantor', Number(latitude), Number(longitude), Number(radiusMeters) || 150, color || '#2196F3', targetCompany, workStartTime || '08:00', workEndTime || '17:00', lateDeadline || '10:00', address || null]
    );
    r = resInsert;
  } catch (e) {
    const [resInsert] = await pool.query(
      'INSERT INTO office_settings (office_name, latitude, longitude, radius_meters, color, company_id) VALUES (?,?,?,?,?,?)',
      [officeName || 'Kantor', Number(latitude), Number(longitude), Number(radiusMeters) || 150, color || '#2196F3', targetCompany]
    );
    r = resInsert;
  }
  const [[row]] = await pool.query('SELECT * FROM office_settings WHERE id=?', [r.insertId]);
  res.status(201).json({ office: publicOffice(row) });
});

app.patch('/offices/:id', authRequired, adminOnly, async (req, res) => {
  const { companyId, isSuper } = await requesterCompany(req);
  if (!isSuper) {
    const [[o]] = await pool.query('SELECT company_id FROM office_settings WHERE id=?', [req.params.id]);
    if (!o || o.company_id !== companyId) return res.status(403).json({ error: 'Titik kantor ini milik PT lain.' });
  }
  const { officeName, latitude, longitude, radiusMeters, color, workStartTime, workEndTime, lateDeadline, address } = req.body || {};
  if (badCoords(latitude ?? 0, longitude ?? 0)) return res.status(400).json({ error: COORDS_ERROR });
  if (typeof req.body?.allowOutside === 'boolean') {
    await pool.query('UPDATE office_settings SET allow_outside=? WHERE id=?', [req.body.allowOutside ? 1 : 0, req.params.id]);
  }
  try {
    await pool.query(
      'UPDATE office_settings SET office_name=COALESCE(?,office_name), latitude=COALESCE(?,latitude), longitude=COALESCE(?,longitude), radius_meters=COALESCE(?,radius_meters), color=COALESCE(?,color), work_start_time=COALESCE(?,work_start_time), work_end_time=COALESCE(?,work_end_time), late_deadline=COALESCE(?,late_deadline), address=COALESCE(?,address) WHERE id=?',
      [officeName || null, latitude ?? null, longitude ?? null, radiusMeters ?? null, color || null, workStartTime || null, workEndTime || null, lateDeadline || null, address || null, req.params.id]
    );
  } catch (e) {
    await pool.query(
      'UPDATE office_settings SET office_name=COALESCE(?,office_name), latitude=COALESCE(?,latitude), longitude=COALESCE(?,longitude), radius_meters=COALESCE(?,radius_meters), color=COALESCE(?,color) WHERE id=?',
      [officeName || null, latitude ?? null, longitude ?? null, radiusMeters ?? null, color || null, req.params.id]
    );
  }
  const [[row]] = await pool.query('SELECT * FROM office_settings WHERE id=?', [req.params.id]);
  res.json({ office: publicOffice(row) });
});

app.delete('/offices/:id', authRequired, adminOnly, async (req, res) => {
  const { companyId, isSuper } = await requesterCompany(req);
  if (!isSuper) {
    const [[o]] = await pool.query('SELECT company_id FROM office_settings WHERE id=?', [req.params.id]);
    if (!o || o.company_id !== companyId) return res.status(403).json({ error: 'Titik kantor ini milik PT lain.' });
  }
  await pool.query('DELETE FROM office_settings WHERE id=?', [req.params.id]);
  res.json({ ok: true });
});

// ================= ATTENDANCES =================
app.get('/attendances', authRequired, async (req, res) => {
  const { companyId, isSuper } = await requesterCompany(req);
  const conds = [];
  const args = [];
  if (!isSuper) {
    // Karyawan: hanya miliknya. Admin: hanya PT-nya.
    conds.push(req.auth.role === 'employee' ? 'user_id=?' : 'company_id=?');
    args.push(req.auth.role === 'employee' ? req.auth.id : companyId);
    if (req.auth.role === 'admin' && req.query.user_id) { conds.push('user_id=?'); args.push(req.query.user_id); }
  } else {
    if (req.query.company_id) { conds.push('company_id=?'); args.push(Number(req.query.company_id)); }
    if (req.query.user_id) { conds.push('user_id=?'); args.push(req.query.user_id); }
  }
  if (req.query.month) {
    conds.push("(DATE_FORMAT(date,'%Y-%m')=? OR (session_type='izin_sakit' AND start_date <= LAST_DAY(CONCAT(?,'-01')) AND end_date >= CONCAT(?,'-01')))");
    args.push(req.query.month, req.query.month, req.query.month);
  }
  const startDate = req.query.startDate || req.query.start_date;
  const endDate = req.query.endDate || req.query.end_date;
  if (startDate && endDate) {
    conds.push("(date BETWEEN ? AND ? OR (session_type='izin_sakit' AND start_date <= ? AND end_date >= ?))");
    args.push(String(startDate).slice(0, 10), String(endDate).slice(0, 10), String(endDate).slice(0, 10), String(startDate).slice(0, 10));
  }
  if (req.query.approval) { conds.push('approval_status=?'); args.push(req.query.approval); }
  const where = conds.length ? 'WHERE ' + conds.join(' AND ') : '';
  const limit = req.query.limit ? Math.min(Math.max(Number(req.query.limit) || 10000, 1), 100000) : 10000;
  const [rows] = await pool.query(`SELECT * FROM attendances ${where} ORDER BY date DESC, id DESC LIMIT ?`, [...args, limit]);
  res.json({ attendances: rows.map(publicAttendance) });
});

app.post('/attendances', authRequired, async (req, res) => {
  let db;
  try {
    const b = req.body || {};
    if (!b.type || !b.status) {
      return res.status(400).json({ error: 'type dan status wajib diisi.' });
    }
    if (b.type === 'daring' && (!b.reason || !String(b.reason).trim())) {
      return res.status(400).json({ error: 'Alasan presensi di luar kantor wajib diisi.' });
    }
    // Baris user dikunci: dua kiriman bersamaan tidak boleh sama-sama lolos cek duplikat & kuota.
    db = await pool.getConnection();
    await db.beginTransaction();
    const [[me]] = await db.query('SELECT * FROM users WHERE id=? FOR UPDATE', [req.auth.id]);
    if (!me) return res.status(404).json({ error: 'Akun tidak ditemukan.' });
    if (b.type === 'daring') {
      const [[ok]] = await db.query('SELECT 1 FROM office_settings WHERE company_id <=> ? AND allow_outside=1 LIMIT 1', [me.company_id]);
      if (!ok && !me.allow_outside) {
        await db.rollback();
        return res.status(403).json({ error: 'Absen di luar kantor belum diizinkan admin.' });
      }
    }
    const sessionType = b.type === 'izin_sakit' ? 'izin_sakit' : b.sessionType || b.session_type || 'masuk';
    const nowWIB = wibNowNaive(); // selalu jam server: jam HP bisa diubah
    const approval = sessionType === 'izin_sakit' ? 'pending' : 'approved';

    // Tanggal absensi: untuk masuk & pulang dipatok otomatis ke hari ini WIB (anti-manipulasi tanggal/backdating).
    // Untuk izin/sakit diperbolehkan memilih tanggal mulai (startDate).
    const attendanceDate = (sessionType === 'masuk' || sessionType === 'pulang')
      ? todayWIB()
      : String(b.startDate || b.start_date || b.date || todayWIB()).slice(0, 10);

    // Guard duplikat: satu masuk / pulang per user per tanggal; izin/sakit per rentang tanggal.
    if (sessionType === 'masuk' || sessionType === 'pulang') {
      // 1. Cek apakah ada izin/sakit aktif di tanggal ini (pending atau approved, BUKAN lembur / izin telat)
      const [leaves] = await db.query(
        `SELECT id, status, approval_status, start_date, end_date, reason FROM attendances 
         WHERE user_id=? AND session_type='izin_sakit' 
           AND (reason IS NULL OR (reason NOT LIKE '%[LEMBUR]%' AND reason NOT LIKE '%[TELAT%'))
           AND approval_status IN ('pending', 'approved')
           AND ? >= COALESCE(start_date, date) AND ? <= COALESCE(end_date, date)`,
        [me.id, attendanceDate, attendanceDate]
      );
      // Presensi masuk/pulang baru dibuka setelah izin (termasuk setengah hari) disetujui admin
      const pendingLeave = leaves.find((l) => l.approval_status !== 'approved');
      if (pendingLeave) {
        return res.status(409).json({
          error: `Anda memiliki pengajuan ${pendingLeave.status === 'sakit' ? 'sakit' : 'izin'} yang sedang menunggu persetujuan admin pada ${attendanceDate}.`,
        });
      }
      // Izin seharian yang sudah disetujui harus dibatalkan dulu (aplikasi menawarkan "Batalkan izin dan absen")
      const fullLeave = leaves.find((l) => !isHalfDay(l.reason));
      if (fullLeave) {
        return res.status(409).json({
          error: `Anda tercatat ${fullLeave.status === 'sakit' ? 'sakit' : 'izin'} pada ${attendanceDate}. Batalkan izin dulu bila sudah kembali bekerja.`,
        });
      }
      const halfPagiApproved = leaves.some((l) => isHalfDay(l.reason) && /\(PAGI\)|pagi/i.test(l.reason));

      // Kantor terdekat dihitung server: jarak & status terlambat tidak dipercaya dari aplikasi.
      const [offices] = await db.query('SELECT * FROM office_settings WHERE company_id <=> ?', [me.company_id]);
      const lat = Number(b.latitude), lng = Number(b.longitude);
      const hasCoords = b.latitude != null && b.longitude != null && !badCoords(lat, lng);
      let nearest = null, nearestDist = null;
      if (hasCoords) {
        for (const o of offices) {
          const d = distanceMeters(lat, lng, Number(o.latitude), Number(o.longitude));
          if (nearestDist === null || d < nearestDist) { nearest = o; nearestDist = d; }
        }
      }
      if (b.type === 'luring') {
        if (!hasCoords) return res.status(400).json({ error: 'Lokasi GPS wajib dikirim untuk absen di kantor.' });
        if (!nearest || nearestDist > Number(nearest.radius_meters)) {
          return res.status(400).json({
            error: nearest
              ? `Jarak Anda ${nearestDist} m dari ${nearest.office_name}, batasnya ${nearest.radius_meters} m.`
              : 'Belum ada titik kantor untuk PT Anda.',
          });
        }
        b.distanceMeters = nearestDist;
        b.officeName = nearest.office_name;
        b.officeColor = nearest.color;
      }
      if (sessionType === 'masuk') {
        const ref = nearest || offices[0];
        // Sama dengan aplikasi: hari libur = lembur tanpa batas telat; izin setengah hari pagi disetujui = telat setelah 13:00
        const deadline = halfPagiApproved ? '13:00' : (ref && ref.late_deadline) || '10:00';
        const late = !isOffDay(attendanceDate) && nowWIB.slice(11, 16) > deadline;
        const clean = String(b.reason || '')
          .replace(/\s*\(Terlambat: Masuk > [^)]*\)/gi, '')
          .replace(/^Terlambat \(> [^)]*\)$/i, '')
          .trim();
        b.reason = late ? (clean ? `${clean} (Terlambat: Masuk > ${deadline})` : `Terlambat (> ${deadline} WIB)`) : clean || null;
      }

      if (sessionType === 'masuk') {
        const [offs] = await db.query('SELECT work_start_time FROM office_settings WHERE company_id <=> ?', [me.company_id]);
        const [[co]] = await db.query('SELECT early_checkin_minutes FROM companies WHERE id=?', [me.company_id]);
        const early = earlyCheckinError(
          attendanceDate, parseTimeToMinutes(nowWIB.slice(11, 16)),
          offs.map((o) => o.work_start_time || '08:00'), co ? co.early_checkin_minutes : 30
        );
        if (early) return res.status(400).json({ error: early });
      }

      // 2. Proteksi Backend: Sesi pulang mewajibkan sudah pernah absen masuk terlebih dahulu
      if (sessionType === 'pulang') {
        // Izin setengah hari tetap butuh absen masuk: pagi = masuk siang, siang = masuk pagi lalu pulang lebih awal.
        const [[hasMasuk]] = await db.query(
          "SELECT id FROM attendances WHERE user_id=? AND date=? AND session_type='masuk' LIMIT 1",
          [me.id, attendanceDate]
        );
        if (!hasMasuk) {
          return res.status(400).json({
            error: `Presensi pulang pada ${attendanceDate} memerlukan presensi masuk terlebih dahulu.`,
          });
        }
      }

      // 3. Cek apakah sesi ini sudah pernah tercatat
      const [[dup]] = await db.query(
        "SELECT id FROM attendances WHERE user_id=? AND date=? AND session_type=? LIMIT 1",
        [me.id, attendanceDate, sessionType]
      );
      if (dup) {
        return res.status(409).json({
          error: `Presensi ${sessionType === 'masuk' ? 'masuk' : 'pulang'} pada ${attendanceDate} sudah tersimpan. Tidak bisa absen dua kali.`,
        });
      }
    } else if (sessionType === 'izin_sakit') {
      const isLembur = b.reason && /\[LEMBUR\]/i.test(b.reason);
      const isTelat = b.reason && /\[TELAT/i.test(b.reason);
      const sDate = String(b.startDate || b.start_date || b.date || '').slice(0, 10);
      const eDate = String(b.endDate || b.end_date || b.date || '').slice(0, 10);

      if (!sDate || !eDate) {
        return res.status(400).json({ error: 'Tanggal mulai dan selesai izin/sakit wajib diisi.' });
      }
      if (eDate < sDate) {
        return res.status(400).json({ error: 'Tanggal selesai izin tidak boleh lebih awal dari tanggal mulai.' });
      }
      if (isTelat && !/\[TELAT\s+\d{1,2}[:.]\d{2}\]/i.test(String(b.reason))) {
        return res.status(400).json({ error: 'Format izin telat harus menyertakan jam, contoh [TELAT 09:30].' });
      }

      if (sDate < addDays(todayWIB(), -7)) {
        return res.status(400).json({ error: 'Pengajuan paling lama untuk 7 hari ke belakang. Hubungi admin untuk tanggal yang lebih lama.' });
      }
      const [rows] = await db.query(
        `SELECT id, reason, status, approval_status, COALESCE(start_date, date) AS start, COALESCE(end_date, date) AS end
           FROM attendances
          WHERE user_id=? AND session_type='izin_sakit' AND approval_status<>'rejected'`,
        [me.id]
      );
      for (const r of rows) { r.start = String(r.start).slice(0, 10); r.end = String(r.end).slice(0, 10); }
      // Lembur & izin telat yang masih pending di tanggal sama diganti dengan yang baru (ubah jam); izin/sakit tidak pernah ditimpa diam-diam.
      const replace = (isLembur || isTelat)
        ? rows.filter((r) => r.approval_status === 'pending' && r.start === sDate && r.end === eDate && leaveKind(r.reason) === leaveKind(b.reason))
        : [];
      const existing = rows.filter((r) => !replace.includes(r));
      const leaveError = leaveOverlapError({ reason: b.reason, start: sDate, end: eDate, existing })
        || leaveRequestError({ reason: b.reason, status: b.status, start: sDate, end: eDate, quota: me.leave_quota, existing });
      if (leaveError) return res.status(400).json({ error: leaveError });
      for (const r of replace) await db.query('DELETE FROM attendances WHERE id=?', [r.id]);
    }

    const [r] = await db.query(
      `INSERT INTO attendances (user_id, user_name, user_email, type, session_type, status, date,
        clock_in_time, latitude, longitude, distance_meters, office_name, office_color, company_id,
        reason, start_date, end_date, photo_url, document_url, approval_status)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [
        me.id, me.full_name, me.email, b.type, sessionType, b.status, attendanceDate,
        nowWIB,
        b.latitude ?? null, b.longitude ?? null, b.distanceMeters ?? b.distance_meters ?? null,
        b.officeName ?? b.office_name ?? null, b.officeColor ?? b.office_color ?? null, me.company_id ?? null,
        b.reason ?? null, b.startDate ?? b.start_date ?? null, b.endDate ?? b.end_date ?? null,
        b.photoUrl ?? b.photo_url ?? null, b.documentUrl ?? b.document_url ?? null, approval,
      ]
    );
    const [[row]] = await db.query('SELECT * FROM attendances WHERE id=?', [r.insertId]);
    await db.commit();
    if (sessionType === 'izin_sakit') void notifications.leaveSubmitted(pool, row).catch((e) => console.error('[Notifikasi]', e.message));
    res.status(201).json({ attendance: publicAttendance(row) });
  } catch (e) {
    if (e.sqlState === '45000' || (e.message && e.message.includes('sudah tersimpan'))) {
      return res.status(409).json({ error: e.message });
    }
    res.status(500).json({ error: e.message });
  } finally {
    if (db) {
      await db.rollback().catch(() => {}); // tidak berefek bila sudah commit
      db.release();
    }
  }
});

// Review izin/sakit oleh admin (dikunci per PT, kecuali superadmin)
app.patch('/attendances/:id/review', authRequired, adminOnly, async (req, res) => {
  const { decision, note } = req.body || {};
  if (!['approved', 'rejected'].includes(decision)) {
    return res.status(400).json({ error: 'decision harus approved atau rejected.' });
  }
  if (req.auth.role !== 'superadmin') {
    const [[me]] = await pool.query('SELECT company_id FROM users WHERE id=?', [req.auth.id]);
    const [[att]] = await pool.query('SELECT company_id FROM attendances WHERE id=?', [req.params.id]);
    if (!att || att.company_id !== me.company_id) {
      return res.status(403).json({ error: 'Pengajuan ini milik PT lain.' });
    }
  }
  const [[before]] = await pool.query('SELECT approval_status FROM attendances WHERE id=?', [req.params.id]);
  if (!before) return res.status(404).json({ error: 'Pengajuan tidak ditemukan atau sudah dicabut.' });
  if (before.approval_status !== 'pending') {
    return res.status(409).json({ error: `Pengajuan ini sudah ${before.approval_status === 'approved' ? 'disetujui' : 'ditolak'} dan tidak bisa diputus ulang.` });
  }
  await pool.query('UPDATE attendances SET approval_status=?, reviewed_by=?, reviewed_at=NOW(), review_note=? WHERE id=?', [
    decision, req.auth.id, note || null, req.params.id,
  ]);
  const [[row]] = await pool.query('SELECT * FROM attendances WHERE id=?', [req.params.id]);

  // Saat izin seharian penuh RESMI DISETUJUI, barulah hapus presensi reguler (masuk/pulang)
  // Ini mencegah kehilangan data absensi jika pengajuan izin ditolak admin.
  if (decision === 'approved' && row && (row.type === 'izin_sakit' || row.session_type === 'izin_sakit')) {
    const isLembur = row.reason && /\[LEMBUR\]/i.test(row.reason);
    const isTelat = row.reason && /\[TELAT/i.test(row.reason);
    const isHalfDay = row.reason && /setengah\s*hari/i.test(row.reason);
    const sDate = (row.start_date || row.date || '').slice(0, 10);
    const eDate = (row.end_date || row.date || '').slice(0, 10);
    if (!isLembur && !isTelat && !isHalfDay && sDate && eDate) {
      await pool.query(
        `DELETE FROM attendances 
         WHERE user_id=? AND session_type IN ('masuk', 'pulang') 
           AND date >= ? AND date <= ?`,
        [row.user_id, sDate, eDate]
      );
    }
  }
  if (row && before.approval_status !== decision) {
    void notifications.leaveDecided(pool, row).catch((e) => console.error('[Notifikasi]', e.message));
  }
  const [[me]] = await pool.query('SELECT * FROM users WHERE id=?', [req.auth.id]);
  void logActivity(
    req.auth.id,
    me ? me.full_name : 'Admin',
    req.auth.role,
    row ? row.company_id : null,
    decision === 'approved' ? 'approve_leave' : 'reject_leave',
    `${decision === 'approved' ? 'Menyetujui' : 'Menolak'} pengajuan izin ${row ? row.user_name : ''}${note ? `: "${note}"` : ''}`
  );
  res.json({ attendance: publicAttendance(row) });
});

// Cabut / batalkan izin (bisa oleh karyawan pemilik izin atau admin)
// Kasus: Izin 4 hari tapi masuk di hari ke-3 -> end_date dipotong jadi kemarin (H-1) sehingga
// hari 1-2 tetap sah izin, dan hari ini serta seterusnya terbuka untuk presensi masuk/pulang.
app.post('/attendances/:id/cancel-leave', authRequired, async (req, res) => {
  try {
    const [[att]] = await pool.query('SELECT * FROM attendances WHERE id=?', [req.params.id]);
    if (!att) return res.status(404).json({ error: 'Data pengajuan izin tidak ditemukan.' });

    const isOwner = att.user_id === req.auth.id;
    const isAdmin = ['admin', 'superadmin'].includes(req.auth.role);
    if (!isOwner && !isAdmin) {
      return res.status(403).json({ error: 'Tidak memiliki izin mencabut pengajuan ini.' });
    }
    if (req.auth.role === 'admin' && att.company_id !== req.auth.company_id) {
      return res.status(403).json({ error: 'Pengajuan ini milik PT lain.' });
    }
    if (att.session_type !== 'izin_sakit') return res.status(400).json({ error: 'Data ini bukan pengajuan izin.' });

    const today = todayWIB();
    const isFull = isAdmin && (req.body.full === true || req.body.mode === 'full');
    const customNote = req.body.note ? String(req.body.note).trim() : '';
    const sDate = (att.start_date || att.date || '').slice(0, 10);
    const eDate = (att.end_date || att.date || '').slice(0, 10);

    const actor = isAdmin && !isOwner ? 'Admin' : 'Karyawan';

    // Izin yang sudah dijalani tidak boleh dihapus karyawan (kuota cuti akan kembali).
    if (!isAdmin && att.approval_status === 'approved' && eDate < today) {
      return res.status(400).json({ error: 'Izin yang sudah lewat hanya bisa dihapus oleh admin.' });
    }

    // Jika opsi full, atau pengajuan masih pending, atau izin 1 hari saja (startDate === endDate),
    // atau belum berjalan (startDate >= hari ini): hapus record agar tanggal benar-benar bersih
    // dan bebas untuk presensi kembali.
    if (isFull || att.approval_status !== 'approved' || eDate < today || sDate >= today || sDate === eDate) {
      await pool.query('DELETE FROM attendances WHERE id=?', [att.id]);
      const [[meDeleted]] = await pool.query('SELECT full_name FROM users WHERE id=?', [req.auth.id]);
      void logActivity(
        req.auth.id,
        meDeleted ? meDeleted.full_name : 'User',
        req.auth.role,
        att.company_id,
        'cancel_leave',
        `Mencabut/menghapus pengajuan izin ${att.user_name} mulai tanggal ${sDate}`
      );
      return res.json({ success: true, deleted: true, attendance: null });
    }

    // Izin multi-hari yang sudah berjalan: potong durasi izin, end_date jadi H-1 (kemarin)
    const [y, m, d] = today.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d - 1));
    const yesterday = dt.toISOString().slice(0, 10);
    const noteText = customNote
      ? ` [Dicabut oleh ${actor} pada ${today}: "${customNote}"]`
      : ` [Dicabut oleh ${actor} pada ${today} karena masuk kerja]`;

    await pool.query(
      'UPDATE attendances SET end_date=?, review_note=CONCAT(COALESCE(review_note, ""), ?) WHERE id=?',
      [yesterday >= sDate ? yesterday : sDate, noteText, att.id]
    );

    const [[updated]] = await pool.query('SELECT * FROM attendances WHERE id=?', [att.id]);
    const [[me]] = await pool.query('SELECT full_name FROM users WHERE id=?', [req.auth.id]);
    void logActivity(
      req.auth.id,
      me ? me.full_name : 'User',
      req.auth.role,
      att.company_id,
      'cancel_leave',
      `Mencabut/menyesuaikan izin ${att.user_name} mulai tanggal ${today}`
    );

    res.json({ success: true, attendance: publicAttendance(updated) });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// ================= ACTIVITIES (TIMESHEET KEGIATAN & PROYEK) =================
function publicActivity(row) {
  if (!row) return null;
  return {
    id: String(row.id),
    userId: String(row.user_id),
    userName: row.user_name,
    companyId: row.company_id ? String(row.company_id) : null,
    projectCode: row.project_code,
    projectName: row.project_name || '',
    activityDate: row.activity_date ? String(row.activity_date).slice(0, 10) : '',
    startTime: row.start_time,
    endTime: row.end_time,
    durationMinutes: Number(row.duration_minutes) || 0,
    description: row.description,
    isOvertime: Boolean(row.is_overtime),
    overtimeStatus: row.overtime_status || 'none',
    latitude: row.latitude != null ? Number(row.latitude) : null,
    longitude: row.longitude != null ? Number(row.longitude) : null,
    locationAddress: row.location_address || null,
    photoUrl: row.photo_url || null,
    createdAt: row.created_at,
  };
}

function parseTimeToMinutes(t) {
  if (!t) return 0;
  const parts = String(t).split(':').map(Number);
  return (parts[0] || 0) * 60 + (parts[1] || 0);
}

app.get('/activities', authRequired, async (req, res) => {
  try {
    const { companyId, isSuper } = await requesterCompany(req);
    const whereParts = [];
    const args = [];

    if (req.auth.role === 'employee') {
      whereParts.push('user_id = ?');
      args.push(req.auth.id);
    } else {
      if (!isSuper) {
        whereParts.push('company_id = ?');
        args.push(companyId);
      } else if (req.query.company_id) {
        whereParts.push('company_id = ?');
        args.push(Number(req.query.company_id));
      }
      if (req.query.user_id) {
        whereParts.push('user_id = ?');
        args.push(Number(req.query.user_id));
      }
    }

    if (req.query.date) {
      whereParts.push('activity_date = ?');
      args.push(req.query.date.slice(0, 10));
    } else if (req.query.month) {
      whereParts.push('activity_date LIKE ?');
      args.push(`${req.query.month.slice(0, 7)}%`);
    }

    if (req.query.project_code) {
      whereParts.push('project_code = ?');
      args.push(req.query.project_code);
    }

    const whereClause = whereParts.length > 0 ? `WHERE ${whereParts.join(' AND ')}` : '';
    const [rows] = await pool.query(
      `SELECT * FROM activities ${whereClause} ORDER BY activity_date DESC, start_time DESC, id DESC LIMIT 20000`,
      args
    );

    res.json({ activities: rows.map(publicActivity) });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.post('/activities', authRequired, async (req, res) => {
  try {
    const { companyId: myCompanyId, isSuper } = await requesterCompany(req);
    let userId = req.auth.id;
    let companyId = myCompanyId;
    const targetId = req.body.userId || req.body.user_id;
    // Admin boleh mengisikan aktivitas atas nama karyawan di PT-nya sendiri (superadmin: semua PT).
    if (targetId && String(targetId) !== String(req.auth.id)) {
      if (req.auth.role !== 'admin' && req.auth.role !== 'superadmin') {
        return res.status(403).json({ error: 'Hanya admin yang boleh mengisi aktivitas karyawan lain.' });
      }
      const [[target]] = await pool.query('SELECT id, company_id FROM users WHERE id = ?', [Number(targetId)]);
      if (!target) return res.status(404).json({ error: 'Karyawan tidak ditemukan.' });
      if (!isSuper && String(target.company_id) !== String(myCompanyId)) {
        return res.status(403).json({ error: 'Karyawan ini bukan dari PT Anda.' });
      }
      userId = target.id;
      companyId = target.company_id;
    }
    const [[user]] = await pool.query('SELECT full_name FROM users WHERE id = ?', [userId]);
    const userName = user ? user.full_name : 'Karyawan';

    const projectCode = String(req.body.projectCode || req.body.project_code || 'KEGIATAN').trim().toUpperCase();
    const projectName = String(req.body.projectName || req.body.project_name || 'Aktivitas Harian').trim();
    const activityDate = String(req.body.activityDate || req.body.date || todayWIB()).slice(0, 10);
    const startTime = String(req.body.startTime || req.body.start_time || '08:00').trim();
    const endTime = String(req.body.endTime || req.body.end_time || '10:00').trim();
    const description = String(req.body.description || '').trim();

    if (!description) return res.status(400).json({ error: 'Deskripsi aktivitas wajib diisi.' });

    const startMin = parseTimeToMinutes(startTime);
    const endMin = parseTimeToMinutes(endTime);
    let durationMinutes = endMin - startMin;
    if (durationMinutes <= 0) durationMinutes = 60;

    const lat = req.body.latitude != null ? Number(req.body.latitude) : null;
    const lng = req.body.longitude != null ? Number(req.body.longitude) : null;
    const address = req.body.locationAddress ? String(req.body.locationAddress).slice(0, 255) : null;
    const photoUrl = req.body.photoUrl ? String(req.body.photoUrl) : null;
    const isOvertime = req.body.isOvertime || endMin > 17 * 60 ? 1 : 0;
    const overtimeStatus = req.body.overtimeStatus || (isOvertime ? 'approved' : 'none');

    const [resInsert] = await pool.query(
      `INSERT INTO activities (
        user_id, user_name, company_id, project_code, project_name,
        activity_date, start_time, end_time, duration_minutes,
        description, latitude, longitude, location_address, photo_url,
        is_overtime, overtime_status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        userId,
        userName,
        companyId,
        projectCode,
        projectName || projectCode,
        activityDate,
        startTime,
        endTime,
        durationMinutes,
        description,
        lat,
        lng,
        address,
        photoUrl,
        isOvertime,
        overtimeStatus,
      ]
    );

    const [[created]] = await pool.query('SELECT * FROM activities WHERE id = ?', [resInsert.insertId]);
    res.status(201).json({ activity: publicActivity(created) });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.delete('/activities/:id', authRequired, async (req, res) => {
  try {
    const id = Number(req.params.id);
    const [[row]] = await pool.query('SELECT * FROM activities WHERE id = ?', [id]);
    if (!row) return res.status(404).json({ error: 'Log aktivitas tidak ditemukan.' });

    if (req.auth.role === 'employee' && row.user_id !== req.auth.id) {
      return res.status(403).json({ error: 'Tidak memiliki izin menghapus log aktivitas ini.' });
    }
    if (req.auth.role === 'admin' && row.company_id !== req.auth.company_id) {
      return res.status(403).json({ error: 'Log aktivitas ini milik PT lain.' });
    }

    await pool.query('DELETE FROM activities WHERE id = ?', [id]);
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.get('/activities/summary', authRequired, async (req, res) => {
  try {
    const { companyId, isSuper } = await requesterCompany(req);
    const whereParts = [];
    const args = [];

    if (req.auth.role === 'employee') {
      whereParts.push('user_id = ?');
      args.push(req.auth.id);
    } else {
      if (!isSuper) {
        whereParts.push('company_id = ?');
        args.push(companyId);
      } else if (req.query.company_id) {
        whereParts.push('company_id = ?');
        args.push(Number(req.query.company_id));
      }
    }

    if (req.query.month) {
      whereParts.push('activity_date LIKE ?');
      args.push(`${req.query.month.slice(0, 7)}%`);
    } else if (req.query.start_date && req.query.end_date) {
      whereParts.push('activity_date BETWEEN ? AND ?');
      args.push(req.query.start_date.slice(0, 10), req.query.end_date.slice(0, 10));
    }

    const whereClause = whereParts.length > 0 ? `WHERE ${whereParts.join(' AND ')}` : '';

    const [rows] = await pool.query(
      `SELECT 
        project_code,
        MAX(project_name) AS project_name,
        SUM(duration_minutes) AS total_minutes,
        COUNT(id) AS total_logs,
        COUNT(DISTINCT user_id) AS total_contributors,
        GROUP_CONCAT(DISTINCT user_name SEPARATOR ', ') AS contributor_names
       FROM activities
       ${whereClause}
       GROUP BY project_code
       ORDER BY total_minutes DESC`,
      args
    );

    let totalAllMinutes = 0;
    let totalAllLogs = 0;
    const projects = rows.map((r) => {
      const mins = Number(r.total_minutes) || 0;
      totalAllMinutes += mins;
      totalAllLogs += Number(r.total_logs) || 0;
      return {
        projectCode: r.project_code,
        projectName: r.project_name || r.project_code,
        totalMinutes: mins,
        totalHours: Math.round((mins / 60) * 10) / 10,
        totalLogs: Number(r.total_logs) || 0,
        totalContributors: Number(r.total_contributors) || 0,
        contributors: r.contributor_names ? r.contributor_names.split(', ') : [],
      };
    });

    res.json({
      summary: {
        totalHours: Math.round((totalAllMinutes / 60) * 10) / 10,
        totalLogs: totalAllLogs,
        projectCount: projects.length,
        projects,
      },
    });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// ================= AUDIT LOGS (Superadmin & Admin Cabang) =================
app.get('/audit-logs', authRequired, adminOnly, async (req, res) => {
  try {
    const { companyId, isSuper } = await requesterCompany(req);
    let where = '';
    const args = [];
    if (!isSuper) {
      where = 'WHERE a.company_id=?';
      args.push(companyId);
    } else if (req.query.company_id) {
      where = 'WHERE a.company_id=?';
      args.push(Number(req.query.company_id));
    }
    const [rows] = await pool.query(
      `SELECT a.*, c.name AS company_name 
       FROM audit_logs a 
       LEFT JOIN companies c ON c.id=a.company_id 
       ${where} 
       ORDER BY a.id DESC LIMIT 100`,
      args
    );
    res.json({
      logs: rows.map((r) => ({
        id: String(r.id),
        userId: String(r.user_id),
        userName: r.user_name,
        userRole: r.user_role,
        companyId: r.company_id ? String(r.company_id) : null,
        companyName: r.company_name || null,
        action: r.action,
        description: r.description,
        createdAt: r.created_at,
      })),
    });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// ================= UPLOAD (cPanel Media Bridge & Local Storage) =================
// kind: avatar | photo | document. Form field: file. Return: { url }
app.post('/upload/:kind', authRequired, (req, res) => {
  if (!KIND_DIRS[req.params.kind]) return res.status(400).json({ error: 'kind harus avatar, photo, atau document.' });
  upload.single('file')(req, res, async (err) => {
    if (err) {
      console.error('Upload error:', err);
      if (err.code === 'LIMIT_FILE_SIZE') {
        return res.status(400).json({ error: 'Ukuran file melebihi batas maksimal (30MB).' });
      }
      return res.status(400).json({ error: err.message || 'Gagal memproses file upload.' });
    }
    if (!req.file) return res.status(400).json({ error: 'File wajib dikirim (field: file).' });

    const CPANEL_UPLOAD_URL = process.env.CPANEL_UPLOAD_URL;
    const CPANEL_UPLOAD_SECRET = process.env.CPANEL_UPLOAD_SECRET || 'epresensi_skmi_secret_key_2026';

    // JIKA CPANEL AKTIF: TERUSKAN LANGSUNG KE CPANEL (DISK VPS 100% AMAN 0 BYTES)
    if (CPANEL_UPLOAD_URL) {
      try {
        const formData = new FormData();
        const fileBlob = new Blob([req.file.buffer], { type: req.file.mimetype || 'image/jpeg' });
        formData.append('file', fileBlob, req.file.originalname || 'file.jpg');
        formData.append('kind', req.params.kind);

        const cpanelRes = await fetch(CPANEL_UPLOAD_URL, {
          method: 'POST',
          headers: {
            'X-Upload-Secret': CPANEL_UPLOAD_SECRET,
          },
          body: formData,
        });

        const cpanelData = await cpanelRes.json();
        if (!cpanelRes.ok || !cpanelData.url) {
          throw new Error(cpanelData.error || `Status HTTP ${cpanelRes.status}`);
        }
        return res.status(201).json({ url: cpanelData.url });
      } catch (fwdErr) {
        console.error('Gagal meneruskan upload ke cPanel:', fwdErr);
        return res.status(500).json({ error: 'Gagal mengunggah berkas ke cPanel: ' + fwdErr.message });
      }
    }

    // FALLBACK LOKAL (JIKA CPANEL BELUM DISETTING): SIMPAN DI DISK LOKAL
    const ext = path.extname(req.file.originalname || '') || '.jpg';
    const base = path.basename(req.file.originalname || 'file', ext).replace(/[^a-zA-Z0-9_-]/g, '_');
    const filename = `${Date.now()}-${base}${ext}`;
    const targetDir = path.join(uploadDir, KIND_DIRS[req.params.kind] || 'misc');
    fs.mkdirSync(targetDir, { recursive: true });
    fs.writeFileSync(path.join(targetDir, filename), req.file.buffer);

    const proto = req.headers['x-forwarded-proto'] || req.protocol || 'http';
    const host = req.headers['x-forwarded-host'] || req.get('host');
    const url = `${proto}://${host}/uploads/${req.params.kind}/${filename}`;
    res.status(201).json({ url });
  });
});

// ================= PENGINGAT EMAIL PRESENSI (MASUK / PULANG) =================
// Konfigurasi SMTP lewat .env. Endpoint di bawah hanya untuk admin.
app.get('/reminders/status', authRequired, adminOnly, async (req, res) => {
  try {
    res.json({ reminders: await reminders.getStatus(pool) });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.post('/reminders/run', authRequired, adminOnly, async (req, res) => {
  try {
    const { me, companyId, isSuper } = await requesterCompany(req);
    const body = req.body || {};
    const rawCompany = body.companyId ?? body.company_id;
    const companyScope = isSuper
      ? rawCompany === undefined || rawCompany === null || rawCompany === ''
        ? undefined
        : Number(rawCompany)
      : companyId ?? null;

    const result = await reminders.runReminders(pool, {
      kind: body.kind,
      date: body.date,
      dryRun: Boolean(body.dryRun),
      force: Boolean(body.force),
      companyScope,
    });

    if (!result.dryRun) {
      await logActivity(
        me?.id || req.auth.id,
        me?.full_name || 'Admin',
        req.auth.role,
        companyId,
        'REMINDER_RUN',
        `Menjalankan pengingat email ${result.kind} tanggal ${result.date} (terkirim ${result.sent}, gagal ${result.failed})`
      );
    }
    res.json({ reminders: result });
  } catch (e) {
    res.status(e.status || 500).json({ error: e.message });
  }
});

app.post('/reminders/test-email', authRequired, adminOnly, async (req, res) => {
  try {
    const { me, companyId } = await requesterCompany(req);
    const to = String(req.body?.email || me?.email || '').trim();
    const result = await reminders.sendTestEmail(pool, { to, name: me?.full_name });
    await logActivity(
      me?.id || req.auth.id,
      me?.full_name || 'Admin',
      req.auth.role,
      companyId,
      'REMINDER_TEST',
      `Mengirim email tes pengingat presensi ke ${to}`
    );
    res.json({ ok: true, ...result });
  } catch (e) {
    res.status(e.status || 500).json({ error: e.message });
  }
});

notifications.registerRoutes(app, pool, authRequired);

// ---- Ringkasan untuk portal SKMI Group (baca-saja, angka saja, tanpa data pribadi) ----
// Kontrak: skmi-portal/docs/kontrak-endpoint.md. Aturan hitung sama dengan src/utils/dayCount.ts.
function portalTokenOk(req) {
  const want = process.env.PORTAL_TOKEN || '';
  const got = String(req.get('X-Portal-Token') || '');
  if (want.length < 32 || got.length !== want.length) return false;
  return require('crypto').timingSafeEqual(Buffer.from(got), Buffer.from(want));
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

app.use((err, req, res, next) => {
  console.error('Unhandled server error:', err);
  res.status(err.status || 500).json({ error: err.message || 'Terjadi kesalahan pada server.' });
});

app.listen(PORT, () => {
  console.log(`epresensi-api jalan di http://localhost:${PORT}`);
  reminders.startScheduler(pool);
  notifications.startScheduler(pool);
});
