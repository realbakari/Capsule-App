# iOS Simulator

The Simulator panel shows a live iOS Simulator beside a conversation, so you
can watch an app change as the agent works and try it yourself without
leaving Capsule. It needs a Mac with Xcode installed; Capsule does not install
Xcode, runtimes or devices.

## Open a simulator

If this Mac has no simulator yet, the panel shows the setup steps instead:
install Xcode, download the iOS platform (with a button that copies
`xcodebuild -downloadPlatform iOS`), and create a device. Each step ticks
itself off as soon as it is done; there is nothing to reload.

Open the side panel and choose **Simulator**, or pick **Open iOS Simulator** from
the command palette. The panel lists it for an iPhone or iPad project (an Xcode
project or workspace, a Swift package, or a React Native, Flutter or Expo app)
and for a conversation with a simulator attached; for any other project it is in
the menu at the top of the panel. The device picker at the top lists every simulator
Xcode knows about with its runtime and whether it is running.

Inside the phone, select the device name to choose another simulator.
Changing the selection does not start the device or grant access.
**Connection details** shows the Xcode and touch checks. If touch is
unavailable, you can still watch the screen.

Choose **Attach** to start the device if needed and show its live screen.
When agent access is on, the agent in this conversation can control
the simulator and take screenshots of its entire screen. **Cancel** closes
the panel without attaching. The toolbar appears once the attached device
is running.

Each conversation attaches its own device, and the choice is remembered.
**Detach simulator** (in the **Device** menu and the Tools drawer) ends the
agent's access and returns to the attach card. Turn **Agent simulator access** off in Settings to keep
agents away from simulators entirely; you can still watch and tap.

The screen is a stream of still frames captured a few times a second. It is
not video: animations look stepped, and a frame can lag the device by a
fraction of a second. **View → Pause the live screen** holds one picture when
you want it steady; a notice above the screen says it is paused, with
**Resume**.

The device does not need the Simulator app open. **Open in the Simulator
app** brings the real window forward when you want Apple's own controls.

## Controls

The header names the device and its iOS version; the arrow beside it picks
another device. To its right are four zoom controls: **zoom out**, **fit**
(the whole device in the pane), **actual size** (one device point to one
screen point, scrolling when it does not fit) and **zoom in**.

The floating toolbar under the device offers, left to right:

- **Home**, once touch input is connected.
- **Rotate** a quarter turn clockwise. The home screen on iPhone stays
  upright; apps that support landscape turn.
- **Screenshot** adds the current screen to the message you are writing.
- **Record** the screen to a video in your Downloads folder; press it again
  to stop, and the file opens. Stop stays available while a recording runs,
  even when the screen is hidden, and detaching the device stops it too.
- **Mark up** holds the screen still so you can draw on it. **Add to message**
  attaches the marked-up picture; copy, undo (⌘Z), clear and close (Esc) are
  beside it.

Click the screen to tap, drag to swipe. With the screen focused, typing goes
to whichever field has focus on the device; Return and Delete work as keys.

Everything else lives in the header's menus:

- **Edit**: copy a screenshot, add one to your message, mark up the screen,
  and **Type text…** for longer text.
- **Device**: Home, Rotate, **Open a URL or deep link…** (a web address or
  something like `myapp://home`), **Installed apps…** (launch or quit what
  you built), **Device tools…** (the drawer below), **Open in the Simulator
  app**, **Detach simulator**, and shut down or start.
- **View**: the zoom steps, pause or resume the live screen, and capture one
  frame while paused.

## Device tools

The drawer groups everything on the device that is a setting rather than a
gesture. Each value shown is read back from the device after a change.

- **Appearance**: light or dark.
- **Text size**: step Dynamic Type up or down, from Extra small through Large
  (the default) to Accessibility 5, and **Increase contrast**.
- **Rotation**: portrait or either landscape, once touch input is connected.
- **Status bar**: **Clean for screenshots** sets 9:41 with full signal and a
  charged battery; **Show the real status bar** undoes it.
- **Location**: set a latitude and longitude, or clear the simulated location.
- **Push notification**: send a test notification with a title and body to one
  of your apps.
- **Permissions**: grant, revoke, or reset a permission such as location,
  photos, or microphone for one of your apps. Changing a permission may quit
  the app.
- **Agent access**: what this conversation's agent may do, and **Detach
  simulator**.

## Agents and the simulator

While the running turn is working with a simulator, a banner above the device
says so, and names this device when the agent's step does. Taps you make then
change what the agent sees, so it is worth waiting for the banner to clear.

With the screen focused, `⇧⌘H` presses Home, `⌘→` rotates a quarter turn, and
`⌘S` adds a screenshot to your message.

A direct agent in a conversation with an attached simulator gets tools to
read its status, take screenshots, tap, swipe, type, press Return or Delete,
press Home, open URLs, list your apps, and launch one. It reaches only that
device: it cannot pick, start, shut down, or configure simulators. Taps and
typing wait for touch input, which may mean a first-use build. The agent is
told that dispatching a gesture is not proof of the result and to take a
screenshot afterwards.

Detaching the device, or turning **Agent simulator access** off in Settings,
cuts a running agent off at its next call. Gateway sessions do not receive
these tools; their simulator access depends on the Gateway and agent setup.

## Touching the screen

Apple's command-line tools can show a simulator but cannot tap it, so
Capsule brings its own touch bridge: a small test runner that Xcode builds
from source the first time you watch a device, and that Capsule starts on each
simulator you open. Nothing is downloaded and nothing is installed outside
Capsule's own data folder. The first build takes a minute or two and happens
once per Xcode version; the panel says **Preparing touch input** while it
runs, then **Connecting touch input** for the few seconds it takes the runner
to start on a device. After that, click the screen to tap, drag to swipe, and
use Home and Type text. **Return** in the typing row presses the keyboard's
return key.

Gestures go through Apple's testing framework, which waits for the app to
settle before each one, so a tap lands about a second after you click. The
next frame shows the result. Dispatching a tap is not proof the app
responded; look at the screen.

If the build or the connection fails, the panel shows the reason with
**Retry**. Touch input needs the full Xcode app selected as the active
developer directory; the command-line tools alone are not enough. Shutting a
device down also stops its bridge.

## Limits

- One display per device; external displays and watch pairs are not shown.
- Hardware buttons other than Home, and installing an app from a file, are
  not offered yet. Use the Simulator app for those.
- Typing goes to whichever app has keyboard focus. If no field is focused,
  the panel says so instead of typing into the wrong place.
- The panel is desktop-only. A paired viewer cannot open or control a
  simulator.
- Only direct agents get the panel's simulator tools, and only for the device
  attached in their conversation. Gateway agents, and any agent working from a
  terminal, can still drive `simctl` like any other command.
