# Team Profiles para OpenCode Rune

`/team` abre un diálogo nativo de Rune para ver, crear y editar perfiles de agentes compartidos con Team-Profiles de la terminal. Permite partir de la configuración actual, de otro perfil o desde cero. Guardar un perfil no lo activa.

## Repos de la familia

| Superficie | Perfiles de agentes | Memoria (Engram) | Datos de agentes |
|---|---|---|---|
| OpenCode Rune (app) | [opencode-rune-team-profiles](https://github.com/Thiago-P05/opencode-rune-team-profiles) | [opencode-rune-engram-memory](https://github.com/Thiago-P05/opencode-rune-engram-memory) | — |
| OpenCode terminal (CLI/TUI) | [opencode-team-profiles](https://github.com/Thiago-P05/opencode-team-profiles) | [opencode-engram-memory](https://github.com/Thiago-P05/opencode-engram-memory) | [opencode-agent-definitions](https://github.com/Thiago-P05/opencode-agent-definitions) |

Cada plugin es independiente: instalá solo el de la superficie que uses.


**No hace:** activar, renombrar o eliminar perfiles, ni indicar cuál está activo. Esas operaciones siguen en `/team` de la terminal. El catálogo de modelos y agentes proviene del servidor local de OpenCode; el plugin no instala los agentes.

## Capturas

| Perfiles | Detalle |
|---|---|
| ![Lista de perfiles compartidos](docs/images/team-list.png) | ![Detalle de un perfil](docs/images/team-detail.png) |

## Requisitos

- OpenCode Rune compatible con el contrato de plugin indicado en `plugin.toml`.
- Node.js 20 o posterior disponible como `node` en el PATH de Rune.
- Probado en Windows con Rune dev; macOS, Linux y otros canales no están verificados.

## Instalación manual

Copiá **la carpeta completa de este repositorio**, sin renombrarla, a la carpeta de overrides de Rune dev:

| Sistema | Destino completo |
|---|---|
| Windows | `%APPDATA%\rune-opencode\plugins-override\opencode-rune-team-profiles` |
| macOS | `~/Library/Application Support/rune-opencode/plugins-override/opencode-rune-team-profiles` |
| Linux | `${XDG_CONFIG_HOME:-~/.config}/rune-opencode/plugins-override/opencode-rune-team-profiles` |

Verificá que `plugin.toml` y la carpeta `bridge/` estén directamente dentro del destino, no en una carpeta anidada. Si ya tenés otra copia con id `team-profiles-rune`, evitá habilitar ambas: consultá antes de reemplazar o deshabilitar la anterior. Cerrá y reiniciá Rune; cuando pregunte **Enable plugin "Team Profiles"?**, aceptá solo si confiás en el código. Un agente nunca debe aprobar ese diálogo por vos. Abrí `/team`.

**Confianza y puente:** en el código upstream de Rune revisado (antes de esta versión), el hash que protege el prompt de confianza incluía los archivos de la mitad del plugin y el manifiesto, pero excluía los `.js` del bridge. Modificar `bridge/*.js` podría no disparar un nuevo aviso. Revisá y protegé estos archivos por separado; este comportamiento no se verificó en la build dev-555 que carga el plugin en JavaScript. El bridge se ejecuta localmente con los permisos del usuario.

## Rutas y configuración

Por defecto los perfiles están en `~/.config/opencode/full-chatgipiti-profiles`, compartidos con la TUI de Team-Profiles, incluso en Windows. `config.js` permite cambiar `node`, `profileDir`, `pluginDir` (carpeta absoluta del plugin) o `bridge` (ruta absoluta a `cli.js`, tiene prioridad). Usá barras `/` en las rutas (o escapá las barras invertidas de Windows). Rune carga solo `init.js` y sus módulos `.js`; la implementación anterior en Luau queda en `legacy-luau/` y no se ejecuta. Editar configuración puede requerir volver a habilitar el plugin.

La API de Rune consultada no expone una ruta absoluta de la carpeta propia: `require()` resuelve módulos, no rutas para procesos. El plugin invoca `node -p` sin shell para construir `bridge/cli.js` bajo el destino dev de la tabla. Por eso la carpeta debe llamarse exactamente `opencode-rune-team-profiles`. Si usás otro nombre, `--plugin-dir`, un destino personalizado o un canal con otra carpeta (por ejemplo stable, beta, debug o PR), configurá `pluginDir` o `bridge` con la ruta absoluta correspondiente; no se detecta automáticamente el canal. En Linux se respeta `XDG_CONFIG_HOME`. Este fallback no requiere Team-Profiles instalado ni su código privado.

## Privacidad y concurrencia

El bridge lee y escribe los JSON del directorio de perfiles configurado. Para guardar también crea temporalmente archivos auxiliares y un directorio de bloqueo allí; no modifica la configuración ni los archivos de agentes, y no activa perfiles. El diálogo consulta el catálogo local de modelos y agentes al servidor de OpenCode. No envía perfiles por red por sí mismo.

La TUI no comparte el bloqueo del bridge: no edites el mismo perfil en ambos a la vez. Un cierre inesperado puede dejar `.rune-bridge-write.lock` o un archivo temporal; inspeccionalos antes de quitarlos.

## Pruebas

```sh
node --test bridge/profiles.test.js
node .tests/flows.js /ruta/a/fixture.json slash current edit
```

El arnés necesita el ejecutable Rune dev y el `fixture.json` del repositorio upstream. En Windows busca `%LOCALAPPDATA%\Programs\OpenCode Rune\opencode-desktop.exe`; en otros sistemas definí `RUNE_EXE`. Cada ejecución crea un directorio temporal nuevo, con `RUNE_DIRS_ROOT`, `TEMP` y `TMP` aislados, usa un servidor de catálogo simulado y escribe solo perfiles de prueba. `--plugin-dir` evita el prompt únicamente en esa copia temporal.

La comprobación de los perfiles reales es **solo lectura y opt-in**, separada:
```sh
node .tests/flows.js /ruta/a/fixture.json real
```
Compara hashes antes y después; nunca la combines con modificaciones concurrentes de perfiles.

## Desinstalación

Deshabilitá el plugin en Settings › Extensions › Plugins o eliminá únicamente la carpeta instalada y reiniciá Rune. Los perfiles existentes permanecen en su directorio.
