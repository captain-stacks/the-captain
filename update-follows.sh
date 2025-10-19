#!/usr/bin/env bash
set -eu

# update-follows.sh
# 1) create a temp fetch dir
# 2) extract site URLs from follows.html
# 3) fetch each URL into the temp dir
# 4) run the Node summarizer to populate descriptions

ROOT_DIR="$(cd "$(dirname "$0")" && pwd)"
FOLLOWS_HTML="$ROOT_DIR/follows.html"
SCRIPT="$ROOT_DIR/fill-follows-descriptions.mjs"

if [ ! -f "$FOLLOWS_HTML" ]; then
  echo "follows.html not found at $FOLLOWS_HTML" >&2
  exit 1
fi

tmpdir=$(mktemp -d -t follows-fetch-XXXXXXXX)
echo "Using fetch dir: $tmpdir"

# extract urls (site links) into urls.txt
perl -n0777 -e 'while (/class="site">\s*<a[^>]*href="([^"]+)"/gi){ print "$1\n" }' "$FOLLOWS_HTML" > "$tmpdir/urls.txt"

echo "Downloading sites listed in $FOLLOWS_HTML..."
i=0
while IFS= read -r url; do
  if [ -z "$url" ]; then
    echo "skipping empty url at $i"
    i=$((i+1))
    continue
  fi
  echo "fetching [$i]: $url"
  out="$tmpdir/$i.html"
  printf '%s\n' "$url" > "$out.url"
  curl -L --max-time 20 -A 'Mozilla/5.0 (compatible; the-captain-bot/1.0)' --silent "$url" -o "$out" || echo "curl-failed-$i"
  sleep 0.2
  i=$((i+1))
done < "$tmpdir/urls.txt"

echo "Fetched $i sites into $tmpdir"

if command -v node >/dev/null 2>&1; then
  echo "Running summarizer script: $SCRIPT"
  node "$SCRIPT"
  echo "Summarizer finished. Updated $FOLLOWS_HTML (backup at $FOLLOWS_HTML.bak)"
else
  echo "Node not found; summarizer not run. Install Node or run $SCRIPT manually." >&2
fi

echo "Done. Fetch artifacts in: $tmpdir"
