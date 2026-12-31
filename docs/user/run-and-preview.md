# Run and preview your project

Start your project, open it in a browser, edit its files and use a terminal, all
beside the conversation.

## Run project actions

An action is a saved command, such as `npm run dev`.

1. Open **Details** and choose **Add project action**.
2. Enter the command, and a preview URL if it starts a server.
3. Run it from **Details**, or from the command palette as **Run project action:
   …**.

The action runs in the conversation's folder, in its own terminal tab. Press
`⌃C` or close the tab to stop it. With a preview URL, the browser panel opens
that address and waits up to a minute for the server to answer.

- An action can also run when a conversation gets its own worktree. Turn on
  **Wait for this before the first message** to hold the agent until it
  finishes. See [Preparing a worktree](project-file.md#preparing-a-worktree).
- An action marked **shared** comes from the project file, so change it there.
- A project holds up to 24 local actions, each up to 2,000 characters.
- Actions do not run in Strict sandbox or from a paired device.

## Preview a local app

Open **Browser** in the panel (`⇧⌘B`). It lists the web servers running on this
computer, then this project's actions with a preview URL, which start when you
select them. Select one, or type an address. For an iOS app, use the [iOS
Simulator](simulator.md).

- **Device size** switches between **Responsive**, **iPhone**, **iPad** and
  **Desktop**. It does not emulate touch.
- **Appearance**, in the same menu, shows the page in **Light** or **Dark**
  without changing Capsule's theme. **System** goes back.
- **Inspect element** attaches the element you select to your message, with its
  selector, HTML, styles and a screenshot.
- **Capture screenshot** copies the page as an image. Choose **Attach to
  message** in the notice to add it to your message.
- `⌘F` finds text on the page.
- `⌘L` goes to the address.
- Shortcuts for the terminal, the panels, **Stop** and other conversations work while
  you are in a page. The page keeps the rest, such as `⌘B` for bold.
- A page can copy text from its own buttons, and full screen fills the panel.
  Downloads, reading the clipboard, and the camera, microphone and location are
  blocked. Use **Open in system browser** when a page needs them.
- If a server on this computer uses its own HTTPS certificate, choose **Open
  anyway**. Capsule remembers that until you quit it or clear cookies and site
  data. If the certificate changes, it asks again.

All browser pages in Capsule share cookies. **Clear cookies and site data** in
**More options** can sign you out of every site.

### Work with a page that is wrong

Start the server, open the page, then say what you see:

```prompt
Open localhost:3000/orders, add a filter and reload. The filter is gone. Find out why, fix it, and show me the page after a reload.
```

| You see | Try |
| --- | --- |
| The page does not load | Look at the action's terminal tab. The server may have stopped, or use another port. |
| Another project's page opens | Two projects use the same port. Stop one, or give one another port. |
| An old version of the page | Choose **More options → Hard reload**. |
| The page is blank | Ask the agent to read the page's errors. It can see its console and failed requests. |

### Two servers at once

Give each its own action, such as **Web** and **API**, with its own preview URL. In
worktrees, let each copy choose a free port, so that two agents can run the app at the
same time.

### Let an agent use the page

An agent running on this computer can use the page if you allow it. Open **Agent
control** (the shield) and choose **Allow agent control**, or choose **Allow**
when the agent asks. That is the only question: Capsule does not ask again for
each click, except while the agent is planning.

The agent can read the page, click, hover, drag, type, choose from lists, press
keys, scroll, go back and forward, and take screenshots. It can also change the
page's size and appearance. On pages served by this computer it can run a script
to check something.

This gives the agent access to what is visible, including pages you are signed
in to. Access ends when you turn it off, switch conversations or close or hide
the browser. Agents cannot enter passwords, card numbers or one-time codes,
upload or download files, or answer a page's alerts.

### Watch the agent check its work

An agent can open a page that runs on your computer, such as
`localhost:3000`, without asking. It gets a private page with none of your
sign-ins, and that page cannot load or send anything to other websites. Fonts or
pictures from another site are missing there.

You see the page live in the conversation, with a pointer where the agent clicks
and types. Select the picture to enlarge it, or open the same address in your own
Browser panel.

To let agents open other websites this way too, turn on **Agents open any
website** in **Settings › General**. It is off until you turn it on.

Gateway agents do not get these tools. Their browser access depends on the
Gateway.

### Keep a page open in the background

Under **Agent control**, expand **Background page** and choose **Start from
address bar**. This opens a separate page without your sign-ins. It closes after
30 minutes, when you close it, when you archive or delete the conversation, or
when Capsule quits. Up to four can run at once.

- **Allow background agent control** gives the conversation's agent that page
  instead of the visible one.
- **Share preview with paired viewers** sends the page's address and screenshots
  to your paired devices, including anything sensitive on it. Stopping does not
  erase what a device already received.

## Browse and edit files

Open **Files** in the panel. Right-click a file or folder to open, mention or
copy its path. **Copy file** copies a file itself, to paste in Finder, File
Explorer or an email. Files that Git ignores are dimmed.

Edits save automatically. If the file changed on disk while you had unsaved
text, Capsule asks you to reload or overwrite. If a save fails, the text stays
in the window only until Capsule quits, so copy it or save again before you
quit.

- `⌘P` finds a file by name. Return opens it, and `⌘Return` mentions it in your
  message. A few letters in order are enough: `fpv` finds `FilePreview`.
  Paste a line with the name, as in `src/app.ts:12`, to open the file there.
- `⇧⌘F` searches inside files. It lists 60 matching lines, three per file, and
  you can show more. Match case, whole words or a regular expression with the
  buttons beside the search. Binary files and files over 400 KB are skipped.
- Markdown files, `.mdx` included, open formatted, with a button for the source.
  Images from the project show in place. A link to another file opens it here,
  and a link to a section goes to its heading.
- CSV and TSV files open as a table and Mermaid files as a diagram, each with a
  button for the source. **Preview page** shows an HTML file in an isolated
  frame, without its linked styles or images.
- PDFs, sound and video open in the panel on this computer. A paired device
  shows only their name and size.
- A text file over 1 MB shows its first part and cannot be edited. Images over
  6 MB do not preview.
- On a Mac, **Quick Look** shows many other files, such as spreadsheets, slides and
  fonts. It is on a file that Capsule cannot show, and in every file's right-click
  menu.
- **Follow agent** opens each file the agent reads or edits, if the agent
  reports it. Opening a file yourself pauses it for that turn.

## Use the terminal

Press `⌘J` to open a terminal in the conversation's folder. Shells keep running
when you hide the terminal or switch conversations. They end when you close the
tab or quit Capsule.

Capsule asks before it closes a tab, a window or the app while a command is
running. Windows cannot tell Capsule that a command is running, so there it may
close without asking.

- You can keep eight tabs per folder. At eight, **+** is off until you close one.
  Each keeps 10,000 lines.
- A shell that prints faster than Capsule can show may be stopped with an error.
- Strict sandbox blocks new commands and input. It does not stop commands that
  are already running, and it does not sandbox the agent.
