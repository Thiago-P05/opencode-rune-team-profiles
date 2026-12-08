// Test only: stands in for the Server service with answers shaped as the real /api/model and
// /api/agent ones.
const FAIL = false;

function model(provider, id, name, variants, extra) {
    const out = {
        id,
        modelID: id,
        providerID: provider,
        name,
        variants: variants.map((variant) => ({ id: variant, settings: {} })),
        status: "active",
        enabled: true,
    };
    return Object.assign(out, extra || {});
}

const MODELS = [
    model("anthropic", "claude-opus-5-5", "Claude Opus 5.5", ["low", "medium", "high"]),
    model("openai", "gpt-6-astra", "GPT-6 Astra", ["minimal", "low", "high", "xhigh"]),
    model("opencode-go", "flash", "Go Flash", ["high", "max"]),
    model("xai", "novar", "Sin Variantes", []),
    model("xai", "apagado", "Apagado", ["high"], { enabled: false }),
    model("xai", "viejo", "Viejo", ["high"], { status: "deprecated" }),
    model("openrouter", "algo:free", "Con dos puntos", ["high"]),
];

function agent(id, provider, name, variant) {
    return { id, name: id, model: { id: name, providerID: provider, variant } };
}

const AGENTS = [
    agent("orchestrator", "openai", "gpt-6-astra", "xhigh"),
    agent("explore", "opencode-go", "flash", "default"),
    agent("builder", "anthropic", "claude-opus-5-5", "high"),
    { id: "judge", name: "judge" },
    agent("designer", "anthropic", "claude-opus-5-5", null),
];

module.exports = {
    IsLive() {
        return true;
    },
    IsLocal() {
        return true;
    },
    EncodeUri(text) {
        return text;
    },
    async RequestAsync(method, path) {
        await task.wait(0.15);
        if (FAIL) return { ok: false, status: 500, text: "", error: null };
        const data = path.includes("/api/model") ? MODELS : AGENTS;
        return { ok: true, status: 200, text: "", json: { location: {}, data } };
    },
};
