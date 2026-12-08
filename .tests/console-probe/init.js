// Test only: puts other plugins' console lines into the tree, so a headless run can't hide a
// warning or an error. Draws nothing when there is none.
const plugin = require("@opencode/plugin");
const ui = require("@opencode/ui");

module.exports = plugin.defineWindow((ctx) => {
    const Console = ctx.GetService("Console");
    ctx.AddSlot({
        id: "lines",
        at: "window.bottom",
        render: () => {
            const rows = [];
            for (const line of Console.Lines()) {
                if (line.plugin !== "zz-console-probe") {
                    rows.push(ui.text(`CONSOLE ${line.plugin} ${line.level}: ${line.message}`, { key: `console-${rows.length}`, size: 11, wrap: true }));
                }
            }
            if (rows.length === 0) return null;
            return ui.col({ w: "full", maxH: 60, scrollY: true }, rows);
        },
    });
});
