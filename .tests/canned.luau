--!strict
-- Test only: stands in for the Server service with answers shaped as the real `/api/model` and
-- `/api/agent` ones.
local FAIL = false

local function model(provider: string, id: string, name: string, variants: { string }, extra: { [string]: any }?): any
    local list: { any } = {}
    for _, v in variants do
        table.insert(list, { id = v, settings = {} })
    end
    local out: { [string]: any } = { id = id, modelID = id, providerID = provider, name = name, variants = list, status = "active", enabled = true }
    for k, v in extra or {} do
        out[k] = v
    end
    return out
end

local MODELS = {
    model("anthropic", "claude-opus-5-5", "Claude Opus 5.5", { "low", "medium", "high" }),
    model("openai", "gpt-6-astra", "GPT-6 Astra", { "minimal", "low", "high", "xhigh" }),
    model("opencode-go", "flash", "Go Flash", { "high", "max" }),
    model("xai", "novar", "Sin Variantes", {}),
    model("xai", "apagado", "Apagado", { "high" }, { enabled = false }),
    model("xai", "viejo", "Viejo", { "high" }, { status = "deprecated" }),
    model("openrouter", "algo:free", "Con dos puntos", { "high" }),
}

local function agent(id: string, provider: string, name: string, variant: string?): any
    return { id = id, name = id, model = { id = name, providerID = provider, variant = variant } }
end

local AGENTS = {
    agent("orchestrator", "openai", "gpt-6-astra", "xhigh"),
    agent("explore", "opencode-go", "flash", "default"),
    agent("builder", "anthropic", "claude-opus-5-5", "high"),
    { id = "judge", name = "judge" },
    agent("designer", "anthropic", "claude-opus-5-5", nil),
}

return {
    IsLive = function(_: any): boolean
        return true
    end,
    IsLocal = function(_: any): boolean
        return true
    end,
    EncodeUri = function(_: any, text: string): string
        return text
    end,
    RequestAsync = function(_: any, _method: string, path: string): any
        task.wait(0.15)
        if FAIL then
            return { ok = false, status = 500, text = "", error = nil }
        end
        local data: any = if string.find(path, "/api/model", 1, true) then MODELS else AGENTS
        return { ok = true, status = 200, text = "", json = { location = {}, data = data } }
    end,
}
