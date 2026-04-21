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
