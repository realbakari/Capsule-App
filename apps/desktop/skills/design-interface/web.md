# Websites and web apps

## A page that explains or sells

- The first screen answers three things: what it is, who it is for, what to do next. One heading, one or two lines, one main button. A second choice is a plain link.
- Show the product itself, large, doing one thing. A real screen beats an abstract drawing. Crop to the part that matters instead of shrinking a whole window.
- Say what this product does that a rival could not say with the same words. If the sentence fits any product, rewrite it.
- Give each section one idea and its own shape. Repeating the same row of three boxes says nobody chose. Vary by what the content needs: a wide picture, a comparison, a quote with a real name, a short list.
- Lines of text run 45 to 65 characters, and headings balance over their lines. The rest is in `design-interface/type`.
- Do not fade in every section on scroll. Content that is late reads as slow. Move one thing that explains something.
- Never invent customers, numbers, logos or quotes. Leave the section out until there is a true one.
- Set a title, a description, a share picture (1200 × 630), an icon, and one `h1`.

## A web app

- Whatever someone would share or come back to lives in the address: filters, tab, page, sort, open panel. Back and reload keep it.
- Use `:focus-visible` for focus rings, and never remove an outline without one. A sticky bar must not cover what has focus (`scroll-padding`).
- Everything works from the keyboard. Escape closes, focus goes into a dialog and returns to its button. Try each dialog: focus is inside, a press on the page behind does nothing, and after Escape focus is on the button that opened it.
- Page changes: slide only for forward, back, next and previous. Tabs switch in place. The header and sidebar stay still.

## Use what the browser already has

- `<dialog>` opened with `showModal()` keeps focus inside, closes on Escape and gives focus back. `popover` does menus and tips. `<details>` folds. A home-made copy of any of these is where keyboards and screen readers break.
- Size a component by the room it has (container queries), not by the whole window. Space items with `gap`. Use start and end instead of left and right, so other languages mirror.
- Nothing that holds words has a fixed height. The page still works with text at 200% and in 320 pixels, without scrolling sideways.
- Lines, rings and marks that carry meaning survive high contrast mode (`forced-colors`), which removes shadows and background pictures.

## Forms

- The label sits above its field and stays there. A placeholder is an example, not a label. Say the format before typing, not after a mistake.
- Give fields the right `type`, `inputmode` and `autocomplete`. Turn correction off for names, addresses and codes. Never block paste, and keep a code in one box.
- Two to five choices are all visible. More go in a menu, and very many get a search.
- Point out a problem when the person leaves the field, never while they type, and clear it the moment it is right. Say how to fix it, in words beside the field. Use `:user-invalid`, not `:invalid`.
- **Nothing moves when a problem appears.** Leaving a field shows its message, and if that pushes the form down, the button slips away under the press and the press is lost. Keep one line free under each field (`min-height: 1lh`), and let the message take the place of the help.
- Keep the submit button enabled. Pressing it moves focus to the first problem. While it works, keep its width and ignore more presses, with `aria-disabled` and not `disabled`, which takes the keyboard's place away.
- Codes and card numbers are text with `inputmode="numeric"`. A number field drops leading zeros and changes when someone scrolls.
- If sending fails, everything typed is still there.
- Return in a Japanese, Chinese or Korean keyboard picks a character. If you handle Return yourself, check `isComposing` first, or half a word gets sent.
- Warn before unsaved work is lost.

## Light, dark and text size

- Set `color-scheme: light dark` so scrollbars and form controls follow. Choose the theme before the first paint so the wrong one never flashes.
- Dark is its own set of values. Raised surfaces get lighter, and shadows do little.
- Type and spacing in `rem`. Text needs 4.5 to 1 against what is really behind it, large text and icons 3 to 1.

## On a phone

- Put hover styles inside `@media (hover: hover) and (pointer: fine)`, or they stick after a tap. Use `:active` for the press.
- Heights use `100dvh`, or `100svh` for a first screen. `100vh` hides the bottom under the browser's bar.
- Inputs are at least 16 pixels, or the page zooms. Never turn zoom off.
- Add `viewport-fit=cover`, then pad fixed bars with `env(safe-area-inset-bottom)`.
- `overscroll-behavior: contain` on inner scrollers. Targets are at least 44 pixels.
- Look at 390 pixels wide, then in between. The awkward widths are 700 to 900.

## Speed people notice

- Every image has a width and height, so nothing moves as it loads. Load the main picture first (`fetchpriority="high"`, never lazy) and the ones below later. The main thing shows within 2.5 seconds.
- Preload one font file. Load other people's scripts after the page is up.
- Fetch the next page on hover or focus. Show rows in the shape of what is coming, not a spinner over the whole page.
- A list of a thousand rows draws only what is on screen.
