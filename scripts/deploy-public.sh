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
  echo "Please check your GitHub Repository Secrets."
  exit 1
fi

if [ -z "$PUBLIC_REPO_TOKEN" ]; then
  echo "Error: PUBLIC_REPO_TOKEN environment variable is not set."
  echo "Please check your GitHub Repository Secrets."
  exit 1
fi

# Debug: Check artifacts
if [ ! -f dist/index.cjs ]; then
    echo "ERROR: dist/index.cjs not found!"
    ls -la dist/
    exit 1
fi
ls -lh dist/index.cjs

# Create release directory
rm -rf release
mkdir release

# Copy artifacts
cp dist/index.cjs release/
cp README.md release/

# Generate clean package.json for release
jq 'del(.devDependencies) | .main = "index.cjs" | .bin = {"pbsms": "./index.cjs"} | .scripts = {"start": "node index.cjs", "test": "echo \"No tests\""}' package.json > release/package.json

echo "Release artifacts prepared in release/"
ls -la release/

# Clone public repo (using credentials from env)
mkdir -p public-repo
cd public-repo

# Initialize or clone if not exists
git init
echo "Adding remote..."
git remote add origin "https://x-access-token:${PUBLIC_REPO_TOKEN}@github.com/${PUBLIC_REPO_NAME}.git"
git fetch origin || echo "Fetch failed (repo might be empty), continuing..."

# Try to checkout main, if not exists (empty repo) start fresh
git checkout main || git checkout -b main

# Clean old files (except .git)
ls -A | grep -v ".git" | xargs rm -rf || true

# Copy release files
cp -r ../release/* .

# Configure Git Identity suitable for the commit
git config user.name "github-actions[bot]"
git config user.email "github-actions[bot]@users.noreply.github.com"

# Debug: status
git status

# Commit and Push
git add .
if git diff --staged --quiet; then
  echo "No changes to commit."
else
  git commit -m "Release $VERSION"
  git push origin main
  echo "Push complete."
fi

echo "Deployment complete."
