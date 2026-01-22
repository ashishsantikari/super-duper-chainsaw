#!/bin/bash
set -e

VERSION=$1

if [ -z "$VERSION" ]; then
  echo "Error: Version argument is missing."
  exit 1
fi

echo "Deploying version $VERSION to public repository..."
echo "Target Repo: $PUBLIC_REPO_NAME"

if [ -z "$PUBLIC_REPO_NAME" ]; then
  echo "Error: PUBLIC_REPO_NAME environment variable is not set."
  exit 1
fi

if [ -z "$PUBLIC_REPO_TOKEN" ]; then
  echo "Error: PUBLIC_REPO_TOKEN environment variable is not set."
  exit 1
fi

# Export token for gh CLI
export GH_TOKEN="$PUBLIC_REPO_TOKEN"

# Debug: Check artifacts
if [ ! -f dist/index.cjs ]; then
    echo "ERROR: dist/index.cjs not found!"
    ls -la dist/
    exit 1
fi

# Create release directory
rm -rf release
mkdir release

# Copy artifacts
cp dist/index.cjs release/
# Generate clean package.json
jq 'del(.devDependencies) | .main = "index.cjs" | .bin = {"pbsms": "./index.cjs"} | .scripts = {"start": "node index.cjs", "test": "echo \"No tests\""}' package.json > release/package.json

echo "Release artifacts prepared in release/"
ls -la release/

# ---------------------------------------------------------
# 0. Update Public Repo (README ONLY)
# ---------------------------------------------------------
# We need the 'main' branch to exist and contain at least the README
# so that the Release can target it. We do NOT push source code here.
echo "Updating Public Repo Main Branch (README only)..."
mkdir -p public-repo
cd public-repo
git init
git remote add origin "https://x-access-token:${PUBLIC_REPO_TOKEN}@github.com/${PUBLIC_REPO_NAME}.git"
git fetch origin || echo "Fetch failed (repo might be empty), initializing main..."
git checkout main || git checkout -b main

# Clean old files (to ensure we don't accidentally keep old source if it was there)
# We want ONLY README.md ideally.
ls -A | grep -v ".git" | xargs rm -rf || true

# Copy ONLY README
cp ../README.md .

git config user.name "github-actions[bot]"
git config user.email "github-actions[bot]@users.noreply.github.com"

git add .
if git diff --staged --quiet; then
  echo "No changes to main branch."
else
  git commit -m "Update Documentation for $VERSION"
  git push origin main
fi
cd ..
rm -rf public-repo

# ---------------------------------------------------------
# 1. Update Public Wiki
# ---------------------------------------------------------
echo "Updating Wiki..."
rm -rf wiki-temp
# Wiki git URL: https://github.com/user/repo.wiki.git
WIKI_URL="https://x-access-token:${PUBLIC_REPO_TOKEN}@github.com/${PUBLIC_REPO_NAME}.wiki.git"

git clone "$WIKI_URL" wiki-temp || {
    echo "Wiki repo not found or clone failed. Initializing..."
    mkdir wiki-temp
    cd wiki-temp
    git init
    git remote add origin "$WIKI_URL"
    cd ..
}

cd wiki-temp
# GitHub Wiki uses Home.md as the landing page usually, but README.md also works.
# User asked to use README to update the wiki.
cp ../README.md Home.md
cp ../README.md README.md

git config user.name "github-actions[bot]"
git config user.email "github-actions[bot]@users.noreply.github.com"

git add .
if git diff --staged --quiet; then
  echo "No wiki changes to commit."
else
  git commit -m "Update Wiki for $VERSION"
  git push origin master || git push origin main || echo "Wiki push failed (check default branch name)"
fi
cd ..
rm -rf wiki-temp

# ---------------------------------------------------------
# 2. Publish GitHub Release
# ---------------------------------------------------------
echo "Creating GitHub Release $VERSION..."

# Check if gh CLI is available
if ! command -v gh &> /dev/null; then
    echo "Error: 'gh' CLI not found. Configuring for Semantic Release usually implies gh presence or we rely on it."
    # Fallback or error? User requested release publication.
    # We will assume GH Actions environment has 'gh'.
    exit 1
fi

# Create release and upload assets
# --notes-file could be the changelog, but we might rely on auto-generated notes or link to wiki.
# We skip the source code zip by default behavior? No, GH releases include source code tarballs of the tag automatically.
# We want to attach our obfuscated artifacts.

gh release create "$VERSION" \
    ./release/index.cjs \
    ./release/package.json \
    --repo "$PUBLIC_REPO_NAME" \
    --title "Release $VERSION" \
    --notes "See [Wiki](../../wiki) for installation and usage instructions." \
    --target main \
    || echo "Release creation failed (maybe tag exists?)"

echo "Deployment complete."
