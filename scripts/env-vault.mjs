// Vault token tim: URL + token sumber bawaan (presensi, marketing, quotation) disimpan terenkripsi
// di backend/sources.vault (aman di Git). Kunci dibagikan lewat japri, tidak pernah di repo.
//   npm run env:lock    ambil sumber yang tersambung di database lokal, kunci ke vault
//   npm run env:unlock  buka vault, sambungkan sumber di database lokal
// Kunci dibaca dari PORTAL_VAULT_KEY atau ditanya di terminal.
import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import readline from 'node:readline'

const root = join(fileURLToPath(import.meta.url), '..', '..')
const backend = join(root, 'backend')
export const vaultPath = join(backend, 'sources.vault')
const php = process.env.PHP_BIN || 'php'

export function encrypt(obj, pass) {
  const salt = randomBytes(16), iv = randomBytes(12)
  const c = createCipheriv('aes-256-gcm', scryptSync(pass, salt, 32), iv)
  const data = Buffer.concat([c.update(JSON.stringify(obj), 'utf8'), c.final()])
  return { v: 1, alg: 'aes-256-gcm', kdf: 'scrypt', salt: salt.toString('base64'), iv: iv.toString('base64'), tag: c.getAuthTag().toString('base64'), data: data.toString('base64') }
}

export function decrypt(v, pass) {
  const d = createDecipheriv('aes-256-gcm', scryptSync(pass, Buffer.from(v.salt, 'base64'), 32), Buffer.from(v.iv, 'base64'))
  d.setAuthTag(Buffer.from(v.tag, 'base64'))
  return JSON.parse(Buffer.concat([d.update(Buffer.from(v.data, 'base64')), d.final()]).toString('utf8'))
}

/** Buka vault dan sambungkan sumber di database lokal. Melempar error kalau kunci salah. */
export function unlockWith(pass) {
  let secrets
  try { secrets = decrypt(JSON.parse(readFileSync(vaultPath, 'utf8')), pass) } catch { throw new Error('Kunci salah atau backend/sources.vault rusak.') }
  execFileSync(php, ['artisan', 'portal:vault-import'], { cwd: backend, input: JSON.stringify(secrets), stdio: ['pipe', 'inherit', 'inherit'] })
  return Object.keys(secrets)
}

const ask = (q) => process.env.PORTAL_VAULT_KEY ? Promise.resolve(process.env.PORTAL_VAULT_KEY) : new Promise((res) => {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout })
  rl.question(q, (a) => { rl.close(); res(a.trim()) })
})

const cmd = process.argv[2]
if (cmd === 'lock') {
  const secrets = JSON.parse(execFileSync(php, ['artisan', 'portal:vault-export'], { cwd: backend, encoding: 'utf8' }))
  if (!Object.keys(secrets).length) { console.error('Belum ada sumber yang tersambung. Sambungkan dulu di Pengaturan > Sumber data.'); process.exit(1) }
  const pass = await ask('Kunci vault (min 16 karakter, JANGAN taruh di Git): ')
  if (pass.length < 16) { console.error('Kunci minimal 16 karakter.'); process.exit(1) }
  const vault = encrypt(secrets, pass)
  if (JSON.stringify(decrypt(vault, pass)) !== JSON.stringify(secrets)) throw new Error('Self-check enkripsi gagal')
  writeFileSync(vaultPath, JSON.stringify(vault, null, 2) + '\n')
  console.log(`Terkunci ke backend/sources.vault: ${Object.keys(secrets).join(', ')}. Aman di-push.`)
} else if (cmd === 'unlock') {
  if (!existsSync(vaultPath)) { console.error('backend/sources.vault belum ada.'); process.exit(1) }
  try { unlockWith(await ask('Kunci vault: ')) } catch (e) { console.error(e.message); process.exit(1) }
} else if (cmd) {
  console.error('Pemakaian: node scripts/env-vault.mjs <lock|unlock>'); process.exit(1)
}
