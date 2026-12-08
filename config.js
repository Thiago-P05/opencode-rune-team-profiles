// Settings the plugin reads at startup. Leave every value null for the defaults. Editing this
// file changes files Rune's trust hash covers, so the app asks again before the plugin runs.
//
// node        "node" on PATH, or an absolute path to the executable.
// pluginDir   Absolute folder of this plugin; Node appends bridge/cli.js. Use it for a custom
//             folder name, another Rune channel, or --plugin-dir. The default assumes this folder
//             is named opencode-rune-team-profiles under the dev channel's plugins-override.
// bridge      Absolute path to cli.js; takes precedence over pluginDir.
// profileDir  Absolute profile folder. null shares Team-Profiles' default directory.
module.exports = {
    node: null,
    pluginDir: null,
    bridge: null,
    profileDir: null,
};
