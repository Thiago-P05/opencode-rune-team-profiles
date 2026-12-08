// Pure rules, mirroring the terminal's /team (tui.js) and the bridge's validation. The bridge
// stays the authority: these only keep the form from offering what it would reject.

const LEGACY = "legacy";
const SLIM = "oh-my-opencode-slim";

const RESERVED = Object.create(null);
for (const name of ["con", "prn", "aux", "nul", "create"]) RESERVED[name] = true;
for (let n = 1; n <= 9; n += 1) {
    RESERVED["com" + n] = true;
    RESERVED["lpt" + n] = true;
}

function teamLabel(team) {
    return team === SLIM ? "OH-MY-OPENCODE-SLIM" : "FULL CHATGIPITI";
}

function teamOf(profile) {
    return profile && profile.team === SLIM ? SLIM : LEGACY;
}

// Why `name` can't be a new profile; null when it can. An empty name is simply not ready.
function nameError(name, taken) {
    if (name === "") return null;
    if (!/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(name)) {
        return "Usá letras sin tilde, números, guion o guion bajo. Empezá con letra o número.";
    }
    if (name.length > 64) return "Usá 64 caracteres como máximo.";
    const lower = name.toLowerCase();
    if (RESERVED[lower]) return "Ese nombre está reservado.";
    for (const other of taken) {
        if (String(other).toLowerCase() === lower) return `Ya existe un perfil llamado ${other}.`;
    }
    return null;
}

function validModelId(id) {
    return typeof id === "string" && /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_./-]+$/.test(id);
}

// As the terminal: slim agents and the designer only take the efforts their model lists.
function bound(team, agent) {
    return team === SLIM || agent === "designer";
}

function options(team, agent, entry, efforts) {
    if (!bound(team, agent)) return efforts.slice();
    const out = [];
    if (entry == null) return out;
    const variants = Array.isArray(entry.variants) ? entry.variants : [];
    for (const effort of efforts) {
        if (variants.includes(effort)) out.push(effort);
    }
    return out;
}

function defaultVariant(team, agent, variants, previous) {
    if (previous != null && variants.includes(previous)) return previous;
    if (!bound(team, agent)) return "medium";
    if (variants.includes("high")) return "high";
    return variants[0];
}

function complete(setting, efforts) {
    if (setting == null) return false;
    const id = setting.model;
    const variant = setting.variant;
    return id != null && validModelId(id) && variant != null && efforts.includes(variant);
}

function pending(draft, efforts) {
    const out = [];
    for (const agent of draft.roster) {
        if (!complete(draft.agents[agent], efforts)) out.push(agent);
    }
    return out;
}

// The profile exactly as the terminal writes it.
function profile(draft) {
    const agents = {};
    for (const agent of draft.roster) {
        const setting = draft.agents[agent];
        agents[agent] = { model: setting.model, variant: setting.variant };
    }
    const out = { agents };
    if (draft.team === SLIM) out.team = SLIM;
    return out;
}

// Every word of `query` somewhere in the model's id, name or provider.
function matches(entry, query) {
    const haystack = `${entry.id} ${entry.name} ${entry.providerName}`.toLowerCase();
    for (const word of query.toLowerCase().split(/\s+/)) {
        if (word === "") continue;
        if (!haystack.includes(word)) return false;
    }
    return true;
}

module.exports = {
    LEGACY,
    SLIM,
    RESERVED,
    teamLabel,
    teamOf,
    nameError,
    validModelId,
    bound,
    options,
    defaultVariant,
    complete,
    pending,
    profile,
    matches,
};
