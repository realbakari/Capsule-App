---
name: stress-test
description: Try to break a screen or a flow with the content, timing and conditions real people bring, then report what broke and how to repeat it. Use to look for edge cases before release, or when something breaks only for some people.
---

# Stress test

Find what breaks before somebody else does. Fix nothing until the list is done, unless you were asked to.

## Set up

Use a test account and data you can throw away. Never run this against live data, send a real message or make a real payment. If the only copy is live, stop and say so.

Read what the screen accepts and shows, and pick from the list below only what can really reach it. A fixed label needs no long name. Say in one line what you dropped and why. For a single component, put every case on one temporary page, labelled, so that they can be seen side by side.

## Attack it in this order

Make each condition happen. Do not imagine it. On a local copy you can stand between the screen and the server, and hold an answer back, refuse it or cut it short. `use-the-app` says how.

1. **Content.** Nothing. One item. A thousand. 80 characters with no space. A name in Arabic, and one in Japanese. An emoji made of several parts. A zero, a negative, a price in the millions. `<b>` and a quote mark typed as text. Spaces at both ends.
2. **Timing.** Press the button twice, quickly. Leave halfway through saving. Go back, then forward. Change the same thing in two windows. Answer slower than the timeout.
3. **Failure.** Go offline before, during and after. Have the server refuse, then return something half finished. Let the sign-in run out. Deny the permission it needs.
4. **Space.** The narrowest window, then the widest. Text at 200 percent. The keyboard open on a phone.
5. **Access.** Do the whole flow from the keyboard, and watch where focus goes when something closes. Turn on reduced motion and high contrast. Listen to it with a screen reader where you can.
6. **Leaving and returning.** Reload at every step. Is what they typed still there?

After each one, look at what the person sees and at what was stored. A screen can look fine over a record that was saved twice.

Write each fault down when you see it, before you go on, with the steps. Then try it once more. If it does not come back, keep it and say "seen once".

## Report

List only what you saw break, worst first: lost or wrong data, then a stuck person, then something ugly. For each:

- the steps, so that somebody else can follow them
- what happened, and what should have
- a picture, or the message word for word
- where it starts in the code, or your guess, marked as one

Then list what held and what you could not try. "Nothing broke" without that list means nothing. Remove the temporary page once the person has seen it.
