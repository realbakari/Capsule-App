# Skills

A skill is a `SKILL.md` file of instructions that you attach to a message so the agent follows it. Capsule attaches nothing by itself.

## Skills that come with Capsule

These are always there, for any agent. An agent reads the one that fits the work by
itself, so you do not need to attach it. Attach one when you want to be sure of it.

| For | Skills |
| --- | --- |
| Starting | `start-project`, `plan-change`, `divide-work`, `shape-code`, `find-out` |
| Keeping on | `keep-going`, `sort-reports` |
| Building | `write-tests`, `work-with-data`, `build-with-ai`, `make-it-fast`, `keep-it-safe` |
| Fixing | `find-the-cause`, `handle-outage`, `explain-code` |
| Design | `design-interface`, `refine-interface`, `add-motion`, `product-scene`, `make-a-video` |
| Checking | `check-impact`, `challenge-work`, `prove-it-works`, `use-the-app`, `stress-test`, `tidy-change` |
| Shipping | `work-in-git`, `finish-pull-request`, `upgrade-safely`, `release-safely` |
| Writing | `write-docs`, `clear-words`, `make-documents`, `teach-agents` |

`design-interface` has a chapter for each kind of screen: websites, Mac, iPhone,
Android, Watch, TV, Vision and widgets. Others cover type, motion, charts, wording,
accessibility, difficult content and keeping a design system.

`keep-it-safe` has chapters for apps, AI agents, and packages and releases.
`upgrade-safely` has one for rewriting old code, and `build-with-ai` one for tool servers.

When an agent opens one, the conversation shows **Read a guide**.

To stop agents from reading them by themselves, turn off **Settings > Agents >
Built-in guides**. You can still attach them.

In the skills library they are together under **Capsule**. They are plain instructions. To change one, copy its folder into `~/.capsule/skills` and edit the copy. With the same name, yours takes its place when an agent opens it.

## Attach a skill

Type `$` in the message box, or `/` and the skill's name, and pick one. You can attach one skill to each message, with or without text. The skill stays with your draft until you send it or remove it.

Capsule sends the skill's instructions with your message, to any agent. It does not send the skill's other files. An agent on this computer can open them in the skill's folder. An agent on another machine cannot.

Project skills belong to one folder. If you change the conversation's folder, pick the skill again. If a skill is gone, Capsule does not send the message and says so.

Some agents also find skills by themselves. Claude Code looks in `~/.claude/skills` and in the project's `.claude/skills`, and Codex in `~/.agents/skills` and `.agents/skills`. With `$` you can give any of them to any agent.

## Write your own

A skill is a folder with a `SKILL.md` in it. The description says when to use the
skill, and an agent picks a skill by it.

| Put it in | Who has it |
| --- | --- |
| `~/.capsule/skills` | You, in every project |
| `.capsule/skills` in a project | Everybody who works on the project |

Capsule tells every agent about these at the start of a conversation, and the agent opens the one that fits. It does this for a project's skills only after you trust the project. If a project skill and one of yours have the same name, the project's is used. An agent is told about 40 at most.

Outside Capsule, agents do not look in `.capsule`. If you also use a skill there, keep it in that agent's own folder. Capsule finds it in both.

```markdown title="~/.capsule/skills/write-migration/SKILL.md"
---
name: write-migration
description: >
  How we change the database. Use when a task adds, renames or removes a table
  or a column.
---
1. Write the change and its reverse in one file under `db/migrations`.
2. Never rename a column in one step. Add the new one, copy the data, and
   remove the old one in a later release.
3. Run `make migrate` and `make rollback` on a copy, and show both outputs.
```

- Write what the agent could not know: your order of steps, your names, your traps.
- Keep it to one page. Put long tables or examples in a second file beside it, and
  say when to read that file.
- Try it on a real task in a new conversation, and see whether the agent follows it.

### When an agent never picks your skill

An agent sees only the name and the description until it opens a skill. Say what it does, then when to use it, in the words you would type yourself.

| Description | What happens |
| --- | --- |
| Helps with the database | The agent cannot tell when this applies. |
| How we change the database. Use when a task adds, renames or removes a table or a column. | It opens the skill when you ask for a new column. |

Test it with a message that needs the skill and does not name it:

```prompt
People should be able to add a phone number to their profile. Before you start, tell me which of your skills apply.
```

## Find installed skills

Open the skills library with `⇧⌘S`, or from **Settings → Skills & commands → Open skills library**. **Installed** lists skills from:

- `~/.capsule/skills`, and `.capsule/skills` in the conversation's folder
- the global folders of Claude Code, Codex, OpenCode, Cline, Antigravity and Gemini, and `~/.agents/skills`
- `.claude/skills`, `.agents/skills`, `.opencode/skills` and `.cline/skills` in the conversation's folder
- plugins
- the marketplace

Select a skill to read its instructions and files. **Attach to message** adds it to your next message. If you added a skill while Capsule was open, choose **Scan for new skills**.

Capsule never moves or deletes skills in another agent's folder. Skills you installed from the marketplace have **Uninstall**.

## Install from the marketplace

**Marketplace** lists skills from public repositories on GitHub. You need no account.

1. Search, then select a skill.
2. Read its instructions. A skill tells your agent what to do, so install only ones you trust. Capsule installs the `SKILL.md` alone, and says so when the instructions need other files.
3. Choose **Install and attach**, or use **+** on its row to install it.

If a refresh fails, Capsule keeps the last list and says why. GitHub limits anonymous requests per hour, so try again later.

To add results and install counts from skills.sh, enter a Vercel OIDC token as the **skills.sh token** in **Settings → Skills & commands**. Capsule encrypts it. These tokens expire after about 12 hours.

You can attach skills from a paired device, but you must install them on your computer.
