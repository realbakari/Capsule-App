# Packages, builds and releases

Whoever can change what is built can change what everybody runs. Follow one release backward, from the file a person installs to every source, tool, key and approval behind it.

## Packages

- Install exactly what the lock file says, and fail when it does not match.
- Before adding one, read the name slowly. A letter too many is an old trick. See who publishes it, and whether it runs a script when installed.
- An internal name that is also free on the public registry can be taken by somebody else. Bind it to your own registry.
- A known problem in a package matters when this code reaches it. Find the call before you call it urgent, and say so when you cannot tell.
- Look beyond the lock file: base images, downloaded tools, copied code, actions.

## CI

A workflow is a program with keys. For each one, ask what starts it, whose code runs, which keys it holds and what it may change.

- Code from a stranger's pull request never runs in a job with secrets or the right to write. In GitHub Actions, look hardest at `pull_request_target` and `workflow_run`.
- A title, branch name or comment put straight into a script is a command by its author. Pass it as an environment variable.
- A cache or file made by an untrusted job must not be used by a trusted one.
- Give each job the smallest rights. Pin actions and images to a full hash. Prefer keys that live for minutes, tied to one repository and branch.
- Keys do not belong in image layers, build logs, or source maps that the public can download.

## Release

- Publish the same file that was tested. Record its hash, and compare it at each step.
- One stolen password should not be enough to publish. Ask for a second person or a protected step.
- A checksum from the same place as the download proves only that the download finished. Sign, and check against a key kept elsewhere.
- An update refuses a bad signature, an older version and a half-finished download. Decide beforehand how to withdraw a release and replace a key.
- Compare what is in the package with what is in the source. Tests, notes, sample keys and `.env` files slip in.
