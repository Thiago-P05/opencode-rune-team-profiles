// The model and agent catalog, read only. Profiles are files on this machine shared with the
// terminal, so a window on a remote server reads the app's own server (`local:`) instead.

const model = require("./model");

function listOf(body) {
    if (body == null || typeof body !== "object") return null;
    const list = body.data != null && typeof body.data === "object" ? body.data : body;
    if (Array.isArray(list)) return list;
    return typeof list === "object" ? Object.values(list) : null;
}

function variantIds(raw) {
    const out = [];
    if (raw == null || typeof raw !== "object") return out;
    const entries = Array.isArray(raw) ? raw.map((item, index) => [index, item]) : Object.entries(raw);
    for (const [key, item] of entries) {
        let id = null;
        if (typeof item === "string") id = item;
        else if (item != null && typeof item === "object" && typeof item.id === "string") id = item.id;
        else if (typeof key === "string" && !Array.isArray(raw)) id = key;
        if (id != null) out.push(id);
    }
    return out;
}

function currentOf(agent) {
    const raw = agent.model;
    if (typeof raw === "string") {
        const hash = raw.indexOf("#");
        if (hash >= 0 && hash === raw.lastIndexOf("#")) return { model: raw.slice(0, hash), variant: raw.slice(hash + 1) };
        return { model: raw, variant: null };
    }
    if (raw == null || typeof raw !== "object") return null;
    const name = raw.id || raw.model || raw.modelID;
    if (typeof raw.providerID !== "string" || typeof name !== "string") return null;
    return { model: `${raw.providerID}/${name}`, variant: raw.variant };
}

// Async: yields to the host. Returns [catalog, why] — the catalog, or why there is none to choose from.
async function load(services) {
    const Server = services.Server;
    // An offline window has nothing to ask: only the app's own model list.
    const live = Server.IsLive();
    const here = !live || Server.IsLocal();
    const prefix = here ? "" : "local:";
    const directory = here ? services.Composer.Directory() : "";
    const query = directory !== "" ? `?location%5Bdirectory%5D=${Server.EncodeUri(directory)}` : "";

    const providerNames = Object.create(null);
    const hostEntries = here ? services.Models.List() : [];
    for (const entry of hostEntries) {
        if (entry.providerName != null) providerNames[entry.providerId] = entry.providerName;
    }

    const result = { models: [], byId: Object.create(null), agents: Object.create(null), agentsKnown: false, hidden: 0, variantsKnown: true };

    function add(provider, id, name, variants) {
        if (typeof provider !== "string" || typeof id !== "string") return;
        const full = `${provider}/${id}`;
        if (result.byId[full]) return;
        if (!model.validModelId(full)) {
            result.hidden += 1;
            return;
        }
        const entry = {
            id: full,
            provider,
            providerName: providerNames[provider] || provider,
            name: typeof name === "string" && name !== "" ? name : id,
            variants,
        };
        result.byId[full] = entry;
        result.models.push(entry);
    }

    async function read(path) {
        if (!live) return { ok: false, status: 0, text: "", error: "sin conexión" };
        return Server.RequestAsync("GET", `${prefix}${path}${query}`);
    }

    const response = await read("/api/model");
    const listed = response.ok ? listOf(response.json) : null;
    if (listed != null) {
        for (const item of listed) {
            if (item != null && typeof item === "object" && item.enabled !== false && item.status !== "deprecated") {
                add(item.providerID, item.id, item.name, variantIds(item.variants));
            }
        }
    }
    if (result.models.length === 0) {
        // The app's own list names the models but not their variants.
        result.variantsKnown = false;
        for (const entry of hostEntries) {
            add(entry.providerId, entry.modelId, entry.name, []);
        }
    }
    if (result.models.length === 0) {
        const why = response.error || (response.status > 0 ? `HTTP ${response.status}` : "sin respuesta");
        return [null, `El servidor no entregó modelos (${why}).`];
    }
    result.models.sort((a, b) => {
        if (a.providerName !== b.providerName) {
            const left = a.providerName.toLowerCase();
            const right = b.providerName.toLowerCase();
            if (left !== right) return left < right ? -1 : 1;
        }
        return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
    });

    const agents = await read("/api/agent");
    const agentList = agents.ok ? listOf(agents.json) : null;
    if (agentList != null) {
        result.agentsKnown = true;
        for (const agent of agentList) {
            if (agent != null && typeof agent === "object") {
                const id = agent.id || agent.name;
                const current = currentOf(agent);
                if (typeof id === "string" && current != null) result.agents[id] = current;
            }
        }
    }
    return [result, null];
}

module.exports = { load };
