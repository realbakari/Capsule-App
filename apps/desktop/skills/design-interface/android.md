# Android apps

Follow Android's own habits. An iPhone app with a different font is the first thing people notice.

- **Back.** The system's back gesture always works, closes what is on top first, and shows where it leads (predictive back). Do not add a back button at the bottom.
- **Edge to edge.** Content draws behind the status and navigation bars. Pad controls and the last row with the window insets, and move with the keyboard's.
- **Navigation.** Three to five places in a bottom bar on a phone, a rail on a tablet, a drawer only when there are more. The app bar holds the title and at most a few actions, and the rest go in its menu.
- **Sizes.** Targets are at least 48 dp. Text is in `sp`, so it follows the person's font size, which can double. Lay out by window width: under 600 dp, 600 to 840, and wider. Do not ask whether it is a tablet.
- **Theme.** Set your own color roles in the Material theme. The purple that comes with a new project says nobody chose. Offer the wallpaper's colors if they suit the product, with light and dark both set.
- **Parts.** Use Material's components: snackbar with Undo, bottom sheet, chips, date picker, pull to refresh. One floating button at most, for the screen's main action.
- **Touch.** Keep the ripple. Long press selects, and the app bar then shows what can be done.
- **Access.** `contentDescription` on every icon that acts, none on decoration. Merge a row so TalkBack reads it once.
- **Interruption.** Rotation, a call or a system restart must not lose what was typed. Keep it in saved state.
- **Notifications.** One channel for each kind, so people can turn off one and keep the rest. Ask for permission when it first matters.
- **Lists.** Lazy lists with stable keys. Coil or the project's own loader for images, with the size known first.
- **Previews.** Give each screen `@Preview`s for light, dark, the largest font, a narrow and a wide window, and for empty and failed. Draw them and look before saying it is done.
- **Check** on a small, slow phone, at the largest font and display size, in dark, with gesture navigation and with three buttons.

For React Native and Flutter, use each system's own navigation, menus and sheets. Run press and drag animations on the native side, and use a recycling list for long ones.
