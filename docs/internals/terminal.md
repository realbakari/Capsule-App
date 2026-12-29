# The terminal command

`capsule` is a thin client. The desktop app owns projects, conversations, agents and
permissions, and the command draws them. It never opens the database, starts an
agent or reads the Gateway.

## Parts

| Part | Where |
| --- | --- |
| Protocol, socket name, line framing | `packages/shared/src/local-access.ts` |
| Listener and scope check | `packages/remote/src/local.ts` |
| What each call may carry | `apps/desktop/src/main/remote-control.ts`, transport `terminal` |
| Installing and removing the command | `apps/desktop/src/main/terminal-command.ts` |
| The program | `apps/desktop/src/cli/`, built to `out/main/cli.js` |

The installed file is a short shell script that runs the app's own executable as Node
with `cli.js`, so there is no second runtime to ship or update.

## Finding the project

- `cli/worktree.ts` matches a folder to a project by its path first. Failing that, it
  looks for a conversation that works in that folder, then for projects with the same
  Git common directory. It reads `.git` and `commondir` itself and runs nothing.
- When several projects match, a terminal asks. `run`, `list`, `open` and `add` name
  them and stop, because a script must not get one by chance.
- A match by worktree does not change where a conversation runs. The command says which
  folder that is, on standard error for `run`, so the answer stays alone on standard output.
- The app checks the same way before it adds a folder, so a worktree is not added as a
  second project.

## Trust boundary

- `terminalCommand` is off by default. Off removes the script, closes the socket and
  ends its connections.
- The socket lives in the profile folder with mode 0600. The listener replaces a stale
  socket, but refuses a live one and any file that is not a socket.
- A caller must greet with the protocol number first. Only named channels are answered.
  Everything else is refused by name on the host, as for a paired device.
- `remoteControlArgs` drops permission profiles and folders from a new conversation, so
  a terminal cannot ask for more than the app's own defaults.
- An agent Capsule starts has its conversation's id in `CAPSULE_THREAD`. The command
  passes it on, and `createSession` gives the new conversation the stricter of that
  one's permission and the default, as for an agent's tasks. An agent on the Gateway
  has no such variable, and any agent could unset it.
- A program under the same account can use the socket, including one an agent starts.
  That is why it is opt-in and why the setting says so. `capsule run` never answers a
  request, and there is no command that does so without a person at the keyboard. These
  are obstacles, not a boundary: a program can speak the protocol itself.
- The installer writes only a file it wrote before or one that does not exist. It
  reports another `capsule` earlier in the `PATH` and does not touch it.

## Drawing

- Everything from an agent, file or title passes through `clean`, which removes
  terminal controls. A request passes through `reveal`, which shows them, because
  something hidden in a command would still run.
- Capsule owns the whole window on the alternate screen. The shell's rows come back when
  it leaves, followed by the last turn. The conversation was printed into the normal
  scrollback until 0.20.0. That left the shell's rows above it, left the rest of a tall
  window empty and kept old rows at the width they were printed at.
- `Transcript` keeps the conversation as blocks that make their own lines for a width, so
  a new size lays out everything again. The place someone scrolled to is a block and a
  line in it, and holds when more arrives or the width changes.
- The foot (activity, queue, message box or request) is laid out first, for the rows
  there are, and the conversation gets the rest. A short window loses the space around a
  request, then the agent's reason, and never the choices.
- Lines use the window's whole width. A cap at 120 columns left empty space on both sides
  of a wide window. The column beside the conversation takes its share only once there are
  tasks or changes, and then stays until the conversation closes.
- Only rows that changed are written.
- Mouse reporting is on only while the conversation shows, for its wheel and for
  selecting. The terminal does both by itself in lists and readers. Copying uses
  `pbcopy`, or OSC 52 over SSH, which Terminal does not support.
- A mouse report can arrive in pieces on a slow connection. A piece is held and then
  dropped, and never becomes text in the message.
- Panels are whole rows. Half-block edges left a seam in Terminal, which takes them from
  the font.
- Colors are mixed from the terminal's reported background and text, and raised until
  they are readable. Without a reply, the terminal's own sixteen colors are used.
  `NO_COLOR` removes color.
- A request takes no key until 700 ms without typing, and each new one starts that
  pause again.

## Checking a change

Run the tests in `apps/desktop/src/cli`, `packages/remote/src/local.test.ts` and
`apps/desktop/src/main/terminal-command.test.ts`. Try the command only against a
disposable profile with `HOME` set to a disposable folder, because turning the setting
on writes to the home folder.
