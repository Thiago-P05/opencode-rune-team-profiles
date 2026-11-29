import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { createStore, dispatch } from './profiles.js'

test('fixture: listar, crear, editar, conflictos y validaciones', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rune-profiles-test-'))
  try {
    const dir = path.join(root, 'profiles')
    const store = createStore(dir)
    assert.deepEqual(store.list(), [])
    const agents = Object.fromEntries(dispatch({ op: 'schema', team: 'legacy' }).agents.map((n) => [n, { model: 'provider/model', variant: 'high' }]))
    const created = store.create('Test', { agents })
    assert.deepEqual(store.list(), [created])
    assert.throws(() => store.create('test', { agents }), /existe/)
    assert.throws(() => store.create('../escape', { agents }), /inválido/)
    assert.throws(() => store.create('CON', { agents }), /reservado/)
    assert.throws(() => store.create('create', { agents }), /reservado/)
    assert.throws(() => store.create('bad', { agents: {} }), /inválido/)
    const edited = structuredClone(created.profile)
    edited.agents.builder.variant = 'low'
    const updated = store.update('Test', edited, created.version)
    assert.equal(updated.profile.agents.builder.variant, 'low')
    assert.throws(() => store.update('Test', created.profile, created.version), /cambió/)
    assert.equal(store.get('Test').version, updated.version)
    fs.writeFileSync(path.join(dir, 'broken.json'), '{')
    assert.ok(store.list().find((entry) => entry.name === 'broken').error)
    const cli = spawnSync(process.execPath, [path.join(path.dirname(fileURLToPath(import.meta.url)), 'cli.js'), '{"op":"list"}', '--profile-dir', dir], { encoding: 'utf8' })
    assert.equal(cli.status, 0, cli.stderr)
    assert.equal(JSON.parse(cli.stdout).result.length, 2)
    assert.ok(JSON.parse(cli.stdout).result.some((entry) => entry.name === 'Test' && entry.profile.agents.builder.variant === 'low'))
    const bad = spawnSync(process.execPath, [path.join(path.dirname(fileURLToPath(import.meta.url)), 'cli.js'), '{"op":"oops"}', '--profile-dir', dir], { encoding: 'utf8' })
    assert.equal(bad.status, 1)
    assert.equal(JSON.parse(bad.stdout).ok, false)
    const slim = dispatch({ op: 'schema', team: 'oh-my-opencode-slim' })
    assert.equal(slim.agents.length, 9)
    assert.ok(dispatch({ op: 'schema', designer: true }).agents.includes('designer'))
  } finally { fs.rmSync(root, { recursive: true, force: true }) }
})
