--!strict
-- The model and agent catalog, read only. Profiles are files on this machine shared with the
-- terminal, so a window on a remote server reads the app's own server (`local:`) instead.

local model = require("./model")

local catalog = {}

export type Current = { model: string, variant: string? }

export type Catalog = {
    models: { model.CatalogModel },
    byId: { [string]: model.CatalogModel },
    agents: { [string]: Current }, -- each agent's model as configured now
    agentsKnown: boolean, -- false when the server didn't list its agents
    hidden: number, -- models whose id a profile can't hold
    variantsKnown: boolean,
}

export type Services = { Server: ServerService, Composer: ComposerService, Models: ModelsService }

local function listOf(body: any): { any }?
    if type(body) ~= "table" then
        return nil
    end
    local list = if type(body.data) == "table" then body.data else body
    return list
end

local function variantIds(raw: any): { string }
    local out: { string } = {}
    if type(raw) ~= "table" then
        return out
    end
    for key, item in raw do
        local id = if type(item) == "string"
            then item
            elseif type(item) == "table" and type(item.id) == "string" then item.id
            elseif type(key) == "string" then key
            else nil
        if id ~= nil then
            table.insert(out, id)
        end
    end
    return out
end

local function currentOf(agent: any): Current?
    local raw = agent.model
    if type(raw) == "string" then
        local id, variant = string.match(raw, "^(.-)#([^#]*)$")
        return { model = id or raw, variant = variant }
    end
    if type(raw) ~= "table" then
        return nil
    end
    local name = raw.id or raw.model or raw.modelID
    if type(raw.providerID) ~= "string" or type(name) ~= "string" then
        return nil
    end
    return { model = `{raw.providerID}/{name}`, variant = raw.variant }
end

-- Yields. Returns the catalog, or why there is none to choose from.
function catalog.load(services: Services): (Catalog?, string?)
    local Server = services.Server
    -- An offline window has nothing to ask: only the app's own model list.
    local live = Server:IsLive()
    local here = not live or Server:IsLocal()
    local prefix = if here then "" else "local:"
    local directory = if here then services.Composer:Directory() else ""
    local query = if directory ~= "" then `?location%5Bdirectory%5D={Server:EncodeUri(directory)}` else ""

    local providerNames: { [string]: string } = {}
    local hostEntries = if here then services.Models:List() else {}
    for _, entry in hostEntries do
        if entry.providerName ~= nil then
            providerNames[entry.providerId] = entry.providerName
        end
    end

    local result: Catalog = { models = {}, byId = {}, agents = {}, agentsKnown = false, hidden = 0, variantsKnown = true }
    local function add(provider: any, id: any, name: any, variants: { string })
        if type(provider) ~= "string" or type(id) ~= "string" then
            return
        end
        local full = `{provider}/{id}`
        if result.byId[full] then
            return
        end
        if not model.validModelId(full) then
            result.hidden += 1
            return
        end
        local entry: model.CatalogModel = {
            id = full,
            provider = provider,
            providerName = providerNames[provider] or provider,
            name = if type(name) == "string" and name ~= "" then name else id,
            variants = variants,
        }
        result.byId[full] = entry
        table.insert(result.models, entry)
    end

    local function read(path: string): ServerResponse
        if not live then
            return { ok = false, status = 0, text = "", error = "sin conexión" }
        end
        return Server:RequestAsync("GET", `{prefix}{path}{query}`)
    end

    local response = read("/api/model")
    local listed = if response.ok then listOf(response.json) else nil
    if listed ~= nil then
        for _, item in listed do
            if type(item) == "table" and item.enabled ~= false and item.status ~= "deprecated" then
                add(item.providerID, item.id, item.name, variantIds(item.variants))
            end
        end
    end
    if #result.models == 0 then
        -- The app's own list names the models but not their variants.
        result.variantsKnown = false
        for _, entry in hostEntries do
            add(entry.providerId, entry.modelId, entry.name, {})
        end
    end
    if #result.models == 0 then
        local why = response.error or (if response.status > 0 then `HTTP {response.status}` else "sin respuesta")
        return nil, `El servidor no entregó modelos ({why}).`
    end
    table.sort(result.models, function(a: model.CatalogModel, b: model.CatalogModel): boolean
        if a.providerName ~= b.providerName then
            return string.lower(a.providerName) < string.lower(b.providerName)
        end
        return a.id < b.id
    end)

    local agents = read("/api/agent")
    local agentList = if agents.ok then listOf(agents.json) else nil
    if agentList ~= nil then
        result.agentsKnown = true
        for _, agent in agentList do
            if type(agent) == "table" then
                local id = agent.id or agent.name
                local current = currentOf(agent)
                if type(id) == "string" and current ~= nil then
                    result.agents[id] = current
                end
            end
        end
    end
    return result, nil
end

return catalog
