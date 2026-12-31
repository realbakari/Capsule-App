---
name: release-safely
description: Take finished work to the people who use it with a small first step, something to watch, and a way back that has been tried. Use to deploy, publish, cut a version, write a changelog, set up CI or roll back.
---

# Release safely

Releasing is the person's decision. Prepare everything, then ask before anything is published, deployed, merged or sent.

## Before

- The checks pass on exactly what will be released, built the way it will be built. Not on something near it. If the code moved since, they have to run again. After a merge, look that it really landed. It may only be waiting in a queue.
- Read the difference between what people have now and this. Look for what nobody mentioned: a changed default, a removed option, a new permission, a new address it contacts.
- Settings and keys that it needs exist where it will run.
- Changes to stored data work with the version before too, so that going back is possible.
- Write how to go back: the command, how long it takes, and what cannot be undone. Try it once somewhere harmless.
- Say what people will notice, in their words.

## Go in small

Your own machine, then a place like the real one, then a few people, then everybody. Put anything risky behind a switch that can be turned off without a release. Do not release what nobody will be there to watch.

## Watch

Decide beforehand which three numbers tell you it is well: errors, speed, and the one thing people came to do, such as orders completed. Note them before. Look straight after, and again once as many people have used it as normally do in a day. Write down the number at which you go back, so that nobody argues about it at the time.

If something looks wrong, go back first and find out why afterwards.

## Checks that run by themselves

- Build once and use that same result everywhere.
- Quick checks first, so a mistake shows within minutes. Keep what was downloaded between runs. Run independent parts side by side.
- Pin the versions of tools. Give each job only the rights it needs. Keys never reach work that comes from outside.
- The steps to release live in the project as a script, not in somebody's memory.

## Notes and versions

Say what a person can do now or no longer has to suffer, most useful first. Put anything they must do themselves at the top. A change that breaks what others built on gets a new major version and a way across.

## Report

What was released and where, what you saw afterwards, what is still limited to a few, and the way back.
