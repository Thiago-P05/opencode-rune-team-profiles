import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'
import { normalizeProfile, roster, efforts, slimTeam } from './sdd.js'

const defaultDir = path.join(os.homedir(), '.config', 'opencode', 'full-chatgipiti-profiles')
const namePattern = /^[a-z0-9][a-z0-9_-]*$/i
const windowsDevice = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i
const digest = (bytes) => crypto.createHash('sha256').update(bytes).digest('hex')

function nameValid(name, creating = false) {
  if (typeof name !== 'string' || !namePattern.test(name) || windowsDevice.test(name) ||
      (creating && name.toLowerCase() === 'create')) throw new Error('Nombre de perfil inválido o reservado')
  return name
}

function regularFile(file) {
  const stat = fs.lstatSync(file)
  if (!stat.isFile() || stat.isSymbolicLink()) throw new Error('El perfil no es un archivo regular')
}

export function createStore(directory = defaultDir) {
  const dir = path.resolve(directory)
  const file = (name) => path.join(dir, `${nameValid(name)}.json`)
  function checkDir(create = false) {
    if (create) fs.mkdirSync(dir, { recursive: true })
    try {
      const stat = fs.lstatSync(dir)
      if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error('Directorio de perfiles inválido')
    } catch (error) {
      if (!create && error.code === 'ENOENT') return false
      throw error
    }
    return true
  }
  function get(name) {
    checkDir()
    const target = file(name)
    regularFile(target)
    const raw = fs.readFileSync(target)
    return { name, profile: normalizeProfile(JSON.parse(raw.toString('utf8'))), version: digest(raw) }
  }
  function list() {
    if (!checkDir()) return []
    return fs.readdirSync(dir).filter((entry) => /^[a-z0-9][a-z0-9_-]*\.json$/i.test(entry))
      .sort((a, b) => a.localeCompare(b)).map((entry) => {
        const name = entry.slice(0, -5)
        try { return get(name) } catch (error) { return { name, error: error.message } }
      })
  }
  function write(name, profile, version, creating) {
    nameValid(name, creating)
    const normalized = normalizeProfile(profile)
    if (!creating && (typeof version !== 'string' || !/^[a-f0-9]{64}$/.test(version))) throw new Error('Se requiere la versión SHA-256 del perfil')
    checkDir(true)
    const target = file(name)
    const lock = path.join(dir, '.rune-bridge-write.lock')
    fs.mkdirSync(lock)
    let temp
    try {
      // Mirror Windows case-insensitive collisions even on a case-sensitive fixture.
      if (creating && fs.readdirSync(dir).some((entry) => entry.toLowerCase() === `${name}.json`.toLowerCase())) {
        throw new Error('El perfil ya existe')
      }
      if (!creating && get(name).version !== version) throw new Error('El perfil cambió; volvé a cargarlo')
      temp = path.join(dir, `.rune-${crypto.randomUUID()}.tmp`)
      fs.writeFileSync(temp, JSON.stringify(normalized, null, 2) + '\n', { flag: 'wx', mode: 0o600 })
      if (creating) {
        fs.linkSync(temp, target)
      } else {
        if (get(name).version !== version) throw new Error('El perfil cambió; volvé a cargarlo')
        fs.renameSync(temp, target)
      }
      return get(name)
    } finally {
      if (temp) { try { fs.unlinkSync(temp) } catch (error) { if (error.code !== 'ENOENT') throw error } }
      fs.rmdirSync(lock)
    }
  }
  return {
    list, get,
    create: (name, profile) => write(name, profile, undefined, true),
    update: (name, profile, version) => write(name, profile, version, false),
  }
}

export function dispatch(request, directory) {
  if (!request || typeof request !== 'object' || Array.isArray(request)) throw new Error('Solicitud inválida')
  const store = createStore(directory)
  switch (request.op) {
    case 'list': return store.list()
    case 'get': return store.get(request.name)
    case 'create': return store.create(request.name, request.profile)
    case 'update': return store.update(request.name, request.profile, request.version)
    case 'schema': {
      const profile = request.team === slimTeam ? { team: slimTeam, agents: {} } : { agents: {} }
      if (request.team != null && request.team !== 'legacy' && request.team !== slimTeam) throw new Error('Equipo desconocido')
      if (request.designer === true && request.team !== slimTeam) profile.agents.designer = {}
      return { agents: roster(profile), efforts, slimTeam }
    }
    default: throw new Error('Operación desconocida')
  }
}
