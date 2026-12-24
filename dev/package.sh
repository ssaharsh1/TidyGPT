#!/bin/sh
# Builds the ZIP to upload to the Chrome Web Store, with only the files the
# manifest and popup use:   sh dev/package.sh
set -e
cd "$(dirname "$0")/.."
version=$(node -p 'require("./manifest.json").version')
out="${1:-dist/tidygpt-$version.zip}" # the tests pass their own path
mkdir -p "$(dirname "$out")"
rm -f "$out"
node -e '
  const m = require("./manifest.json");
  const files = new Set(["manifest.json", "popup.html", "popup.js", m.background.service_worker]);
  Object.values(m.icons).forEach((f) => files.add(f));
  m.content_scripts.forEach((c) => c.js.forEach((f) => files.add(f)));
  require("fs").readdirSync("_locales").filter((d) => !d.startsWith(".")).forEach((d) => files.add(`_locales/${d}/messages.json`));
  console.log([...files].join("\n"));
' | zip -q -X "$out" -@
echo "$out"
