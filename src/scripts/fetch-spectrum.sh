#!/usr/bin/env bash
# Fetch pinned @spectrum-css/* dist files from jsDelivr into styles/vendor/spectrum/.
# Run once after clone (or after bumping a version below); commit the result.
#
# Supply-chain defense: each downloaded file is hashed (SHA-256) and the hash
# is written to styles/vendor/spectrum/INTEGRITY.sha256. On subsequent runs
# (without a version bump), this script verifies new downloads match the
# recorded hashes; a mismatch aborts the script, flagging a possible CDN
# cache compromise or tampering.

set -euo pipefail

# Pinned versions. Bump and rerun to upgrade.
# Tokens package: dist/css/index.css (all scales + themes bundled).
# All other components: dist/index.css.
TOKENS_VERSION=16.0.2

# Component packages. One CSS file each at dist/index.css.
declare -a COMPONENTS=(
  "typography@8.2.0"
  "page@9.2.0"
  "icon@9.2.0"
  "button@14.2.0"
  "actionbutton@7.2.0"
  "textfield@8.2.0"
  "checkbox@10.2.0"
  "badge@6.2.0"
  "statuslight@9.2.0"
  "dialog@12.2.0"
  "underlay@6.2.0"
  "progressbar@6.2.0"
  "toast@11.2.0"
  "divider@5.2.0"
  "fieldlabel@10.2.0"
  "fieldgroup@7.2.0"
)

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DEST="$ROOT/styles/vendor/spectrum"
INTEGRITY="$DEST/INTEGRITY.sha256"
mkdir -p "$DEST"

sha256() {
  if command -v shasum >/dev/null 2>&1; then shasum -a 256 "$1" | awk '{print $1}';
  else sha256sum "$1" | awk '{print $1}';
  fi
}

fetch_verify() {
  local url="$1"
  local out="$2"
  local label="$3"
  mkdir -p "$(dirname "$out")"
  local tmp
  tmp="$(mktemp)"
  curl --fail --silent --show-error --location "$url" --output "$tmp"
  local new_hash; new_hash="$(sha256 "$tmp")"

  # If an integrity record exists for this label, verify.
  if [[ -f "$INTEGRITY" ]]; then
    local pinned
    pinned="$(awk -v key="$label" '$2 == key { print $1 }' "$INTEGRITY" | head -n1)"
    if [[ -n "$pinned" && "$pinned" != "$new_hash" ]]; then
      rm -f "$tmp"
      echo "ERROR: SHA-256 mismatch for $label" >&2
      echo "  pinned:   $pinned" >&2
      echo "  received: $new_hash" >&2
      echo "  This may indicate CDN compromise. Investigate before proceeding." >&2
      echo "  If the mismatch is expected (version bump), delete the matching" >&2
      echo "  line in $INTEGRITY and rerun." >&2
      exit 2
    fi
  fi
  mv "$tmp" "$out"

  # Record the hash (append / update).
  if [[ -f "$INTEGRITY" ]]; then
    grep -v "  $label\$" "$INTEGRITY" > "$INTEGRITY.tmp" || true
    mv "$INTEGRITY.tmp" "$INTEGRITY"
  fi
  echo "$new_hash  $label" >> "$INTEGRITY"
}

# 1. Tokens — different dist path.
echo "  fetching @spectrum-css/tokens@${TOKENS_VERSION}"
fetch_verify "https://cdn.jsdelivr.net/npm/@spectrum-css/tokens@${TOKENS_VERSION}/dist/css/index.css" \
             "$DEST/tokens/index.css" \
             "tokens/index.css"
echo "@spectrum-css/tokens ${TOKENS_VERSION}" > "$DEST/tokens/VERSION"

# 2. Components.
for spec in "${COMPONENTS[@]}"; do
  pkg="${spec%@*}"
  ver="${spec#*@}"
  echo "  fetching @spectrum-css/${pkg}@${ver}"
  fetch_verify "https://cdn.jsdelivr.net/npm/@spectrum-css/${pkg}@${ver}/dist/index.css" \
               "$DEST/${pkg}/index.css" \
               "${pkg}/index.css"
  echo "@spectrum-css/${pkg} ${ver}" > "$DEST/${pkg}/VERSION"
done

# Sort the integrity file for readability.
sort "$INTEGRITY" -o "$INTEGRITY"

cat > "$DEST/README.md" <<'EOF'
# Vendored Spectrum CSS

Pinned snapshot of selected `@spectrum-css/*` packages.

## Layout

```
tokens/index.css       — Design tokens (all scales + themes)
<component>/index.css  — One file per vendored component
<component>/VERSION    — Pinned version string
INTEGRITY.sha256       — SHA-256 of every vendored file, verified on re-fetch
```

## Link order in the <head>

1. `tokens/index.css` — must come first so components can reference custom props
2. `typography/index.css`, `page/index.css`, `icon/index.css` — base layers
3. Component CSS files in any order

The `<html>` element must carry the theme + scale wrapper classes:

```html
<html class="spectrum spectrum--medium spectrum--light">
```

- `.spectrum` activates Spectrum tokens on descendants
- `.spectrum--medium` = desktop scale (use `--large` for touch)
- `.spectrum--light` = light theme (use `--dark` / `--darkest` for dark themes)

## Updating

Bump versions at the top of `scripts/fetch-spectrum.sh` and rerun. The
script checks each downloaded file's SHA-256 against INTEGRITY.sha256.
For an expected version bump, delete the matching line from
INTEGRITY.sha256 before rerunning, then commit the new hash.

No `node_modules`, no npm required — just `bash` and `curl`.

Licensed Apache 2.0 (Adobe). Each file preserves its original copyright header.
EOF

echo
echo "Done. Vendored files under styles/vendor/spectrum/."
echo "Integrity hashes in $INTEGRITY."
echo "Commit both. To upgrade: bump a version in this script, remove its line"
echo "from INTEGRITY.sha256, then rerun."
