#!/usr/bin/env bash
# Publishes every package whose version is not on npm yet.
# Extra arguments go to `npm publish`, e.g. --dry-run.
set -euo pipefail
cd "$(dirname "$0")/.."

# Dependencies go before the packages that use them.
for package in metadata common core inversify inversiland; do
  manifest="./packages/$package/package.json"
  name=$(node -p "require('$manifest').name")
  version=$(node -p "require('$manifest').version")

  # Fails, and stops the script, if npm is unreachable.
  published=$(npm view "$name" versions --json)
  if grep -qF "\"$version\"" <<<"$published"; then
    echo "$name@$version is already on npm, skipping"
    continue
  fi

  # 1.0.0-beta.0 is published as "beta", so it never becomes "latest".
  tag=latest
  if [[ "$version" == *-* ]]; then
    tag=${version#*-}
    tag=${tag%%.*}
  fi

  echo "Publishing $name@$version as $tag"
  (cd "packages/$package" && npm publish --tag "$tag" "$@")
done
