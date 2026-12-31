---
name: make-a-video
description: Plan, build and check a short film of a product, such as a demo, a launch clip or release notes in motion, and hand over a file that plays. Use for an MP4, a GIF, a screen recording, captions or a voice-over.
---

# Make a video

A film is one idea shown once. For an animation that lives on a web page, read `product-scene` instead.

## 1. Agree on five lines

- **The sentence** somebody should say after watching.
- **One task,** done with one real piece of data from start to end.
- **Length, size and frame rate.** 12 to 25 seconds is enough for one task. Ask where it will be shown: that decides the shape, and whether anybody will hear it.
- **What must not appear:** names, addresses, client data, keys. Decide what replaces them before you capture anything.
- **What proves each claim.** Leave out a claim that has no source.

## 2. Take the pictures from the product

Run it and reach each state by using it. Then move the pointer away, or its hover look stays in the picture. If a state cannot be reached, say so. Do not draw it from memory, and never add a button the product does not have.

## 3. Write the shots as a table

| From | To | Where the eye is | What the person does | What changes |
| --- | --- | --- | --- | --- |

- One action to a shot, and one main movement. The rest holds still.
- Leave about a second before an action, and at least one after its result.
- The part that acts is large, up to half the picture, and the eye is there before it happens.
- A line of words stays for half a second, plus a third of a second for each word. If it does not fit, cut words. At 1080 lines, text is 28 pixels or more.
- Cut a shot that only waits.

Show one still of each shot, with its real words, before you animate. For anything longer than a short clip, wait for a yes. A note about one still changes that one only.

## 4. Build it from time

- Every frame is worked out from its time alone. No clock, chance, network or timer. Draw second 4, then second 0, then second 4 again: both must be the same picture.
- Load fonts and pictures before the first frame.
- Things move as they do in the product, with its own times. Add no entrance or bounce it does not have.
- Recordings of a browser often leave the pointer out. Draw it large, bring it in from off screen, and let its press cause the change on that same frame.
- Cut straight from shot to shot, a moment after the action. A slow drift is fine. A zoom that starts and stops draws the eye to the camera.

## 5. Sound, if there is any

- A voice sets the clock, at about two words a second. Shorten the script instead of stretching the pictures. Show each thing as it is named.
- Cut first and caption afterwards. Read a machine's transcript before you use it, because it hears words in silence.
- It must make sense with the sound off.
- Use only sound you may use. Otherwise deliver it silent and say so.

## 6. Watch the file, not the preview

1. Take a picture from the finished file every half second and read them like a comic.
2. Then read every frame from 0.2 seconds before each change to 0.2 after. Flashes, cut letters and wrong fonts live there.
3. Look at it 360 pixels wide.
4. Read only the words, then look at only the pictures. Both should tell the same story.
5. Check the length and size (`ffprobe`), that the first frame is not empty, that captions are really in the picture, and that nothing private is.

MP4 plays nearly everywhere. A GIF is for a README: short, silent, about 15 frames a second.

You cannot hear it. Say that you measured the sound, and ask the person to listen once. Hand over the file, the sentence, the table, and the way to make it again.
