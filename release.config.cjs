module.exports = {
  branches: [
    { name: 'main', prerelease: 'alpha' },
  ],
  plugins: [
    '@semantic-release/commit-analyzer',
    '@semantic-release/release-notes-generator',
    [
      '@semantic-release/npm',
      {
        npmPublish: false, // We deploy manually to another repo
      },
    ],
    [
      '@semantic-release/exec',
      {
        prepareCmd: 'npm run build:release', // Build with the new version from package.json
        publishCmd: './scripts/deploy-public.sh ${nextRelease.version}',
      },
    ],
    [
      '@semantic-release/git',
      {
        assets: ['package.json', 'package-lock.json'],
        message: 'chore(release): ${nextRelease.version} [skip ci]\n\n${nextRelease.notes}',
      },
    ],
  ],
};
