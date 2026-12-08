// `/team`: the agent profiles the terminal's /team keeps, listed, created and edited in a native
// dialog. Profiles are read and written only through the Node bridge; nothing here activates one.

const plugin = require("@opencode/plugin");
const bridge = require("./bridge");
const catalog = require("./catalog");
const model = require("./model");
const view = require("./view");

const DIALOG = "team";

module.exports = plugin.defineWindow((ctx) => {
    const Dialog = ctx.GetService("Dialog");
    const Toast = ctx.GetService("Toast");
    const services = {
        Server: ctx.GetService("Server"),
        Composer: ctx.GetService("Composer"),
        Models: ctx.GetService("Models"),
    };
    const request = bridge.create(ctx.GetService("Process"));

    const changed = ctx.CreateSignal();
    const nameEditor = ctx.CreateEditor("");
    const searchEditor = ctx.CreateEditor("");

    const state = {
        screen: "list",
        loading: false,
        loaded: false,
        listError: null,
        entries: [],
        rosters: null,
        selected: null,
        setup: { team: model.LEGACY, designer: false, designerTouched: false, source: "current", template: null },
        draft: null,
        catalog: null,
        catalogLoading: false,
        catalogError: null,
        target: "*",
        provider: "*",
        saving: false,
        confirming: false,
    };
    // Each load takes a number: an older answer never overwrites a newer one.
    let listAttempt = 0;
    let catalogAttempt = 0;
    /** @type {any} */
    let actions;

    function redraw() {
        changed.Fire();
    }

    function show(next) {
        state.screen = next;
        state.confirming = false;
        redraw();
    }

    function focus(editor) {
        // The field exists from the frame after its screen shows.
        task.spawn(async () => {
            await task.wait();
            if (Dialog.IsOpen(DIALOG)) editor.Focus();
        });
    }

    function entryNamed(name) {
        for (const entry of state.entries) {
            if (entry.name === name) return entry;
        }
        return null;
    }

    function sortEntries() {
        state.entries.sort((a, b) => {
            const left = a.name.toLowerCase();
            const right = b.name.toLowerCase();
            return left < right ? -1 : left > right ? 1 : 0;
        });
    }

    function put(saved) {
        for (let index = 0; index < state.entries.length; index += 1) {
            if (state.entries[index].name === saved.name) {
                state.entries[index] = saved;
                return;
            }
        }
        state.entries.push(saved);
        sortEntries();
    }

    // Async: the rosters and efforts come from the bridge, so they follow the terminal's.
    async function readRosters() {
        const [legacy, first] = await request({ op: "schema" });
        if (first) return [null, first];
        const [designer, second] = await request({ op: "schema", designer: true });
        if (second) return [null, second];
        const [slim, third] = await request({ op: "schema", team: model.SLIM });
        if (third) return [null, third];
        return [{ legacy: legacy.agents, designer: designer.agents, slim: slim.agents, efforts: legacy.efforts }, null];
    }

    function refresh() {
        listAttempt += 1;
        const attempt = listAttempt;
        state.loading = true;
        state.listError = null;
        redraw();
        task.spawn(async () => {
            let rosters = state.rosters;
            let failed = null;
            if (rosters == null) {
                const [next, why] = await readRosters();
                rosters = next;
                failed = why;
            }
            let entries = null;
            if (!failed) {
                const [next, why] = await request({ op: "list" });
                entries = next;
                failed = why;
            }
            if (attempt !== listAttempt) return;
            state.rosters = rosters;
            state.loading = false;
            if (failed) {
                state.listError = failed;
            } else {
                state.entries = Array.isArray(entries) ? entries : [];
                sortEntries();
                state.loaded = true;
            }
            redraw();
        });
    }

    // Until the person says otherwise, a new legacy profile has a designer when one is configured.
    function suggestDesigner() {
        const known = state.catalog;
        if (known && !state.setup.designerTouched) {
            state.setup.designer = known.agents.designer != null;
        }
    }

    function loadCatalog() {
        catalogAttempt += 1;
        const attempt = catalogAttempt;
        state.catalogLoading = true;
        state.catalogError = null;
        redraw();
        task.spawn(async () => {
            let found = null;
            let failed = null;
            let thrown = null;
            try {
                const [next, why] = await catalog.load(services);
                found = next;
                failed = why;
            } catch (error) {
                thrown = error;
            }
            if (attempt !== catalogAttempt) return;
            state.catalogLoading = false;
            if (thrown) {
                state.catalogError = String(thrown && thrown.message ? thrown.message : thrown);
            } else if (found == null) {
                state.catalogError = failed;
            } else {
                state.catalog = found;
                suggestDesigner();
            }
            redraw();
        });
        task.delay(25, () => {
            if (attempt === catalogAttempt && state.catalogLoading) {
                catalogAttempt += 1;
                state.catalogLoading = false;
                state.catalogError = "El servidor tardó demasiado en responder.";
                redraw();
            }
        });
    }

    function needCatalog() {
        if (state.catalog == null && !state.catalogLoading) loadCatalog();
    }

    function rosterFor(team, designer) {
        const rosters = state.rosters;
        if (team === model.SLIM) return rosters.slim;
        return designer ? rosters.designer : rosters.legacy;
    }

    function optionsFor(draft, agent, id) {
        const rosters = state.rosters;
        const known = state.catalog;
        const entry = known && id ? known.byId[id] : null;
        return model.options(draft.team, agent, entry, rosters.efforts);
    }

    function buildDraft(name, signature) {
        const setup = state.setup;
        const rosters = state.rosters;
        if (rosters == null) return null;
        const draft = {
            mode: "create",
            name,
            team: setup.team,
            roster: [],
            agents: {},
            version: null,
            origin: "desde cero",
            signature,
            dirty: true,
            notice: null,
            error: null,
        };
        if (setup.source === "template") {
            const entry = entryNamed(setup.template);
            if (entry == null || entry.profile == null) return null;
            const profile = entry.profile;
            draft.team = model.teamOf(profile);
            draft.roster = rosterFor(draft.team, profile.agents.designer != null);
            draft.origin = `copia de ${entry.name}`;
            for (const agent of draft.roster) {
                const setting = profile.agents[agent];
                draft.agents[agent] = { model: setting.model, variant: setting.variant };
            }
            return draft;
        }
        draft.roster = rosterFor(setup.team, setup.designer);
        const known = state.catalog;
        const missing = [];
        if (setup.source === "current") draft.origin = "desde la configuración actual";
        for (const agent of draft.roster) {
            let setting = {};
            if (setup.source === "current" && known) {
                const current = known.agents[agent];
                if (current && model.validModelId(current.model)) {
                    const efforts = optionsFor(draft, agent, current.model);
                    let variant = current.variant;
                    if (variant == null || !rosters.efforts.includes(variant)) {
                        variant = model.defaultVariant(draft.team, agent, efforts, null);
                    }
                    setting = { model: current.model, variant };
                } else {
                    missing.push(agent);
                }
            }
            draft.agents[agent] = setting;
        }
        if (missing.length > 0) {
            draft.notice = `El servidor no informa el modelo actual de: ${missing.join(", ")}. Elegilo acá.`;
        }
        return draft;
    }

    function openPicker(target) {
        state.target = target;
        state.provider = "*";
        searchEditor.SetText("");
        show("picker");
        focus(searchEditor);
    }

    function choose(id) {
        const draft = state.draft;
        const known = state.catalog;
        if (draft == null || known == null || known.byId[id] == null || state.screen !== "picker") return;
        const targets = state.target === "*" ? draft.roster : [state.target];
        const skipped = [];
        for (const agent of targets) {
            const efforts = optionsFor(draft, agent, id);
            if (efforts.length === 0) {
                skipped.push(agent);
                continue;
            }
            const previous = (draft.agents[agent] || {}).variant;
            draft.agents[agent] = { model: id, variant: model.defaultVariant(draft.team, agent, efforts, previous) };
            draft.dirty = true;
        }
        draft.notice = skipped.length > 0
            ? `Sin cambios en ${skipped.join(", ")}: el catálogo no confirma variantes válidas para ${id}.`
            : null;
        draft.error = null;
        show("editor");
    }

    function save() {
        const draft = state.draft;
        const rosters = state.rosters;
        if (draft == null || rosters == null || state.saving) return;
        if (model.pending(draft, rosters.efforts).length > 0 || (draft.mode === "edit" && !draft.dirty)) return;
        const creating = draft.mode === "create";
        const payload = {
            op: creating ? "create" : "update",
            name: draft.name,
            profile: model.profile(draft),
        };
        if (!creating) payload.version = draft.version;
        state.saving = true;
        draft.error = null;
        redraw();
        task.spawn(async () => {
            const [saved, failed] = await request(payload);
            state.saving = false;
            if (failed) {
                draft.error = failed;
                if (!Dialog.IsOpen(DIALOG)) Toast.Error(`No se guardó «${draft.name}»`, failed);
                redraw();
                return;
            }
            if (state.draft === draft) state.draft = null;
            // An answer already on its way would drop the profile just written.
            listAttempt += 1;
            state.loading = false;
            put(saved);
            state.selected = saved.name;
            if (state.screen === "editor" || state.screen === "picker") show("detail");
            Toast.Success(
                creating ? `Perfil «${saved.name}» creado` : `Perfil «${saved.name}» guardado`,
                "No se activó. Para usarlo, activalo con /team en la terminal."
            );
            refresh();
        });
    }

    function editDraft(entry) {
        const profile = entry.profile;
        const team = model.teamOf(profile);
        const roster = rosterFor(team, profile.agents.designer != null);
        const agents = {};
        for (const agent of roster) {
            const setting = profile.agents[agent];
            agents[agent] = { model: setting.model, variant: setting.variant };
        }
        return {
            mode: "edit",
            name: entry.name,
            team,
            roster,
            agents,
            version: entry.version,
            origin: "perfil guardado",
            signature: "",
            dirty: false,
            notice: null,
            error: null,
        };
    }

    // Unsaved edits are only replaced on an explicit choice.
    function keptDraft() {
        const draft = state.draft;
        if (draft && draft.dirty) {
            Toast.Info(`Hay cambios sin guardar en «${draft.name}»`, "Continualos o descartalos antes de empezar otro.");
            show("list");
            return true;
        }
        return false;
    }

    actions = {
        refresh,
        open(name) {
            state.selected = name;
            show("detail");
        },
        list() {
            show("list");
        },
        create(template) {
            if (keptDraft() || state.rosters == null || state.saving) return;
            state.draft = null;
            state.setup = {
                team: model.LEGACY,
                designer: false,
                designerTouched: false,
                source: template ? "template" : "current",
                template,
            };
            nameEditor.SetText("");
            suggestDesigner();
            needCatalog();
            show("setup");
            focus(nameEditor);
        },
        edit(name) {
            const current = state.draft;
            if (current && current.mode === "edit" && current.name === name) {
                needCatalog();
                show("editor");
                return;
            }
            const entry = entryNamed(name);
            if (state.saving || entry == null || entry.profile == null || keptDraft()) return;
            state.draft = editDraft(entry);
            needCatalog();
            show("editor");
        },
        source(source) {
            state.setup.source = source;
            if (source === "current") needCatalog();
            redraw();
        },
        team(team) {
            state.setup.team = team;
            redraw();
        },
        designer(on) {
            state.setup.designer = on;
            state.setup.designerTouched = true;
            redraw();
        },
        template(name) {
            state.setup.template = name;
            redraw();
        },
        continue() {
            if (state.screen !== "setup" || state.rosters == null) return;
            const setup = state.setup;
            const name = nameEditor.Text();
            const taken = state.entries.map((entry) => entry.name);
            if (name === "" || model.nameError(name, taken) != null) return;
            if (setup.source === "current" && !(state.catalog && state.catalog.agentsKnown)) return;
            const signature = setup.source === "template"
                ? `template:${setup.template}`
                : `${setup.source}:${setup.team}:${setup.team === model.LEGACY && setup.designer}`;
            const previous = state.draft;
            if (previous && previous.mode === "create" && previous.signature === signature) {
                // Going back to rename keeps the models already chosen.
                previous.name = name;
                previous.error = null;
            } else {
                const draft = buildDraft(name, signature);
                if (draft == null) return;
                state.draft = draft;
            }
            needCatalog();
            show("editor");
        },
        back() {
            if (state.screen === "picker") {
                show("editor");
                return;
            }
            const draft = state.draft;
            if (state.saving || draft == null) return;
            if (draft.mode === "create") {
                nameEditor.SetText(draft.name);
                show("setup");
                focus(nameEditor);
                return;
            }
            if (draft.dirty && !state.confirming) {
                state.confirming = true;
                redraw();
                return;
            }
            state.selected = draft.name;
            state.draft = null;
            show("detail");
        },
        resume() {
            if (state.draft) {
                needCatalog();
                show("editor");
            }
        },
        discard() {
            if (!state.saving) {
                state.draft = null;
                redraw();
            }
        },
        pick(agent) {
            if (state.catalog && !state.saving) openPicker(agent);
        },
        provider(provider) {
            state.provider = provider;
            redraw();
        },
        choose,
        chooseFirst() {
            const [found] = view.candidates(state, searchEditor.Text());
            if (found[0]) choose(found[0].id);
        },
        variant(agent, variant) {
            const draft = state.draft;
            if (draft == null || state.saving) return;
            const setting = draft.agents[agent];
            if (setting && setting.variant !== variant) {
                setting.variant = variant;
                draft.dirty = true;
                draft.error = null;
                state.confirming = false;
                redraw();
            }
        },
        save,
        reload() {
            const draft = state.draft;
            if (draft == null || draft.mode !== "edit" || state.saving) return;
            state.saving = true;
            redraw();
            task.spawn(async () => {
                const [entry, failed] = await request({ op: "get", name: draft.name });
                state.saving = false;
                if (state.draft !== draft) {
                    redraw();
                    return;
                }
                if (failed) {
                    draft.error = failed;
                } else {
                    put(entry);
                    state.draft = editDraft(entry);
                    state.confirming = false;
                }
                redraw();
            });
        },
        rename() {
            const draft = state.draft;
            if (draft && draft.mode === "create") {
                refresh();
                nameEditor.SetText(draft.name);
                show("setup");
                focus(nameEditor);
            }
        },
        reloadCatalog: loadCatalog,
    };

    // Enter in a field fires its editor's signal.
    nameEditor.Submitted.Connect(() => {
        if (Dialog.IsOpen(DIALOG)) actions.continue();
    });
    searchEditor.Submitted.Connect(() => {
        if (Dialog.IsOpen(DIALOG) && state.screen === "picker") actions.chooseFirst();
    });
    searchEditor.KeyPressed.Connect((key) => {
        if (key === "Escape" && state.screen === "picker") show("editor");
    });

    const env = { state, name: nameEditor, search: searchEditor, actions };

    ctx.AddDialog({
        id: DIALOG,
        title: "Perfiles de equipo",
        size: "large",
        layer: "standard",
        radius: 12,
        render: (v) => {
            return v.Memo("team", `${changed.Version()}:${nameEditor.Version()}:${searchEditor.Version()}`, () => {
                return view.render(env, v);
            });
        },
        onDismiss: () => {
            // Edits stay in memory and are offered again; an untouched draft just goes.
            state.confirming = false;
            const draft = state.draft;
            if (draft && !draft.dirty) state.draft = null;
            state.screen = "list";
        },
    });

    ctx.AddCommand({
        id: "open",
        title: "Equipo: perfiles de agentes",
        description: "Ver, crear y editar los perfiles compartidos con la terminal",
        keywords: "team equipo perfiles agentes modelos variantes full chatgipiti",
        group: "FULL CHATGIPITI",
        slash: { name: "team" },
        run: () => {
            // Models and agents may have changed since the last time.
            catalogAttempt += 1;
            state.catalog = null;
            state.catalogLoading = false;
            state.catalogError = null;
            state.screen = "list";
            state.confirming = false;
            Dialog.Open(DIALOG);
            refresh();
            const draft = state.draft;
            if (draft && draft.dirty) needCatalog();
        },
    });
});
