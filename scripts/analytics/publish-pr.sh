#!/usr/bin/env bash
set -euo pipefail

archive=public/_analytics
ref="refs/heads/$DATA_BRANCH"
git add -- "$archive"
gh auth setup-git
lease="--force-with-lease=$ref:$PENDING_HEAD"

# Include the owner when matching the head so a fork's branch cannot match.
open_pr() {
  gh api --method GET "repos/$GITHUB_REPOSITORY/pulls" \
    -f state=open -f base=main -f "head=$GITHUB_REPOSITORY_OWNER:$DATA_BRANCH" \
    --jq '.[0].number // empty'
}

if git diff --cached --quiet HEAD; then
  # Retire the branch (and its PR) if a correction cancels all pending data.
  pr=$(open_pr)
  if [[ -n "$pr" && -n "$PENDING_HEAD" ]]; then
    git push "$lease" origin ":$ref"
  fi
  exit 0
fi

# Keep an identical pending commit, including its existing review and checks.
candidate=$PENDING_HEAD
if [[ "$REUSE_PENDING" != true ]] || ! git diff --cached --quiet "$PENDING_HEAD" -- "$archive"; then
  git -c user.name='github-actions[bot]' -c user.email='41898282+github-actions[bot]@users.noreply.github.com' \
    commit -m 'chore: update daily Cloudflare analytics'
  candidate=HEAD
fi
git push "$lease" origin "$candidate:$ref"

# This step also repairs a previous run that pushed but failed to open its PR.
pr=$(open_pr)
if [[ -z "$pr" ]]; then
  gh pr create --repo "$GITHUB_REPOSITORY" --draft --base main --head "$DATA_BRANCH" \
    --title 'chore: update daily Cloudflare analytics' \
    --body 'Cloudflare から取得した日次集計を公開用の JSON に反映します。'
fi
