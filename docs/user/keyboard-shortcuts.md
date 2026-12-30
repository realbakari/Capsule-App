# Keyboard shortcuts

Press `⌘/` in Capsule to see every shortcut, including the ones you changed. Press
it again to close the list.
Keys here are written for a Mac. On Windows and Linux, read `⌘` as `Ctrl`, `⌥`
as `Alt` and `⇧` as `Shift`.

## General

| Action | Keys |
| --- | --- |
| Command palette | `⌘K` |
| New conversation | `⌘N` |
| Open folder | `⌘O` |
| [Quick task](mac.md#quick-task), from any app (Mac) | `⌥⇧Space` |
| Open the conversation's folder in your favorite app | `⌥⌘O` |
| Settings | `⌘,` |
| Every shortcut | `⌘/` |
| Make the interface larger, smaller or actual size | `⌘+`, `⌘-`, `⌘0` |
| Close the palette, a file search, or the terminal tab or panel you are in; otherwise the window | `⌘W` |
| Close the window | `⇧⌘W` |

## Move around

| Action | Keys |
| --- | --- |
| Next or previous conversation in the sidebar | `⌃Tab`, `⌃⇧Tab` |
| One of the first nine conversations in the sidebar | `⌘1` to `⌘9` |
| Back or forward | `⌘[`, `⌘]` |
| Next conversation waiting for you | `⇧⌘A` |
| Settle and go to the next conversation waiting for you | `⌘E` |
| Mark unread | `⇧⌘U` |
| Undo the latest archive, settle or snooze while its notice shows | `⌘Z` |
| Select several conversations in the sidebar | `⌘`-click, `⇧`-click, or `⇧↑` and `⇧↓` |
| Next or previous region: sidebar, conversation, message box, terminal, panel, notifications | `F6`, `⇧F6`. In a terminal, `Ctrl+F6` sends `F6` to the program |
| Search files by name | `⌘P` |
| Search in files | `⇧⌘F` |

## Conversation

| Action | Keys |
| --- | --- |
| Find in the conversation, or in the panel or terminal you are in | `⌘F` |
| Next or previous match | `Enter`, `⇧Enter` |
| Jump to a prompt | `⇧⌘J` |
| Previous or next turn | `⌥⌘↑`, `⌥⌘↓` |
| Scroll the conversation from the message box | `Page Up`, `Page Down` |
| Stop the running turn | `⌘.`, or `Esc` in the message box |
| Open a reply's link in your system browser | `⌥`-click |

On Windows and Linux, open **Find…** from the terminal's menu, because `Ctrl+F`
belongs to the shell.

## Message box

| Action | Keys |
| --- | --- |
| Send | `Enter` or `⌘Enter`. Only `⌘Enter` if you changed **Send key** |
| New line | `⇧Enter` |
| Send and start another conversation | `⇧⌘Enter` |
| Queue instead of steer, or steer instead of queue | `⌥Enter` |
| Send the first queued message now | `⌥⌘Enter` |
| Edit the last queued message | `⌥↑` in an empty box |
| Recall an earlier prompt, or come back | `↑`, `↓` in an empty box |
| Use or dismiss the suggested message | `Tab`, `Esc` in an empty box |
| Move to the message box | `⇧Esc`, or start typing |
| Choose the model | `⇧⌘M` |
| Choose the reasoning effort | `⇧⌘E` |
| Next favorite model | `⌥⌘M` |
| Choose permissions | `⇧⌘P` |
| Switch between Plan and Act | `⇧Tab` |
| Stash the prompt, or open the stash from an empty box | `⌘S` |
| Mention files from disk | `⇧⌘O` |
| Paste long text without making an attachment | `⇧⌘V` |
| Start or finish dictation (Mac) | `⇧⌘L` |

Type `/` for commands, `@` for files and context, `$` for skills, `#` for GitHub
issues, or `!` first to run a command. See [Attach
context](composer.md#attach-context).

## Panel and terminal

| Action | Keys |
| --- | --- |
| Show or hide the sidebar | `⌘B` |
| Show or hide the panel | `⌘\` |
| Reopen the panel you closed | `⇧⌘T` |
| Review | `⇧⌘D` |
| Browser | `⇧⌘B` |
| Side chat | `⇧⌘K` |
| Show or hide the terminal | `⌘J` |
| Next or previous terminal tab | `⌥⌘→`, `⌥⌘←` |
| Name a terminal tab | `F2` on the tab, or double-click it |
| Add the terminal selection to your message | `⌘L` in the terminal. `Ctrl+Shift+L` on Windows and Linux |
| Open a terminal link | `⌘`-click |

When the panel shows its list, press a letter: **R** Review, **B** Browser,
**M** Simulator, **F** Files or **S** Side chat. The list has only what applies
to the conversation.

In Review, use `j` or `↓` for the next block of changes, `↑` for the previous
one, `k` to keep, `u` to unstage and `x` to reject.

On Windows and Linux, `Ctrl` with one letter or number belongs to the shell
while you type in a terminal. For example, `Ctrl+E` moves to the end of the
line.

On a Mac, turn on **Option as Meta in the terminal** under **Settings →
Appearance** to use shell and editor shortcuts such as `⌥F` and `⌥B`.

## Search the command palette

- The first letters of words are enough: `gtf` finds **Go to file…**.
- `>` searches only commands.
- `#42` finds the conversation with pull request 42, and `#name` finds a tag.
- `git` lists the Git commands. **Commit…** opens Review with the message
  focused.

Archived conversations and their messages are listed last.

## Change a shortcut

Open **Settings > Shortcuts**, select a shortcut and press the new keys. Press
two keys in a row for a sequence, such as `⌘G` then `⌘S`. If another command has
those keys, choose **Use it here** or **Keep both as they are**.

**Unbind** removes the keys and **Reset** returns the default. **Add a
binding…** gives keys to one of your commands or a project action.

The application menu owns some keys, which you cannot change: `⌘K`, `⌘N`, `⌘O`,
`⇧⌘O`, `⌘,`, `⇧⌘N`, `⇧⌘S`, `⇧⌘R`, `⌘+`, `⌘-`, `⌘0` and standard ones such as
`⌘W`, `⌘Q`, `⌘C` and `⌘Z`. On Windows and Linux it also owns `Ctrl+Shift+I`,
`F11` and `Ctrl+Y`.

In a paired browser, shortcuts are read only, and the browser may take some keys
first.

## keybindings.json

Shortcuts are saved in `~/.capsule/keybindings.json`. Each block says where its
bindings work and maps keys to actions:

```jsonc
[
  {
    "context": "global",
    "bindings": {
      "cmd+g cmd+s": "toggle-sidebar",
      "cmd+p": null,
      "cmd+shift+r": "command:review",
      "ctrl+alt+d": "action:dev"
    }
  },
  {
    "context": "composer",
    "bindings": { "ctrl+r": "command:review" }
  }
]
```

| Part | Values |
| --- | --- |
| Context | `global`, `composer`, `panel`, `review`, `terminal`, `palette`. The place you are in is checked first, then `global`. |
| Keys | `cmd`, `ctrl`, `alt` or `option`, and `shift`, joined to a key by `+`. `cmd` is Control on Windows and Linux. A space makes a sequence, with 1.5 seconds for the second key. |
| Shortcut id | For example `toggle-sidebar`, `open-review`, `stop-turn` or `focus-composer`. Binding one replaces its default keys. |
| `command:<name>` | Puts one of your [commands](commands.md) in the message box. |
| `action:<name>` | Runs the project's action of that name. |
| `profile:<name>` | Starts a conversation with that [profile](profiles.md). |
| `null` | Removes whatever holds those keys. |

Later entries win. Capsule skips a line it cannot read and lists it in
**Settings > Diagnostics**.
