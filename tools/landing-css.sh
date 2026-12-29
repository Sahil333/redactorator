#!/bin/sh
# Builds home.css, the Tailwind classes that the landing page (index.html) uses. Run it from the repo's root
# after a class changes in index.html. The page used to load all of Tailwind from a CDN and build this in the browser.
set -eu
config=$(mktemp -d)/tailwind.config.cjs
trap 'rm -rf "$(dirname "$config")"' EXIT
cat > "$config" <<'CONFIG'
module.exports = {
  content: ["./index.html"],
  theme: {
    extend: {
      fontFamily: {
        sans: ["Inter", "system-ui", "-apple-system", "BlinkMacSystemFont", "Segoe UI", "Roboto", "sans-serif"],
        mono: ["JetBrains Mono", "ui-monospace", "SFMono-Regular", "Menlo", "Monaco", "Consolas", "monospace"],
      },
    },
  },
};
CONFIG
printf '@tailwind base;@tailwind components;@tailwind utilities;' | npx --yes tailwindcss@3.4.17 --config "$config" --input - --output home.css --minify
