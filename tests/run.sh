#!/bin/sh
# Runs the data check and the engine tests with the JavaScript engine built into macOS.
# Elsewhere, use `node tests/cli.js`, or open tests/index.html through a local server.
cd "$(dirname "$0")/.." || exit 1
JSC=/System/Library/Frameworks/JavaScriptCore.framework/Versions/Current/Helpers/jsc
if command -v node >/dev/null 2>&1; then exec node tests/cli.js; fi
if [ -x "$JSC" ]; then exec "$JSC" tests/cli.js; fi
echo "No JavaScript runtime found. Open tests/index.html through a local server instead." >&2
exit 1
