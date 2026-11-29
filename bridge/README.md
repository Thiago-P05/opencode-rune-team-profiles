# Bridge de perfiles

El puente vendorizado usa `./sdd.js` y módulos estándar de Node; no requiere
la instalación original de Team-Profiles. Invocalo pasando argumentos separados,
sin interpolar entrada en un shell:

`node bridge/cli.js '{"op":"list"}' --profile-dir <fixture>`

Sin `--profile-dir` utiliza `~/.config/opencode/full-chatgipiti-profiles`.
La opción de directorio solo debe recibir rutas confiables. La respuesta stdout
es JSON `{ok,result}` o `{ok:false,error}`; errores terminan con código 1.
Operaciones: `schema`, `list`, `get`, `create`, `update`. La actualización
requiere la versión SHA-256 que devolvió la lectura. No activa perfiles.

La creación usa hard links exclusivos; update usa archivo temporal y rename.
El bloqueo solo serializa escrituras de este bridge, no las de la TUI.
No edites un perfil simultáneamente en ambos. Un crash puede dejar temporales
o `.rune-bridge-write.lock`; inspeccionalos antes de limpiar.

Pruebas aisladas: `node --test bridge/profiles.test.js`.
