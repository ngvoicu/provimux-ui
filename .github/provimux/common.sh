# shellcheck shell=bash
# Shared by release-auth.sh, release-check.sh and release-report.sh
# (.github/provimux/SYNC.md). Sourced, not run. Needs jq and gh (authenticated, read
# access at least) for the API helpers.

PMX_REPO="${PMX_REPO:-ngvoicu/provimux-ui}"
# shellcheck disable=SC2034 # used by release-auth.sh
PMX_SHA_RE='^[0-9a-f]{40}$'

# release_run_errors RUN: the error annotations of RUN's failed jobs, "<job>: <message>",
# one per line (at most 10): why a release stayed a prerelease (the smoke or promote job
# says why in an ::error). Empty when there are none or they cannot be read.
release_run_errors() {
  local job name
  [[ "$1" =~ ^[0-9]+$ ]] || return 0
  gh api "repos/$PMX_REPO/actions/runs/$1/jobs?per_page=100" \
    --jq '.jobs[] | select(.conclusion == "failure") | "\(.id)\t\(.name)"' 2>/dev/null |
    while IFS=$'\t' read -r job name; do
      gh api "repos/$PMX_REPO/check-runs/$job/annotations?per_page=50" \
        --jq ".[] | select(.annotation_level == \"failure\") | \"$name: \" + (.message | gsub(\"\\n\"; \" \"))" 2>/dev/null || true
    done | grep -v 'Process completed with exit code' | head -n 10 || true
}

# sync_issues BASE: numbers of the open issues "sync: v<BASE>" or "sync: v<BASE> — ...", oldest first.
sync_issues() {
  gh api --paginate "repos/$PMX_REPO/issues?state=open&per_page=100" \
    --jq ".[] | select(.pull_request == null) | select(.title == \"sync: v$1\" or (.title | startswith(\"sync: v$1 \"))) | .number" |
    sort -n
}

# --- release authorization (SYNC.md, "Release authorization") --------------------------
# A release is built and promoted only for a tag whose commit carries the commit status
# PMX_AUTH_CONTEXT, state success, description = the tag exactly, created by the
# repository owner's account (or, for historical compatibility with earlier releases, a
# provimux-ui-publish.yml run on main of this repository: github-actions[bot], target_url
# = that run, read back from the API with both Push and Authorize steps succeeded).
PMX_AUTH_CONTEXT=provimux-ui-release

# publish_pushed RUN TAG SHA: historical check that a provimux-ui-publish run's job
# "publish" (any attempt) had both Push and Authorize steps conclude success for TAG at SHA.
publish_pushed() {
  gh api "repos/$PMX_REPO/actions/runs/$1/jobs?filter=all&per_page=100" |
    jq -e --arg push "Push $2 at $3 (the only step with the token)" --arg auth "Authorize the release $2 at $3" '
      [.jobs[] | select(.name == "publish") | .steps[] | select(.conclusion == "success") | .name] as $ok
      | ($ok | index($push)) != null and ($ok | index($auth)) != null' >/dev/null
}

# release_authorized TAG SHA: 0 when SHA carries a valid authorization for TAG; 1 when it
# does not (the reason on stderr); 2 when the statuses cannot be read.
release_authorized() {
  local tag=$1 sha=$2 owner="${PMX_REPO%%/*}" list login url run
  list="$(gh api "repos/$PMX_REPO/commits/$sha/statuses?per_page=100" \
    --jq ".[] | select(.context == \"$PMX_AUTH_CONTEXT\" and .state == \"success\" and .description == \"$tag\") | \"\(.creator.login) \(.target_url // \"\")\"")" ||
    { echo "cannot read the statuses of $sha" >&2; return 2; }
  while read -r login url; do
    [[ -n "$login" ]] || continue
    if [[ "$login" == "$owner" ]]; then echo "authorized by the owner ($login)"; return 0; fi
    [[ "$login" == "github-actions[bot]" && "$url" =~ ^https://github\.com/$PMX_REPO/actions/runs/([0-9]+)$ ]] || continue
    run="${BASH_REMATCH[1]}"
    if gh api "repos/$PMX_REPO/actions/runs/$run" | jq -e --arg repo "$PMX_REPO" \
      '.path == ".github/workflows/provimux-ui-publish.yml" and .event == "workflow_run" and .head_branch == "main"
       and .repository.full_name == $repo and .head_repository.full_name == $repo' >/dev/null &&
      publish_pushed "$run" "$tag" "$sha"; then
      echo "authorized by provimux-ui-publish run $run"; return 0
    fi
  done <<<"$list"
  echo "$sha carries no $PMX_AUTH_CONTEXT status for $tag from the owner (or a historical provimux-ui-publish run)" >&2
  return 1
}
