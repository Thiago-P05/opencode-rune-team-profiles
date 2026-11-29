import { dispatch } from './profiles.js'

// One JSON argument; directory override is exclusively for trusted callers/tests.
try {
  if (process.argv.length !== 3 && process.argv.length !== 5) throw new Error('Uso: node cli.js JSON [--profile-dir directorio]')
  if (process.argv.length === 5 && process.argv[3] !== '--profile-dir') throw new Error('Opción desconocida')
  const result = dispatch(JSON.parse(process.argv[2]), process.argv[4])
  process.stdout.write(JSON.stringify({ ok: true, result }) + '\n')
} catch (error) {
  process.stdout.write(JSON.stringify({ ok: false, error: error instanceof Error ? error.message : String(error) }) + '\n')
  process.exitCode = 1
}
