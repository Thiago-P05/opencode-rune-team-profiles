--!strict
-- Test only: puts other plugins' console lines into the tree, so a headless run can't hide a
-- warning or an error. Draws nothing when there is none.
local plugin = require("@opencode/plugin")
local ui = require("@opencode/ui")

return plugin.defineWindow(function(ctx)
    local Console = ctx:GetService("Console")
    ctx:AddSlot({
        id = "lines",
        at = "window.bottom",
        render = function()
            local rows: { any } = {}
            for _, line in Console:Lines() do
                if line.plugin ~= "zz-console-probe" then
                    table.insert(rows, ui.text(`CONSOLE {line.plugin} {line.level}: {line.message}`, { key = `console-{#rows}`, size = 11, wrap = true }))
                end
            end
            if #rows == 0 then
                return nil
            end
            return ui.col({ w = "full", maxH = 60, scrollY = true }, rows)
        end,
    })
end)
