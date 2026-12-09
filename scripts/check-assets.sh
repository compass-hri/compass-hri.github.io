#!/usr/bin/env bash
# Report which assets referenced by index.html are missing, and flag any file
# that exceeds what GitHub Pages will serve.
set -euo pipefail
cd "$(dirname "$0")/.."

echo "Assets referenced by index.html"
echo

# src=/srcset= on every <img>, <source> and <video>, plus the PDF the hero links to.
grep -oE '(src|srcset|href)="static/[^"]+"' index.html \
  | sed -E 's/.*"(.*)"/\1/' \
  | sort -u \
  | while read -r path; do
      case "$path" in
        *.css|*.js) continue ;;
      esac
      if [ -f "$path" ]; then
        size=$(du -h "$path" | cut -f1)
        printf '  have    %-46s %s\n' "$path" "$size"
      else
        printf '  MISSING %s\n' "$path"
      fi
    done

echo
echo "Size limits (GitHub Pages: 100 MB per file, 1 GB per site)"
total=$(du -sk static 2>/dev/null | cut -f1)
printf '  static/ total: %s MB\n' "$((total / 1024))"
find static -type f -size +95M -exec printf '  TOO LARGE (>95 MB): %s\n' {} \;

echo
echo "Note: Git LFS files are not served by GitHub Pages. Commit media as normal git objects."
