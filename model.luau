--!strict
-- Pure rules, mirroring the terminal's /team (`tui.js`) and the bridge's validation. The bridge
-- stays the authority: these only keep the form from offering what it would reject.

local model = {}

model.LEGACY = "legacy"
model.SLIM = "oh-my-opencode-slim"

export type Setting = { model: string?, variant: string? }

export type CatalogModel = {
    id: string, -- "provider/model"
    provider: string,
    providerName: string,
    name: string,
    variants: { string },
}

export type Draft = {
    mode: "create" | "edit",
    name: string,
    team: string,
    roster: { string },
    agents: { [string]: Setting },
    version: string?,
    origin: string, -- where its values came from, for the header
    signature: string, -- the setup choices that built it
    dirty: boolean,
    notice: string?,
    error: string?,
}

local RESERVED: { [string]: boolean } = { con = true, prn = true, aux = true, nul = true, create = true }
for n = 1, 9 do
    RESERVED["com" .. n] = true
    RESERVED["lpt" .. n] = true
end

function model.teamLabel(team: string): string
    return if team == model.SLIM then "OH-MY-OPENCODE-SLIM" else "FULL CHATGIPITI"
end

function model.teamOf(profile: any): string
    return if profile.team == model.SLIM then model.SLIM else model.LEGACY
end

-- Why `name` can't be a new profile; nil when it can. An empty name is simply not ready.
function model.nameError(name: string, taken: { string }): string?
    if name == "" then
        return nil
    end
    if not string.match(name, "^[A-Za-z0-9][A-Za-z0-9_-]*$") then
        return "Usá letras sin tilde, números, guion o guion bajo. Empezá con letra o número."
    end
    if #name > 64 then
        return "Usá 64 caracteres como máximo."
    end
    local lower = string.lower(name)
    if RESERVED[lower] then
        return "Ese nombre está reservado."
    end
    for _, other in taken do
        if string.lower(other) == lower then
            return `Ya existe un perfil llamado {other}.`
        end
    end
    return nil
end

function model.validModelId(id: string): boolean
    return string.match(id, "^[%w_%.%-]+/[%w_%./%-]+$") ~= nil
end

-- As the terminal: slim agents and the designer only take the efforts their model lists.
function model.bound(team: string, agent: string): boolean
    return team == model.SLIM or agent == "designer"
end

function model.options(team: string, agent: string, entry: CatalogModel?, efforts: { string }): { string }
    if not model.bound(team, agent) then
        return efforts
    end
    local out: { string } = {}
    if entry == nil then
        return out
    end
    for _, effort in efforts do
        if table.find(entry.variants, effort) then
            table.insert(out, effort)
        end
    end
    return out
end

function model.defaultVariant(team: string, agent: string, options: { string }, previous: string?): string?
    if previous ~= nil and table.find(options, previous) then
        return previous
    end
    if not model.bound(team, agent) then
        return "medium"
    end
    if table.find(options, "high") then
        return "high"
    end
    return options[1]
end

function model.complete(setting: Setting?, efforts: { string }): boolean
    if setting == nil then
        return false
    end
    local id, variant = setting.model, setting.variant
    return id ~= nil and model.validModelId(id) and variant ~= nil and table.find(efforts, variant) ~= nil
end

function model.pending(draft: Draft, efforts: { string }): { string }
    local out: { string } = {}
    for _, agent in draft.roster do
        if not model.complete(draft.agents[agent], efforts) then
            table.insert(out, agent)
        end
    end
    return out
end

-- The profile exactly as the terminal writes it.
function model.profile(draft: Draft): { [string]: any }
    local agents: { [string]: any } = {}
    for _, agent in draft.roster do
        local setting = draft.agents[agent]
        agents[agent] = { model = setting.model, variant = setting.variant }
    end
    local profile: { [string]: any } = { agents = agents }
    if draft.team == model.SLIM then
        profile.team = model.SLIM
    end
    return profile
end

-- Every word of `query` somewhere in the model's id, name or provider.
function model.matches(entry: CatalogModel, query: string): boolean
    local haystack = string.lower(`{entry.id} {entry.name} {entry.providerName}`)
    for word in string.gmatch(string.lower(query), "%S+") do
        if not string.find(haystack, word, 1, true) then
            return false
        end
    end
    return true
end

return model
