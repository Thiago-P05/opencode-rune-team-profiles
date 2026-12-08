--!strict
-- Leave nil for Node on PATH and the bridge under the dev channel's plugins-override folder.
-- The default assumes this folder is named opencode-rune-team-profiles. See README for other
-- Rune channels, custom plugin directories, and how editing this file affects plugin trust.
return {
    node = nil :: string?,
    -- Absolute plugin folder override; Node appends bridge/cli.js.
    pluginDir = nil :: string?,
    -- Optional absolute path to cli.js; takes precedence over pluginDir.
    bridge = nil :: string?,
    -- Absolute profile directory override. nil shares Team-Profiles' default directory.
    profileDir = nil :: string?,
}
