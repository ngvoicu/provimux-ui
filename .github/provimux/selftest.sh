#!/usr/bin/env bash
# Fixture tests for the provimux-ui sync and release scripts (.github/provimux/SYNC.md,
# "Testing the scripts"). Offline: local git repositories stand in for upstream and for
# provimux-ui, and a stub gh (and curl) answers the GitHub API from files. Runs no
# repository code but these scripts. Adapted from Provimux's selftest.sh.
#
#   bash .github/provimux/selftest.sh        exit 0 when every case passes
#
# Cases:
#   guard.sh      base only upstream (no local tag); a reachable base tag withdrawn or
#                 moved upstream (never a fallback); the expected base; on git objects
#                 only (a bare repository, HEAD = the candidate); rule 5 root README
#                 commit checks (two README commits, no layer trailer, another path,
#                 empty root tree, directory where README_CN.md was, README_CN.md kept,
#                 root README_JA.md / readme.md / README / symlink README.md at HEAD,
#                 README.md.bak, require_readme=0/1, bare repo, flaky git ls-tree)
#   release-meta  the base tag only upstream, withdrawn upstream
#   authorization release-auth.sh: a status from the owner (or a historical
#                 provimux-ui-publish run whose Push and Authorize steps for exactly this
#                 tag and commit succeeded) passes; skipped steps, only one of them,
#                 another tag/commit/workflow/repository/account, failure state, or no
#                 status fail
#   release-check the published release: passes for the right files; fails for a
#                 checksum, API digest or build mismatch, a third asset, a missing
#                 title, version or MIT notice, an external script
#   promote       the inline step of provimux-ui-release.yml's promote job (from the
#                 workflow file between its markers): promotes an authorized, immutable,
#                 checked prerelease; refuses no or a wrong authorization, a mutable
#                 release, a changed digest, a newer latest, an unreadable latest (503, {},
#                 malformed JSON), a historical publish run that skipped its push,
#                 another build; reports a failed edit and a failed or wrong readback;
#                 a dry run changes nothing; one repository-wide concurrency group with
#                 every waiting promotion queued
#   release-report a failed or cancelled job of a release run opens or updates its sync
#                 issue at once, with the errors, and instructs closing it by hand
# Needs bash 3.2+, git, jq.
# shellcheck disable=SC2030,SC2031 # subshells set the stub environment on purpose
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
tmp="$(mktemp -d "${TMPDIR:-/tmp}/provimux-selftest.XXXXXX")"
trap 'rm -rf "${tmp:?}"' EXIT
pass=0 failed=0
# The guard with each value of require_readme, whatever guard.sh ships: the fixtures of a
# stack without a README commit run guard0 (they pass only while the README commit is not
# required), guard1 is the guard once it is (SYNC.md, "The root README commit").
guard0="$tmp/guard-require0.sh" guard1="$tmp/guard-require1.sh"
sed 's/^require_readme=[01]$/require_readme=0/' "$here/guard.sh" >"$guard0"
sed 's/^require_readme=[01]$/require_readme=1/' "$here/guard.sh" >"$guard1"
for g in "$guard0" "$guard1"; do
  [[ "$(grep -c '^require_readme=[01]$' "$g")" == 1 ]] || { echo "selftest: guard.sh has not exactly one line require_readme=0|1" >&2; exit 1; }
done
ok() { echo "ok    $*"; pass=$((pass + 1)); }
bad() { echo "FAIL  $*"; failed=$((failed + 1)); }
# expect NAME WANT GOT
expect() { if [[ "$3" == "$2" ]]; then ok "$1"; else bad "$1 (want '$2', got '$3')"; fi; }
# contains NAME FILE TEXT
contains() { if grep -qF -- "$3" "$2"; then ok "$1"; else bad "$1 ('$3' not in the output)"; fi; }
lacks() { if grep -qF -- "$3" "$2"; then bad "$1 ('$3' in the output)"; else ok "$1"; fi; }
export GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1 GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@example.com \
  GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@example.com

# --- fixture repositories ------------------------------------------------------------------------
# up: "upstream" with v1.0.0 -> v1.1.0, and an unrelated commit (for a moved tag).
up="$tmp/up"
git init -q -b main "$up"
(
  cd "$up"
  mkdir -p .github/workflows src/utils/quota
  printf '{"name": "x"}\n' >package.json
  printf 'on: push\n' >.github/workflows/ci.yml
  printf 'export const a = 1;\n' >src/utils/quota/a.ts
  git add -A && git commit -q -m one && git tag v1.0.0
  echo b >b.txt && git add -A && git commit -q -m two && git tag -a -m v1.1.0 v1.1.0
  git checkout -q -b other v1.0.0 && echo c >c.txt && git add -A && git commit -q -m other && git checkout -q main
)
v110="$(git -C "$up" rev-parse 'v1.1.0^{commit}')"
other="$(git -C "$up" rev-parse other)"
# pmx: provimux-ui = v1.1.0 + two layer commits; local tags v1.0.0 and v1.1.0.
pmx="$tmp/pmx"
git clone -q "$up" "$pmx"
(
  cd "$pmx"
  git checkout -q --detach v1.1.0
  echo p >brand.txt && git add -A && git commit -q -m 'brand' -m 'Provimux-Layer: branding'
  echo l >layer.txt && git add -A && git commit -q -m 'layer' -m 'Provimux-Layer: branding'
)
guard() { (cd "$pmx" && PMX_UPSTREAM="$up" "$@" bash "$guard0") >"$tmp/guard.out" 2>&1 && echo pass || echo fail; }

echo "# guard.sh"
expect "base tag here and upstream: passes" pass "$(guard env)"
expect "  ... this stack has no README commit: the guard with require_readme=1 fails it" fail \
  "$( (cd "$pmx" && PMX_UPSTREAM="$up" bash "$guard1") >/dev/null 2>&1 && echo pass || echo fail)"
contains "  ... on base v1.1.0" "$tmp/guard.out" "Base: v1.1.0"
git -C "$pmx" tag -d v1.1.0 >/dev/null
expect "base tag only upstream (no local tag): passes" pass "$(guard env)"
contains "  ... on base v1.1.0" "$tmp/guard.out" "Base: v1.1.0"
expect "expected base v1.1.0 at its commit: passes" pass "$(guard env PMX_EXPECT_BASE=v1.1.0 PMX_EXPECT_BASE_COMMIT="$v110")"
expect "expected base v1.0.0 (older than the base): fails" fail "$(guard env PMX_EXPECT_BASE=v1.0.0)"
# On git objects only: a bare repository whose HEAD is the candidate, nothing checked out.
bare="$tmp/guard-bare.git"
git init -q --bare "$bare"
(cd "$pmx/.git/objects" && pwd) >"$bare/objects/info/alternates"
git --git-dir="$bare" update-ref --no-deref HEAD "$(git -C "$pmx" rev-parse HEAD)"
if (cd "$tmp" && GIT_DIR="$bare" PMX_UPSTREAM="$up" PMX_EXPECT_BASE=v1.1.0 PMX_EXPECT_BASE_COMMIT="$v110" bash "$guard0") >"$tmp/guard.out" 2>&1; then
  ok "guard on git objects only (bare repository, HEAD = candidate): passes"
else bad "guard on git objects only (bare repository, HEAD = candidate): passes ($(tail -n 1 "$tmp/guard.out"))"; fi
git -C "$pmx" tag v1.1.0 "$v110"
git -C "$up" tag -d v1.1.0 >/dev/null
expect "reachable base tag withdrawn upstream: fails" fail "$(guard env)"
contains "  ... says withdrawn" "$tmp/guard.out" "withdrawn"
expect "withdrawn, with the expected base: fails" fail "$(guard env PMX_EXPECT_BASE=v1.1.0 PMX_EXPECT_BASE_COMMIT="$v110")"
git -C "$up" tag v1.1.0 "$other"
expect "reachable base tag moved upstream: fails" fail "$(guard env)"
contains "  ... says moved" "$tmp/guard.out" "moved"
git -C "$up" tag -d v1.1.0 >/dev/null && git -C "$up" tag -a -m v1.1.0 v1.1.0 "$v110"

echo "# release-meta.sh"
# A tag push must be on main: the clone's origin has main = the layer.
git init -q --bare "$tmp/pmx-origin.git"
git -C "$pmx" push -q "$tmp/pmx-origin.git" HEAD:refs/heads/main
git -C "$pmx" remote set-url origin "$tmp/pmx-origin.git"
git -C "$pmx" tag -d v1.1.0 >/dev/null
git -C "$pmx" tag v1.1.0-pmx.1 HEAD
meta() {
  : >"$tmp/meta.out"
  (cd "$pmx" && GITHUB_EVENT_NAME=push GITHUB_REF_NAME=v1.1.0-pmx.1 GITHUB_REF=refs/tags/v1.1.0-pmx.1 \
    GITHUB_OUTPUT="$tmp/meta.out" GITHUB_STEP_SUMMARY=/dev/null PMX_UPSTREAM="$up" \
    bash "$here/release-meta.sh") >"$tmp/meta.log" 2>&1 && echo pass || echo fail
}
expect "base tag only upstream: passes" pass "$(meta)"
expect "  ... base=v1.1.0" "base=v1.1.0" "$(grep '^base=' "$tmp/meta.out" || true)"
git -C "$pmx" tag v1.1.0 "$v110"
git -C "$up" tag -d v1.1.0 >/dev/null
expect "base tag withdrawn upstream: fails" fail "$(meta)"
git -C "$up" tag -a -m v1.1.0 v1.1.0 "$v110"

# --- stub gh/curl --------------------------------------------------------------------------------
stub="$tmp/stub"
mkdir -p "$stub/bin" "$stub/api"
cat >"$stub/bin/gh" <<'EOF'
#!/usr/bin/env bash
# Stub gh: "gh api PATH [--jq EXPR]" prints $STUB_API/<PATH with / ? & = as _>.json (through
# jq -r EXPR), else a 404. "gh issue ..." is recorded in $STUB_API/../issue.log.
if [ "$1" = issue ]; then echo "$*" >>"$STUB_API/../issue.log"; exit 0; fi
[ "$1" = api ] || { echo "stub gh: $*" >&2; exit 1; }
shift
p='' q='' m=GET
args="$*"
while [ $# -gt 0 ]; do
  case "$1" in --jq) q=$2; shift ;; -X | --method) m=$2; shift ;; -f | -F | -H) shift ;; -*) ;; *) [ -n "$p" ] || p=$1 ;; esac
  shift
done
# Writes (-X POST, ...) are recorded in $STUB_API/../write.log.
if [ "$m" != GET ]; then echo "$m $args" >>"$STUB_API/../write.log"; exit 0; fi
f="$STUB_API/$(printf %s "$p" | tr '/?&=' '____').json"
[ ! -f "$f.err" ] || { cat "$f.err" >&2; exit 1; }
[ -f "$f" ] || { echo "gh: Not Found (HTTP 404)" >&2; exit 1; }
if [ -n "$q" ]; then jq -r "$q" "$f"; else cat "$f"; fi
EOF
printf '#!/bin/sh\nexit 22\n' >"$stub/bin/curl"
chmod +x "$stub/bin/gh" "$stub/bin/curl"
pmx_sha="$(git -C "$pmx" rev-parse HEAD)"
other_sha=0123456789012345678901234567890123456789

echo "# release authorization (release_authorized, release-auth.sh)"
asha="$pmx_sha"
# auth STATUSES-JSON: the statuses of the layer commit; then release-auth.sh's result.
auth() {
  echo "$1" >"$stub/api/repos_test_provimux-ui_commits_${asha}_statuses_per_page_100.json"
  env PATH="$stub/bin:$PATH" STUB_API="$stub/api" PMX_REPO=test/provimux-ui PMX_AUTH_WAIT=0 \
    bash "$here/release-auth.sh" v1.1.0-pmx.2 "$asha" >"$tmp/auth.out" 2>&1 && echo pass || echo fail
}
jq -n '{id: 31, path: ".github/workflows/provimux-ui-publish.yml", event: "workflow_run", head_branch: "main",
  repository: {full_name: "test/provimux-ui"}, head_repository: {full_name: "test/provimux-ui"}}' >"$stub/api/repos_test_provimux-ui_actions_runs_31.json"
jq -n '{id: 32, path: ".github/workflows/provimux-ui-check.yml", event: "workflow_dispatch", head_branch: "main",
  repository: {full_name: "test/provimux-ui"}, head_repository: {full_name: "test/provimux-ui"}}' >"$stub/api/repos_test_provimux-ui_actions_runs_32.json"
# pjobs RUN TAG SHA PUSH AUTH: the jobs of publish run RUN, its "publish" job's Push and
# Authorize steps for TAG at SHA with those conclusions.
pjobs() {
  jq -n --arg t "$2" --arg c "$3" --arg p "$4" --arg a "$5" '{jobs: [{name: "publish", steps: [
    {name: "Push values (no token)", conclusion: "success"},
    {name: "Push \($t) at \($c) (the only step with the token)", conclusion: $p},
    {name: "Authorize the release \($t) at \($c)", conclusion: $a}]}, {name: "notify", steps: []}]}' \
    >"${DIR:-$stub/api}/repos_test_provimux-ui_actions_runs_$1_jobs_filter_all_per_page_100.json"
}
pjobs 31 v1.1.0-pmx.2 "$asha" success success
st() { jq -n --arg l "$1" --arg u "$2" --arg d "${3:-v1.1.0-pmx.2}" --arg s "${4:-success}" \
  '[{context: "provimux-ui-release", state: $s, description: $d, target_url: $u, creator: {login: $l}}]'; }
expect "status from a provimux-ui-publish run of this repository: authorized" pass "$(auth "$(st 'github-actions[bot]' https://github.com/test/provimux-ui/actions/runs/31)")"
pjobs 31 v1.1.0-pmx.2 "$asha" skipped skipped
expect "the cited publish run skipped its Push and Authorize steps (as real run 44602748311): refused" fail "$(auth "$(st 'github-actions[bot]' https://github.com/test/provimux-ui/actions/runs/31)")"
pjobs 31 v1.1.0-pmx.2 "$asha" success skipped
expect "  ... pushed but did not authorize: refused" fail "$(auth "$(st 'github-actions[bot]' https://github.com/test/provimux-ui/actions/runs/31)")"
pjobs 31 v1.1.0-pmx.1 "$asha" success success
expect "  ... pushed and authorized another tag: refused" fail "$(auth "$(st 'github-actions[bot]' https://github.com/test/provimux-ui/actions/runs/31)")"
pjobs 31 v1.1.0-pmx.2 "$other_sha" success success
expect "  ... pushed and authorized this tag at another commit: refused" fail "$(auth "$(st 'github-actions[bot]' https://github.com/test/provimux-ui/actions/runs/31)")"
pjobs 31 v1.1.0-pmx.2 "$asha" success success
expect "status from the owner: authorized" pass "$(auth "$(st test '')")"
expect "status from another workflow's run (the check): refused" fail "$(auth "$(st 'github-actions[bot]' https://github.com/test/provimux-ui/actions/runs/32)")"
expect "status naming a run of another repository: refused" fail "$(auth "$(st 'github-actions[bot]' https://github.com/other/provimux-ui/actions/runs/31)")"
expect "status for another tag (the .1): refused" fail "$(auth "$(st test '' v1.1.0-pmx.1)")"
expect "status not success: refused" fail "$(auth "$(st test '' v1.1.0-pmx.2 failure)")"
expect "status from another account: refused" fail "$(auth "$(st someone-else '')")"
expect "no status (a tag nobody authorized, e.g. a newer tag on an older commit): refused" fail "$(auth '[]')"
contains "  ... says why, as an error" "$tmp/auth.out" "::error title=release not authorized::"

echo "# release-check.sh (the published release as anyone downloads it)"
rc="$tmp/rc"
mkdir -p "$rc/bin" "$rc/api" "$rc/dl"
cp "$stub/bin/gh" "$rc/bin/gh"
cat >"$rc/bin/curl" <<'EOF'
#!/usr/bin/env bash
# Stub curl: "-o FILE URL" copies $STUB_DL/<last path element of URL>.
o='' u=''
while [ $# -gt 0 ]; do case "$1" in -o) o=$2; shift ;; --retry) shift ;; -*) ;; *) u=$1 ;; esac; shift; done
[ -f "$STUB_DL/${u##*/}" ] || exit 22
cp "$STUB_DL/${u##*/}" "$o"
EOF
chmod +x "$rc/bin/curl"
printf 'MIT License\n\nCopyright (c) 2026 x\n' >"$rc/LICENSE"
# page [TITLE] [EXTRA]: a management.html like the build's, version v1.1.0-pmx.1.
page() {
  printf '<!doctype html>\n<!--\nMIT License\nCopyright (c) 2026 x\n-->\n<html><head><title>%s</title>%s</head><body><script>const v="v1.1.0-pmx.1";</script></body></html>\n' \
    "${1:-Provimux by providers.dev}" "${2:-}" >"$rc/dl/management.html"
}
# publish [JQ]: checksums.txt and the release JSON for the files in $rc/dl (JQ edits the JSON).
publish() {
  local h c
  h="$(shasum -a 256 "$rc/dl/management.html" | cut -d' ' -f1)"
  printf '%s  management.html\n' "$h" >"$rc/dl/checksums.txt"
  c="$(shasum -a 256 "$rc/dl/checksums.txt" | cut -d' ' -f1)"
  jq -n --arg h "$h" --arg c "$c" '{tag_name: "v1.1.0-pmx.1", draft: false, prerelease: true, published_at: "2026-11-19T00:00:00Z",
    assets: [{name: "management.html", state: "uploaded", digest: "sha256:\($h)",
              browser_download_url: "https://github.com/test/provimux-ui/releases/download/v1.1.0-pmx.1/management.html"},
             {name: "checksums.txt", state: "uploaded", digest: "sha256:\($c)",
              browser_download_url: "https://github.com/test/provimux-ui/releases/download/v1.1.0-pmx.1/checksums.txt"}]}' |
    jq "${1:-.}" >"$rc/api/repos_test_provimux-ui_releases_tags_v1.1.0-pmx.1.json"
  echo "$h"
}
rcheck() { # rcheck [SHA256]: pass | fail, the output in $tmp/rc.out
  env PATH="$rc/bin:$PATH" STUB_API="$rc/api" STUB_DL="$rc/dl" PMX_REPO=test/provimux-ui PMX_LICENSE="$rc/LICENSE" \
    GITHUB_OUTPUT="$tmp/rc.gh" bash "$here/release-check.sh" v1.1.0-pmx.1 "$tmp/rc.work" "$@" >"$tmp/rc.out" 2>&1 && echo pass || echo fail
}
page; good="$(publish)"
expect "the release as built: passes" pass "$(rcheck)"
expect "  ... and with the build's sha256" pass "$(rcheck "$good")"
expect "another build's sha256: fails" fail "$(rcheck 0000000000000000000000000000000000000000000000000000000000000000)"
contains "  ... says the build differs" "$tmp/rc.out" "the build job built"
publish '.assets[0].digest = "sha256:00"' >/dev/null
expect "API digest differs from the file: fails" fail "$(rcheck)"
publish >/dev/null; echo "0000  management.html" >"$rc/dl/checksums.txt"
expect "checksums.txt differs from the file: fails" fail "$(rcheck)"
publish '.assets += [{name: "extra.js", state: "uploaded"}]' >/dev/null
expect "a third asset: fails" fail "$(rcheck)"
publish '.draft = true' >/dev/null
expect "a draft: fails" fail "$(rcheck)"
page 'CLI Proxy API Management Center'; publish >/dev/null
expect "another title: fails" fail "$(rcheck)"
page '' '<script src="https://cdn.example/x.js"></script>'; publish >/dev/null
expect "an external script: fails" fail "$(rcheck)"
page; sed -i.bak 's/v1.1.0-pmx.1/v1.1.0-pmx.0-dryrun/' "$rc/dl/management.html"; rm "$rc/dl/management.html.bak"; publish >/dev/null
expect "another version in the page: fails" fail "$(rcheck)"
page; sed -i.bak '/^Copyright/d' "$rc/dl/management.html"; rm "$rc/dl/management.html.bak"; publish >/dev/null
expect "the MIT notice incomplete: fails" fail "$(rcheck)"
contains "  ... names the notice" "$tmp/rc.out" "MIT notice"

echo "# provimux-ui-release.yml: the promote step"
sed -n '/^ *# >>> promote$/,/^ *# <<< promote$/p' "$here/../workflows/provimux-ui-release.yml" | sed 's/^          //' >"$tmp/promote.sh"
if [[ "$(grep -c '' "$tmp/promote.sh")" -gt 40 ]]; then ok "promote lines found in the workflow"; else bad "promote lines found in the workflow"; fi
pr="$tmp/pr"
mkdir -p "$pr/bin" "$pr/api" "$pr/after"
cat >"$pr/bin/gh" <<'EOF'
#!/usr/bin/env bash
# Stub gh for the promote step: "gh release edit" is logged and applies $STUB_API/../after/
# (it fails when $STUB_EDIT_FAIL is set). "gh api PATH [--jq Q]" answers from files; a
# PATH.err file is an error with that text.
if [ "$1" = release ]; then
  echo "$*" >>"$STUB_API/../release.log"
  [ -z "${STUB_EDIT_FAIL:-}" ] || { echo "HTTP 422" >&2; exit 1; }
  for f in "$STUB_API/../after/"*; do [ -e "$f" ] || continue; case "$f" in *.gone) rm -f "$STUB_API/$(basename "${f%.gone}")" ;; *) cp "$f" "$STUB_API/" ;; esac; done
  exit 0
fi
[ "$1" = api ] || exit 1
p=$2; q=''
[ "$3" = --jq ] && q=$4
f="$STUB_API/$(printf %s "$p" | tr '/?&=' '____').json"
[ ! -f "$f.err" ] || { cat "$f.err" >&2; exit 1; }
[ -f "$f" ] || { echo "gh: Not Found (HTTP 404)" >&2; exit 1; }
if [ -n "$q" ]; then jq -r "$q" "$f"; else cat "$f"; fi
EOF
chmod +x "$pr/bin/gh"
h=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa
csha=cccccccccccccccccccccccccccccccccccccccc
# rel DIR PRERELEASE DIGEST LATEST [IMMUTABLE]: the release v1.1.0-pmx.2 and releases/latest in DIR.
rel() {
  mkdir -p "$1"
  jq -n --argjson pre "$2" --arg d "$3" --argjson im "${5:-true}" '{tag_name: "v1.1.0-pmx.2", draft: false, prerelease: $pre, immutable: $im,
    assets: [{name: "checksums.txt", digest: "sha256:cc"}, {name: "management.html", digest: $d}]}' \
    >"$1/repos_test_provimux-ui_releases_tags_v1.1.0-pmx.2.json"
  rm -f "$1/repos_test_provimux-ui_releases_latest.json.err"
  if [[ -n "$4" ]]; then jq -n --arg t "$4" '{tag_name: $t}' >"$1/repos_test_provimux-ui_releases_latest.json"
  else rm -f "$1/repos_test_provimux-ui_releases_latest.json"; fi
}
# pauth LOGIN URL: the authorization status on the tag's commit.
pauth() {
  jq -n --arg l "$1" --arg u "$2" '[{context: "provimux-ui-release", state: "success", description: "v1.1.0-pmx.2", target_url: $u, creator: {login: $l}}]' \
    >"$pr/api/repos_test_provimux-ui_commits_${csha}_statuses_per_page_100.json"
}
cp "$stub/api/repos_test_provimux-ui_actions_runs_31.json" "$stub/api/repos_test_provimux-ui_actions_runs_32.json" "$pr/api/"
DIR="$pr/api" pjobs 31 v1.1.0-pmx.2 "$csha" success success
jq -n --arg s "$csha" '{sha: $s}' >"$pr/api/repos_test_provimux-ui_commits_v1.1.0-pmx.2.json"
promote() { # promote ENV...: "<exit status> <gh release commands>"
  : >"$pr/release.log"
  local rc=0
  env PATH="$pr/bin:$PATH" STUB_API="$pr/api" GH_REPO=test/provimux-ui GITHUB_STEP_SUMMARY=/dev/null \
    GITHUB_EVENT_NAME=push GITHUB_REF=refs/tags/v1.1.0-pmx.2 GITHUB_SHA="$csha" TAG=v1.1.0-pmx.2 SHA="$h" BUILT="$h" "$@" \
    bash "$tmp/promote.sh" >"$tmp/promote.out" 2>&1 || rc=$?
  echo "$rc $(tr '\n' ' ' <"$pr/release.log")"
}
E='release edit v1.1.0-pmx.2 --prerelease=false --latest '
pauth 'github-actions[bot]' https://github.com/test/provimux-ui/actions/runs/31
rel "$pr/api" true "sha256:$h" v1.1.0-pmx.1; rel "$pr/after" false "sha256:$h" v1.1.0-pmx.2
expect "an authorized, immutable, checked prerelease, older latest: promoted" "0 $E" "$(promote)"
contains "  ... names who authorized it" "$tmp/promote.out" "authorized by provimux-ui-publish run 31"
rel "$pr/api" true "sha256:$h" v1.1.0-pmx.1
expect "the same on a dry run: nothing changes" "0 " "$(promote GITHUB_EVENT_NAME=workflow_dispatch GITHUB_REF=refs/heads/main)"
contains "  ... says what it would do" "$tmp/promote.out" "Dry run: would run gh release edit v1.1.0-pmx.2"
pauth test ''
rel "$pr/api" true "sha256:$h" v1.1.0-pmx.1
expect "authorized by the owner: promoted" "0 $E" "$(promote)"
pauth 'github-actions[bot]' https://github.com/test/provimux-ui/actions/runs/32
rel "$pr/api" true "sha256:$h" v1.1.0-pmx.1
expect "authorized by another workflow's run: refused" "1 " "$(promote)"
pauth 'github-actions[bot]' https://github.com/test/provimux-ui/actions/runs/31
DIR="$pr/api" pjobs 31 v1.1.0-pmx.2 "$csha" skipped skipped
rel "$pr/api" true "sha256:$h" v1.1.0-pmx.1
expect "status linking a publish run whose Push and Authorize steps skipped: refused" "1 " "$(promote)"
DIR="$pr/api" pjobs 31 v1.1.0-pmx.2 "$csha" success success
pauth 'github-actions[bot]' https://github.com/test/provimux-ui/actions/runs/32
contains "  ... says it is not authorized" "$tmp/promote.out" "is not authorized"
echo '[]' >"$pr/api/repos_test_provimux-ui_commits_${csha}_statuses_per_page_100.json"
expect "no authorization (a tag nobody published, e.g. a newer tag on an older commit): refused" "1 " "$(promote)"
pauth 'github-actions[bot]' https://github.com/test/provimux-ui/actions/runs/31
rel "$pr/api" true "sha256:$h" v1.1.0-pmx.1 false
expect "not an immutable release: refused" "1 " "$(promote)"
contains "  ... says so" "$tmp/promote.out" "not an immutable release"
rel "$pr/api" false "sha256:$h" v1.1.0-pmx.2
expect "already the latest: nothing to do" "0 " "$(promote)"
rel "$pr/api" true "sha256:bbbb" v1.1.0-pmx.1
expect "the asset changed since the smoke job: refused" "1 " "$(promote)"
rel "$pr/api" true "sha256:$h" v1.2.0-pmx.1
expect "a newer release is the latest: refused (stays a prerelease)" "1 " "$(promote)"
contains "  ... says so" "$tmp/promote.out" "newer than v1.1.0-pmx.2"
rel "$pr/api" true "sha256:$h" ''
expect "no latest release yet (404): promoted" "0 $E" "$(promote)"
rel "$pr/api" true "sha256:$h" ''; echo 'gh: Service Unavailable (HTTP 503)' >"$pr/api/repos_test_provimux-ui_releases_latest.json.err"
expect "the latest release unreadable (503): refused, nothing changed" "1 " "$(promote)"
contains "  ... says so" "$tmp/promote.out" "cannot read the latest release: nothing changed"
rel "$pr/api" true "sha256:$h" ''; echo '{}' >"$pr/api/repos_test_provimux-ui_releases_latest.json"
expect "the latest release answers {} (200): refused, not taken as none" "1 " "$(promote)"
contains "  ... says so" "$tmp/promote.out" "answered without a v<base>-pmx.<n> tag"
rel "$pr/api" true "sha256:$h" ''; printf '<html>oops' >"$pr/api/repos_test_provimux-ui_releases_latest.json"
expect "the latest release answers malformed JSON (200): refused" "1 " "$(promote)"
rel "$pr/api" true "sha256:$h" v1.1.0-pmx.1
expect "the checked file is not this run's build: refused" "1 " "$(promote BUILT=0000000000000000000000000000000000000000000000000000000000000000)"
rel "$pr/api" true "sha256:$h" v1.1.0-pmx.1
expect "the edit itself fails: red, with what the release reads now" "1 $E" "$(promote STUB_EDIT_FAIL=1)"
contains "  ... reported" "$tmp/promote.out" "gh release edit failed; the release now reads"
rel "$pr/api" true "sha256:$h" v1.1.0-pmx.1; rm -f "$pr/after/"*; rel "$pr/after" true "sha256:$h" v1.1.0-pmx.1
expect "the edit did not take: red, with what it reads back" "1 $E" "$(promote)"
contains "  ... reported" "$tmp/promote.out" "edited, but it reads back as prerelease true"
rel "$pr/api" true "sha256:$h" v1.1.0-pmx.1; rm -f "$pr/after/"*; touch "$pr/after/repos_test_provimux-ui_releases_tags_v1.1.0-pmx.2.json.gone"
expect "the release cannot be read back after the edit: red, state unknown" "1 $E" "$(promote)"
contains "  ... reported" "$tmp/promote.out" "cannot be read back: its state is unknown"
rm -f "$pr/after/"*
expect "no tag from the smoke job: refused" "1 " "$(promote TAG=)"
wfr="$here/../workflows/provimux-ui-release.yml"
if grep -q 'group: provimux-ui-promote' "$wfr" && grep -q 'queue: max' "$wfr"; then
  ok "the promote job runs in one repository-wide concurrency group, every waiting promotion queued"
else bad "the promote job runs in one repository-wide concurrency group, every waiting promotion queued"; fi
if grep -q "contains(needs.\*.result, 'cancelled')" < <(sed -n '/^  report:/,$p' "$wfr"); then
  ok "the release run's report job runs on a failed or cancelled job"
else bad "the release run's report job runs on a failed or cancelled job"; fi

echo "# release-report.sh (a release run reports itself)"
rr() { # rr: the dry-run text in $tmp/rr.out, the title printed
  env PATH="$stub/bin:$PATH" STUB_API="$stub/api" PMX_REPO=test/provimux-ui RUN_URL=https://example.invalid/run/77 "$@" \
    bash "$here/release-report.sh" v1.2.0-pmx.1 77 >"$tmp/rr.out" 2>&1 || { echo "exit $?"; return; }
  sed -n 's/^title=//p' "$tmp/rr.out"
}
echo '{"jobs": [{"id": 71, "name": "build", "conclusion": "success"}, {"id": 72, "name": "smoke", "conclusion": "failure"},
  {"id": 73, "name": "promote", "conclusion": "cancelled"}]}' >"$stub/api/repos_test_provimux-ui_actions_runs_77_jobs_per_page_100.json"
echo '[{"annotation_level": "failure", "message": "the browser tried nothing outside the stub (1 blocked attempts: CONNECT x.example:443)"}]' \
  >"$stub/api/repos_test_provimux-ui_check-runs_72_annotations_per_page_50.json"
expect "a failed smoke and a cancelled promote: sync: v1.2.0 — release incomplete" "sync: v1.2.0 — release incomplete" "$(rr PMX_REPORT_DRY_RUN=1)"
contains "  ... names the failed job" "$tmp/rr.out" "smoke: failure"
contains "  ... names the cancelled promotion" "$tmp/rr.out" "promote: cancelled"
contains "  ... says what a cancellation means" "$tmp/rr.out" "leaves the release as it was: a prerelease"
contains "  ... quotes the error" "$tmp/rr.out" "smoke: the browser tried nothing outside the stub (1 blocked attempts"
contains "  ... tells operator to close by hand" "$tmp/rr.out" "Close this issue by hand once the release is fixed and promoted."
lacks "  ... does not promise an auto-close check" "$tmp/rr.out" "A check closes this issue"
echo '[]' >"$stub/api/repos_test_provimux-ui_issues_state_open_per_page_100.json"; : >"$stub/issue.log"
rr >/dev/null
contains "no open issue: it opens one" "$stub/issue.log" "issue create -R test/provimux-ui --title sync: v1.2.0 — release incomplete"
echo '[{"number": 12, "title": "sync: v1.2.0 — ready to publish"}]' >"$stub/api/repos_test_provimux-ui_issues_state_open_per_page_100.json"
echo '{"body": "<!-- other -->"}' >"$stub/api/repos_test_provimux-ui_issues_12.json"; : >"$stub/issue.log"
rr >/dev/null
contains "an open issue for the base: retitled and updated" "$stub/issue.log" "issue edit 12 -R test/provimux-ui --title sync: v1.2.0 — release incomplete"
contains "  ... with a comment" "$stub/issue.log" "issue comment 12"
echo '[]' >"$stub/api/repos_test_provimux-ui_issues_state_open_per_page_100.json"
# The promote job edited the release, then could not read it back: the issue says "state
# unknown", as the run's annotation does, never "not the latest".
echo '{"jobs": [{"id": 71, "name": "build", "conclusion": "success"}, {"id": 72, "name": "smoke", "conclusion": "success"},
  {"id": 73, "name": "promote", "conclusion": "failure"}]}' >"$stub/api/repos_test_provimux-ui_actions_runs_77_jobs_per_page_100.json"
echo '[{"annotation_level": "failure", "message": "edited, but v1.2.0-pmx.1 cannot be read back: its state is unknown, check it by hand"}]' \
  >"$stub/api/repos_test_provimux-ui_check-runs_73_annotations_per_page_50.json"
expect "promotion edited, readback failed: sync: v1.2.0 — release incomplete" "sync: v1.2.0 — release incomplete" "$(rr PMX_REPORT_DRY_RUN=1)"
contains "  ... says the state is unknown" "$tmp/rr.out" "so the release's state is unknown (it may or may not be the latest)"
lacks "  ... never that it is not the latest" "$tmp/rr.out" "the release is not (or not yet) the latest"
contains "  ... quotes the annotation" "$tmp/rr.out" "promote: edited, but v1.2.0-pmx.1 cannot be read back: its state is unknown"
echo '[{"annotation_level": "failure", "message": "edited, but the latest release cannot be read back: the state is unknown, check it by hand"}]' \
  >"$stub/api/repos_test_provimux-ui_check-runs_73_annotations_per_page_50.json"
rr PMX_REPORT_DRY_RUN=1 >/dev/null
contains "latest unreadable after the edit: state unknown too" "$tmp/rr.out" "so the release's state is unknown"
echo '[{"number": 12, "title": "sync: v1.2.0 — release incomplete"}]' >"$stub/api/repos_test_provimux-ui_issues_state_open_per_page_100.json"; : >"$stub/issue.log"
rr >/dev/null
contains "  ... and the comment on the open issue says so" "$stub/issue.log" "release incomplete, state unknown"
echo '[{"annotation_level": "failure", "message": "edited, but it reads back as prerelease true, latest '"'v1.1.0-pmx.1'"', digest sha256:x: check it by hand"}]' \
  >"$stub/api/repos_test_provimux-ui_check-runs_73_annotations_per_page_50.json"
rr PMX_REPORT_DRY_RUN=1 >/dev/null
contains "edited, read back as not the latest: not the latest" "$tmp/rr.out" "the release is not (or not yet) the latest"
echo '[]' >"$stub/api/repos_test_provimux-ui_issues_state_open_per_page_100.json"

# --- the root README commit (guard.sh rule 5) ---------------------------------------------------
echo "# root README commit: guard.sh rule 5"
# rup: upstream with README.md, README_CN.md, a code file and LICENSE at v1.0.0 and v1.3.0.
# rp: provimux-ui = v1.0.0 + L1 (brand.txt and the guard), R (the README commit), L2 (edits
# the pointer), L3 (layer3.txt and an image).
rup="$tmp/rr-up" rp="$tmp/rr-pmx"
git init -q -b main "$rup"
readme_text() { printf '# Console\n\nBuild with **Bun 1.4.3**.\n\n'; for i in 1 2 3 4 5 6 7 8; do printf 'Feature %s: see https://example.com/?ref=%s\n' "$i" "$1"; done; }
(
  cd "$rup"
  readme_text en >README.md; readme_text cn >README_CN.md
  printf 'code\n' >code.txt; printf 'MIT\n' >LICENSE
  git add -A && git commit -q -m one && git tag v1.0.0
  git checkout -q --detach v1.0.0 && printf 'code 2\n' >code.txt && git add -A && git commit -q -m 'code only' && git tag v1.3.0
  git checkout -q main
)
pointer() { printf '# provimux-ui\n\nThe pointer %s.\n' "$1"; }
git clone -q "$rup" "$rp"
(
  cd "$rp"
  git checkout -q --detach v1.0.0
  mkdir -p .github/provimux && cp "$here/guard.sh" .github/provimux/guard.sh
  echo brand >brand.txt && git add -A && git commit -q -m 'L1 brand' -m 'Provimux-Layer: branding'
  git tag L1
  pointer one >README.md && git rm -q README_CN.md && git add -A &&
    git commit -q -m 'docs(provimux): root README points to the provimux-ui README' -m 'Provimux-Layer: branding
Provimux-Readme: root'
  git tag R
  pointer two >README.md && git commit -qam 'L2 pointer' -m 'Provimux-Layer: branding' && git tag L2
  echo layer >layer3.txt && printf '\x89PNG\0one' >logo.png && git add -A && git commit -q -m 'L3 layer and logo' -m 'Provimux-Layer: branding'
  git tag L3
)
sha_of() { git -C "$rp" rev-parse "$1^{commit}"; }
# build NAME BASE STEP...: a stack on BASE, tagged NAME; each STEP is "pick C" or a function name.
build() {
  local name=$1 b=$2 s
  shift 2
  git -C "$rp" checkout -q --detach "$b"
  for s in "$@"; do
    case "$s" in
      pick\ *) git -C "$rp" cherry-pick --allow-empty "${s#pick }" >/dev/null 2>&1 || { git -C "$rp" cherry-pick --abort; echo "build $name: $s failed" >&2; return 1; } ;;
      *) (cd "$rp" && "$s") ;;
    esac
  done
  git -C "$rp" tag -f "$name" >/dev/null
}
pick_q() { git cherry-pick "$@" >/dev/null; }
readme_with() { pick_q -n R && "$1" && git commit -q -C R; }
r_license() { readme_with lic; }; lic() { echo 'MIT, changed' >LICENSE && git add LICENSE; }
r_keep_cn() { readme_with keepcn; }; keepcn() { git checkout -q v1.3.0 -- README_CN.md; }
second_readme() { echo extra >extra.txt && git add -A && git commit -q -m 'another README commit' -m 'Provimux-Layer: branding
Provimux-Readme: root'; }
build lic v1.3.0 'pick L1' r_license 'pick L2' 'pick L3'
build keepcn v1.3.0 'pick L1' r_keep_cn 'pick L2' 'pick L3'
build tworeadme v1.3.0 'pick L1' 'pick R' 'pick L2' 'pick L3' second_readme
build tip v1.3.0 'pick L1' 'pick R'
build plain v1.3.0 'pick L1' 'pick L3'
# rguard REV [GUARD]: the guard on REV in $rp (pass | fail), its output in $tmp/rguard.out.
rguard() {
  git -C "$rp" checkout -q --detach "$1"
  (cd "$rp" && PMX_UPSTREAM="$rup" bash "${2:-$here/guard.sh}") >"$tmp/rguard.out" 2>&1 && echo pass || echo fail
}
# flaky-git fails every call to FLAKY_CMD with status 128 so git failures can never pass guard.sh.
real_git="$(command -v git)"
mkdir -p "$tmp/flaky"
cat >"$tmp/flaky/git" <<'EOF'
#!/bin/bash
cmd=''
for a in "$@"; do case "$a" in -*) ;; *) cmd=$a; break ;; esac; done
if [ -n "$cmd" ] && [ "$cmd" = "${FLAKY_CMD:-}" ]; then
  n=$(( $(cat "$FLAKY_COUNT" 2>/dev/null || echo 0) + 1 )); echo "$n" >"$FLAKY_COUNT"
  if [ "$FLAKY_N" = all ] || [ "$n" = "$FLAKY_N" ]; then echo "fatal: flaky git $cmd (call $n)" >&2; exit 128; fi
fi
exec "$REAL_GIT" "$@"
EOF
chmod +x "$tmp/flaky/git"
# Whole root records: extra empty tree at root; README_CN.md as a directory in R's parent.
rp_author() { git -C "$rp" log -1 --format="$1" R; }
git -C "$rp" cat-file commit R | sed '1,/^$/d' >"$tmp/r-msg"
empty_tree="$(git -C "$rp" hash-object -t tree -w /dev/null)"
xtree="$( { git -C "$rp" ls-tree "$(sha_of tip)"; printf '040000 tree %s\tdocs-empty\n' "$empty_tree"; } | git -C "$rp" mktree)"
rx="$(cd "$rp" && GIT_AUTHOR_NAME="$(rp_author %an)" GIT_AUTHOR_EMAIL="$(rp_author %ae)" GIT_AUTHOR_DATE="$(git -C "$rp" log -1 --date=raw --format=%ad R)" \
  git commit-tree "$xtree" -p "$(sha_of tip~1)" -F "$tmp/r-msg")"
git -C "$rp" tag -f extra-tree "$rx" >/dev/null
expect "R' with an extra empty tree at the root: guard fails" fail "$(rguard extra-tree)"
contains "  ... naming docs-empty" "$tmp/rguard.out" "changes the root entries docs-empty"
(
  cd "$rp"
  git checkout -q --detach tip~1
  git rm -q README_CN.md && mkdir README_CN.md && echo zh >README_CN.md/index.md && git add -A &&
    git commit -q -m 'a directory where README_CN.md was' -m 'Provimux-Layer: branding' && git tag dirparent
  pointer one >README.md && git rm -q -r README_CN.md && git add -A &&
    GIT_AUTHOR_DATE="$(git -C "$rp" log -1 --date=raw --format=%ad R)" git commit -q -F "$tmp/r-msg" && git tag dirreadme
)
expect "README_CN.md a directory in R''s parent: guard fails, naming the directory" fail "$(rguard dirreadme)"
contains "  ... says so" "$tmp/rguard.out" "replaces README_CN.md, which is '040000 tree"
rguard_fail_lstree() { # the guard on the stack L3 with every git ls-tree failing
  git -C "$rp" checkout -q --detach L3
  (cd "$rp" && PATH="$tmp/flaky:$PATH" REAL_GIT="$real_git" FLAKY_CMD=ls-tree FLAKY_N=all FLAKY_COUNT="$tmp/flaky.count" \
    PMX_UPSTREAM="$rup" bash "$here/guard.sh") >"$tmp/rguard.out" 2>&1 && echo pass || echo fail
}
expect "the guard with every git ls-tree failing: fails (never a pass)" fail "$(rguard_fail_lstree)"
contains "  ... says git failed" "$tmp/rguard.out" "git ls-tree"

expect "the stack with its README commit: passes" pass "$(rguard L3)"
contains "  ... names the README commit" "$tmp/rguard.out" "README commit: $(git -C "$rp" rev-parse --short R)"
expect "two README commits: fails" fail "$(rguard tworeadme)"
contains "  ... says so" "$tmp/rguard.out" "2 commits in v1.3.0"
(cd "$rp" && git checkout -q --detach L1 && pointer one >README.md && git rm -q README_CN.md && git add -A &&
  git commit -q -m 'README, no layer trailer' -m 'Provimux-Readme: root' && git tag nolayer)
expect "a README commit without the layer trailer: fails" fail "$(rguard nolayer)"
contains "  ... says so" "$tmp/rguard.out" "has no 'Provimux-Layer: branding' trailer"
expect "a README commit that touches another path: fails" fail "$(rguard lic)"
contains "  ... names it" "$tmp/rguard.out" "changes the root entries LICENSE"
expect "a README commit that keeps README_CN.md: fails" fail "$(rguard keepcn)"
contains "  ... says so" "$tmp/rguard.out" "leaves README_CN.md in place"
add_root() { # add_root NAME TAG [symlink]: a layer commit on L3 adding the root entry NAME (in the index: the
  # file system may be case-insensitive), or turning it into a symlink
  (cd "$rp" && git checkout -q --detach L3 &&
    if [[ "${3:-}" == symlink ]]; then git update-index --cacheinfo "120000,$(printf .github/README.md | git hash-object -w --stdin),$1"
    else git update-index --add --cacheinfo "100644,$(echo x | git hash-object -w --stdin),$1"; fi &&
    git commit -q -m "add $1" -m 'Provimux-Layer: branding' && git tag "$2" && git reset -q --hard)
}
add_root README_JA.md ja; add_root readme.md lower; add_root README noext; add_root README.md link symlink
for t in ja:README_JA.md lower:readme.md noext:README link:README.md; do
  expect "a root ${t#*:}$([[ ${t%%:*} == link ]] && echo ' that is a symlink') at HEAD: fails" fail "$(rguard "${t%%:*}")"
  contains "  ... named" "$tmp/rguard.out" "HEAD has the root entry ${t#*:} "
done
(cd "$rp" && git checkout -q --detach L1 && ln -s .github/README.md README.md.tmp && rm -f README.md && mv README.md.tmp README.md && git rm -q README_CN.md && git add -A &&
  git commit -q -m 'README as a symlink' -m 'Provimux-Layer: branding
Provimux-Readme: root' && git tag rlink)
expect "a README commit that leaves README.md a symlink: fails" fail "$(rguard rlink)"
contains "  ... says so" "$tmp/rguard.out" "leaves README.md as '120000"
(cd "$rp" && git checkout -q --detach L1 && pointer one >README.md && git rm -q README_CN.md && echo x >README.md.bak && git add -A &&
  git commit -q -m 'README and README.md.bak' -m 'Provimux-Layer: branding
Provimux-Readme: root' && git tag bak)
expect "a README commit that adds README.md.bak (not a path of the set): fails" fail "$(rguard bak)"
contains "  ... names README.md.bak" "$tmp/rguard.out" "changes the root entries README.md.bak"
expect "no README commit, require_readme=0: passes (rule 5 checks nothing)" pass "$(rguard plain "$guard0")"
expect "  ... with require_readme=1: fails" fail "$(rguard plain "$guard1")"
contains "  ... says the README commit is missing" "$tmp/rguard.out" "the README commit, which replaces the root READMEs, is missing"
expect "  ... with require_readme=1 and the README commit: passes" pass "$(rguard L3 "$guard1")"
expect "  ... with require_readme=0 and the README commit: passes" pass "$(rguard L3 "$guard0")"
rbare="$tmp/rr-bare.git"
git init -q --bare "$rbare"
(cd "$rp/.git/objects" && pwd) >"$rbare/objects/info/alternates"
for t in L3:pass ja:fail; do
  git --git-dir="$rbare" update-ref --no-deref HEAD "$(sha_of "${t%%:*}")"
  expect "on git objects only (bare repository, HEAD = ${t%%:*}): ${t#*:}" "${t#*:}" \
    "$( (cd "$tmp" && GIT_DIR="$rbare" PMX_UPSTREAM="$rup" bash "$here/guard.sh") >"$tmp/rguard.out" 2>&1 && echo pass || echo fail)"
done
expect "guard.sh ships require_readme=1 (the README commit is required)" "require_readme=1" "$(grep '^require_readme=' "$here/guard.sh")"
expect "  ... the shipped guard fails the stack without a README commit" fail "$(rguard plain "$here/guard.sh")"
contains "  ... saying the README commit is missing" "$tmp/rguard.out" "the README commit, which replaces the root READMEs, is missing"
expect "  ... and passes the stack with it" pass "$(rguard L3 "$here/guard.sh")"

echo
echo "$pass passed, $failed failed"
[[ $failed -eq 0 ]]
