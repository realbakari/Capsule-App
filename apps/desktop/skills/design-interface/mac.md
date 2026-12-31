# Mac and other desktop apps

A desktop app is used for hours, with a pointer and a keyboard, beside other windows. It is denser than a phone, quieter than a website, and never in the way.

## The window

- It resizes. Set a real minimum size, let the content take the extra room, and put side panels away before anything is squeezed. Open where and how the person left it.
- Keep the system's window controls, full screen and tiling. If you draw your own title bar, leave them room and let people drag the empty part.
- Two or three columns: places on the left, the work in the middle, details on the right. The work gets the space, and both sides can be hidden.
- One window per document or subject when people compare things. A dialog is for a question that blocks. Everything else is a panel, a popover or a sheet on its window.

## The menu bar and the keyboard

- Every command is in the menu bar, with its shortcut, dimmed when it cannot be used. A command that lives only behind a hover is lost.
- Use the shortcuts people know: ⌘N, ⌘W, ⌘F, ⌘Z, ⌘, for settings. Never take one for something else.
- Return does the main action, Escape cancels, Tab reaches every control, and arrow keys move through lists. Right-click offers what the row can do.
- Undo works everywhere something changes. Prefer it to asking first.

## Density and type

- Body text is 13 points, and rows are 24 to 32 tall. Phone-sized buttons look like a toy here.
- Icon-only buttons in a toolbar are fine with a tooltip that gives the name and shortcut. The first tooltip waits, the next ones do not.
- Hover shows more, but never holds the only copy of something important.
- One icon set at one weight, SF Symbols on a Mac.

## Material

- Translucent material belongs to what floats over content: a sidebar, toolbar, menu or message box. The work sits on a plain surface. Never put glass on glass.
- Take the system's material instead of drawing a blur. With Reduce Transparency it becomes solid, and with Increase Contrast it gains an edge.
- Follow the system's light or dark appearance and its accent color, unless the person chose otherwise.

## SwiftUI and AppKit

- `NavigationSplitView` for columns, `Table` for tables, `Settings` for the settings window, `.commands` for menus, `MenuBarExtra` for a menu bar item, `.help` for tooltips, `.inspector` for the right side.
- Use text styles and system colors (`.secondary`, `Color(nsColor:)`), not numbers.
- Keep slow work off the main actor. A list of thousands uses `List`, `Table` or a lazy stack.
- Drag and drop, copy and paste, Quick Look and Share are expected wherever there are files.

## Windows and Linux

- Window buttons go where that system puts them. Shortcuts use Ctrl, and the menu can live in the window.
- Use the system's font and its high contrast mode (`forced-colors` in a web view). Check at 125% and 150% scaling, where one-pixel lines blur.
- Never draw a Mac window on Windows.
