---
name: osv-scanner
description: >-
  Scan `edu-lab` for known vulnerabilities (CVEs, GHSAs) with `pnpm audit`, `osv-scanner` and
  `trivy`, merge the findings into one upgrade plan with known-good versions, and apply it once
  the user confirms. Use whenever the user asks for a security audit, a vulnerability or CVE scan,
  a dependency audit, or to upgrade vulnerable packages.
---

# Vulnerability Scan and Upgrade Plan

The scan covers four kinds of components:

- npm packages in `pnpm-lock.yaml`, for all workspaces under `apps/*` and `packages/*`
- the Node.js runtime (`engines.node` in the root `package.json`)
- the compiler worker image `apps/compiler_workers/docker/Dockerfile`: Debian packages, Node.js and
  npm from `node:24-trixie-slim`, plus a pinned Arm GCC toolchain
- PostgreSQL, used by the API and bundled in WASM form by PGlite

**Do not change any file until the user has confirmed the plan.** Phases 1 to 4 only read and
report.

## Phase 1: Check the tools

Run `pnpm --version`, `osv-scanner --version` and `trivy --version`. If a tool is missing, do not
install it on your own. Tell the user which scanner is missing and what it would add, then go on
with the others:

- `pnpm audit` checks the lockfile against the GitHub Advisory Database.
- `osv-scanner` checks lockfiles against OSV.dev, which also includes PyPI and other sources.
- `trivy` is the only one of the three that checks the compiler worker image.

All three scanners download advisory data. If a command fails because of the sandbox's network
filter, re-run it with the blocked host from the `<sandbox_violations>` block in `allowed_domains`.
Hosts these tools typically contact:

- `registry.npmjs.org`
- `api.osv.dev`, `api.deps.dev`
- `mirror.gcr.io`, `ghcr.io`, `pkg-containers.githubusercontent.com` (the trivy database)

Trivy's default cache, `~/.cache/trivy`, is read-only in the sandbox: set
`TRIVY_CACHE_DIR="$TMPDIR/trivy-cache"` for every `trivy` command.

## Phase 2: Run the scans

Write every report as JSON to `$TMPDIR`, never into the repository. The scanners exit with a
non-zero code when they find vulnerabilities; that is the expected result, not an error. Only treat
a run as failed if it produced no valid JSON.

```sh
pnpm audit --json > "$TMPDIR/pnpm-audit.json"
pnpm audit --prod --json > "$TMPDIR/pnpm-audit-prod.json"
osv-scanner scan source -r --format json . > "$TMPDIR/osv.json"
trivy fs --scanners vuln --format json --output "$TMPDIR/trivy-fs.json" .
```

The `--prod` run tells you which findings reach runtime code. Every finding missing from it is
dev-only: it affects build, test or lint tooling.

For the compiler worker image, ask the user before building it, because building takes a while and
downloads the base image and the Arm toolchain. With their OK, run this from the repository root.
`podman` can't run inside the sandbox, and `$TMPDIR` differs outside it: write out the sandbox's
`$TMPDIR` path in the `podman save` command, then run `trivy` inside the sandbox.

```sh
podman build --pull=newer -f apps/compiler_workers/docker/Dockerfile -t edu-lab-compiler:audit .
podman save --format docker-archive -o "$TMPDIR/edu-lab-compiler.tar" edu-lab-compiler:audit
trivy image --scanners vuln --format json --output "$TMPDIR/trivy-image.json" \
  --input "$TMPDIR/edu-lab-compiler.tar"
```

If they decline, run `trivy config apps/compiler_workers/docker` instead and note in the report that
the packages inside the image were not scanned.

No scanner sees into the Arm toolchain (unpacked from an archive) or the bundled `dist/worker.mjs`;
the npm packages in the bundle are covered by the lockfile scans. The toolchain stays at GCC 9.2.1 on
purpose, because newer C libraries need more of the Calliope's RAM: don't propose upgrading it.

Check the Node.js and PostgreSQL versions as well:

- Node.js: compare `node --version` and `engines.node` with nodejs.org/en/blog/vulnerability.
- PostgreSQL: compare the server version in use (Docker or compose files, or ask the user) and the
  PGlite release from `pnpm why @electric-sql/pglite -r` with postgresql.org/support/security.

## Phase 3: Merge the findings

Treat the three reports as one set of findings:

1. **Remove duplicates.** One vulnerability often appears under several IDs (CVE, GHSA, PYSEC,
   DSA). Merge findings that share an ID or alias, then key each finding by
   `(ecosystem, package, installed version)`. Record which scanners reported it. If the scanners
   disagree, say so, and do not drop a finding that only one scanner reports.
2. **Trace each package's dependency path.** For npm packages, run `pnpm why <pkg> -r`. It shows
   whether the package is a direct dependency, and of which workspace, or which direct dependency
   pulls it in.
3. **Choose the known-good version.** A known-good version meets every fix version listed in the
   package's advisories and has no open advisory itself. To check the second condition, query
   OSV for that exact version:

   ```sh
   curl -s https://api.osv.dev/v1/query -d '{"package":{"ecosystem":"npm","name":"<pkg>"},"version":"<v>"}'
   ```

   An empty response means no open advisories. Prefer the lowest such version within the
   installed major version. Only propose a new major version when no fixed version exists in the
   current one, and flag it as a breaking change.

4. **Choose how to fix it**, in this order of preference:
   - **Direct dependency:** raise the version range in that workspace's `package.json` with
     `pnpm --filter <workspace> add <pkg>@^<version>`, or `pnpm add -D -w …` for the root
     workspace.
   - **Transitive dependency, fixable without a new range:** run `pnpm update <pkg> -r` to
     re-resolve the lockfile. This is the same as `pnpm audit --fix update`.
   - **Transitive dependency that needs a newer parent:** upgrade the direct dependency that
     pulls it in.
   - **Transitive dependency with no fixed parent:** add an entry under `overrides:` in
     `pnpm-workspace.yaml`. This is the same as `pnpm audit --fix override`. Give each override a
     comment with the advisory ID, so it can be removed again once the parent is fixed.
   - **Debian package, Node.js or npm in the image:** rebuild on the current `node:24-trixie-slim`,
     or run `apt-get upgrade` in the final stage for Debian packages it doesn't have fixed yet. Use
     security-tracker.debian.org to check whether Debian plans a fix.
   - **No fix exists anywhere:** say so. Describe whether the vulnerable code path is reachable
     in EDU Lab and list possible mitigations. Never hide a finding with `--ignore` unless the
     user asks you to.
5. **Prioritize.** Sort by whether the code reaches runtime (API, web app, compiler worker) or only
   dev tooling, then by severity. Mark CVEs listed in CISA's Known Exploited Vulnerabilities
   catalogue (cisa.gov/known-exploited-vulnerabilities-catalog) first. The Vite dev server counts
   as reachable code, because `pnpm run dev` serves the app on port 1999.

## Phase 4: Present the action plan

Report to the user:

- A summary line: how many findings by severity, how many reach runtime code, and which scanners
  ran or were skipped.
- A table, one row per package: package and ecosystem, installed version, dependency path (direct
  or through which parent, in which workspace), advisory IDs with CVE first, severity,
  runtime or dev, which scanners reported it, the known-good version, the fix method, and whether
  the change is breaking.
- A separate section for findings with no fix, with the mitigation for each.
- The exact commands and file edits that applying the plan would make.

Then ask the user which items to apply: all of them, only the runtime items, only the
non-breaking ones, or a list they choose. Use the AskUserQuestion tool if it is available. Stop and
wait for their answer.

## Phase 5: Apply the confirmed items

Only for the items the user confirmed:

1. Make the edits, then run `pnpm install`. Let pnpm rewrite `pnpm-lock.yaml`; never edit the
   lockfile by hand.
2. Run the Phase 2 scans again and check that every confirmed finding is gone and that no new
   finding has appeared.
3. Run `pnpm run typecheck`, `pnpm run lint`, `pnpm run format:check` and `pnpm run test`. If an
   upgrade breaks a check, report the failure with its output and offer to revert that one item.
   Do not change application code to make an upgrade compile unless the user asks.
4. If you changed the Dockerfile, rebuild the image, scan it again, and check that
   `apps/compiler_workers` still compiles a sample program.
5. Report what changed, what remains open, and any overrides added. Do not commit. If the user
   asks for a commit, use the `commitmsg` skill.
