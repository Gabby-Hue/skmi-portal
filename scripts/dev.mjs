import { execSync, spawn } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { unlockWithPassphrase } from './env-vault.mjs'

const root = process.cwd()
const backend = join(root, 'backend')
const frontend = join(root, 'frontend')
const isWin = process.platform === 'win32'
const run = (cmd, cwd) => execSync(cmd, { cwd, stdio: 'inherit', shell: true })

// 1. Backend dependencies & .env
if (!existsSync(join(backend, 'vendor', 'autoload.php'))) {
  console.log('[setup] Menginstal dependency backend (composer install)...')
  run('composer install --no-interaction', backend)
}

const envFile = join(backend, '.env')
if (!existsSync(envFile)) {
  console.log('[setup] Membuat backend/.env dari .env.example...')
  copyFileSync(join(backend, '.env.example'), envFile)
  run('php artisan key:generate --force', backend)
} else {
  const envText = readFileSync(envFile, 'utf8')
  if (/^APP_KEY=\s*$/m.test(envText)) {
    run('php artisan key:generate --force', backend)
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
run('php artisan migrate --force', backend)
run('php artisan db:seed --class=PortalSeeder --force', backend)

// 3. Frontend dependencies
if (!existsSync(join(frontend, 'node_modules'))) {
  console.log('[setup] Menginstal dependency frontend (npm install)...')
  run('npm install', frontend)
  if (isWin && process.arch === 'x64' && !existsSync(join(frontend, 'node_modules', '@rolldown', 'binding-win32-x64-msvc'))) {
    run('npm install --no-save @rolldown/binding-win32-x64-msvc', frontend)
  }
}

// 4. Start backend (8001) + frontend (5181)
console.log('[start] Backend: http://127.0.0.1:8001 | Frontend: http://localhost:5181/')
const procs = [
  spawn('php', ['artisan', 'serve', '--host=127.0.0.1', '--port=8001'], { cwd: backend, stdio: 'inherit' }),
  spawn('npm', ['run', 'dev', '--', '--port', '5181'], { cwd: frontend, stdio: 'inherit', shell: isWin }),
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
