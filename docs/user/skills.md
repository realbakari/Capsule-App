# Skills

A skill is a `SKILL.md` file of instructions that you attach to a message so the agent follows it. Nothing is attached unless you attach it.

## Skills that come with Capsule

Twelve skills are always there, for any agent:

| Skill | What it does |
| --- | --- |
| `explain-code` | Explains how a part of your project works, and why |
| `plan-change` | Turns a request into a short plan, with the risky part first |
| `find-the-cause` | Works a bug to its cause and fixes it once, with a test |
| `check-impact` | Finds what a change could break elsewhere, and tests the fact it rests on |
| `challenge-work` | Argues against a change or a plan, and keeps only what holds up |
| `prove-it-works` | Uses the finished work as a person would, and reports what was seen |
| `tidy-change` | Makes your changes smaller and clearer before a review |
| `clear-words` | Rewrites text so people understand it the first time |
| `refine-interface` | Makes a working screen look finished, checked up close in light and dark |
| `add-motion` | Decides whether something should move, then builds the motion |
| `product-scene` | Builds a picture or short animation of a product in use |
| `stress-test` | Tries to break a screen or a flow, and reports what broke |

In the skills library they are together under **Capsule**. They are plain instructions. To change one, copy it from its folder into `~/.agents/skills` and edit the copy under a new name.

## Attach a skill

Type `$` in the message box, or `/` and the skill's name, and pick one. You can attach one skill to each message, with or without text. The skill stays with your draft until you send it or remove it.

Capsule sends the skill's instructions with your message, to any agent. It does not send the skill's other files. An agent on this computer can open them in the skill's folder. An agent on another machine cannot.

Project skills belong to one folder. If you change the conversation's folder, pick the skill again. If a skill is gone, Capsule does not send the message and says so.

## Find installed skills

Open the skills library with `⇧⌘S`, or from **Settings → Skills & commands → Open skills library**. **Installed** lists skills from:

- the global folders of Claude Code, Codex, OpenCode, Cline, Antigravity and Gemini, and `~/.agents/skills`
- `.claude/skills`, `.agents/skills`, `.opencode/skills` and `.cline/skills` in the conversation's folder
- plugins
- the marketplace

Select a skill to read its instructions and files. **Attach to message** adds it to your next message. If you added a skill while Capsule was open, choose **Scan for new skills**.

Capsule never moves or deletes skills in another agent's folder. Skills you installed from the marketplace have **Uninstall**.

## Install from the marketplace

**Marketplace** lists skills from public repositories on GitHub. You need no account.

1. Search, then select a skill.
2. Read its instructions. A skill tells your agent what to do, so install only ones you trust.
3. Choose **Install and attach**, or use **+** on its row to install it.

If a refresh fails, Capsule keeps the last list and says why. GitHub limits anonymous requests per hour, so try again later.

To add results and install counts from skills.sh, enter a Vercel OIDC token as the **skills.sh token** in **Settings → Skills & commands**. Capsule encrypts it. These tokens expire after about 12 hours.

You can attach skills from a paired device, but you must install them on your computer.
