--!strict
-- The dialog's screens: list → detail, and setup → editor → model picker. Nothing here reads a
-- service or yields; `init.luau` owns the state and the actions.

local ui = require("@opencode/ui")
local catalogModule = require("./catalog")
local model = require("./model")

local view = {}

export type Entry = { name: string, profile: any?, version: string?, error: string? }

export type Rosters = { legacy: { string }, designer: { string }, slim: { string }, efforts: { string } }

export type Source = "current" | "template" | "blank"

export type Setup = {
    team: string,
    designer: boolean,
    designerTouched: boolean,
    source: Source,
    template: string?,
}

export type State = {
    screen: "list" | "detail" | "setup" | "editor" | "picker",
    loading: boolean,
    loaded: boolean,
    listError: string?,
    entries: { Entry },
    rosters: Rosters?,
    selected: string?,
    setup: Setup,
    draft: model.Draft?,
    catalog: catalogModule.Catalog?,
    catalogLoading: boolean,
    catalogError: string?,
    target: string, -- the agent the picker chooses for, or "*" for all of them
    provider: string, -- the picker's provider filter, or "*"
    saving: boolean,
    confirming: boolean, -- Back was pressed once on unsaved edits
}

export type Actions = {
    refresh: () -> (),
    open: (name: string) -> (),
    list: () -> (),
    create: (template: string?) -> (),
    edit: (name: string) -> (),
    source: (source: Source) -> (),
    team: (team: string) -> (),
    designer: (on: boolean) -> (),
    template: (name: string) -> (),
    continue: () -> (),
    back: () -> (),
    resume: () -> (),
    discard: () -> (),
    pick: (agent: string) -> (),
    provider: (provider: string) -> (),
    choose: (id: string) -> (),
    chooseFirst: () -> (),
    variant: (agent: string, variant: string) -> (),
    save: () -> (),
    reload: () -> (),
    rename: () -> (),
    reloadCatalog: () -> (),
}

export type Env = { state: State, name: Editor, search: Editor, actions: Actions }

local PICKER_LIMIT = 150

local SCOPE = "Acá podés ver, crear y editar. Activar, renombrar y eliminar se hace con /team en la terminal."

local LABEL = table.freeze({ size = 12, weight = "medium" :: FontWeight, color = "text-weak" :: SemanticToken })
local HINT = table.freeze({ size = 12, color = "text-weak" :: SemanticToken, wrap = true })
local COLUMN = table.freeze({ size = 11, weight = "medium" :: FontWeight, color = "text-weaker" :: SemanticToken, noWrap = true })

local AGENT_W = 164
local VARIANT_W = 124

local function button(v: View, props: { [string]: any }, run: () -> ()): ui.Node
    local spec = table.clone(props) :: any
    spec.onPress = v:Handler(function()
        run()
    end)
    return ui.button(spec)
end

local function notice(key: string, tone: "info" | "warning" | "error", text: string, actions: { ui.Node }?): ui.Node
    local fill: SemanticToken = if tone == "error" then "status-danger-bg" elseif tone == "warning" then "status-warning-bg" else "status-info-bg"
    local ink: SemanticToken = if tone == "error" then "status-danger" elseif tone == "warning" then "status-warning" else "status-info"
    local children: { ui.Node } = {
        ui.icon(if tone == "info" then "info" else "warning", { size = 16, color = ink }),
        ui.text(text, { grow = 1, minW = 0, size = 12, wrap = true, color = "text-base" }),
    }
    for _, node in actions or {} do
        table.insert(children, node)
    end
    return ui.row({ key = key, w = "full", gap = 8, px = 10, py = 8, radius = 8, fill = fill, align = "center", role = if tone == "error" then "alert" else "status" }, children)
end

local function loading(key: string, text: string): ui.Node
    return ui.row({ key = key, w = "full", py = 16, gap = 8, align = "center", justify = "center", role = "status" }, {
        ui.loader({ size = 16 }),
        ui.text(text, { color = "text-weak" }),
    })
end

-- `focusReturn` names the control that led here: it takes the keyboard back when the screen leaves.
local function screen(key: string, title: string, description: string, top: { ui.Node }?, body: { ui.Node }, footer: { ui.Node }, focusReturn: string?): ui.Node
    local children: { ui.Node } = {
        ui.dialogHeader({ key = "team-header", title = title, description = description, closeLabel = "Cerrar", w = "full" }),
        ui.divider({ w = "full" }),
    }
    if top then
        table.insert(children, ui.col({ w = "full", px = 16, pt = 12, gap = 8 }, top))
    end
    table.insert(children, ui.col({ key = `team-body-{key}`, w = "full", grow = 1, shrink = true, minH = 0, scrollY = true, px = 16, py = 12, gap = 12 }, body))
    table.insert(children, ui.divider({ w = "full" }))
    table.insert(children, ui.row({ key = "team-footer", w = "full", px = 16, py = 12, gap = 8, align = "center" }, footer))
    -- The host merges a render's root into the dialog's own node: each screen sits one level in,
    -- so it really leaves (and returns focus) when another replaces it.
    return ui.col({ w = "full", h = "full" }, {
        ui.frame({ key = `team-screen-{key}`, direction = "col", w = "full", h = "full", focusReturn = focusReturn }, children),
    })
end

local function find(entries: { Entry }, name: string?): Entry?
    for _, entry in entries do
        if entry.name == name then
            return entry
        end
    end
    return nil
end

local function rosterOf(rosters: Rosters?, profile: any): { string }
    if rosters == nil then
        return {}
    end
    if model.teamOf(profile) == model.SLIM then
        return rosters.slim
    end
    return if profile.agents.designer ~= nil then rosters.designer else rosters.legacy
end

local function count(n: number, one: string, many: string): string
    return `{n} {if n == 1 then one else many}`
end

-- List -----------------------------------------------------------------------------------------

local function profileRow(env: Env, v: View, entry: Entry): ui.Node
    if entry.profile == nil then
        local raw = entry.error or "archivo inválido"
        -- The JSON parser answers in English; the bridge's own checks already read well.
        local why = if string.find(raw, "JSON", 1, true) then "el archivo no es JSON válido" else raw
        return ui.row({ key = `team-invalid-{entry.name}`, w = "full", px = 10, py = 8, gap = 10, align = "center", help = raw }, {
            ui.icon("warning", { size = 16, color = "status-danger" }),
            ui.col({ grow = 1, minW = 0, gap = 2 }, {
                ui.text(entry.name, { weight = "medium", color = "text-weak", truncate = true }),
                ui.text(`No se puede leer: {why}`, HINT),
            }),
        })
    end
    local profile = entry.profile :: any
    local roster = rosterOf(env.state.rosters, profile)
    local first = roster[1]
    local lead = if first then profile.agents[first] else nil
    local summary = count(#roster, "agente", "agentes")
    if lead then
        summary ..= ` · {first}: {lead.model} · {lead.variant}`
    end
    return ui.row({
        key = `team-profile-{entry.name}`,
        w = "full",
        px = 10,
        py = 8,
        gap = 10,
        align = "center",
        radius = 8,
        hover = "surface-hover",
        press = "surface-press",
        focusable = true,
        role = "button",
        label = `Ver el perfil {entry.name}, {model.teamLabel(model.teamOf(profile))}, {summary}`,
        onPress = v:Handler(function()
            env.actions.open(entry.name)
        end),
    }, {
        ui.col({ grow = 1, minW = 0, gap = 3 }, {
            ui.row({ gap = 8, align = "center" }, {
                ui.text(entry.name, { size = 13, weight = "semibold", color = "text-strong", noWrap = true }),
                ui.badge({ text = model.teamLabel(model.teamOf(profile)) }),
            }),
            ui.text(summary, { size = 12, color = "text-weak", truncate = true }),
        }),
        ui.icon("chevron-right", { size = 16, color = "icon-weak" }),
    })
end

local function listScreen(env: Env, v: View): ui.Node
    local state, actions = env.state, env.actions
    local body: { ui.Node } = {}
    local draft = state.draft
    if draft and draft.dirty then
        table.insert(body, notice("team-draft", "info", `Tenés cambios sin guardar en «{draft.name}».`, {
            button(v, { key = "team-discard", text = "Descartar", variant = "ghost", size = "small" }, actions.discard),
            button(v, { key = "team-resume", text = "Continuar", variant = "neutral", size = "small" }, actions.resume),
        }))
    end
    if state.listError then
        table.insert(body, notice("team-list-error", "error", `No se pudieron leer los perfiles. {state.listError}`, {
            button(v, { key = "team-retry", text = "Reintentar", variant = "neutral", size = "small", loading = state.loading }, actions.refresh),
        }))
    end
    if state.loading and not state.loaded and not state.listError then
        table.insert(body, loading("team-loading", "Cargando perfiles…"))
    elseif state.loaded and #state.entries == 0 and not state.listError then
        table.insert(body, ui.col({ key = "team-empty", w = "full", py = 40, gap = 8, align = "center" }, {
            ui.text("Todavía no hay perfiles", { size = 14, weight = "medium", color = "text-strong" }),
            ui.text("Un perfil define el modelo y la variante de cada agente.", { size = 12, color = "text-weak" }),
            button(v, { key = "team-create-first", text = "Crear el primer perfil", variant = "primary", mt = 8 }, function()
                actions.create(nil)
            end),
        }))
    elseif #state.entries > 0 then
        local rows: { ui.Node } = {}
        for _, entry in state.entries do
            table.insert(rows, profileRow(env, v, entry))
        end
        table.insert(body, ui.frame({ key = "team-profiles", w = "full", direction = "col", gap = 2, role = "list", label = "Perfiles guardados", focusGroup = true }, rows))
    end
    table.insert(body, ui.text(SCOPE, HINT, { key = "team-scope", px = 10 }))

    return screen("list", "Perfiles de equipo", "Compartidos con /team de la terminal", nil, body, {
        ui.text(if state.loaded then count(#state.entries, "perfil", "perfiles") else "", { size = 12, color = "text-weaker" }),
        ui.spacer(),
        button(v, { key = "team-refresh", text = "Actualizar", variant = "ghost", loading = state.loading and state.loaded }, actions.refresh),
        button(v, { key = "team-new", text = "Nuevo perfil", icon = "plus", variant = "primary", disabled = not state.loaded or state.rosters == nil }, function()
            actions.create(nil)
        end),
    })
end

-- Detail ---------------------------------------------------------------------------------------

local function columns(): ui.Node
    return ui.row({ w = "full", gap = 8, align = "center" }, {
        ui.text("Agente", COLUMN, { w = AGENT_W }),
        ui.text("Modelo", COLUMN, { grow = 1, minW = 0 }),
        ui.text("Variante (esfuerzo)", COLUMN, { w = VARIANT_W }),
    })
end

local function detailScreen(env: Env, v: View): ui.Node
    local state, actions = env.state, env.actions
    local entry = find(state.entries, state.selected)
    local back = button(v, { key = "team-back", text = "Volver", icon = "outline-arrow-left", variant = "ghost" }, actions.list)
    if entry == nil or entry.profile == nil then
        return screen("detail", "Perfil no disponible", "Compartidos con /team de la terminal", nil, {
            notice("team-gone", "warning", `El perfil «{state.selected or ""}» ya no está o no se puede leer.`),
        }, { back, ui.spacer() })
    end
    local profile = entry.profile :: any
    local roster = rosterOf(state.rosters, profile)
    local rows: { ui.Node } = { columns() }
    for _, agent in roster do
        local setting = profile.agents[agent]
        table.insert(rows, ui.divider({ w = "full" }))
        table.insert(rows, ui.row({ key = `team-detail-{agent}`, w = "full", gap = 8, align = "center", minH = 26 }, {
            ui.text(agent, { w = AGENT_W, size = 13, weight = "medium", color = "text-strong", truncate = true }),
            ui.text(setting.model, { grow = 1, minW = 0, size = 12, mono = true, truncate = true, selectable = true, help = setting.model }),
            ui.text(setting.variant, { w = VARIANT_W, size = 12, color = "text-weak" }),
        }))
    end
    local body: { ui.Node } = {
        ui.col({ key = "team-detail-table", w = "full", gap = 6 }, rows),
        ui.text(SCOPE, HINT),
    }
    return screen("detail", entry.name, `{model.teamLabel(model.teamOf(profile))} · {count(#roster, "agente", "agentes")}`, nil, body, {
        back,
        ui.spacer(),
        button(v, { key = "team-use-template", text = "Usar como base", variant = "neutral", disabled = state.rosters == nil }, function()
            actions.create(entry.name)
        end),
        button(v, { key = "team-edit", text = "Editar", variant = "primary", disabled = state.rosters == nil }, function()
            actions.edit(entry.name)
        end),
    }, `team-profile-{entry.name}`)
end

-- Setup ----------------------------------------------------------------------------------------

local function group(key: string, title: string, children: { ui.Node }): ui.Node
    local all: { ui.Node } = { ui.text(title, LABEL) }
    for _, child in children do
        table.insert(all, child)
    end
    return ui.col({ key = key, w = "full", gap = 6, role = "group", label = title }, all)
end

local function names(entries: { Entry }): { string }
    local out: { string } = {}
    for _, entry in entries do
        table.insert(out, entry.name)
    end
    return out
end

local function setupScreen(env: Env, v: View): ui.Node
    local state, actions = env.state, env.actions
    local setup = state.setup
    local name = env.name:Text()
    local wrong = model.nameError(name, names(state.entries))

    local templates: { UiSelectOption } = {}
    for _, entry in state.entries do
        if entry.profile ~= nil then
            table.insert(templates, { value = entry.name, label = entry.name })
        end
    end
    local template = find(state.entries, setup.template)
    local templateReady = template ~= nil and template.profile ~= nil

    local nameChildren: { ui.Node } = {
        ui.field({
            key = "team-name",
            editor = env.name,
            placeholder = "mi-perfil",
            label = "Nombre del perfil",
            invalid = wrong ~= nil,
            w = "full",
        }),
    }
    if wrong then
        table.insert(nameChildren, ui.text(wrong, { key = "team-name-error", size = 12, color = "status-danger", wrap = true, role = "alert" }))
    end

    local function source(value: Source, text: string, description: string, disabled: boolean?): ui.Node
        return ui.radio({
            key = `team-source-{value}`,
            text = text,
            description = description,
            checked = setup.source == value,
            disabled = disabled,
            onChange = v:Handler(function()
                actions.source(value)
            end),
        })
    end

    local starts: { ui.Node } = {
        source("current", "Configuración actual de tus agentes", "Como en la terminal: toma el modelo que usa hoy cada agente."),
        source("template", "Copiar un perfil guardado", if #templates > 0 then "Partí de uno existente y ajustalo." else "Todavía no hay un perfil para copiar.", #templates == 0),
        source("blank", "Elegir los modelos", "Empezá vacío. Podés aplicar un mismo modelo a todos."),
    }
    if setup.source == "template" then
        table.insert(starts, ui.select({
            key = "team-template",
            value = setup.template,
            placeholder = "Elegí un perfil",
            options = templates,
            label = "Perfil a copiar",
            w = 240,
            onChange = v:Handler(function(event)
                if event.value then
                    actions.template(event.value)
                end
            end),
        }))
    end

    local body: { ui.Node } = {
        group("team-name-group", "Nombre", nameChildren),
        group("team-source-group", "Punto de partida", starts),
    }

    if setup.source == "template" then
        if templateReady then
            local profile = (template :: Entry).profile :: any
            table.insert(body, ui.text(`El equipo se hereda del perfil: {model.teamLabel(model.teamOf(profile))}{if profile.agents.designer then ", con designer" else ""}.`, HINT, { key = "team-inherits" }))
        end
    else
        local function team(value: string, description: string): ui.Node
            return ui.radio({
                key = `team-team-{value}`,
                text = model.teamLabel(value),
                description = description,
                checked = setup.team == value,
                onChange = v:Handler(function()
                    actions.team(value)
                end),
            })
        end
        local teams: { ui.Node } = {
            team(model.LEGACY, "orchestrator, explore, builder y judge."),
            team(model.SLIM, "Los nueve agentes slim-*."),
        }
        if setup.team == model.LEGACY then
            table.insert(teams, ui.checkbox({
                key = "team-designer",
                text = "Incluir designer",
                checked = setup.designer,
                onChange = v:Handler(function(event)
                    actions.designer(event.checked == true)
                end),
            }))
        end
        table.insert(body, group("team-team-group", "Equipo", teams))
    end

    local currentReady = state.catalog ~= nil and state.catalog.agentsKnown
    if setup.source == "current" then
        if state.catalogLoading then
            table.insert(body, loading("team-setup-loading", "Leyendo la configuración actual…"))
        elseif state.catalogError or (state.catalog and not currentReady) then
            local why = state.catalogError or "El servidor no informó los agentes."
            table.insert(body, notice("team-setup-error", "error", `No se pudo leer la configuración actual. {why}`, {
                button(v, { key = "team-catalog-retry", text = "Reintentar", variant = "neutral", size = "small" }, actions.reloadCatalog),
            }))
        end
    end

    local ready = name ~= ""
        and wrong == nil
        and state.rosters ~= nil
        and (setup.source ~= "current" or currentReady)
        and (setup.source ~= "template" or templateReady)

    return screen("setup", "Nuevo perfil", "Nombre y punto de partida. Los modelos se revisan en el paso siguiente.", nil, body, {
        button(v, { key = "team-back", text = "Volver", icon = "outline-arrow-left", variant = "ghost" }, actions.list),
        ui.spacer(),
        button(v, { key = "team-continue", text = "Continuar", variant = "primary", disabled = not ready }, actions.continue),
    }, "team-new")
end

-- Editor ---------------------------------------------------------------------------------------

local function agentRow(env: Env, v: View, draft: model.Draft, agent: string): ui.Node
    local state, actions = env.state, env.actions
    local setting = draft.agents[agent] or {}
    local rosters = state.rosters :: Rosters
    local catalog = state.catalog
    local chosen = setting.model
    local entry = if catalog and chosen then catalog.byId[chosen] else nil
    local efforts = model.options(draft.team, agent, entry, rosters.efforts)
    local options: { UiSelectOption } = {}
    for _, effort in efforts do
        table.insert(options, { value = effort, label = effort })
    end
    -- A saved value still shows when the catalog can't list its model's variants.
    local current = setting.variant
    if current and not table.find(efforts, current) then
        table.insert(options, { value = current, label = current })
    end
    return ui.row({ key = `team-agent-{agent}`, w = "full", gap = 8, align = "center" }, {
        ui.text(agent, { w = AGENT_W, size = 13, weight = "medium", color = "text-strong", truncate = true }),
        button(v, {
            key = `team-model-{agent}`,
            text = chosen or "Elegir modelo…",
            label = `Modelo de {agent}: {chosen or "sin elegir"}`,
            help = chosen,
            variant = if chosen then "neutral" else "outline",
            grow = 1,
            shrink = true,
            minW = 0,
            disabled = catalog == nil or state.saving,
        }, function()
            actions.pick(agent)
        end),
        ui.select({
            key = `team-variant-{agent}`,
            w = VARIANT_W,
            value = current,
            placeholder = "Variante",
            options = options,
            label = `Variante de {agent}`,
            disabled = chosen == nil or #efforts == 0 or state.saving,
            onChange = v:Handler(function(event)
                if event.value then
                    actions.variant(agent, event.value)
                end
            end),
        }),
    })
end

local function editorScreen(env: Env, v: View): ui.Node
    local state, actions = env.state, env.actions
    local draft = state.draft
    local rosters = state.rosters
    if draft == nil or rosters == nil then
        return listScreen(env, v)
    end
    local creating = draft.mode == "create"
    local pending = model.pending(draft, rosters.efforts)

    local top: { ui.Node } = {}
    if draft.error then
        local retry: { ui.Node } = {}
        if not creating and string.find(draft.error, "cambió", 1, true) then
            table.insert(retry, button(v, { key = "team-reload", text = "Recargar perfil", variant = "neutral", size = "small", help = "Descarta tus cambios y lee el archivo actual" }, actions.reload))
        end
        if creating and string.find(draft.error, "ya existe", 1, true) then
            table.insert(retry, button(v, { key = "team-rename", text = "Cambiar nombre", variant = "neutral", size = "small" }, actions.rename))
        end
        table.insert(top, notice("team-save-error", "error", `No se guardó. {draft.error}`, retry))
    end
    if state.catalogLoading then
        table.insert(top, notice("team-catalog-loading", "info", "Leyendo el catálogo de modelos…"))
    elseif state.catalogError then
        table.insert(top, notice("team-catalog-error", "warning", `Sin catálogo no se pueden cambiar modelos. {state.catalogError}`, {
            button(v, { key = "team-catalog-retry", text = "Reintentar", variant = "neutral", size = "small" }, actions.reloadCatalog),
        }))
    end
    if draft.notice then
        table.insert(top, notice("team-draft-notice", "warning", draft.notice))
    end

    local rows: { ui.Node } = { columns() }
    for _, agent in draft.roster do
        table.insert(rows, agentRow(env, v, draft, agent))
    end

    local body: { ui.Node } = {
        ui.row({ w = "full", gap = 8, align = "center" }, {
            ui.text("Elegí modelo y variante de cada agente.", { grow = 1, minW = 0, size = 12, color = "text-weak" }),
            button(v, { key = "team-model-all", text = "Un modelo para todos", variant = "ghost", size = "small", disabled = state.catalog == nil or state.saving }, function()
                actions.pick("*")
            end),
        }),
        ui.col({ key = "team-agents", w = "full", gap = 6 }, rows),
        ui.text(
            if creating
                then "Guardar crea el perfil, no lo activa: activalo con /team en la terminal."
                else "Guardar cambia el perfil, no lo activa. No lo edites a la vez en la terminal.",
            HINT
        ),
    }

    local status = if #pending > 0
        then `Falta completar: {count(#pending, "agente", "agentes")}`
        elseif not creating and not draft.dirty then "Sin cambios"
        else "Listo para guardar"

    local confirm = state.confirming and not creating
    return screen(
        "editor",
        if creating then `Nuevo perfil · {draft.name}` else `Editar · {draft.name}`,
        `{model.teamLabel(draft.team)} · {draft.origin}`,
        if #top > 0 then top else nil,
        body,
        {
            button(v, {
                key = "team-back",
                text = if confirm then "Descartar cambios" else "Volver",
                icon = if confirm then nil else "outline-arrow-left",
                variant = if confirm then "danger" else "ghost",
                disabled = state.saving,
            }, actions.back),
            ui.spacer(),
            ui.text(status, { key = "team-status", size = 12, color = "text-weak", role = "status" }),
            button(v, {
                key = "team-save",
                text = if creating then "Crear perfil" else "Guardar cambios",
                variant = "primary",
                loading = state.saving,
                disabled = state.saving or #pending > 0 or (not creating and not draft.dirty),
            }, actions.save),
        }
    )
end

-- Model picker ---------------------------------------------------------------------------------

-- The models the picker offers for the current search, and whether the agent can take any at all.
function view.candidates(state: State, query: string): ({ model.CatalogModel }, number)
    local catalog, draft, rosters = state.catalog, state.draft, state.rosters
    local out: { model.CatalogModel } = {}
    local eligible = 0
    if catalog == nil or draft == nil or rosters == nil then
        return out, eligible
    end
    for _, entry in catalog.models do
        if state.target == "*" or #model.options(draft.team, state.target, entry, rosters.efforts) > 0 then
            eligible += 1
            if (state.provider == "*" or entry.provider == state.provider) and model.matches(entry, query) then
                table.insert(out, entry)
            end
        end
    end
    return out, eligible
end

local function pickerScreen(env: Env, v: View): ui.Node
    local state, actions = env.state, env.actions
    local catalog, draft = state.catalog, state.draft
    if catalog == nil or draft == nil then
        return editorScreen(env, v)
    end
    local all = state.target == "*"
    local query = env.search:Text()
    local found, eligible = view.candidates(state, query)
    local selected = if all then nil else (draft.agents[state.target] or {}).model

    local providers: { UiSelectOption } = { { value = "*", label = "Todos los proveedores" } }
    local seen: { [string]: boolean } = {}
    for _, entry in catalog.models do
        if not seen[entry.provider] then
            seen[entry.provider] = true
            table.insert(providers, { value = entry.provider, label = entry.providerName })
        end
    end

    local top: { ui.Node } = {
        ui.row({ w = "full", gap = 8, align = "center" }, {
            ui.field({
                key = "team-search",
                editor = env.search,
                placeholder = "Buscar modelo o proveedor",
                label = "Buscar modelo",
                icon = "magnifying-glass",
                grow = 1,
                minW = 0,
                keys = { "Escape" },
                focusDown = "team-models",
            }),
            ui.select({
                key = "team-provider",
                w = 200,
                value = state.provider,
                options = providers,
                label = "Proveedor",
                onChange = v:Handler(function(event)
                    if event.value then
                        actions.provider(event.value)
                    end
                end),
            }),
        }),
    }

    local body: { ui.Node } = {}
    if eligible == 0 then
        table.insert(body, notice("team-no-variants", "warning", if catalog.variantsKnown
            then `Ningún modelo del catálogo ofrece una variante válida para {state.target}.`
            else `El catálogo no confirma variantes, y {state.target} las necesita.`, {
            button(v, { key = "team-catalog-retry", text = "Reintentar", variant = "neutral", size = "small", loading = state.catalogLoading }, actions.reloadCatalog),
        }))
    elseif #found == 0 then
        table.insert(body, ui.col({ key = "team-no-match", w = "full", py = 32, align = "center" }, {
            ui.text("Ningún modelo coincide con la búsqueda.", { color = "text-weak" }),
        }))
    else
        local rows: { ui.Node } = {}
        for index, entry in found do
            if index > PICKER_LIMIT then
                break
            end
            local variants = if #entry.variants > 0 then table.concat(entry.variants, " · ") else ""
            local cells: { ui.Node } = {
                ui.col({ grow = 1, minW = 0, gap = 1 }, {
                    ui.text(entry.name, { size = 13, color = "text-strong", truncate = true }),
                    ui.text(entry.id, { size = 11, mono = true, color = "text-weak", truncate = true }),
                }),
                ui.text(variants, { size = 11, color = "text-weaker", maxW = 220, truncate = true }),
            }
            if selected == entry.id then
                table.insert(cells, ui.icon("check", { size = 16, color = "accent" }))
            end
            table.insert(rows, ui.row({
                key = `team-pick-{entry.id}`,
                w = "full",
                px = 10,
                py = 6,
                gap = 10,
                align = "center",
                radius = 6,
                hover = "surface-hover",
                press = "surface-press",
                selected = selected == entry.id,
                focusable = true,
                role = "button",
                label = `{entry.name}, {entry.id}`,
                onPress = v:Handler(function()
                    actions.choose(entry.id)
                end),
            }, cells))
        end
        table.insert(body, ui.frame({ key = "team-models", w = "full", direction = "col", gap = 1, role = "list", label = "Modelos", focusGroup = true }, rows))
    end
    if catalog.hidden > 0 then
        table.insert(body, ui.text(`{count(catalog.hidden, "modelo oculto", "modelos ocultos")}: su id no es compatible con los perfiles.`, HINT))
    end

    local total = if #found > PICKER_LIMIT
        then `{PICKER_LIMIT} de {#found}: escribí para acotar`
        else count(#found, "modelo", "modelos")

    return screen(
        "picker",
        if all then "Un modelo para todos" else `Modelo para {state.target}`,
        if not all and model.bound(draft.team, state.target)
            then "Solo modelos con variantes confirmadas por el catálogo."
            else "Después podés ajustar la variante.",
        top,
        body,
        {
            button(v, { key = "team-back", text = "Volver", icon = "outline-arrow-left", variant = "ghost" }, actions.back),
            ui.spacer(),
            ui.text(total, { key = "team-total", size = 12, color = "text-weaker" }),
        },
        if all then "team-model-all" else `team-model-{state.target}`
    )
end

function view.render(env: Env, v: View): ui.Node
    local current = env.state.screen
    if current == "detail" then
        return detailScreen(env, v)
    elseif current == "setup" then
        return setupScreen(env, v)
    elseif current == "editor" then
        return editorScreen(env, v)
    elseif current == "picker" then
        return pickerScreen(env, v)
    end
    return listScreen(env, v)
end

return view
