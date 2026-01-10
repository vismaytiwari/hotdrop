const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const sourceApp = path.join(root, 'release', 'mac-arm64', 'HotDrop.app');
const userApplications = path.join(os.homedir(), 'Applications');
const installedApp = path.join(userApplications, 'HotDrop.app');
const desktopApp = path.join(os.homedir(), 'Desktop', 'HotDrop.app');

if (!fs.existsSync(sourceApp)) {
  throw new Error('Missing release/mac-arm64/HotDrop.app. Run npm run pack:mac first.');
}

fs.mkdirSync(userApplications, { recursive: true });
fs.rmSync(installedApp, { recursive: true, force: true });
execFileSync('ditto', [sourceApp, installedApp], { stdio: 'ignore' });

fs.rmSync(desktopApp, { recursive: true, force: true });
execFileSync('ditto', [installedApp, desktopApp], { stdio: 'ignore' });

verifyApp(installedApp, 'Installed app');
verifyApp(desktopApp, 'Desktop app');

console.log(`Installed ${installedApp}`);
console.log(`Installed ${desktopApp}`);

function verifyApp(appPath, label) {
  try {
    execFileSync('codesign', ['--verify', '--deep', '--strict', appPath], { stdio: 'ignore' });
  } catch {
    // The app can still be launched locally, but the caller should see this message.
    console.warn(`${label} did not pass codesign verification.`);
  }
}
