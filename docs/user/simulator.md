# iOS Simulator

The Simulator panel shows a live iOS Simulator beside a conversation, so you can
watch an app change and try it yourself. It needs a Mac with the full Xcode app
and works only in the desktop app.

## Attach a simulator

1. Choose **Simulator** in the panel, or **Open iOS Simulator** in the command
   palette.
2. If the panel shows setup steps, install Xcode, download the iOS platform with
   `xcodebuild -downloadPlatform iOS`, and create a device.
3. Choose a device, then **Attach**. Capsule starts the device if needed.

The first time, Capsule builds its touch support with Xcode, which takes a
minute or two. It repeats this for each new Xcode version. Until **Preparing
touch input** finishes, you can only watch.

**Attaching lets this conversation's agent control the device and capture its
whole screen.** To keep agents away from simulators, turn off **Agent simulator
access** in **Settings > General**. You can still watch and tap.

## Use the device

Click to tap, drag to swipe, and type into the focused field. On a trackpad,
two fingers scroll the app and a pinch zooms it. A tap takes about a second to
land, and the picture updates a few times a second, so animations look stepped.

- **Pick an element** holds the screen still and outlines what is under the
  pointer. Click it to add it to your message: what it is, its label, value and
  position, and a picture of it. Press Esc to stop.

- **Screenshot** (`⌘S`) adds the screen to your message. **Mark up** lets you
  draw on it first.
- **Record** (`⌘R`) saves a video to your Downloads folder.
- `⇧⌘H` presses Home and `⌘→` rotates.
- The **Device** menu opens a URL or deep link, launches or quits your apps,
  shuts the device down, and has **Open in its own window**.

The shortcuts work after you click the device.

Hardware buttons other than Home, folding an iPhone, external displays and
installing an app from a file are not available. Choose **Open in its own
window** to use Apple's app for those: Simulator, or Device Hub in newer
versions of Xcode.

A device that Capsule started shuts down when nobody has used it for an hour, or
ten minutes after you detach it, and when you quit Capsule. Devices that you
started yourself, and any device while Apple's app is open, are left running.

## Change device settings

Choose **Device tools…** in the **Device** menu to change appearance, text size,
contrast, rotation, status bar, location and app permissions, or to send a test
push notification. Changing a permission may quit the app.

## What an agent can do

An agent running on this computer can take screenshots, read what is on the
screen and where it is, tap, swipe, pinch, type, press Home, open URLs, and list
and launch your apps on the attached device. These tools cannot start, shut down
or switch devices. If an agent needs a device and none is attached, Capsule asks
you to choose one.

While an agent uses the device, even only to take a screenshot, the phone has a
green outline and a line above it names the agent. Avoid tapping then, because it
changes what the agent sees.

Attach the device, open your app on it, then ask:

```prompt
Build the app and open it on the attached simulator. Go to Settings, turn on large text, and show me every screen where a word is cut off.
```

To end its access, choose **Detach simulator** or turn off **Agent simulator
access**.

Gateway agents do not get these tools. Any agent that can run commands can still
use `simctl`, whatever you choose here.

## When touch does not work

The panel shows the reason with **Retry**. Select the full Xcode app as the
active developer directory, because the command-line tools alone are not enough.
If typing does nothing, tap a text field first.
