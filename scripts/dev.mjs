import { execSync, spawn } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { unlockWithPassphrase } from './env-vault.mjs'

const root = process.cwd()
const backend = join(root, 'backend')
const frontend = join(root, 'frontend')
const isWin = process.platform === 'win32'
const run = (cmd, cwd) => execSync(cmd, { cwd, stdio: 'inherit', shell: true })
// Backend butuh PHP 8.3+ (Laravel 13). Kalau php di PATH lebih lama, arahkan ke php lain: PHP_BIN=D:/php84/php.exe npm start
const php = process.env.PHP_BIN || 'php'
const port = process.env.PORTAL_BACKEND_PORT || '8010'
try {
  const v = execSync(`"${php}" -r "echo PHP_VERSION;"`, { encoding: 'utf8' }).trim()
  if (v.localeCompare('8.3', undefined, { numeric: true }) < 0) {
    console.error(`[setup] PHP ${v} terlalu lama, backend butuh PHP 8.3 ke atas. Jalankan dengan PHP_BIN=<path php 8.3+> npm start`)
    process.exit(1)
  }
} catch {
  console.error(`[setup] PHP tidak ditemukan (${php}). Pasang PHP 8.3+ atau isi PHP_BIN.`)
  process.exit(1)
}

// 1. Backend dependencies & .env
if (!existsSync(join(backend, 'vendor', 'autoload.php'))) {
  console.log('[setup] Menginstal dependency backend (composer install)...')
  run(process.env.PHP_BIN ? `"${php}" "${execSync(isWin ? 'where composer.phar' : 'which composer', { encoding: 'utf8' }).split(/\r?\n/)[0].trim()}" install --no-interaction` : 'composer install --no-interaction', backend)
}

const envFile = join(backend, '.env')
if (!existsSync(envFile)) {
  console.log('[setup] Membuat backend/.env dari .env.example...')
  copyFileSync(join(backend, '.env.example'), envFile)
  run(`"${php}" artisan key:generate --force`, backend)
} else {
  const envText = readFileSync(envFile, 'utf8')
  if (/^APP_KEY=\s*$/m.test(envText)) {
    run(`"${php}" artisan key:generate --force`, backend)
  }
}

// 2. Database ready (auto-create SQLite file when DB_CONNECTION=sqlite) + migrate & seed
let envText = readFileSync(envFile, 'utf8')
const vaultFile = join(backend, '.env.vault')
if (existsSync(vaultFile)) {
  if (process.env.PORTAL_VAULT_KEY) {
    try {
      const keys = unlockWithPassphrase(process.env.PORTAL_VAULT_KEY)
      console.log(`[setup] Vault terbuka otomatis (${keys.length} kunci).`)
      envText = readFileSync(envFile, 'utf8')
    } catch (e) {
      console.warn('[warn] PORTAL_VAULT_KEY gagal membuka vault:', e.message)
    }
  } else if (/^MARKETING_PORTAL_TOKEN=\s*$/m.test(envText)) {
    console.log('[info] Token tim tersedia di backend/.env.vault. Jalankan "npm run env:unlock" bila ingin data live.')
  }
}
if (/^DB_CONNECTION=sqlite/m.test(envText)) {
  const dbDir = join(backend, 'database')
  mkdirSync(dbDir, { recursive: true })
  const sqliteFile = join(dbDir, 'database.sqlite')
  if (!existsSync(sqliteFile)) writeFileSync(sqliteFile, '')
}

console.log('[setup] Menjalankan migrasi & seeder portal...')
run(`"${php}" artisan migrate --force`, backend)
run(`"${php}" artisan db:seed --class=PortalSeeder --force`, backend)

// 3. Frontend dependencies
if (!existsSync(join(frontend, 'node_modules'))) {
  console.log('[setup] Menginstal dependency frontend (npm install)...')
  run('npm install', frontend)
  if (isWin && process.arch === 'x64' && !existsSync(join(frontend, 'node_modules', '@rolldown', 'binding-win32-x64-msvc'))) {
    run('npm install --no-save @rolldown/binding-win32-x64-msvc', frontend)
  }
}

// 4. Start backend (8010; 8001 sering dipakai aplikasi lain) + frontend (5181)
console.log(`[start] Backend: http://127.0.0.1:${port} | Frontend: http://localhost:5181/`)
const procs = [
  spawn(php, ['artisan', 'serve', '--host=127.0.0.1', '--port=' + port], { cwd: backend, stdio: 'inherit' }),
  spawn('npm', ['run', 'dev', '--', '--port', '5181'], { cwd: frontend, stdio: 'inherit', shell: isWin, env: { ...process.env, PORTAL_BACKEND_URL: 'http://127.0.0.1:' + port } }),
]

const stop = () => {
  for (const p of procs) {
    if (!p.killed) p.kill()
  }
  process.exit(0)
}
process.on('SIGINT', stop)
process.on('SIGTERM', stop)
for (const p of procs) {
  p.on('exit', (code) => {
    if (code && code !== 0) process.exitCode = code
  })
}
