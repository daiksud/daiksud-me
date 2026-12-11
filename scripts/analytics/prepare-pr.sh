#!/usr/bin/env bash
set -euo pipefail

# Checkout with fetch-depth: 0 supplies both main and the pending branch.
ref="refs/remotes/origin/$DATA_BRANCH"
if ! git show-ref --verify --quiet "$ref"; then
  exit 0
fi
head=$(git rev-parse "$ref")
echo "head=$head" >> "$GITHUB_OUTPUT"

# After a squash merge or a deliberate close, main is the source of truth.
# A branch pushed before PR creation failed still carries unpublished data.
closed_head=$(gh api --method GET "repos/$GITHUB_REPOSITORY/pulls" \
  -f state=all -f base=main -f "head=$GITHUB_REPOSITORY_OWNER:$DATA_BRANCH" \
  -f sort=created -f direction=desc -f per_page=1 \
  --jq '.[0] | select(.state == "closed") | .head.sha')
if [[ "$closed_head" == "$head" ]]; then
  exit 0
fi

archive=public/_analytics
changes=$(git diff --name-only "HEAD...$head")
if [[ -z "$changes" ]]; then
  exit 0
fi
if [[ "$changes" != "$archive" || "$(git ls-tree "$head" -- "$archive" | cut -f1 -d' ')" != 100644 ]]; then
  echo "The pending branch contains unexpected changes. Check $DATA_BRANCH before retrying." >&2
  exit 1
fi
echo 'reuse=true' >> "$GITHUB_OUTPUT"

# The JSON contains complete observations. A textual merge could mix metrics
# from two different observations for the same date.
base=$(git merge-base HEAD "$head")
if git diff --quiet HEAD "$head" -- "$archive"; then
  exit 0
fi
if ! git diff --quiet "$base" HEAD -- "$archive"; then
  echo "The pending archive conflicts with main. Resolve it on $DATA_BRANCH before retrying." >&2
  exit 1
fi
git show "$head:$archive" > "$archive"
