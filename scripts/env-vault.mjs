import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'node:crypto'
import { copyFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import readline from 'node:readline'

const root = process.cwd()
const backend = join(root, 'backend')
const envPath = join(backend, '.env')
const examplePath = join(backend, '.env.example')
const vaultPath = join(backend, '.env.vault')

// Hanya sinkronkan URL & token integrasi; DB lokal dan APP_KEY tetap milik masing-masing laptop.
const VAULT_KEYS = [
  'MARKETING_API_URL',
  'MARKETING_PORTAL_TOKEN',
  'PRESENSI_API_URL',
  'PRESENSI_PORTAL_TOKEN',
  'QUOTATION_API_URL',
  'QUOTATION_PORTAL_TOKEN',
]

function askPassphrase(promptText) {
  if (process.env.PORTAL_VAULT_KEY) return Promise.resolve(process.env.PORTAL_VAULT_KEY)
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout })
    if (process.stdin.isTTY) {
      process.stdout.write(promptText)
      const onData = (char) => {
        const s = char.toString()
        if (s === '\r' || s === '\n' || s === '\u0004') {
          process.stdin.removeListener('data', onData)
        } else {
          process.stdout.write('\x1B[2K\x1B[0G' + promptText + '*'.repeat(rl.line.length))
        }
      }
      process.stdin.on('data', onData)
    }
    rl.question(promptText, (ans) => {
      if (process.stdin.isTTY) process.stdout.write('\n')
      rl.close()
      resolve(ans.trim())
    })
  })
}

function parseEnv(text) {
  const map = new Map()
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line || line.startsWith('#')) continue
    const eq = line.indexOf('=')
    if (eq === -1) continue
    map.set(line.slice(0, eq).trim(), line.slice(eq + 1).trim())
  }
  return map
}

function upsertEnvKeys(text, updates) {
  let out = text
  for (const [k, v] of Object.entries(updates)) {
    const re = new RegExp(`^${k}=.*$`, 'm')
    if (re.test(out)) {
      out = out.replace(re, `${k}=${v}`)
    } else {
      if (out.length && !out.endsWith('\n')) out += '\n'
      out += `${k}=${v}\n`
    }
  }
  return out
}

export function encryptPayload(payloadObj, passphrase) {
  const salt = randomBytes(16)
  const iv = randomBytes(12)
  const key = scryptSync(passphrase, salt, 32)
  const cipher = createCipheriv('aes-256-gcm', key, iv)
  const plaintext = JSON.stringify(payloadObj)
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()])
  const tag = cipher.getAuthTag()
  return {
    v: 1,
    alg: 'aes-256-gcm',
    kdf: 'scrypt',
    salt: salt.toString('base64'),
    iv: iv.toString('base64'),
    tag: tag.toString('base64'),
    data: encrypted.toString('base64'),
  }
}

export function decryptPayload(vaultObj, passphrase) {
  const salt = Buffer.from(vaultObj.salt, 'base64')
  const iv = Buffer.from(vaultObj.iv, 'base64')
  const tag = Buffer.from(vaultObj.tag, 'base64')
  const data = Buffer.from(vaultObj.data, 'base64')
  const key = scryptSync(passphrase, salt, 32)
  const decipher = createDecipheriv('aes-256-gcm', key, iv)
  decipher.setAuthTag(tag)
  const plain = Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8')
  return JSON.parse(plain)
}

async function lock() {
  if (!existsSync(envPath)) {
    console.error('backend/.env tidak ditemukan.')
    process.exit(1)
  }
  const envMap = parseEnv(readFileSync(envPath, 'utf8'))
  const secrets = {}
  for (const k of VAULT_KEYS) {
    const val = envMap.get(k) || ''
    if (val) secrets[k] = val
  }
  if (!Object.keys(secrets).length) {
    console.error('Tidak ada URL/token integrasi yang terisi di backend/.env.')
    process.exit(1)
  }
  const pass = await askPassphrase('Buat passphrase tim (min 8 karakter, JANGAN taruh di Git): ')
  if (pass.length < 8) {
    console.error('Passphrase minimal 8 karakter.')
    process.exit(1)
  }
  const vault = encryptPayload(secrets, pass)
  writeFileSync(vaultPath, JSON.stringify(vault, null, 2) + '\n', 'utf8')
  console.log(`Tersimpan terenkripsi ke backend/.env.vault (${Object.keys(secrets).length} kunci). Aman di-push ke Git.`)
}

export function unlockWithPassphrase(passphrase) {
  if (!existsSync(vaultPath)) {
    throw new Error('backend/.env.vault tidak ditemukan.')
  }
  const vault = JSON.parse(readFileSync(vaultPath, 'utf8'))
  let secrets
  try {
    secrets = decryptPayload(vault, passphrase)
  } catch {
    throw new Error('Passphrase salah atau file backend/.env.vault rusak.')
  }
  if (!existsSync(envPath)) {
    copyFileSync(examplePath, envPath)
  }
  const current = readFileSync(envPath, 'utf8')
  const next = upsertEnvKeys(current, secrets)
  writeFileSync(envPath, next, 'utf8')
  return Object.keys(secrets)
}

async function unlock() {
  if (!existsSync(vaultPath)) {
    console.error('backend/.env.vault belum ada. Pemegang token harus jalankan "npm run env:lock" dulu.')
    process.exit(1)
  }
  const pass = await askPassphrase('Masukkan passphrase tim: ')
  if (!pass) {
    console.error('Passphrase kosong.')
    process.exit(1)
  }
  try {
    const keys = unlockWithPassphrase(pass)
    console.log(`Berhasil membuka ${keys.length} kunci ke backend/.env: ${keys.join(', ')}`)
  } catch (err) {
    console.error(err.message)
    process.exit(1)
  }
}

const cmd = process.argv[2]
if (cmd === 'lock') {
  await lock()
} else if (cmd === 'unlock') {
  await unlock()
} else if (cmd) {
  console.error('Pemakaian: node scripts/env-vault.mjs <lock|unlock>')
  process.exit(1)
}
