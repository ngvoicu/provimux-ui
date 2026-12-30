# provimux-ui sync and release flow

`main` is a release tag of the [upstream console](https://github.com/router-for-me/Cli-Proxy-API-Management-Center), then
the Provimux layer (commits with the trailer `Provimux-Layer: branding`). One commit of the layer, **the README
commit**, replaces upstream's root `README.md` and `README_CN.md` with a pointer of its own ("The root README commit").
The README commit is on `main` and required: the guard fails a stack without it (`require_readme=1`).

**Manual sync and release push; automated guard, build, smoke, and promotion.** The former GitHub Actions upstream
auto-sync and autopublish workflows (`provimux-ui-check.yml` and `provimux-ui-publish.yml`) have been retired. The
owner rebases `main` onto each new stable upstream console release locally, verifies `guard.sh` and `bun run verify`,
pushes `main` (and any new upstream base tag `v<base>`), authorizes the release commit status, and pushes
`v<base>-pmx.<n>`. On an authorized `v*-pmx.*` tag push, `provimux-ui-release.yml` builds `management.html`, publishes
it as a prerelease, checks the published file (digests, page, title, MIT notice, version) and loads it in a headless
browser against a stub of the management API, and only then promotes it to the latest release.

| Piece | Where it runs | What it may do |
|---|---|---|
| `provimux-ui-guard.yml` (`guard.sh`) | GitHub Actions (`push` to `main`, `pull_request`) | `contents: read`. Git and `guard.sh` only: checks the upstream base tag, layer ordering, protected provider-facing paths, and the root README rule. Runs no repository code. |
| `provimux-ui-release.yml`, job `build` (`release-meta.sh`, `release-auth.sh`, `guard.sh`, `bun run verify`, `bun run build`) | GitHub Actions (`v*-pmx.*` tags, manual dry run) | `contents`, `statuses`, `actions: read`; checkout without a stored credential. Verifies tag base, owner release authorization, guard, tests, lint, build, and license notice, then uploads the `release` artifact. |
| `provimux-ui-release.yml`, job `publish` | GitHub Actions (tag pushes only) | `contents: write` with `GITHUB_TOKEN`; no checkout, no repository script. Publishes `management.html` and `checksums.txt` as a prerelease. |
| `provimux-ui-release.yml`, job `smoke` (`release-check.sh`, `smoke.mjs`) | GitHub Actions (tag pushes and `release=<tag>` dry runs) | `contents: read`, no secret. Downloads the published release as anyone does and checks digests, page structure, MIT notice, version, and headless browser sign-in/boot against a stub management API. |
| `provimux-ui-release.yml`, job `promote` | GitHub Actions (after `smoke` passes) | `contents: write` with `GITHUB_TOKEN`, `statuses` and `actions: read`; no checkout, inline; one at a time in the repository. Verifies release authorization, immutability, checked digest, and latest version, then promotes to the latest release and reads it back. |
| `provimux-ui-release.yml`, job `report` (`release-report.sh`) | GitHub Actions (failed or cancelled tag release run) | `issues: write`, `contents`, `actions`, `checks: read`. Opens or updates `sync: v<base> — release incomplete` with every failed or cancelled job and its error annotations. |

## The root README commit

The design is `design/root-readme.md`; Provimux has the same rule for its root READMEs.

| | |
|---|---|
| Trailers | `Provimux-Layer: branding` and `Provimux-Readme: root`, in one trailer block |
| Paths, the set | exactly `README.md` and `README_CN.md` (root), in `readme_paths` (`guard.sh`) |
| State it leaves | `README.md` the pointer (mode 100644), `README_CN.md` absent |
| How many | exactly one in `<base>..main` |

A commit is the README commit when its trailer `Provimux-Readme` has the value `root`. To change the pointer, add a
layer commit on top that edits `README.md`; it rebases cleanly, since the README commit always leaves the same file.
`tests/toolchainVersion.test.ts` (a one-line seam) no longer reads the root READMEs, and `.github/README.md` links the
original's README in its own repository.

`guard.sh` rule 5 enforces the root README rule on every push and pull request (every git read checked: a failed read
fails the guard): exactly one README commit (`require_readme=1`), with `Provimux-Layer: branding`, one parent, its root
tree records outside the set equal to its parent's, no directory of its parent at a path of the set, `README.md` a
regular file and `README_CN.md` absent; and then at `HEAD` exactly one root entry whose name begins with `readme` (any
case), the regular file `README.md`. A root README upstream adds (`README_JA.md`) fails here, named.

## Syncing and releasing by hand

Every procedure runs in a scratch worktree. Before changing `main`, capture the remote `main` as a literal SHA and use
it as the lease; never `upstream/main` resolved at push time:

```sh
git fetch upstream
git fetch router-for-me --tags
lease=$(git rev-parse upstream/main); echo "$lease"
git worktree add --detach ../pui-sync "$lease" && cd ../pui-sync
```

1. **Choose a stable upstream release tag** (`vX.Y.Z`, published, neither draft nor prerelease) that descends from
   `main`'s current base tag.
2. **Check for new upstream workflow files** before pushing:

   ```sh
   git ls-tree -r --name-only <old-base> -- .github/workflows/ | sort > /tmp/wf-old
   git ls-tree -r --name-only <new-tag> -- .github/workflows/ | sort > /tmp/wf-tag
   comm -13 /tmp/wf-old /tmp/wf-tag
   ```

   If any new workflow path appears, follow "New upstream workflow files" below.
3. **Rebase onto the new upstream tag** (never `--onto`):

   ```sh
   git rebase --committer-date-is-author-date <new-tag>
   ```

   If the rebase stops at the README commit on root READMEs only, re-apply its own paths:

   ```sh
   git checkout REBASE_HEAD -- README.md
   git rm -q -f --ignore-unmatch README_CN.md
   GIT_EDITOR=true git rebase --continue
   ```

   Inspect the rebased stack with `git range-diff <old-base>..<old-main> <new-tag>..HEAD`.
4. **Verify locally**:

   ```sh
   bash .github/provimux/guard.sh
   bun install --frozen-lockfile && bun run verify
   ```

5. **Push `main`, authorize the release, and push the tags** to GitHub (`upstream`):

   ```sh
   cand=$(git rev-parse HEAD)
   up=$(git rev-parse <new-tag>^{commit})
   git push --atomic --force-with-lease="refs/heads/main:$lease" upstream \
     "$cand:refs/heads/main" "$up:refs/tags/<new-tag>"
   gh api -X POST "repos/ngvoicu/provimux-ui/statuses/$cand" -f state=success \
     -f context=provimux-ui-release -f description="<new-tag>-pmx.1" \
     -f target_url="https://github.com/ngvoicu/provimux-ui"
   git tag -a "<new-tag>-pmx.1" -m "provimux-ui <new-tag>-pmx.1" "$cand"
   git push upstream "<new-tag>-pmx.1"
   ```

   Only GitHub is pushed; the NAS mirror follows within the hour ("The NAS mirror").
6. **Watch `provimux-ui-release.yml`** until `build`, `publish`, `smoke`, and `promote` all succeed and the release is
   the latest release. Clean up the scratch worktree afterwards (`cd - && git worktree remove ../pui-sync`).

## Promotion: jobs `smoke` and `promote` of `provimux-ui-release.yml`

Every release is published as a prerelease first (job `publish`), so the console updater of Provimux and CLIProxyAPI,
which reads `releases/latest`, does not see it yet. The repository has **immutable releases** enabled: once published,
a release's assets and its tag cannot change (GitHub still allows changing the prerelease and latest flags, which is
all promotion does). Then:

- **`smoke`** (`contents: read`, no secret): `release-check.sh <tag> <dir> <the build's sha256>` downloads the
  published `management.html` and `checksums.txt` from their public URLs and checks: exactly these two assets,
  uploaded; sha256 of the file = the line of `checksums.txt` = the API digest = the build job's; `checksums.txt`
  matches its own digest; one page (doctype first, no external script or stylesheet); the title "Provimux by
  providers.dev"; every line of `LICENSE` (the tag's) in the comment after the doctype; the version (the tag) in the
  page. Then `smoke.mjs` serves the file at `http://127.0.0.1:<port>/management.html` next to a stub of the
  management API (wrong keys get 401; a valid throwaway key gets 200 on `GET /v8/management/config` and the post-login
  boot endpoints), opens it in `chrome-headless-shell` (a pinned build installed with `@puppeteer/browsers`; unlike
  full Chrome it has no Google services that call out on their own) over the DevTools protocol and checks: the login
  page renders (a form with a password field and a submit button), signing in with a wrong throwaway key reaches the
  stub with that key as a bearer token and the page stays on login with the refusal shown, signing in with a valid
  throwaway key calls `GET /v8/management/config` with that key as a bearer token, dismisses the login form, renders
  the authenticated console shell and completes post-login boot cleanly, no uncaught exception or `console.error` call,
  and **nothing leaves the stub for the whole browser process**: the stub is the browser's only proxy
  (`--proxy-server`, loopback not bypassed, every host name unresolvable but 127.0.0.1, WebRTC kept off non-proxied
  UDP); it serves only requests for its own origin and refuses and counts every other request, `CONNECT` tunnel
  (https, wss) and upgrade, from any page, worker or WebSocket; one attempt fails the check.
- **`promote`** (`contents: write` with `GITHUB_TOKEN`, `statuses` and `actions: read`, no checkout, inline;
  `selftest.sh` runs its lines between `# >>> promote` and `# <<< promote`): only after `smoke` passed, and **one at
  a time in the whole repository** (job concurrency group `provimux-ui-promote`; different tags run in different
  release concurrency groups). The checked sha256 must be this run's build. It requires the tag's commit to carry the
  release authorization for exactly this tag (next section); the release to be published, **immutable**, with
  `management.html`'s digest still the checked one; and the latest release to be read for certain: a 404 is "none
  yet"; an answer must name a `v<base>-pmx.<n>` tag (`{}` or malformed JSON stops it); any other error stops it. It
  does nothing when the release is already the latest, refuses when a newer release is the latest (version order), then
  runs `gh release edit <tag> --prerelease=false --latest` and reads it back: a failed edit, an unreadable readback or
  a readback that differs from "not a prerelease, the latest, the checked digest" is reported red with what it read.
  Waiting promotions all wait (`queue: max`; by default GitHub keeps one waiting job and cancels the others). A
  promotion cancelled anyway (a timeout, by hand) leaves the release a prerelease and is reported by the run itself
  (job `report`, below).

### Release authorization

A tag alone does not make a release. The build job (`release-auth.sh`, before anything is built) and the promote job
(inline) require that the tag's commit carries the **commit status `provimux-ui-release`**, state `success`,
description = the tag exactly, created by the repository owner's account (historical releases published by the retired
`provimux-ui-publish.yml` workflow still verify on dry runs).

Before pushing any `v<base>-pmx.<n>` tag, set the status with the owner's `gh` credentials:

```sh
gh api -X POST repos/ngvoicu/provimux-ui/statuses/<commit> -f state=success -f context=provimux-ui-release \
  -f description='v1.28.3-pmx.2' -f target_url='https://github.com/ngvoicu/provimux-ui'
git push upstream v1.28.3-pmx.2
```

A tag nobody authorized, for example a higher-numbered tag on an older commit reachable from `main`, fails the build
job (no prerelease is made) and cannot be promoted. Tags `v*` can be created, moved or deleted only by repository
admins (ruleset "v* tags: admins only").

**A release run that does not complete reports itself.** Its job `report` (`release-report.sh`; `issues: write`) runs
when any job of a tag's release run failed or was cancelled, and opens or retitles `sync: v<base> — release
incomplete` with every failed or cancelled job and its errors, at once. The release stays a prerelease and the run is
red; close the issue by hand once the release is fixed and promoted.

**Dry run.** `gh workflow run provimux-ui-release.yml -R ngvoicu/provimux-ui --ref main -f release=v1.28.3-pmx.1`
skips the build and publish jobs, runs `smoke` against that published release and `promote`, which runs every check
and says what it would do, or why it would refuse, and changes nothing. (`v1.28.3-pmx.1` predates both rules: it has no
authorization status and is not immutable, so its dry run says it would refuse.)

## Repository settings

`provimux-ui-guard.yml` and `provimux-ui-release.yml` require only `GITHUB_TOKEN` — no owner PAT or deployment
environment secret is needed in GitHub Actions. The former `provimux-token` environment and its `PROVIMUX_TOKEN` secret
are no longer used by `provimux-ui` workflows and may be removed from this repository's GitHub settings (do not revoke
the underlying token itself if it is still shared with other repositories).

| Setting | Value | Set with |
|---|---|---|
| Ruleset 27622080 "main: provimux-ui-guard required" | required check `provimux-ui-guard` on `main`; bypass: repository admins | repository rulesets |
| Ruleset 27664161 "v* tags: admins only" | tags `refs/tags/v*`: creation, update and deletion restricted; bypass: repository admins | `gh api -X POST repos/ngvoicu/provimux-ui/rulesets` with `{"name": "v* tags: admins only", "target": "tag", "enforcement": "active", "conditions": {"ref_name": {"include": ["refs/tags/v*"], "exclude": []}}, "rules": [{"type": "creation"}, {"type": "update"}, {"type": "deletion"}], "bypass_actors": [{"actor_id": 5, "actor_type": "RepositoryRole", "bypass_mode": "always"}]}` |
| Immutable releases | enabled (applies to releases published after enabling; `v1.28.3-pmx.1` stays mutable) | `gh api -X PUT repos/ngvoicu/provimux-ui/immutable-releases` |

## Manual edge cases

### Upstream took a patch in another form

Compare the stopped commit's effect with the new upstream tag: a squash or rework may implement all or only part of our
change. A similar subject alone is not enough.

In the scratch worktree's rebase, skip a stopped commit only when upstream covers all of it (`git rebase --skip`). If
it covers part, resolve the conflict to keep the missing behavior, stage the resolution and `git rebase --continue`.
Keep the branding trailers. Once the rebase finishes, `bash .github/provimux/guard.sh` and
`bun install --frozen-lockfile && bun run verify` must pass before pushing.

### Upstream added or moved a root README

Added (the guard names it, e.g. `README_JA.md`): read it (`git show v<base>:<path>`). Add the path to `readme_paths`
in `guard.sh`, and ensure the README commit removes the file (or amend the README commit during the rebase). Moved or
renamed (the rebase stops at the README commit with a path outside the set): the file is then elsewhere in the tree
with its links; decide there, then proceed as above.

### New upstream workflow files

provimux-ui carries upstream's workflow files unchanged and disables each one in the repository settings
(`upstream-workflows.md`). A new file would run as soon as it reaches `main` if it triggers on a push, and on the tags
if it triggers on tags, and a workflow can only be disabled once it exists on `main`. So publish such a release in two
pushes: with Actions off for the repository, push `main` (with `--force-with-lease=refs/heads/main:$lease`); run
`gh workflow disable <file> -R ngvoicu/provimux-ui` for each new file and add its row to `upstream-workflows.md`; turn
Actions back on; then authorize and push `v<base>` and `v<base>-pmx.1`.

### Check a release

`gh release view v<base>-pmx.<n> -R ngvoicu/provimux-ui` and its `provimux-ui-release` run. A release that stayed a
prerelease failed `smoke` or `promote`; their errors are in the run and any `sync: v<base>` issue opened by
`release-report.sh`. A problem of the file: fix it in a new `-pmx.<n+1>` (a tag is never moved, a published asset never
replaced). A problem of the check itself or the runner: `gh run rerun <id> --failed -R ngvoicu/provimux-ui`. Once the
release is fixed and promoted, close the `sync: v<base>` issue by hand. Promoting by hand is possible
(`gh release edit <tag> --prerelease=false --latest`) but skips the checks.

### Pre-compaction release tags

After compacting or rebasing the Provimux layer on `main`, earlier published release tags such as `v1.29.9-pmx.1` point
to pre-compaction commits that are no longer ancestors of `main`. Re-running a tag-push release run for one of those
tags fails `release-meta.sh`'s on-main check (`Tag <tag> (...) is not on main.`). Never move, delete, or rewrite a
published release tag (published releases are immutable, `v*` tags are admin-only, and the NAS mirror refuses moved
tags).

- **Re-verify a published pre-compaction release** (check digests, page structure, MIT notice, headless browser `smoke`,
  and `promote` checks without changing anything): trigger `provimux-ui-release.yml` via `workflow_dispatch` with its
  `release:` input:

  ```sh
  gh workflow run provimux-ui-release.yml -R ngvoicu/provimux-ui --ref main -f release=v1.29.9-pmx.1
  ```

  With `release:` set, `provimux-ui-release.yml` skips the `build` (and `publish`) jobs — bypassing `release-meta.sh`'s
  on-main check — and runs `smoke` and dry-run `promote` directly against the published release.
- **Dry-run build from source (no publish):** dispatch `provimux-ui-release.yml` without `release:` (for example
  `gh workflow run provimux-ui-release.yml -R ngvoicu/provimux-ui --ref v1.29.9-pmx.1 -f version=v1.29.9-pmx.1-dryrun`);
  `release-meta.sh` only enforces the on-main check on `push` events, so `workflow_dispatch` builds and uploads the
  `release` artifact with `publish=false`.
- **Ship a fix on the same upstream base:** land the change on `main` and authorize and push a new `-pmx.<n+1>` tag
  instead of touching an existing tag.

## Accepted risks

- **A mistaken `v*` tag on an older commit runs that commit's older release workflow.** A tag push runs the workflow
  file of the tagged commit, so a tag on a commit from before the release authorization (for example `bbfdffbc` or
  earlier) runs a release workflow without it, and some of those revisions can promote. Only repository admins can
  create, move or delete `v*` tags (ruleset 27664161, bypass: the admin role only). Such a tag is an owner's mistake;
  its run reports itself if any job fails or is cancelled.
- **The build job runs repository code for `bun run verify`.** The release workflow isolates what it can (read-only
  build job, separate checkout-free `publish` and `promote` jobs, independent `smoke` checks against the published
  file), but the code under test runs inside `build`.
- **The existing release `v1.28.3-pmx.1` is mutable.** It was published before immutable releases were enabled
  (immutability applies only to releases published afterwards) and carries no release authorization status; a promotion
  dry run against it says it would refuse it.

## The NAS mirror

The owner's Forgejo server keeps a copy, `ssh://git@zeenas:2222/ngvoicu/provimux-ui.git`: `main`, the `v<X.Y.Z>-pmx.<n>`
tags and the `v<X.Y.Z>` base tags of `ngvoicu/provimux-ui`, nothing else. GitHub is the truth; nobody pushes to the NAS.
Its workflow `Follow GitHub` (`.forgejo/workflows/follow-github.yml`, a layer file) runs there every hour at minute 27
(UTC), and by hand: it brings the NAS's `main` to GitHub's and adds GitHub's new tags, running only `git`. The NAS is a
mirror: a fast-forward when it can be one; when GitHub's `main` is not a descendant of the NAS's (each sync rebases the
layer onto the new upstream release), the run first keeps the NAS's `main` as `refs/nas-backup/main-<UTC time>` (e.g.
`main-20261122T152700Z`), then sets the NAS's `main` to GitHub's, in one atomic push with `--force-with-lease` on the
NAS's `main`, so no commit is ever lost on the NAS. Only the NAS is written; GitHub is only read. It never merges and
never moves a tag: a tag at another commit on GitHub is reported and left as it is, and the run fails; its log is at
`http://zeenas:3000/ngvoicu/provimux-ui/actions`. The backups: `git ls-remote origin 'refs/nas-backup/*'`. GitHub
never reads `.forgejo/`; Forgejo, while `.forgejo/workflows/` exists, ignores `.github/workflows/`, so none of the
workflows above (nor upstream's `ci.yml` and `release.yml`) runs on the NAS. Keep `.forgejo/workflows/` in the layer:
without it a push of `main` or of a tag to the NAS would start them there. It has followed when
`git ls-remote origin refs/heads/main` and `git ls-remote upstream refs/heads/main` agree.

## Testing the scripts

- `bash .github/provimux/guard.sh` checks the current checkout's base tag, layer ordering, protected paths, and root
  README rule against upstream's live tags.
- `bash .github/provimux/selftest.sh` runs the fixture tests offline (local repositories, a stub `gh` and `curl`):
  `guard.sh` (base tag, withdrawn/moved upstream tags, bare repo, and rule 5 root README checks), `release-meta.sh`,
  `release-auth.sh` (`release_authorized`), `release-check.sh`, the inline `promote` step and concurrency/report
  clauses of `provimux-ui-release.yml`, and `release-report.sh`. Run it after changing any of these.
- `guard.sh`, `release-auth.sh`, `release-check.sh`, `release-meta.sh`, `release-report.sh`, and `selftest.sh` run
  with macOS bash 3.2.
- `actionlint` (1.7.12) does not know `concurrency.queue` yet, which GitHub accepts (verified in sandbox): run it as
  `actionlint -ignore 'unexpected key "queue" for "concurrency" section' .github/workflows/provimux-ui-guard.yml .github/workflows/provimux-ui-release.yml`
  (with ShellCheck 0.12+, also `-ignore 'SC2337'` for the pre-existing `head -n 1 | grep -qix` check in `build`).
- `PMX_LICENSE=LICENSE bash .github/provimux/release-check.sh v1.28.3-pmx.1 /tmp/rc` and
  `CHROME=<chrome-headless-shell> node .github/provimux/smoke.mjs /tmp/rc/management.html v1.28.3-pmx.1` check a
  published release locally (`npx -y @puppeteer/browsers@2.13.2 install chrome-headless-shell@158.0.8127.36` installs
  the shell).
