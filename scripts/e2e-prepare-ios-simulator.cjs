const { appendFileSync } = require('node:fs');
const { spawnSync } = require('node:child_process');

const SIMULATOR_NAME = 'iPhone 17 Pro';

function runSimctl(args, options = {}) {
  const result = spawnSync('xcrun', ['simctl', ...args], {
    encoding: 'utf8',
    ...options,
  });

  if (result.error || result.status !== 0) {
    const detail = result.error?.message || result.stderr?.trim() || `exit ${result.status}`;
    throw new Error(`xcrun simctl ${args.join(' ')} failed: ${detail}`);
  }

  return result.stdout;
}

function parseVersion(text) {
  return (text.match(/\d+/g) ?? []).map(Number);
}

function compareVersions(a, b) {
  for (let index = 0; index < Math.max(a.length, b.length); index += 1) {
    const difference = (a[index] ?? 0) - (b[index] ?? 0);
    if (difference !== 0) return difference;
  }
  return 0;
}

// Runner images ship several iOS runtimes, and the device order in the simctl
// JSON is not stable. Prefer a booted device, then the newest iOS runtime the
// active Xcode SDK supports, so xcodebuild can always target the simulator.
function findSimulator(simctlJson, name = SIMULATOR_NAME, sdkVersion = null) {
  const runtimes = JSON.parse(simctlJson).devices ?? {};
  const maxVersion = sdkVersion ? parseVersion(sdkVersion) : null;
  const matches = Object.entries(runtimes)
    .map(([runtime, devices]) => ({
      version: parseVersion(runtime.match(/iOS-([\d-]+)$/)?.[1] ?? ''),
      devices: devices.filter(device => device.name === name && device.isAvailable !== false),
    }))
    .filter(entry => entry.version.length > 0 && entry.devices.length > 0)
    .filter(entry => !maxVersion || compareVersions(entry.version, maxVersion) <= 0)
    .sort((a, b) => compareVersions(b.version, a.version))
    .flatMap(entry => entry.devices);

  return matches.find(device => device.state === 'Booted') ?? matches[0];
}

function readSimulatorSdkVersion() {
  const result = spawnSync('xcrun', ['--sdk', 'iphonesimulator', '--show-sdk-version'], { encoding: 'utf8' });
  return result.status === 0 ? result.stdout.trim() || null : null;
}

function prepareSimulator({ githubEnv = process.env.GITHUB_ENV } = {}) {
  const simulator = findSimulator(
    runSimctl(['list', 'devices', 'available', '-j']),
    SIMULATOR_NAME,
    readSimulatorSdkVersion(),
  );
  if (!simulator) {
    throw new Error(`No available ${SIMULATOR_NAME} simulator was found.`);
  }

  if (simulator.state !== 'Booted') {
    runSimctl(['boot', simulator.udid]);
  }
  runSimctl(['bootstatus', simulator.udid, '-b'], {
    stdio: ['ignore', 'inherit', 'inherit'],
    timeout: 300000,
  });

  if (githubEnv) {
    appendFileSync(githubEnv, `E2E_IOS_DEVICE=${simulator.udid}\n`);
  }

  process.stdout.write(`[e2e-simulator] ${SIMULATOR_NAME} ${simulator.udid} is booted and ready.\n`);
  return simulator.udid;
}

if (require.main === module) {
  try {
    prepareSimulator();
  } catch (error) {
    console.error(`[e2e-simulator] ${error.message}`);
    process.exitCode = 1;
  }
}

module.exports = { findSimulator, prepareSimulator, runSimctl };
