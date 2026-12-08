--!strict
-- Talks to the Node profile bridge: an argument vector, never a shell, one JSON request in and one
-- JSON answer out. Every call yields.

local config = require("./config")
local json = require("./json")

local bridge = {}

local TIMEOUT_SECONDS = 15

-- Rune does not expose the plugin's filesystem path. Use the documented dev override location,
-- or an explicit pluginDir; append the bridge path using Node without invoking a shell.
local LOCATE = "(()=>{const p=require('path'),h=require('os').homedir(),e=process.env;const root=process.argv[1]||(process.platform==='win32'?p.join(e.APPDATA||p.join(h,'AppData','Roaming'),'rune-opencode','plugins-override','opencode-rune-team-profiles'):process.platform==='darwin'?p.join(h,'Library','Application Support','rune-opencode','plugins-override','opencode-rune-team-profiles'):p.join(e.XDG_CONFIG_HOME||p.join(h,'.config'),'rune-opencode','plugins-override','opencode-rune-team-profiles'));return p.join(root,'bridge','cli.js')})()"

export type Request = (request: { [string]: any }) -> (any, string?)

local function firstLine(text: string): string
    return string.match(text, "^%s*([^\r\n]*)") or ""
end

local function processError(out: ProcessOutput): string?
    if out.timedOut then
        return `Node no respondió en {TIMEOUT_SECONDS} segundos.`
    end
    if out.error ~= nil then
        return `No se pudo ejecutar Node.js. Verificá que esté instalado y en el PATH. ({out.error})`
    end
    return nil
end

-- The bridge writes its messages in Spanish; these are the file system's own.
local function friendly(message: string): string
    if string.find(message, ".rune-bridge-write.lock", 1, true) then
        return "Hay otro guardado en curso o quedó un bloqueo huérfano: revisá .rune-bridge-write.lock en la carpeta de perfiles."
    end
    if string.find(message, "ENOENT", 1, true) then
        return "El perfil ya no existe en disco. Actualizá la lista."
    end
    if string.find(message, "EEXIST", 1, true) then
        return "El perfil ya existe"
    end
    return message
end

function bridge.new(Process: ProcessService): Request
    local node = config.node or "node"
    local cli: string? = config.bridge

    local function locate(): (string?, string?)
        if cli ~= nil then
            return cli, nil
        end
        local out = Process:RunAsync({
            program = node,
            args = { "-p", LOCATE, config.pluginDir or "" },
            timeout = TIMEOUT_SECONDS,
            encoding = "utf8",
        })
        local path = firstLine(out.stdout)
        if not out.ok or path == "" then
            return nil, processError(out) or `No se pudo ubicar el puente de perfiles: {firstLine(out.stderr)}`
        end
        cli = path
        return path, nil
    end

    return function(request: { [string]: any }): (any, string?)
        local path, missing = locate()
        if path == nil then
            return nil, missing
        end
        local args = { path, json.encode(request) }
        local fixture = config.profileDir
        if fixture ~= nil then
            table.insert(args, "--profile-dir")
            table.insert(args, fixture)
        end
        local out = Process:RunAsync({
            program = node,
            args = args,
            timeout = TIMEOUT_SECONDS,
            encoding = "utf8",
        })
        local failed = processError(out)
        if failed ~= nil then
            return nil, failed
        end
        local ok, answer = pcall(json.decode, out.stdout)
        if not ok or type(answer) ~= "table" then
            if string.find(out.stderr, "Cannot find module", 1, true) then
                return nil, `No se encontró el puente de perfiles en {path}`
            end
            return nil, `El puente respondió algo inesperado. {firstLine(out.stderr)}`
        end
        if answer.ok ~= true then
            return nil, friendly(tostring(answer.error or "El puente rechazó el pedido."))
        end
        return answer.result, nil
    end
end

return bridge
