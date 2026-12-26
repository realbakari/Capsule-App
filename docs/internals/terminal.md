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

## Trust boundary

- `terminalCommand` is off by default. Off removes the script, closes the socket and
  ends its connections.
- The socket lives in the profile folder with mode 0600. The listener replaces a stale
  socket, but refuses a live one and any file that is not a socket.
- A caller must greet with the protocol number first. Only named channels are answered.
  Everything else is refused by name on the host, as for a paired device.
- `remoteControlArgs` drops permission profiles and folders from a new conversation, so
  a terminal cannot ask for more than the app's own defaults.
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
- The conversation is printed into the terminal's normal scrollback. Only the box and
  the current step below it are redrawn. Home, lists and readers use the alternate
  screen.
- Terminals rewrap printed rows differently when they get narrower, so the conversation
  is drawn again from its own blocks. What the shell printed before is scrolled up
  first and never erased.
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
