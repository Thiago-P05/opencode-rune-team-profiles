--!strict
-- `/team`: the agent profiles the terminal's /team keeps, listed, created and edited in a native
-- dialog. Profiles are read and written only through the Node bridge; nothing here activates one.

local plugin = require("@opencode/plugin")
local bridge = require("@self/bridge")
local catalog = require("@self/catalog")
local model = require("@self/model")
local view = require("@self/view")

local DIALOG = "team"

return plugin.defineWindow(function(ctx)
    local Dialog = ctx:GetService("Dialog")
    local Toast = ctx:GetService("Toast")
    local services: catalog.Services = {
        Server = ctx:GetService("Server"),
        Composer = ctx:GetService("Composer"),
        Models = ctx:GetService("Models"),
    }
    local request = bridge.new(ctx:GetService("Process"))

    local changed = ctx:CreateSignal()
    local nameEditor = ctx:CreateEditor("")
    local searchEditor = ctx:CreateEditor("")

    local state: view.State = {
        screen = "list",
        loading = false,
        loaded = false,
        listError = nil,
        entries = {},
        rosters = nil,
        selected = nil,
        setup = { team = model.LEGACY, designer = false, designerTouched = false, source = "current", template = nil },
        draft = nil,
        catalog = nil,
        catalogLoading = false,
        catalogError = nil,
        target = "*",
        provider = "*",
        saving = false,
        confirming = false,
    }
    -- Each load takes a number: an older answer never overwrites a newer one.
    local listAttempt = 0
    local catalogAttempt = 0

    local function redraw()
        changed:Fire()
    end

    local function show(screen: any)
        state.screen = screen
        state.confirming = false
        redraw()
    end

    local function focus(editor: Editor)
        -- The field exists from the frame after its screen shows.
        task.spawn(function()
            task.wait()
            if Dialog:IsOpen(DIALOG) then
                editor:Focus()
            end
        end)
    end

    local function entryNamed(name: string?): view.Entry?
        for _, entry in state.entries do
            if entry.name == name then
                return entry
            end
        end
        return nil
    end

    local function put(saved: view.Entry)
        for index, entry in state.entries do
            if entry.name == saved.name then
                state.entries[index] = saved
                return
            end
        end
        table.insert(state.entries, saved)
        table.sort(state.entries, function(a: view.Entry, b: view.Entry): boolean
            return string.lower(a.name) < string.lower(b.name)
        end)
    end

    -- Yields. The rosters and efforts come from the bridge, so they follow the terminal's.
    local function readRosters(): (view.Rosters?, string?)
        local legacy, first = request({ op = "schema" })
        if first then
            return nil, first
        end
        local designer, second = request({ op = "schema", designer = true })
        if second then
            return nil, second
        end
        local slim, third = request({ op = "schema", team = model.SLIM })
        if third then
            return nil, third
        end
        return { legacy = legacy.agents, designer = designer.agents, slim = slim.agents, efforts = legacy.efforts }, nil
    end

    local function refresh()
        listAttempt += 1
        local attempt = listAttempt
        state.loading = true
        state.listError = nil
        redraw()
        task.spawn(function()
            local rosters, failed = state.rosters, nil :: string?
            if rosters == nil then
                rosters, failed = readRosters()
            end
            local entries: any = nil
            if not failed then
                entries, failed = request({ op = "list" })
            end
            if attempt ~= listAttempt then
                return
            end
            state.rosters = rosters
            state.loading = false
            if failed then
                state.listError = failed
            else
                state.entries = entries
                table.sort(state.entries, function(a: view.Entry, b: view.Entry): boolean
                    return string.lower(a.name) < string.lower(b.name)
                end)
                state.loaded = true
            end
            redraw()
        end)
    end

    -- Until the person says otherwise, a new legacy profile has a designer when one is configured.
    local function suggestDesigner()
        local known = state.catalog
        if known and not state.setup.designerTouched then
            state.setup.designer = known.agents.designer ~= nil
        end
    end

    local function loadCatalog()
        catalogAttempt += 1
        local attempt = catalogAttempt
        state.catalogLoading = true
        state.catalogError = nil
        redraw()
        task.spawn(function()
            local ok, found, failed = pcall(catalog.load, services)
            if attempt ~= catalogAttempt then
                return
            end
            state.catalogLoading = false
            if not ok then
                state.catalogError = tostring(found)
            elseif found == nil then
                state.catalogError = failed
            else
                state.catalog = found
                suggestDesigner()
            end
            redraw()
        end)
        task.delay(25, function()
            if attempt == catalogAttempt and state.catalogLoading then
                catalogAttempt += 1
                state.catalogLoading = false
                state.catalogError = "El servidor tardó demasiado en responder."
                redraw()
            end
        end)
    end

    local function needCatalog()
        if state.catalog == nil and not state.catalogLoading then
            loadCatalog()
        end
    end

    local function rosterFor(team: string, designer: boolean): { string }
        local rosters = state.rosters :: view.Rosters
        if team == model.SLIM then
            return rosters.slim
        end
        return if designer then rosters.designer else rosters.legacy
    end

    local function optionsFor(draft: model.Draft, agent: string, id: string?): { string }
        local rosters = state.rosters :: view.Rosters
        local known = state.catalog
        local entry = if known and id then known.byId[id] else nil
        return model.options(draft.team, agent, entry, rosters.efforts)
    end

    local function buildDraft(name: string, signature: string): model.Draft?
        local setup = state.setup
        local rosters = state.rosters
        if rosters == nil then
            return nil
        end
        local draft: model.Draft = {
            mode = "create",
            name = name,
            team = setup.team,
            roster = {},
            agents = {},
            version = nil,
            origin = "desde cero",
            signature = signature,
            dirty = true,
            notice = nil,
            error = nil,
        }
        if setup.source == "template" then
            local entry = entryNamed(setup.template)
            if entry == nil or entry.profile == nil then
                return nil
            end
            local profile = entry.profile :: any
            draft.team = model.teamOf(profile)
            draft.roster = rosterFor(draft.team, profile.agents.designer ~= nil)
            draft.origin = `copia de {entry.name}`
            for _, agent in draft.roster do
                local setting = profile.agents[agent]
                draft.agents[agent] = { model = setting.model, variant = setting.variant }
            end
            return draft
        end
        draft.roster = rosterFor(setup.team, setup.designer)
        local known = state.catalog
        local missing: { string } = {}
        if setup.source == "current" then
            draft.origin = "desde la configuración actual"
        end
        for _, agent in draft.roster do
            local setting: model.Setting = {}
            if setup.source == "current" and known then
                local current = known.agents[agent]
                if current and model.validModelId(current.model) then
                    local efforts = optionsFor(draft, agent, current.model)
                    local variant = current.variant
                    if variant == nil or not table.find(rosters.efforts, variant) then
                        variant = model.defaultVariant(draft.team, agent, efforts, nil)
                    end
                    setting = { model = current.model, variant = variant }
                else
                    table.insert(missing, agent)
                end
            end
            draft.agents[agent] = setting
        end
        if #missing > 0 then
            draft.notice = `El servidor no informa el modelo actual de: {table.concat(missing, ", ")}. Elegilo acá.`
        end
        return draft
    end

    local actions: view.Actions

    local function openPicker(target: string)
        state.target = target
        state.provider = "*"
        searchEditor:SetText("")
        show("picker")
        focus(searchEditor)
    end

    local function choose(id: string)
        local draft, known = state.draft, state.catalog
        if draft == nil or known == nil or known.byId[id] == nil or state.screen ~= "picker" then
            return
        end
        local targets = if state.target == "*" then draft.roster else { state.target }
        local skipped: { string } = {}
        for _, agent in targets do
            local efforts = optionsFor(draft, agent, id)
            if #efforts == 0 then
                table.insert(skipped, agent)
                continue
            end
            local previous = (draft.agents[agent] or {}).variant
            draft.agents[agent] = { model = id, variant = model.defaultVariant(draft.team, agent, efforts, previous) }
            draft.dirty = true
        end
        draft.notice = if #skipped > 0
            then `Sin cambios en {table.concat(skipped, ", ")}: el catálogo no confirma variantes válidas para {id}.`
            else nil
        draft.error = nil
        show("editor")
    end

    local function save()
        local draft, rosters = state.draft, state.rosters
        if draft == nil or rosters == nil or state.saving then
            return
        end
        if #model.pending(draft, rosters.efforts) > 0 or (draft.mode == "edit" and not draft.dirty) then
            return
        end
        local creating = draft.mode == "create"
        local payload: { [string]: any } = {
            op = if creating then "create" else "update",
            name = draft.name,
            profile = model.profile(draft),
        }
        if not creating then
            payload.version = draft.version
        end
        state.saving = true
        draft.error = nil
        redraw()
        task.spawn(function()
            local saved, failed = request(payload)
            state.saving = false
            if failed then
                draft.error = failed
                if not Dialog:IsOpen(DIALOG) then
                    Toast:Error(`No se guardó «{draft.name}»`, failed)
                end
                redraw()
                return
            end
            if state.draft == draft then
                state.draft = nil
            end
            -- An answer already on its way would drop the profile just written.
            listAttempt += 1
            state.loading = false
            put(saved)
            state.selected = saved.name
            if state.screen == "editor" or state.screen == "picker" then
                show("detail")
            end
            Toast:Success(
                if creating then `Perfil «{saved.name}» creado` else `Perfil «{saved.name}» guardado`,
                "No se activó. Para usarlo, activalo con /team en la terminal."
            )
            refresh()
        end)
    end

    local function editDraft(entry: view.Entry): model.Draft
        local profile = entry.profile :: any
        local team = model.teamOf(profile)
        local roster = rosterFor(team, profile.agents.designer ~= nil)
        local agents: { [string]: model.Setting } = {}
        for _, agent in roster do
            local setting = profile.agents[agent]
            agents[agent] = { model = setting.model, variant = setting.variant }
        end
        return {
            mode = "edit",
            name = entry.name,
            team = team,
            roster = roster,
            agents = agents,
            version = entry.version,
            origin = "perfil guardado",
            signature = "",
            dirty = false,
            notice = nil,
            error = nil,
        }
    end

    -- Unsaved edits are only replaced on an explicit choice.
    local function keptDraft(): boolean
        local draft = state.draft
        if draft and draft.dirty then
            Toast:Info(`Hay cambios sin guardar en «{draft.name}»`, "Continualos o descartalos antes de empezar otro.")
            show("list")
            return true
        end
        return false
    end

    actions = {
        refresh = refresh,
        open = function(name: string)
            state.selected = name
            show("detail")
        end,
        list = function()
            show("list")
        end,
        create = function(template: string?)
            if keptDraft() or state.rosters == nil or state.saving then
                return
            end
            state.draft = nil
            state.setup = {
                team = model.LEGACY,
                designer = false,
                designerTouched = false,
                source = if template then "template" else "current",
                template = template,
            }
            nameEditor:SetText("")
            suggestDesigner()
            needCatalog()
            show("setup")
            focus(nameEditor)
        end,
        edit = function(name: string)
            local current = state.draft
            if current and current.mode == "edit" and current.name == name then
                needCatalog()
                show("editor")
                return
            end
            local entry = entryNamed(name)
            if state.saving or entry == nil or entry.profile == nil or keptDraft() then
                return
            end
            state.draft = editDraft(entry)
            needCatalog()
            show("editor")
        end,
        source = function(source: view.Source)
            state.setup.source = source
            if source == "current" then
                needCatalog()
            end
            redraw()
        end,
        team = function(team: string)
            state.setup.team = team
            redraw()
        end,
        designer = function(on: boolean)
            state.setup.designer = on
            state.setup.designerTouched = true
            redraw()
        end,
        template = function(name: string)
            state.setup.template = name
            redraw()
        end,
        continue = function()
            if state.screen ~= "setup" or state.rosters == nil then
                return
            end
            local setup = state.setup
            local name = nameEditor:Text()
            local taken: { string } = {}
            for _, entry in state.entries do
                table.insert(taken, entry.name)
            end
            if name == "" or model.nameError(name, taken) ~= nil then
                return
            end
            if setup.source == "current" and not (state.catalog and state.catalog.agentsKnown) then
                return
            end
            local signature = if setup.source == "template"
                then `template:{setup.template}`
                else `{setup.source}:{setup.team}:{setup.team == model.LEGACY and setup.designer}`
            local previous = state.draft
            if previous and previous.mode == "create" and previous.signature == signature then
                -- Going back to rename keeps the models already chosen.
                previous.name = name
                previous.error = nil
            else
                local draft = buildDraft(name, signature)
                if draft == nil then
                    return
                end
                state.draft = draft
            end
            needCatalog()
            show("editor")
        end,
        back = function()
            if state.screen == "picker" then
                show("editor")
                return
            end
            local draft = state.draft
            if state.saving or draft == nil then
                return
            end
            if draft.mode == "create" then
                nameEditor:SetText(draft.name)
                show("setup")
                focus(nameEditor)
                return
            end
            if draft.dirty and not state.confirming then
                state.confirming = true
                redraw()
                return
            end
            state.selected = draft.name
            state.draft = nil
            show("detail")
        end,
        resume = function()
            if state.draft then
                needCatalog()
                show("editor")
            end
        end,
        discard = function()
            if not state.saving then
                state.draft = nil
                redraw()
            end
        end,
        pick = function(agent: string)
            if state.catalog and not state.saving then
                openPicker(agent)
            end
        end,
        provider = function(provider: string)
            state.provider = provider
            redraw()
        end,
        choose = choose,
        chooseFirst = function()
            local found = view.candidates(state, searchEditor:Text())
            if found[1] then
                choose(found[1].id)
            end
        end,
        variant = function(agent: string, variant: string)
            local draft = state.draft
            if draft == nil or state.saving then
                return
            end
            local setting = draft.agents[agent]
            if setting and setting.variant ~= variant then
                setting.variant = variant
                draft.dirty = true
                draft.error = nil
                state.confirming = false
                redraw()
            end
        end,
        save = save,
        reload = function()
            local draft = state.draft
            if draft == nil or draft.mode ~= "edit" or state.saving then
                return
            end
            state.saving = true
            redraw()
            task.spawn(function()
                local entry, failed = request({ op = "get", name = draft.name })
                state.saving = false
                if state.draft ~= draft then
                    redraw()
                    return
                end
                if failed then
                    draft.error = failed
                else
                    put(entry)
                    state.draft = editDraft(entry)
                    state.confirming = false
                end
                redraw()
            end)
        end,
        rename = function()
            local draft = state.draft
            if draft and draft.mode == "create" then
                refresh()
                nameEditor:SetText(draft.name)
                show("setup")
                focus(nameEditor)
            end
        end,
        reloadCatalog = loadCatalog,
    }

    -- Enter in a field fires its editor's signal.
    nameEditor.Submitted:Connect(function()
        if Dialog:IsOpen(DIALOG) then
            actions.continue()
        end
    end)
    searchEditor.Submitted:Connect(function()
        if Dialog:IsOpen(DIALOG) and state.screen == "picker" then
            actions.chooseFirst()
        end
    end)
    searchEditor.KeyPressed:Connect(function(key: string)
        if key == "Escape" and state.screen == "picker" then
            show("editor")
        end
    end)

    local env: view.Env = { state = state, name = nameEditor, search = searchEditor, actions = actions }

    ctx:AddDialog({
        id = DIALOG,
        title = "Perfiles de equipo",
        size = "large",
        layer = "standard",
        radius = 12,
        render = function(v)
            return v:Memo("team", `{changed:Version()}:{nameEditor:Version()}:{searchEditor:Version()}`, function()
                return view.render(env, v)
            end)
        end,
        onDismiss = function()
            -- Edits stay in memory and are offered again; an untouched draft just goes.
            state.confirming = false
            local draft = state.draft
            if draft and not draft.dirty then
                state.draft = nil
            end
            state.screen = "list"
        end,
    })

    ctx:AddCommand({
        id = "open",
        title = "Equipo: perfiles de agentes",
        description = "Ver, crear y editar los perfiles compartidos con la terminal",
        keywords = "team equipo perfiles agentes modelos variantes full chatgipiti",
        group = "FULL CHATGIPITI",
        slash = { name = "team" },
        run = function()
            -- Models and agents may have changed since the last time.
            catalogAttempt += 1
            state.catalog = nil
            state.catalogLoading = false
            state.catalogError = nil
            state.screen = "list"
            state.confirming = false
            Dialog:Open(DIALOG)
            refresh()
            local draft = state.draft
            if draft and draft.dirty then
                needCatalog()
            end
        end,
    })
end)
