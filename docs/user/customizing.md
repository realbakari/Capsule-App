# Choose where a rule goes

There are several ways to teach your agents how you work. They differ in who reads
them, when, and whether an agent can ignore them.

## Pick by what you want

| You want | Use | For example |
| --- | --- | --- |
| Agents to know your project’s rules | [`AGENTS.md`](#write-agentsmd) | “Use pnpm. Run the tests before you finish.” |
| Agents to remember a fact on this computer | [Memory](memory.md) | “The test database is on port 5433.” |
| To send the same request again | [A command](commands.md) | `/review-pr 123` |
| To teach a method | [A skill](skills.md) | How you write a migration, step by step |
| To start in a certain way | [A profile](profiles.md) | “Reviewer”: Codex, high effort, asks first |
| Something to run every time | [A hook](hooks.md) | Format the code after every turn |
| To allow or refuse a kind of action | [A permission rule](settings-files.md#permission-rules) | Never edit `.env` |
| To reach another service | [An MCP server](settings-files.md#mcp-servers) | Your issue tracker |
| Work to start on a schedule | [An automation](automations.md) | Sort new issues at nine |
| Several of these in one go | [A plugin](plugins.md) | Your team’s setup |

## Advice or a guarantee

> [!WARNING]
> `AGENTS.md`, memory, skills and profile instructions are advice. An agent reads
> them and nearly always follows them, but nothing makes it.

If something must never happen, use a permission rule or a hook. Capsule applies
those itself. It holds each step of Claude Code on this computer against your
`deny` and `ask` rules. Other agents reach a rule only when they ask, so do not
use **Full** with them where a rule matters.

Take “don’t touch the lock file”. As a line in `AGENTS.md`, it is a request. As a
rule, it is refused:

```jsonc title=".capsule/settings.json"
{
  "permissions": {
    "deny": ["edit(pnpm-lock.yaml)"]
  }
}
```

## Write AGENTS.md

This is a whole file. It says only what an agent could not work out from the code:

```markdown title="AGENTS.md"
# Orders app

A shop for used books. `web/` is the site, `api/` the server, `shared/` both.

- Install with `pnpm install`. Never use npm.
- Before you finish: `pnpm test` and `pnpm lint`.
- Prices are whole cents. Never use a decimal number for money.
- Every page works at phone width and in dark mode.
- Do not edit `api/generated/`. Change `api/schema.yaml` and run `pnpm generate`.
```

Agents look for different files:

| Agent | Reads |
| --- | --- |
| Claude Code | `CLAUDE.md`, or `AGENTS.md` when there is no `CLAUDE.md` |
| Gemini CLI | `GEMINI.md` |
| Codex and most others | `AGENTS.md` |

> [!WARNING]
> If a project has both, Claude Code does not see `AGENTS.md`. Put the line
> `@AGENTS.md` at the top of `CLAUDE.md`, and every agent works from the same rules.

To check that an agent read it, ask in a new conversation:

```prompt
Which rules do you have for this project, and which file did each come from?
```

## Where the files are

<!-- figure: folders -->

Commit the files in your project, and everyone who works on it gets the same setup.
`settings.local.json` is the exception. It is yours, and Capsule keeps it out of
Git.

Anything in a project that can run code or approve work waits until you [trust the
project](settings-files.md#trusting-a-project).

## Start small

1. Type `/init`, and the agent writes a first `AGENTS.md`. Cut it down to what it
   could not have worked out from the code.
2. The second time you type the same request, save it as a command.
3. When an agent forgets a rule that matters, turn the rule into a check, a hook or
   a permission rule.

> [!TIP]
> Keep `AGENTS.md` under 200 lines. Agents read all of it with every conversation, and a rule
> on line 300 is easy to miss.
