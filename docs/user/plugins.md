# Plugins

A plugin adds a set of commands, profiles, styles, themes, skills, hooks, MCP servers and a status line at once. Manage plugins in **Settings → Plugins**.

## Install a plugin

1. Choose **Install from folder…** or **Install from zip…**, or paste a Git address.
2. Read what it adds. Capsule lists every hook, server and command that runs shell, with the exact command line or address.
3. Fill in any options. Secrets go to the Keychain.
4. Install it.

**Hooks and shell commands in a plugin run with your account's rights.** Install only plugins you trust. Capsule runs nothing from a plugin before you install it. It installs a copy, so later changes to the source do not reach you until you install again. Installing a newer version keeps your options.

A plugin installed from a Git address has **Check for update** under **What it adds**. It shows what the newest version adds before you install it. Capsule does not keep an address that holds a password or token, so install that plugin again to update it.

A plugin can be up to 5,000 files and 50 MB.

## Turn off or remove

The switch turns a plugin off without removing it. **Uninstall** deletes its folder, options and secrets. Safe mode loads no plugins.

To remove one saved secret, type in its field, empty it and choose **Save options**.

## Let a plugin approve requests

A plugin's hooks can refuse a request or ask you about it. If one tries to approve a request, Capsule asks you instead. To allow that plugin's approvals, turn on **Let this plugin approve requests** in its settings. It starts off for every new install, even if you allowed a plugin of the same name before.

## Your first plugin

This one gives your team a command and a rule that runs after every turn.

1. Make a folder with these three files.

   ```json title="team-setup/capsule-plugin.json"
   {
     "name": "team-setup",
     "version": "1.0.0",
     "description": "Our review command, and formatting after each turn.",
     "author": { "name": "Web team" },
     "contributes": { "hooks": "./hooks.json" }
   }
   ```

   ```markdown title="team-setup/commands/review.md"
   ---
   description: Review this branch the way we do
   ---
   Read what this branch changes. List real problems only, the worst first.
   ```

   ```json title="team-setup/hooks.json"
   {
     "TurnEnd": [
       { "hooks": [{ "type": "command", "command": "pnpm format", "timeout": 60 }] }
     ]
   }
   ```

2. In **Settings → Plugins**, choose **Validate plugin folder…**. It names any mistake.
3. Choose **Load folder for development…**, then type `/review` in a conversation.
4. When it works, put the folder in a Git repository. Your team pastes its address.

### When a plugin does not work

| You see | Look at |
| --- | --- |
| Its command is not in the `/` menu | Whether the plugin is on, and the file ends in `.md` |
| Its hook never runs | **Settings → Diagnostics → Recent runs**, then [When a hook does not run](hooks.md#when-a-hook-does-not-run) |
| Its server is not offered to the agent | A new conversation. Servers are read when one starts. |
| An option is empty | **Save options** in the plugin's settings |

## Write a plugin

Put `capsule-plugin.json` at the top of a folder:

```jsonc
{
  "name": "team-setup",
  "version": "1.4.0",
  "description": "Our commands, review hooks and theme.",
  "author": { "name": "Platform team" },
  "capsule": ">=0.11",
  "contributes": {
    "commands": "./commands",
    "profiles": "./profiles",
    "styles": "./styles",
    "themes": "./themes",
    "skills": "./skills",
    "hooks": "./hooks.json",
    "mcpServers": "./mcp.json",
    "statusLine": { "items": ["branch"], "command": "sh \"${PLUGIN_ROOT}/line.sh\"" }
  },
  "userConfig": {
    "region": { "type": "enum", "title": "Region", "options": ["eu", "us"], "default": "eu" },
    "api_token": { "type": "secret", "title": "API token", "required": true }
  }
}
```

| Field | Rules |
| --- | --- |
| `name` | Required. Lowercase letters, digits and dashes. Names that look like part of Capsule are refused. |
| `version`, `description`, `author.name` | Required. The version is semantic, such as `1.4.0`. |
| `capsule` | The Capsule versions it works with, such as `>=0.11` or `^1.2` |
| `contributes` | Paths inside the plugin. Capsule also reads folders with the usual names. Hooks and servers use the [settings file](./settings-files.md) format. |
| `userConfig` | Options of type `string`, `number`, `boolean`, `enum`, `path` or `secret` |

Hooks, servers, commands and the status line can use these variables:

| Variable | Value |
| --- | --- |
| `${PLUGIN_ROOT}` | The plugin's folder |
| `${PLUGIN_DATA}` | A folder for its data, kept across updates |
| `${user_config.NAME}` | The option `NAME`. In a hook or status line command, it becomes the environment variable `CAPSULE_USER_CONFIG_NAME`. |

A secret reaches only a hook's environment, or a server's `env` and `headers`.

Your own command, theme, profile, style, server or status line of the same name replaces the plugin's. Hooks add to yours.

## Test a plugin

- **Validate plugin folder…** runs every check and installs nothing.
- **Load folder for development…** uses the folder in place and picks up each save. **Remove** stops loading it and leaves the folder alone.
