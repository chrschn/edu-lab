---
name: jj
description: >-
  Use Jujutsu (`jj`) instead of git in `edu-lab`. Use this skill whenever you inspect, commit,
  describe, rebase or push changes, or look at history or diffs.
---

# Jujutsu in edu-lab

The repository is a colocated `jj` + Git repository. Run `jj` directly; only if it fails with
"command not found", use the equivalent `git` commands instead.

- The working copy is a commit (`@`) that `jj` snapshots on every command: there is no staging
  area. `@-` is its parent, usually the last finished commit.
- Inspect: `jj status`, `jj diff` (`--git` for a patch), `jj log`, `jj show <rev>`.
- Commit: `jj commit -m "…"` describes `@` and starts a new empty change on top; `jj describe -m`
  only sets the message. Commit only some files with `jj commit <paths> -m "…"`.
- Always pass `-m`, and never use commands that open an editor or a diff tool (`jj split` without
  paths, `jj squash -i`, `jj describe` without `-m`): they hang without a terminal.
- Bookmarks don't follow new commits: before pushing, `jj bookmark set main -r @-`, then
  `jj git push`.
- Don't run mutating `git` commands (`commit`, `checkout`, `rebase`, `reset`, `stash`); read-only
  ones (`git log`, `git blame`) are fine.
