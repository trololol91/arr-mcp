#!/bin/sh
# Release steps, run by .github/workflows/release.yml for a tag vX.Y.Z.
#   scripts/release.sh check vX.Y.Z     the tag, package.json, the lockfile and CHANGELOG.md agree
#   scripts/release.sh build vX.Y.Z     builds the image
#   scripts/release.sh publish vX.Y.Z   pushes the image and creates the GitHub release (needs GH_TOKEN)
# `check` also works locally, before the release pull request.
set -eu
cd "$(dirname "$0")/.."

tag=${2:-}
version=${tag#v}
printf '%s\n' "$tag" | grep -Eq '^v(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$' \
    || { echo "usage: $0 check|build|publish vX.Y.Z" >&2; exit 2; }

# The version's section of CHANGELOG.md, without its heading.
notes() {
    awk -v heading="## $version" '$0 == heading {on = 1; next} /^## / {on = 0} on' CHANGELOG.md
}

image() {
    : "${GITHUB_REPOSITORY:?run in GitHub Actions}"
    printf 'ghcr.io/%s' "$(printf '%s' "$GITHUB_REPOSITORY" | tr '[:upper:]' '[:lower:]')"
}

case "${1:-}" in
check)
    # The first "version" line in both files is the project's own.
    package=$(sed -n 's/^ *"version": "\(.*\)",$/\1/p' package.json | head -n 1)
    lock=$(sed -n 's/^ *"version": "\(.*\)",$/\1/p' package-lock.json | head -n 1)
    [ "$package" = "$version" ] || { echo "release: package.json has $package, not $version" >&2; exit 1; }
    [ "$lock" = "$version" ] || { echo "release: package-lock.json has $lock, not $version" >&2; exit 1; }
    notes | grep -q '[^[:space:]]' \
        || { echo "release: CHANGELOG.md has no text under \"## $version\"" >&2; exit 1; }
    echo "release: $tag is consistent" ;;
build)
    image=$(image)
    docker build --pull \
        --label "org.opencontainers.image.source=https://github.com/$GITHUB_REPOSITORY" \
        --label "org.opencontainers.image.revision=${GITHUB_SHA:?}" \
        --label "org.opencontainers.image.version=$version" \
        --label org.opencontainers.image.licenses=MIT \
        -t "$image:$version" -t "$image:${version%.*}" -t "$image:latest" . ;;
publish)
    image=$(image)
    : "${GH_TOKEN:?}"
    printf '%s' "$GH_TOKEN" | docker login -u "${GITHUB_ACTOR:?}" --password-stdin ghcr.io
    trap 'docker logout ghcr.io >/dev/null 2>&1 || true' EXIT
    for t in "$version" "${version%.*}" latest; do docker push "$image:$t"; done
    digest=$(docker inspect --format '{{index .RepoDigests 0}}' "$image:$version")
    { notes; printf '\nImage: `%s`\n' "$digest"; } \
        | gh release create "$tag" --verify-tag --title "$tag" --notes-file - ;;
*)
    echo "usage: $0 check|build|publish vX.Y.Z" >&2; exit 2 ;;
esac
