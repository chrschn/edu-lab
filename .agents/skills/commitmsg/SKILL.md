---
name: commitmsg
description: >-
  Write commit messages in the style preferred for `edu-lab`. Use this skill whenever the user
  asks to generate, write, draft, or improve a commit message, or to summarize pending or recent
  changes for a commit.
---

# Commit Message Preferences

Look at what will actually be committed (`jj diff`, the working-copy change `@`) and at `jj log`
to check which changes are already committed. If `jj` fails with "command not found" or "there is
no jj repo", use `git diff --cached` (or `git diff HEAD` if nothing is staged) and `git log`
instead. Describe only the pending change. Use U.S. English as the language and Markdown
formatting.

## Subject line

- Imperative mood, about 30–50 characters, no trailing period.
- Prefix with the affected area when the change is confined to one, e.g. `Simulator: …`.
- Small, self-explanatory changes need only a subject line.

## Body

- Separate it from the subject with a blank line and wrap lines at 72 characters.
- Describe the **abstract change in the overall design**: the new concept, rule, or behavior and
  why it matters. Don't list mechanically which fields, classes, functions, or files were
  added, renamed, or changed; the diff shows that.
- **Emphasize the new logic or behavior** rather than describing at length what the behavior was
  before the change. Mention the old state only briefly, and only where needed to make the
  motivation clear. The exception is a change that is mostly about fixing a specific bug: then
  describe the faulty behavior and its cause.
- Use either a few short prose paragraphs (for one cohesive design change), or a `- ` bullet list
  of distinct behavior changes (for a change with several independent parts).
- State the resulting guarantees or invariants (e.g. "can no longer drift apart", "a robot with a
  simulation must declare one").
- For pure refactorings, say so explicitly, e.g. "No change in behavior: …".
- If the change is an intermediate step, add one short sentence on what remains or where it is
  heading.
- Mention tests only when they enforce a notable new invariant.
- Plain, concise language. Use identifiers sparingly and only where they are the clearest way to
  name a concept. No trailers or sign-offs unless asked.

## Example

```
Simulator: make each manifest declare its chassis

Each manifest now names its own chassis SVG together with the anchor IDs
that file must contain. The simulator and the SVG validator both read
the chassis from the platforms, so the file and its IDs can no longer
drift apart, and a robot with a simulation must declare one.

Many platforms still share the same generic SVG for now, as a step
towards one SVG per robot family.
```
