# Apps on a computer or phone

The person who misuses an app is rarely its owner. It is a web page, a document, another app, or somebody who sends a link.

## Links and files that open the app

- A link can come from anywhere. Let it show something, never send, pay, delete or sign in by itself. Ask first, with what will happen and who asked.
- Another app can claim the same link scheme. Do not put a secret in a link. For a sign-in that returns by link, tie the answer to the request that started it.
- A file or link can become part of a command line. Pass it as one argument, and end the options before it.

## Web pages inside the app

- A page has no more rights than a browser would give it. Keep file, shell and system access in another process, behind a short list of named actions.
- Each action checks who is calling and the final value, not only its shape. "Run this" and "open any path" are not actions.
- Check again after the page moves to another address. New windows, frames and downloads follow the same rules.

## Programs that talk to each other

- A name, a path or a process number proves nothing. Use what the system can vouch for, or a secret in a place that only this person can read.
- A server on `localhost` can be reached by every web page and every program on the machine. Give it a random secret, and check `Host` and `Origin`.
- A helper with more rights does one small job, and works out the final path and target itself. Between checking a file and using it, somebody can swap it: open it once and check what you opened.

## What is kept

- Secrets go in the system's own store. Look for the plain copy beside it: settings, logs, crash reports, backups, the clipboard.
- After signing out or changing accounts, nothing of the last person is left: cache, notifications, waiting work, widgets.
- What shows on a locked screen is public.

## Updates

Check the signature against a key that came with the app, not one from the same place as the download. Refuse an older version. A failed check stops the update.
