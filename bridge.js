// Talks to the Node profile bridge: an argument vector, never a shell, one JSON request in and one
// JSON answer out. Every call returns a Promise of [result, why].

const config = require("./config");

const TIMEOUT_SECONDS = 15;

// Rune does not expose the plugin's filesystem path. Use the documented dev override location,
// or an explicit pluginDir; append the bridge path using Node without invoking a shell.
const LOCATE = "(()=>{const p=require('path'),h=require('os').homedir(),e=process.env;const root=process.argv[1]||(process.platform==='win32'?p.join(e.APPDATA||p.join(h,'AppData','Roaming'),'rune-opencode','plugins-override','opencode-rune-team-profiles'):process.platform==='darwin'?p.join(h,'Library','Application Support','rune-opencode','plugins-override','opencode-rune-team-profiles'):p.join(e.XDG_CONFIG_HOME||p.join(h,'.config'),'rune-opencode','plugins-override','opencode-rune-team-profiles'));return p.join(root,'bridge','cli.js')})()";

function firstLine(text) {
    const match = String(text == null ? "" : text).match(/^\s*([^\r\n]*)/);
    return match ? match[1] : "";
}

function processError(out) {
    if (out.timedOut) return `Node no respondió en ${TIMEOUT_SECONDS} segundos.`;
    if (out.error != null) {
        return `No se pudo ejecutar Node.js. Verificá que esté instalado y en el PATH. (${out.error})`;
    }
    return null;
}

// The bridge writes its messages in Spanish; these are the file system's own.
function friendly(message) {
    if (message.includes(".rune-bridge-write.lock")) {
        return "Hay otro guardado en curso o quedó un bloqueo huérfano: revisá .rune-bridge-write.lock en la carpeta de perfiles.";
    }
    if (message.includes("ENOENT")) return "El perfil ya no existe en disco. Actualizá la lista.";
    if (message.includes("EEXIST")) return "El perfil ya existe";
    return message;
}

function create(Process) {
    const node = config.node || "node";
    let cli = config.bridge || null;

    async function locate() {
        if (cli != null) return [cli, null];
        const out = await Process.RunAsync({
            program: node,
            args: ["-p", LOCATE, config.pluginDir || ""],
            timeout: TIMEOUT_SECONDS,
            encoding: "utf8",
        });
        const path = firstLine(out.stdout);
        if (!out.ok || path === "") {
            return [null, processError(out) || `No se pudo ubicar el puente de perfiles: ${firstLine(out.stderr)}`];
        }
        cli = path;
        return [path, null];
    }

    return async function request(payload) {
        const [path, missing] = await locate();
        if (path == null) return [null, missing];
        const args = [path, JSON.stringify(payload)];
        if (config.profileDir != null) args.push("--profile-dir", config.profileDir);
        const out = await Process.RunAsync({
            program: node,
            args,
            timeout: TIMEOUT_SECONDS,
            encoding: "utf8",
        });
        const failed = processError(out);
        if (failed != null) return [null, failed];
        let answer = null;
        try {
            answer = JSON.parse(out.stdout);
        } catch (error) {
            answer = null;
        }
        if (answer == null || typeof answer !== "object" || Array.isArray(answer)) {
            if (String(out.stderr).includes("Cannot find module")) {
                return [null, `No se encontró el puente de perfiles en ${path}`];
            }
            return [null, `El puente respondió algo inesperado. ${firstLine(out.stderr)}`];
        }
        if (answer.ok !== true) {
            return [null, friendly(String(answer.error || "El puente rechazó el pedido."))];
        }
        return [answer.result, null];
    };
}

module.exports = { create, TIMEOUT_SECONDS };
