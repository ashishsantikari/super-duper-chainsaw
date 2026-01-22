#!/bin/bash
set -e

VERSION=$1

if [ -z "$VERSION" ]; then
  echo "Error: Version argument is missing."
  exit 1
fi

echo "Deploying version $VERSION to public repository..."

# Create release directory
rm -rf release
mkdir release

# Copy artifacts
cp dist/index.cjs release/
cp README.md release/

# Generate clean package.json for release
# We use the current package.json (which semantic-release has already updated with the new version)
# We strip devDependencies and update main/bin scripts
jq 'del(.devDependencies) | .main = "index.cjs" | .bin = {"pbsms": "./index.cjs"} | .scripts = {"start": "node index.cjs", "test": "echo \"No tests\""}' package.json > release/package.json

echo "Release artifacts prepared in release/"

# Clone public repo (using credentials from env)
# Note: In GitHub Actions, we need to set up the git user for the commit
mkdir -p public-repo
cd public-repo

# Initialize or clone if not exists (in CI we usually clone freshly)
# Assuming run inside GitHub Actions where we do a fresh checkout
git init
git remote add origin "https://x-access-token:${PUBLIC_REPO_TOKEN}@github.com/${PUBLIC_REPO_NAME}.git"
git fetch origin
# Try to checkout main, if not exists (empty repo) start fresh
git checkout main || git checkout -b main

# Clean old files (except .git)
ls -A | grep -v ".git" | xargs rm -rf || true

# Copy release files
cp -r ../release/* .

# Configure Git Identity suitable for the commit
git config user.name "github-actions[bot]"
git config user.email "github-actions[bot]@users.noreply.github.com"

# Commit and Push
git add .
if git diff --staged --quiet; then
  echo "No changes to commit."
else
  git commit -m "Release $VERSION"
  git push origin main
fi

echo "Deployment complete."
