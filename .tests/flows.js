// End-to-end checks of /team inside the installed OpenCode Rune, headless and isolated
// (`RUNE_DIRS_ROOT` in the temp folder): the app, its data and the real profiles stay untouched.
// Writes go to throwaway fixture profiles; `--plugin-dir` runs a scratch copy without asking.
//
// usage: node .tests/flows.js <fixture.json> [case...]
//   <fixture.json>  apps/desktop/assets/fixture.json of github.com/anomalyco/opencode-rune
//   case `real`     read-only: lists the real shared profiles and checks their hashes didn't move
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const crypto = require('node:crypto')
const { spawn, spawnSync } = require('node:child_process')

const SOURCE = path.resolve(__dirname, '..')
const WORK = fs.mkdtempSync(path.join(os.tmpdir(), 'team-rune-fixture-'))
const HOME = os.homedir()
const CLI = path.join(SOURCE, 'bridge', 'cli.js')
const REAL_PROFILES = path.join(HOME, '.config', 'opencode', 'full-chatgipiti-profiles')
const EXE = process.env.RUNE_EXE || path.join(process.env.LOCALAPPDATA ?? '', 'Programs', 'OpenCode Rune', 'opencode-desktop.exe')

// Scripts ------------------------------------------------------------------------------------

const tap = (t, key) => ({ t, type: 'tap', key, wait_s: 8 })
const type = (t, text) => ({ t, type: 'type', text, every: 0.04 })
const press = (t, name) => ({ t, type: 'key', name })
const mark = (t, name) => ({ t, type: 'mark', name })
const end = (t) => mark(t, 'end')
const open = [tap(1.5, 'prompt'), type(2.0, '/team'), press(3.0, 'Enter')]
const blank = (name) => [...open, tap(4.5, 'team-new'), type(5.3, name), tap(6.3, 'team-source-blank'), tap(6.9, 'team-continue')]
const allOpus = [...blank('Nuevo1'), tap(7.6, 'team-model-all'), type(8.4, 'opus'), press(9.4, 'Enter')]
const editBuilder = (effort) => [
  ...open, tap(4.5, 'team-profile-Alfa'), tap(5.3, 'team-edit'),
  tap(6.5, 'team-variant-builder-trigger'), tap(7.3, `popup-item-${effort}`),
]
const editorFromBlank = [...blank('Nuevo1'), end(8.5)]

// Cases --------------------------------------------------------------------------------------

const profile = (fx, name) => {
  const file = path.join(WORK, fx, 'profiles', `${name}.json`)
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null
}
const setting = (fx, name, agent) => {
  const s = profile(fx, name)?.agents?.[agent]
  return s ? `${s.model}#${s.variant}` : null
}

const CASES = {
  slash: { script: [tap(1.5, 'prompt'), type(2.0, '/team'), end(3.2)], check: ({ has }) => has(/command-builtin\.team-profiles-rune\.open/) },
  list: { script: [...open, end(6)], check: ({ has }) => { has(/Ver el perfil Alfa/); has(/Ver el perfil Slim, OH-MY-OPENCODE-SLIM, 9 agentes/); has(/el archivo no es JSON válido/) } },
  detail: { script: [...open, tap(4.5, 'team-profile-Slim'), end(6.5)], check: ({ has }) => has(/team-detail-slim-councillor-beta/) },
  currentDraft: {
    script: [...open, tap(4.5, 'team-new'), type(5.3, 'Desde-actual'), press(6.6, 'Enter'), end(8.5)],
    check: ({ has }) => { has(/desde la configuración actual/); has(/no informa el modelo actual de: judge/); has(/Falta completar: 1 agente/); has(/key=team-save.*DISABLED/) },
  },
  current: {
    script: [
      ...open, tap(4.5, 'team-new'), type(5.3, 'Desde-actual'), press(6.6, 'Enter'),
      tap(8.0, 'team-model-judge'), type(8.8, 'flash'), press(9.4, 'Enter'),
      tap(10.2, 'team-variant-judge-trigger'), tap(11.0, 'popup-item-max'), tap(12.0, 'team-save'), end(14.5),
    ],
    check: ({ has, is, fx }) => {
      has(/Perfil «Desde-actual» creado/); has(/No se activó/)
      is(setting(fx, 'Desde-actual', 'judge'), 'opencode-go/flash#max')
      is(setting(fx, 'Desde-actual', 'explore'), 'opencode-go/flash#medium')
      is(setting(fx, 'Desde-actual', 'designer'), 'anthropic/claude-opus-5-5#high')
    },
  },
  template: {
    script: [...open, tap(4.5, 'team-profile-Alfa'), tap(5.3, 'team-use-template'), type(6.1, 'Alfa-copia'), tap(7.3, 'team-continue'), tap(8.2, 'team-save'), end(10.5)],
    check: ({ has, is, fx }) => { has(/Perfil «Alfa-copia» creado/); is(JSON.stringify(profile(fx, 'Alfa-copia')), JSON.stringify(profile(fx, 'Alfa'))) },
  },
  edit: {
    script: [...editBuilder('xhigh'), tap(8.3, 'team-save'), end(10.5)],
    check: ({ has, is, fx }) => { has(/Perfil «Alfa» guardado/); is(setting(fx, 'Alfa', 'builder'), 'anthropic/claude-opus-5-5#xhigh') },
  },
  // `touch-Alfa` edits the profile from outside before the save.
  conflict: {
    script: [...editBuilder('low'), mark(8.0, 'touch-Alfa'), tap(9.0, 'team-save'), end(11.5)],
    check: ({ has, is, fx }) => {
      has(/No se guardó\. El perfil cambió/); has(/key=team-reload/)
      is(setting(fx, 'Alfa', 'judge'), 'anthropic/claude-opus-5-5#max'); is(setting(fx, 'Alfa', 'builder'), 'anthropic/claude-opus-5-5#high')
    },
  },
  conflictReload: {
    script: [...editBuilder('low'), mark(8.0, 'touch-Alfa'), tap(9.0, 'team-save'), tap(10.2, 'team-reload'), end(12)],
    check: ({ has, no }) => { no(/No se guardó/); has(/Sin cambios/); has(/value=max/) },
  },
  discardAsk: {
    script: [...editBuilder('low'), tap(8.3, 'team-back'), end(9.5)],
    check: ({ has, is, fx }) => { has(/Descartar cambios/); has(/Editar · Alfa/); is(setting(fx, 'Alfa', 'builder'), 'anthropic/claude-opus-5-5#high') },
  },
  pickerEscape: {
    script: [...blank('Nuevo1'), tap(7.6, 'team-model-orchestrator'), press(8.8, 'Escape'), end(10)],
    check: ({ has, no }) => { has(/Nuevo perfil · Nuevo1/); no(/key=team-search/) },
  },
  pickerKeyboard: {
    script: [...blank('Nuevo1'), tap(7.6, 'team-model-orchestrator'), press(8.8, 'ArrowDown'), press(9.3, 'ArrowDown'), press(9.8, 'Enter'), end(11)],
    check: ({ has }) => has(/Modelo de orchestrator: openai\/gpt-6-astra/),
  },
  pickerProvider: {
    script: [...blank('Nuevo1'), tap(7.6, 'team-model-orchestrator'), tap(8.6, 'team-provider-trigger'), tap(9.4, 'popup-item-openai'), end(10.8)],
    check: ({ has, no }) => { has(/team-pick-openai\/gpt-6-astra/); no(/team-pick-anthropic/); has(/1 modelo/) },
  },
  designerPicker: {
    script: [...blank('Nuevo1'), tap(7.6, 'team-model-designer'), end(9.2)],
    check: ({ has, no }) => { has(/Solo modelos con variantes confirmadas/); no(/xai\/novar|apagado|viejo/); has(/1 modelo oculto/) },
  },
  // Keyboard: a chosen model hands the keyboard back to the button that opened the picker.
  focusAfterPick: {
    script: [...blank('Nuevo1'), tap(7.6, 'team-model-builder'), type(8.4, 'opus'), press(9.4, 'Enter'), end(11)],
    check: ({ has }) => has(/key=team-model-builder .*FOCUSED/),
  },
  focusAfterEscape: {
    script: [...blank('Nuevo1'), tap(7.6, 'team-model-judge'), press(8.8, 'Escape'), end(10.2)],
    check: ({ has }) => has(/key=team-model-judge .*FOCUSED/),
  },
  focusBackToRow: {
    script: [...open, press(4.8, 'Tab'), press(5.3, 'Tab'), press(5.8, 'Enter'), press(6.8, 'Tab'), press(7.3, 'Tab'), press(7.8, 'Enter'), end(9.2)],
    check: ({ has }) => has(/key=team-profile-Alfa .*FOCUSED/),
  },
  // No pointer after opening: Tab reaches the list, Return opens a profile.
  keyboardOpen: {
    script: [...open, press(4.8, 'Tab'), press(5.3, 'Tab'), press(5.8, 'Enter'), end(7.5)],
    check: ({ has }) => has(/team-detail-orchestrator/),
  },
  // Escape closes the dialog; the edits are offered again and survive.
  resume: {
    script: [...allOpus, press(10.3, 'Escape'), tap(11.0, 'prompt'), type(11.5, '/team'), press(12.5, 'Enter'), tap(14.5, 'team-resume'), end(16)],
    check: ({ has }) => { has(/Nuevo perfil · Nuevo1/); has(/Modelo de builder: anthropic\/claude-opus-5-5/) },
  },
  duplicate: {
    script: [...open, tap(4.5, 'team-new'), type(5.3, 'alfa'), end(7)],
    check: ({ has }) => { has(/Ya existe un perfil llamado Alfa/); has(/key=team-continue.*DISABLED/) },
  },
  slim: {
    script: [
      ...open, tap(4.5, 'team-new'), type(5.3, 'Slim-nuevo'), tap(6.2, 'team-source-blank'),
      tap(6.8, 'team-team-oh-my-opencode-slim'), tap(7.4, 'team-continue'),
      tap(8.4, 'team-model-all'), type(9.2, 'astra'), press(9.8, 'Enter'), tap(10.8, 'team-save'), end(13),
    ],
    check: ({ is, fx }) => {
      is(profile(fx, 'Slim-nuevo')?.team, 'oh-my-opencode-slim')
      is(Object.keys(profile(fx, 'Slim-nuevo')?.agents ?? {}).length, 9)
      is(setting(fx, 'Slim-nuevo', 'slim-oracle'), 'openai/gpt-6-astra#high')
    },
  },
  noDesigner: {
    script: [...open, tap(4.5, 'team-new'), type(5.3, 'Sin-designer'), tap(6.2, 'team-source-blank'), tap(6.8, 'team-designer'), tap(7.4, 'team-continue'), end(9)],
    check: ({ has, no }) => { has(/Nuevo perfil · Sin-designer/); no(/team-model-designer/) },
  },
  empty: { mode: 'empty', script: [...open, end(6)], check: ({ has }) => { has(/Todavía no hay perfiles/); has(/key=team-create-first/) } },
  badBridge: {
    mode: 'bad-bridge', script: [...open, end(6)],
    check: ({ has }) => { has(/No se encontró el puente de perfiles en C:\/no\/such\/cli\.js/); has(/key=team-retry/); has(/key=team-new.*DISABLED/) },
  },
  serverFail: { mode: 'catalog-fail', script: editorFromBlank, check: ({ has }) => has(/Nuevo perfil · Nuevo1/) },
  serverFailCurrent: {
    mode: 'catalog-fail', script: [...open, tap(4.5, 'team-new'), type(5.3, 'Mi-perfil'), end(7)],
    check: ({ has }) => { has(/No se pudo leer la configuración actual/); has(/key=team-catalog-retry/); has(/key=team-continue.*DISABLED/) },
  },
  serverFailDesigner: {
    mode: 'catalog-fail',
    script: [...open, tap(4.5, 'team-new'), type(5.3, 'Con-designer'), tap(6.2, 'team-source-blank'), tap(6.8, 'team-designer'), tap(7.4, 'team-continue'), tap(8.2, 'team-model-designer'), end(9.8)],
    check: ({ has }) => has(/El catálogo no confirma variantes, y designer las necesita/),
  },
  real: { mode: 'real', script: [...open, end(6)] },
}

// Harness ------------------------------------------------------------------------------------

function prepare(name, mode) {
  const base = path.join(WORK, name)
  const appdata = path.join(base, 'appdata')
  const plugins = path.join(appdata, 'rune-opencode', 'plugins-override')
  const plugin = path.join(plugins, 'opencode-rune-team-profiles')
  const profiles = path.join(base, 'profiles')
  fs.mkdirSync(plugin, { recursive: true })
  for (const file of fs.readdirSync(SOURCE)) {
    if (file.endsWith('.luau') || file === 'plugin.toml') fs.copyFileSync(path.join(SOURCE, file), path.join(plugin, file))
  }
  fs.cpSync(path.join(SOURCE, 'bridge'), path.join(plugin, 'bridge'), { recursive: true })
  fs.cpSync(path.join(__dirname, 'console-probe'), path.join(plugins, 'zz-console-probe'), { recursive: true })
  const patch = (file, from, to) => {
    const target = path.join(plugin, file)
    const text = fs.readFileSync(target, 'utf8')
    if (!text.includes(from)) throw new Error(`marker not found in ${file}: ${from}`)
    fs.writeFileSync(target, text.replace(from, to))
  }
  // Windows tests exercise the default fallback; elsewhere the scratch location is explicit.
  if (process.platform !== 'win32') patch('config.luau', 'pluginDir = nil :: string?,', `pluginDir = ${JSON.stringify(plugin.replaceAll('\\', '/'))} :: string?,`)
  if (mode === 'real') return { base, plugins, profiles, appdata }
  patch('config.luau', 'profileDir = nil :: string?,', `profileDir = ${JSON.stringify(profiles.replaceAll('\\', '/'))} :: string?,`)
  if (mode === 'bad-bridge') patch('config.luau', 'bridge = nil :: string?,', 'bridge = "C:/no/such/cli.js" :: string?,')
  // Without the stand-in the fixture window has no server: the app's own model list only.
  if (name !== 'offline') {
    let stub = fs.readFileSync(path.join(__dirname, 'canned.luau'), 'utf8')
    if (mode === 'catalog-fail') stub = stub.replace('local FAIL = false', 'local FAIL = true')
    fs.writeFileSync(path.join(plugin, 'canned.luau'), stub)
    patch('init.luau', 'Server = ctx:GetService("Server"),', 'Server = require("@self/canned") :: any,')
  }
  if (mode !== 'empty') {
    const set = (agents, model, variant) => Object.fromEntries(agents.map((a) => [a, { model, variant }]))
    const legacy = ['orchestrator', 'explore', 'builder', 'judge']
    const slim = ['orchestrator', 'explorer', 'oracle', 'designer', 'fixer', 'council', 'observer', 'councillor-alpha', 'councillor-beta'].map((a) => `slim-${a}`)
    const create = (profileName, value) => {
      const out = spawnSync(process.execPath, [CLI, JSON.stringify({ op: 'create', name: profileName, profile: value }), '--profile-dir', profiles], { encoding: 'utf8' })
      if (out.status !== 0) throw new Error(out.stdout + out.stderr)
    }
    create('Alfa', { agents: set(legacy, 'anthropic/claude-opus-5-5', 'high') })
    create('Beta-designer', { agents: set([...legacy, 'designer'], 'openai/gpt-6-astra', 'low') })
    create('Slim', { team: 'oh-my-opencode-slim', agents: set(slim, 'google/gemini-4-argon', 'high') })
    fs.writeFileSync(path.join(profiles, 'roto.json'), '{')
  }
  return { base, plugins, profiles, appdata }
}

function run(fixture, { base, plugins, profiles, appdata }, script) {
  const file = (n) => path.join(base, n)
  fs.mkdirSync(file('root'), { recursive: true })
  fs.mkdirSync(file('temp'), { recursive: true })
  fs.writeFileSync(file('script.json'), JSON.stringify(script))
  const args = [
    '--fixture', fixture, '--scene', 'session', '--plugin-dir', plugins, '--script', file('script.json'),
    '--tree', file('tree.json'), '--snap', file('snap.png'), '--realtime', '--size', '1280x860', '--scale', '1',
  ]
  return new Promise((resolve) => {
    const child = spawn(EXE, args, { cwd: base, env: { ...process.env, APPDATA: appdata, RUNE_DIRS_ROOT: file('root'), TEMP: file('temp'), TMP: file('temp'), TMPDIR: file('temp') }, windowsHide: true })
    let output = ''
    let touched = false
    child.stdout.on('data', (d) => {
      output += d
      const found = output.match(/rune-mark touch-([\w-]+)/)
      if (found && !touched) {
        touched = true
        const target = path.join(profiles, `${found[1]}.json`)
        const value = JSON.parse(fs.readFileSync(target, 'utf8'))
        value.agents.judge.variant = 'max'
        fs.writeFileSync(target, JSON.stringify(value, null, 2) + '\n')
      }
    })
    child.stderr.on('data', (d) => { output += d })
    child.on('error', (error) => resolve({ code: null, output: error.message, tree: file('tree.json') }))
    child.on('close', (code) => resolve({ code, output, tree: file('tree.json') }))
  })
}

function strings(tree) {
  const out = []
  const walk = (n) => {
    if (Array.isArray(n)) return n.forEach(walk)
    if (!n || typeof n !== 'object') return
    const bits = ['key', 'text', 'label', 'name', 'value'].filter((k) => typeof n[k] === 'string').map((k) => `${k}=${n[k]}`)
    const disabled = n.disabled || n.states?.includes('disabled')
    const focused = n.focused || n.states?.includes('focused')
    if (bits.length) out.push(bits.join(' | ') + (disabled ? ' | DISABLED' : '') + (focused ? ' | FOCUSED' : ''))
    Object.values(n).forEach((v) => v && typeof v === 'object' && walk(v))
  }
  walk(tree)
  return out
}

const realHashes = () => fs.existsSync(REAL_PROFILES)
  ? fs.readdirSync(REAL_PROFILES).sort().map((f) => `${f}:${fs.statSync(path.join(REAL_PROFILES, f)).isFile() ? crypto.createHash('sha256').update(fs.readFileSync(path.join(REAL_PROFILES, f))).digest('hex') : 'dir'}`)
  : []

async function main() {
  const [fixtureArg, ...wanted] = process.argv.slice(2)
  if (!fixtureArg || !fs.existsSync(fixtureArg)) throw new Error('usage: node .tests/flows.js <fixture.json> [case...]')
  const fixture = path.resolve(fixtureArg)
  let failed = 0
  for (const name of wanted.length ? wanted : Object.keys(CASES).filter((name) => name !== 'real')) {
    const spec = CASES[name]
    if (!spec) throw new Error(`unknown case ${name}`)
    const before = name === 'real' ? realHashes() : null
    const prepared = prepare(name, spec.mode)
    const result = await run(fixture, prepared, spec.script)
    const problems = []
    if (result.code !== 0) problems.push(`app exit ${result.code}`)
    if (!fs.existsSync(result.tree)) {
      problems.push(`no tree (exit ${result.code})`)
    } else {
      const text = strings(JSON.parse(fs.readFileSync(result.tree, 'utf8')))
      const has = (re) => { if (!text.some((l) => re.test(l))) problems.push(`missing ${re}`) }
      const no = (re) => { if (text.some((l) => re.test(l))) problems.push(`unexpected ${re}`) }
      const is = (got, want) => { if (got !== want) problems.push(`expected ${want}, got ${got}`) }
      if (name === 'real') {
        const expected = spawnSync(process.execPath, [CLI, '{"op":"list"}'], { encoding: 'utf8' })
        if (expected.status !== 0) throw new Error('read-only real profile list failed')
        const names = JSON.parse(expected.stdout).result.map((e) => e.name)
        for (const n of names) {
          if (!text.some((line) => line.includes(`key=team-profile-${n} |`) || line.includes(`key=team-invalid-${n} |`))) problems.push('missing a real profile')
        }
        console.log(`     read-only real profile count: ${names.length}`)
      } else {
        spec.check({ has, no, is, fx: name })
      }
      const noisy = text.filter((l) => l.includes('CONSOLE '))
      if (noisy.length) problems.push('plugin console reported a warning or error')
    }
    const logged = result.output.match(/^plugin [^\n]+/gm)
    if (logged) problems.push('plugin startup reported an error')
    if (name === 'real' && JSON.stringify(before) !== JSON.stringify(realHashes())) problems.push('REAL PROFILES CHANGED')
    if (problems.length) failed++
    console.log(`${problems.length ? 'FAIL' : 'ok  '} ${name}${problems.map((p) => `\n     ${p}`).join('')}`)
  }
  console.log(failed ? `${failed} failed` : 'all passed')
  console.log('snapshots and trees are in the isolated temporary workspace')
  process.exitCode = failed ? 1 : 0
}

main().catch((error) => { console.error(`Harness error: ${error.code || error.name}`); process.exitCode = 1 })
