// The dialog's screens: list -> detail, and setup -> editor -> model picker. Nothing here reads a
// service or awaits; init.js owns the state and the actions.

const ui = require("@opencode/ui");
const model = require("./model");

const PICKER_LIMIT = 150;

const SCOPE = "Acá podés ver, crear y editar. Activar, renombrar y eliminar se hace con /team en la terminal.";

const LABEL = Object.freeze({ size: 12, weight: "medium", color: "text-weak" });
const HINT = Object.freeze({ size: 12, color: "text-weak", wrap: true });
const COLUMN = Object.freeze({ size: 11, weight: "medium", color: "text-weaker", noWrap: true });

const AGENT_W = 164;
const VARIANT_W = 124;

function button(v, props, run) {
    return ui.button(Object.assign({}, props, { onPress: v.Handler(() => { run(); }) }));
}

function notice(key, tone, text, actions) {
    const fill = tone === "error" ? "status-danger-bg" : tone === "warning" ? "status-warning-bg" : "status-info-bg";
    const ink = tone === "error" ? "status-danger" : tone === "warning" ? "status-warning" : "status-info";
    const children = [
        ui.icon(tone === "info" ? "info" : "warning", { size: 16, color: ink }),
        ui.text(text, { grow: 1, minW: 0, size: 12, wrap: true, color: "text-base" }),
    ];
    for (const node of actions || []) children.push(node);
    return ui.row({ key, w: "full", gap: 8, px: 10, py: 8, radius: 8, fill, align: "center", role: tone === "error" ? "alert" : "status" }, children);
}

function loading(key, text) {
    return ui.row({ key, w: "full", py: 16, gap: 8, align: "center", justify: "center", role: "status" }, [
        ui.loader({ size: 16 }),
        ui.text(text, { color: "text-weak" }),
    ]);
}

// `focusReturn` names the control that led here: it takes the keyboard back when the screen leaves.
function screen(key, title, description, top, body, footer, focusReturn) {
    const children = [
        ui.dialogHeader({ key: "team-header", title, description, closeLabel: "Cerrar", w: "full" }),
        ui.divider({ w: "full" }),
    ];
    if (top) children.push(ui.col({ w: "full", px: 16, pt: 12, gap: 8 }, top));
    children.push(ui.col({ key: `team-body-${key}`, w: "full", grow: 1, shrink: true, minH: 0, scrollY: true, px: 16, py: 12, gap: 12 }, body));
    children.push(ui.divider({ w: "full" }));
    children.push(ui.row({ key: "team-footer", w: "full", px: 16, py: 12, gap: 8, align: "center" }, footer));
    // The host merges a render's root into the dialog's own node: each screen sits one level in,
    // so it really leaves (and returns focus) when another replaces it.
    return ui.col({ w: "full", h: "full" }, [
        ui.frame({ key: `team-screen-${key}`, direction: "col", w: "full", h: "full", focusReturn }, children),
    ]);
}

function find(entries, name) {
    for (const entry of entries) {
        if (entry.name === name) return entry;
    }
    return null;
}

function rosterOf(rosters, profile) {
    if (rosters == null) return [];
    if (model.teamOf(profile) === model.SLIM) return rosters.slim;
    return profile.agents.designer != null ? rosters.designer : rosters.legacy;
}

function count(n, one, many) {
    return `${n} ${n === 1 ? one : many}`;
}

// List -----------------------------------------------------------------------------------------

function profileRow(env, v, entry) {
    if (entry.profile == null) {
        const raw = entry.error || "archivo inválido";
        // The JSON parser answers in English; the bridge's own checks already read well.
        const why = raw.includes("JSON") ? "el archivo no es JSON válido" : raw;
        return ui.row({ key: `team-invalid-${entry.name}`, w: "full", px: 10, py: 8, gap: 10, align: "center", help: raw }, [
            ui.icon("warning", { size: 16, color: "status-danger" }),
            ui.col({ grow: 1, minW: 0, gap: 2 }, [
                ui.text(entry.name, { weight: "medium", color: "text-weak", truncate: true }),
                ui.text(`No se puede leer: ${why}`, HINT),
            ]),
        ]);
    }
    const profile = entry.profile;
    const roster = rosterOf(env.state.rosters, profile);
    const first = roster[0];
    const lead = first != null ? profile.agents[first] : null;
    let summary = count(roster.length, "agente", "agentes");
    if (lead) summary += ` · ${first}: ${lead.model} · ${lead.variant}`;
    return ui.row({
        key: `team-profile-${entry.name}`,
        w: "full",
        px: 10,
        py: 8,
        gap: 10,
        align: "center",
        radius: 8,
        hover: "surface-hover",
        press: "surface-press",
        focusable: true,
        role: "button",
        label: `Ver el perfil ${entry.name}, ${model.teamLabel(model.teamOf(profile))}, ${summary}`,
        onPress: v.Handler(() => {
            env.actions.open(entry.name);
        }),
    }, [
        ui.col({ grow: 1, minW: 0, gap: 3 }, [
            ui.row({ gap: 8, align: "center" }, [
                ui.text(entry.name, { size: 13, weight: "semibold", color: "text-strong", noWrap: true }),
                ui.badge({ text: model.teamLabel(model.teamOf(profile)) }),
            ]),
            ui.text(summary, { size: 12, color: "text-weak", truncate: true }),
        ]),
        ui.icon("chevron-right", { size: 16, color: "icon-weak" }),
    ]);
}

function listScreen(env, v) {
    const state = env.state;
    const actions = env.actions;
    const body = [];
    const draft = state.draft;
    if (draft && draft.dirty) {
        body.push(notice("team-draft", "info", `Tenés cambios sin guardar en «${draft.name}».`, [
            button(v, { key: "team-discard", text: "Descartar", variant: "ghost", size: "small" }, actions.discard),
            button(v, { key: "team-resume", text: "Continuar", variant: "neutral", size: "small" }, actions.resume),
        ]));
    }
    if (state.listError) {
        body.push(notice("team-list-error", "error", `No se pudieron leer los perfiles. ${state.listError}`, [
            button(v, { key: "team-retry", text: "Reintentar", variant: "neutral", size: "small", loading: state.loading }, actions.refresh),
        ]));
    }
    if (state.loading && !state.loaded && !state.listError) {
        body.push(loading("team-loading", "Cargando perfiles…"));
    } else if (state.loaded && state.entries.length === 0 && !state.listError) {
        body.push(ui.col({ key: "team-empty", w: "full", py: 40, gap: 8, align: "center" }, [
            ui.text("Todavía no hay perfiles", { size: 14, weight: "medium", color: "text-strong" }),
            ui.text("Un perfil define el modelo y la variante de cada agente.", { size: 12, color: "text-weak" }),
            button(v, { key: "team-create-first", text: "Crear el primer perfil", variant: "primary", mt: 8 }, () => {
                actions.create(null);
            }),
        ]));
    } else if (state.entries.length > 0) {
        const rows = state.entries.map((entry) => profileRow(env, v, entry));
        body.push(ui.frame({ key: "team-profiles", w: "full", direction: "col", gap: 2, role: "list", label: "Perfiles guardados", focusGroup: true }, rows));
    }
    body.push(ui.text(SCOPE, HINT, { key: "team-scope", px: 10 }));

    return screen("list", "Perfiles de equipo", "Compartidos con /team de la terminal", null, body, [
        ui.text(state.loaded ? count(state.entries.length, "perfil", "perfiles") : "", { size: 12, color: "text-weaker" }),
        ui.spacer(),
        button(v, { key: "team-refresh", text: "Actualizar", variant: "ghost", loading: state.loading && state.loaded }, actions.refresh),
        button(v, { key: "team-new", text: "Nuevo perfil", icon: "plus", variant: "primary", disabled: !state.loaded || state.rosters == null }, () => {
            actions.create(null);
        }),
    ]);
}

// Detail ---------------------------------------------------------------------------------------

function columns() {
    return ui.row({ w: "full", gap: 8, align: "center" }, [
        ui.text("Agente", COLUMN, { w: AGENT_W }),
        ui.text("Modelo", COLUMN, { grow: 1, minW: 0 }),
        ui.text("Variante (esfuerzo)", COLUMN, { w: VARIANT_W }),
    ]);
}

function detailScreen(env, v) {
    const state = env.state;
    const actions = env.actions;
    const entry = find(state.entries, state.selected);
    const back = button(v, { key: "team-back", text: "Volver", icon: "outline-arrow-left", variant: "ghost" }, actions.list);
    if (entry == null || entry.profile == null) {
        return screen("detail", "Perfil no disponible", "Compartidos con /team de la terminal", null, [
            notice("team-gone", "warning", `El perfil «${state.selected || ""}» ya no está o no se puede leer.`),
        ], [back, ui.spacer()]);
    }
    const profile = entry.profile;
    const roster = rosterOf(state.rosters, profile);
    const rows = [columns()];
    for (const agent of roster) {
        const setting = profile.agents[agent];
        rows.push(ui.divider({ w: "full" }));
        rows.push(ui.row({ key: `team-detail-${agent}`, w: "full", gap: 8, align: "center", minH: 26 }, [
            ui.text(agent, { w: AGENT_W, size: 13, weight: "medium", color: "text-strong", truncate: true }),
            ui.text(setting.model, { grow: 1, minW: 0, size: 12, mono: true, truncate: true, selectable: true, help: setting.model }),
            ui.text(setting.variant, { w: VARIANT_W, size: 12, color: "text-weak" }),
        ]));
    }
    const body = [
        ui.col({ key: "team-detail-table", w: "full", gap: 6 }, rows),
        ui.text(SCOPE, HINT),
    ];
    return screen("detail", entry.name, `${model.teamLabel(model.teamOf(profile))} · ${count(roster.length, "agente", "agentes")}`, null, body, [
        back,
        ui.spacer(),
        button(v, { key: "team-use-template", text: "Usar como base", variant: "neutral", disabled: state.rosters == null }, () => {
            actions.create(entry.name);
        }),
        button(v, { key: "team-edit", text: "Editar", variant: "primary", disabled: state.rosters == null }, () => {
            actions.edit(entry.name);
        }),
    ], `team-profile-${entry.name}`);
}

// Setup ----------------------------------------------------------------------------------------

function group(key, title, children) {
    const all = [ui.text(title, LABEL)];
    for (const child of children) all.push(child);
    return ui.col({ key, w: "full", gap: 6, role: "group", label: title }, all);
}

function names(entries) {
    return entries.map((entry) => entry.name);
}

function setupScreen(env, v) {
    const state = env.state;
    const actions = env.actions;
    const setup = state.setup;
    const name = env.name.Text();
    const wrong = model.nameError(name, names(state.entries));

    const templates = [];
    for (const entry of state.entries) {
        if (entry.profile != null) templates.push({ value: entry.name, label: entry.name });
    }
    const template = find(state.entries, setup.template);
    const templateReady = template != null && template.profile != null;

    const nameChildren = [
        ui.field({
            key: "team-name",
            editor: env.name,
            placeholder: "mi-perfil",
            label: "Nombre del perfil",
            invalid: wrong != null,
            w: "full",
        }),
    ];
    if (wrong) nameChildren.push(ui.text(wrong, { key: "team-name-error", size: 12, color: "status-danger", wrap: true, role: "alert" }));

    function source(value, text, description, disabled) {
        return ui.radio({
            key: `team-source-${value}`,
            text,
            description,
            checked: setup.source === value,
            disabled,
            onChange: v.Handler(() => {
                actions.source(value);
            }),
        });
    }

    const starts = [
        source("current", "Configuración actual de tus agentes", "Como en la terminal: toma el modelo que usa hoy cada agente."),
        source("template", "Copiar un perfil guardado", templates.length > 0 ? "Partí de uno existente y ajustalo." : "Todavía no hay un perfil para copiar.", templates.length === 0),
        source("blank", "Elegir los modelos", "Empezá vacío. Podés aplicar un mismo modelo a todos."),
    ];
    if (setup.source === "template") {
        starts.push(ui.select({
            key: "team-template",
            value: setup.template == null ? undefined : setup.template,
            placeholder: "Elegí un perfil",
            options: templates,
            label: "Perfil a copiar",
            w: 240,
            onChange: v.Handler((event) => {
                if (event.value) actions.template(event.value);
            }),
        }));
    }

    const body = [
        group("team-name-group", "Nombre", nameChildren),
        group("team-source-group", "Punto de partida", starts),
    ];

    if (setup.source === "template") {
        if (templateReady) {
            const profile = template.profile;
            body.push(ui.text(`El equipo se hereda del perfil: ${model.teamLabel(model.teamOf(profile))}${profile.agents.designer ? ", con designer" : ""}.`, HINT, { key: "team-inherits" }));
        }
    } else {
        function team(value, description) {
            return ui.radio({
                key: `team-team-${value}`,
                text: model.teamLabel(value),
                description,
                checked: setup.team === value,
                onChange: v.Handler(() => {
                    actions.team(value);
                }),
            });
        }
        const teams = [
            team(model.LEGACY, "orchestrator, explore, builder y judge."),
            team(model.SLIM, "Los nueve agentes slim-*."),
        ];
        if (setup.team === model.LEGACY) {
            teams.push(ui.checkbox({
                key: "team-designer",
                text: "Incluir designer",
                checked: setup.designer,
                onChange: v.Handler((event) => {
                    actions.designer(event.checked === true);
                }),
            }));
        }
        body.push(group("team-team-group", "Equipo", teams));
    }

    const currentReady = state.catalog != null && state.catalog.agentsKnown;
    if (setup.source === "current") {
        if (state.catalogLoading) {
            body.push(loading("team-setup-loading", "Leyendo la configuración actual…"));
        } else if (state.catalogError || (state.catalog && !currentReady)) {
            const why = state.catalogError || "El servidor no informó los agentes.";
            body.push(notice("team-setup-error", "error", `No se pudo leer la configuración actual. ${why}`, [
                button(v, { key: "team-catalog-retry", text: "Reintentar", variant: "neutral", size: "small" }, actions.reloadCatalog),
            ]));
        }
    }

    const ready = name !== ""
        && wrong == null
        && state.rosters != null
        && (setup.source !== "current" || currentReady)
        && (setup.source !== "template" || templateReady);

    return screen("setup", "Nuevo perfil", "Nombre y punto de partida. Los modelos se revisan en el paso siguiente.", null, body, [
        button(v, { key: "team-back", text: "Volver", icon: "outline-arrow-left", variant: "ghost" }, actions.list),
        ui.spacer(),
        button(v, { key: "team-continue", text: "Continuar", variant: "primary", disabled: !ready }, actions.continue),
    ], "team-new");
}

// Editor ---------------------------------------------------------------------------------------

function agentRow(env, v, draft, agent) {
    const state = env.state;
    const actions = env.actions;
    const setting = draft.agents[agent] || {};
    const rosters = state.rosters;
    const known = state.catalog;
    const chosen = setting.model;
    const entry = known && chosen ? known.byId[chosen] : null;
    const efforts = model.options(draft.team, agent, entry, rosters.efforts);
    const options = efforts.map((effort) => ({ value: effort, label: effort }));
    // A saved value still shows when the catalog can't list its model's variants.
    const current = setting.variant;
    if (current && !efforts.includes(current)) options.push({ value: current, label: current });
    return ui.row({ key: `team-agent-${agent}`, w: "full", gap: 8, align: "center" }, [
        ui.text(agent, { w: AGENT_W, size: 13, weight: "medium", color: "text-strong", truncate: true }),
        button(v, {
            key: `team-model-${agent}`,
            text: chosen || "Elegir modelo…",
            label: `Modelo de ${agent}: ${chosen || "sin elegir"}`,
            help: chosen,
            variant: chosen ? "neutral" : "outline",
            grow: 1,
            shrink: true,
            minW: 0,
            disabled: known == null || state.saving,
        }, () => {
            actions.pick(agent);
        }),
        ui.select({
            key: `team-variant-${agent}`,
            w: VARIANT_W,
            value: current == null ? undefined : current,
            placeholder: "Variante",
            options,
            label: `Variante de ${agent}`,
            disabled: chosen == null || efforts.length === 0 || state.saving,
            onChange: v.Handler((event) => {
                if (event.value) actions.variant(agent, event.value);
            }),
        }),
    ]);
}

function editorScreen(env, v) {
    const state = env.state;
    const actions = env.actions;
    const draft = state.draft;
    const rosters = state.rosters;
    if (draft == null || rosters == null) return listScreen(env, v);
    const creating = draft.mode === "create";
    const pending = model.pending(draft, rosters.efforts);

    const top = [];
    if (draft.error) {
        const retry = [];
        if (!creating && draft.error.includes("cambió")) {
            retry.push(button(v, { key: "team-reload", text: "Recargar perfil", variant: "neutral", size: "small", help: "Descarta tus cambios y lee el archivo actual" }, actions.reload));
        }
        if (creating && draft.error.includes("ya existe")) {
            retry.push(button(v, { key: "team-rename", text: "Cambiar nombre", variant: "neutral", size: "small" }, actions.rename));
        }
        top.push(notice("team-save-error", "error", `No se guardó. ${draft.error}`, retry));
    }
    if (state.catalogLoading) {
        top.push(notice("team-catalog-loading", "info", "Leyendo el catálogo de modelos…"));
    } else if (state.catalogError) {
        top.push(notice("team-catalog-error", "warning", `Sin catálogo no se pueden cambiar modelos. ${state.catalogError}`, [
            button(v, { key: "team-catalog-retry", text: "Reintentar", variant: "neutral", size: "small" }, actions.reloadCatalog),
        ]));
    }
    if (draft.notice) top.push(notice("team-draft-notice", "warning", draft.notice));

    const rows = [columns()];
    for (const agent of draft.roster) rows.push(agentRow(env, v, draft, agent));

    const body = [
        ui.row({ w: "full", gap: 8, align: "center" }, [
            ui.text("Elegí modelo y variante de cada agente.", { grow: 1, minW: 0, size: 12, color: "text-weak" }),
            button(v, { key: "team-model-all", text: "Un modelo para todos", variant: "ghost", size: "small", disabled: state.catalog == null || state.saving }, () => {
                actions.pick("*");
            }),
        ]),
        ui.col({ key: "team-agents", w: "full", gap: 6 }, rows),
        ui.text(
            creating
                ? "Guardar crea el perfil, no lo activa: activalo con /team en la terminal."
                : "Guardar cambia el perfil, no lo activa. No lo edites a la vez en la terminal.",
            HINT
        ),
    ];

    const status = pending.length > 0
        ? `Falta completar: ${count(pending.length, "agente", "agentes")}`
        : !creating && !draft.dirty ? "Sin cambios" : "Listo para guardar";

    const confirm = state.confirming && !creating;
    return screen(
        "editor",
        creating ? `Nuevo perfil · ${draft.name}` : `Editar · ${draft.name}`,
        `${model.teamLabel(draft.team)} · ${draft.origin}`,
        top.length > 0 ? top : null,
        body,
        [
            button(v, {
                key: "team-back",
                text: confirm ? "Descartar cambios" : "Volver",
                icon: confirm ? undefined : "outline-arrow-left",
                variant: confirm ? "danger" : "ghost",
                disabled: state.saving,
            }, actions.back),
            ui.spacer(),
            ui.text(status, { key: "team-status", size: 12, color: "text-weak", role: "status" }),
            button(v, {
                key: "team-save",
                text: creating ? "Crear perfil" : "Guardar cambios",
                variant: "primary",
                loading: state.saving,
                disabled: state.saving || pending.length > 0 || (!creating && !draft.dirty),
            }, actions.save),
        ]
    );
}

// Model picker ---------------------------------------------------------------------------------

// The models the picker offers for the current search, and whether the agent can take any at all.
function candidates(state, query) {
    const known = state.catalog;
    const draft = state.draft;
    const rosters = state.rosters;
    const out = [];
    let eligible = 0;
    if (known == null || draft == null || rosters == null) return [out, eligible];
    for (const entry of known.models) {
        if (state.target === "*" || model.options(draft.team, state.target, entry, rosters.efforts).length > 0) {
            eligible += 1;
            if ((state.provider === "*" || entry.provider === state.provider) && model.matches(entry, query)) {
                out.push(entry);
            }
        }
    }
    return [out, eligible];
}

function pickerScreen(env, v) {
    const state = env.state;
    const actions = env.actions;
    const known = state.catalog;
    const draft = state.draft;
    if (known == null || draft == null) return editorScreen(env, v);
    const all = state.target === "*";
    const query = env.search.Text();
    const [found, eligible] = candidates(state, query);
    const selected = all ? null : (draft.agents[state.target] || {}).model;

    const providers = [{ value: "*", label: "Todos los proveedores" }];
    const seen = new Set();
    for (const entry of known.models) {
        if (!seen.has(entry.provider)) {
            seen.add(entry.provider);
            providers.push({ value: entry.provider, label: entry.providerName });
        }
    }

    const top = [
        ui.row({ w: "full", gap: 8, align: "center" }, [
            ui.field({
                key: "team-search",
                editor: env.search,
                placeholder: "Buscar modelo o proveedor",
                label: "Buscar modelo",
                icon: "magnifying-glass",
                grow: 1,
                minW: 0,
                keys: ["Escape"],
                focusDown: "team-models",
            }),
            ui.select({
                key: "team-provider",
                w: 200,
                value: state.provider,
                options: providers,
                label: "Proveedor",
                onChange: v.Handler((event) => {
                    if (event.value) actions.provider(event.value);
                }),
            }),
        ]),
    ];

    const body = [];
    if (eligible === 0) {
        body.push(notice("team-no-variants", "warning", known.variantsKnown
            ? `Ningún modelo del catálogo ofrece una variante válida para ${state.target}.`
            : `El catálogo no confirma variantes, y ${state.target} las necesita.`, [
            button(v, { key: "team-catalog-retry", text: "Reintentar", variant: "neutral", size: "small", loading: state.catalogLoading }, actions.reloadCatalog),
        ]));
    } else if (found.length === 0) {
        body.push(ui.col({ key: "team-no-match", w: "full", py: 32, align: "center" }, [
            ui.text("Ningún modelo coincide con la búsqueda.", { color: "text-weak" }),
        ]));
    } else {
        const rows = [];
        for (const [index, entry] of found.entries()) {
            if (index >= PICKER_LIMIT) break;
            const variants = entry.variants.length > 0 ? entry.variants.join(" · ") : "";
            const cells = [
                ui.col({ grow: 1, minW: 0, gap: 1 }, [
                    ui.text(entry.name, { size: 13, color: "text-strong", truncate: true }),
                    ui.text(entry.id, { size: 11, mono: true, color: "text-weak", truncate: true }),
                ]),
                ui.text(variants, { size: 11, color: "text-weaker", maxW: 220, truncate: true }),
            ];
            if (selected === entry.id) cells.push(ui.icon("check", { size: 16, color: "accent" }));
            rows.push(ui.row({
                key: `team-pick-${entry.id}`,
                w: "full",
                px: 10,
                py: 6,
                gap: 10,
                align: "center",
                radius: 6,
                hover: "surface-hover",
                press: "surface-press",
                selected: selected === entry.id,
                focusable: true,
                role: "button",
                label: `${entry.name}, ${entry.id}`,
                onPress: v.Handler(() => {
                    actions.choose(entry.id);
                }),
            }, cells));
        }
        body.push(ui.frame({ key: "team-models", w: "full", direction: "col", gap: 1, role: "list", label: "Modelos", focusGroup: true }, rows));
    }
    if (known.hidden > 0) {
        body.push(ui.text(`${count(known.hidden, "modelo oculto", "modelos ocultos")}: su id no es compatible con los perfiles.`, HINT));
    }

    const total = found.length > PICKER_LIMIT
        ? `${PICKER_LIMIT} de ${found.length}: escribí para acotar`
        : count(found.length, "modelo", "modelos");

    return screen(
        "picker",
        all ? "Un modelo para todos" : `Modelo para ${state.target}`,
        !all && model.bound(draft.team, state.target)
            ? "Solo modelos con variantes confirmadas por el catálogo."
            : "Después podés ajustar la variante.",
        top,
        body,
        [
            button(v, { key: "team-back", text: "Volver", icon: "outline-arrow-left", variant: "ghost" }, actions.back),
            ui.spacer(),
            ui.text(total, { key: "team-total", size: 12, color: "text-weaker" }),
        ],
        all ? "team-model-all" : `team-model-${state.target}`
    );
}

function render(env, v) {
    const current = env.state.screen;
    if (current === "detail") return detailScreen(env, v);
    if (current === "setup") return setupScreen(env, v);
    if (current === "editor") return editorScreen(env, v);
    if (current === "picker") return pickerScreen(env, v);
    return listScreen(env, v);
}

module.exports = { render, candidates };
