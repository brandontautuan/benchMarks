const si = require('systeminformation');
const os = require('os');
const { execFile } = require('child_process');
const { promisify } = require('util');

const execFileAsync = promisify(execFile);

const POLL_INTERVAL_MS = 2000;

let cachedSnapshot = null;
let pollTimer = null;

function estimatePowerScore(cpu, memPercent) {
  return cpu * 1.2 + memPercent * 0.35;
}

function groupProcesses(processList) {
  const groups = new Map();

  for (const proc of processList) {
    const key = proc.name || 'Unknown';
    const existing = groups.get(key);

    if (existing) {
      existing.cpu += proc.cpu || 0;
      existing.mem += proc.mem || 0;
      existing.memRss += proc.memRss || 0;
      existing.pids.push(proc.pid);
      existing.powerScore += estimatePowerScore(proc.cpu || 0, proc.mem || 0);
    } else {
      groups.set(key, {
        name: key,
        cpu: proc.cpu || 0,
        mem: proc.mem || 0,
        memRss: proc.memRss || 0,
        pids: [proc.pid],
        powerScore: estimatePowerScore(proc.cpu || 0, proc.mem || 0),
        path: proc.path || '',
      });
    }
  }

  return [...groups.values()].sort((a, b) => b.powerScore - a.powerScore);
}

async function fetchMacPowerMetrics() {
  if (process.platform !== 'darwin') return null;

  try {
    const { stdout } = await execFileAsync('ioreg', ['-rw0', '-c', 'AppleSmartBattery']);
    const cycleMatch = stdout.match(/"CycleCount"\s*=\s*(\d+)/);
    const amperageMatch = stdout.match(/"Amperage"\s*=\s*(-?\d+)/);
    const voltageMatch = stdout.match(/"Voltage"\s*=\s*(\d+)/);

    let watts = null;
    if (amperageMatch && voltageMatch) {
      const amps = parseInt(amperageMatch[1], 10) / 1000;
      const volts = parseInt(voltageMatch[1], 10) / 1000;
      watts = Math.abs(amps * volts);
    }

    return {
      cycleCount: cycleMatch ? parseInt(cycleMatch[1], 10) : null,
      watts,
    };
  } catch {
    return null;
  }
}

async function collectSnapshot() {
  const [currentLoad, mem, processes, battery, cpu, fsSize, networkStats, macPower] =
    await Promise.all([
      si.currentLoad(),
      si.mem(),
      si.processes(),
      si.battery(),
      si.cpu(),
      si.fsSize(),
      si.networkStats(),
      fetchMacPowerMetrics(),
    ]);

  const grouped = groupProcesses(processes.list || []);
  const totalPowerScore = grouped.reduce((sum, g) => sum + g.powerScore, 0);

  const apps = grouped.slice(0, 40).map((app) => ({
    ...app,
    powerShare: totalPowerScore > 0 ? (app.powerScore / totalPowerScore) * 100 : 0,
    memRssMB: Math.round(app.memRss / 1024 / 1024),
  }));

  const primaryDisk = fsSize.find((d) => d.mount === '/') || fsSize[0];
  const net = networkStats.reduce(
    (acc, iface) => ({
      rx: acc.rx + (iface.rx_bytes || 0),
      tx: acc.tx + (iface.tx_bytes || 0),
    }),
    { rx: 0, tx: 0 }
  );

  return {
    timestamp: Date.now(),
    cpu: {
      brand: cpu.brand,
      cores: cpu.cores,
      physicalCores: cpu.physicalCores,
      speed: cpu.speed,
      load: currentLoad.currentLoad,
      loadUser: currentLoad.currentLoadUser,
      loadSystem: currentLoad.currentLoadSystem,
      loadIdle: currentLoad.currentLoadIdle,
      perCore: currentLoad.cpus?.map((c) => c.load) || [],
    },
    memory: {
      total: mem.total,
      used: mem.used,
      free: mem.free,
      active: mem.active,
      available: mem.available,
      usedPercent: (mem.used / mem.total) * 100,
    },
    battery: {
      hasBattery: battery.hasBattery,
      percent: battery.percent,
      isCharging: battery.isCharging,
      timeRemaining: battery.timeRemaining,
      acConnected: battery.acConnected,
      cycleCount: macPower?.cycleCount ?? battery.cycleCount,
      watts: macPower?.watts,
    },
    processes: {
      all: processes.all,
      running: processes.running,
      sleeping: processes.sleeping,
    },
    apps,
    disk: primaryDisk
      ? {
          size: primaryDisk.size,
          used: primaryDisk.used,
          available: primaryDisk.available,
          usePercent: primaryDisk.use,
          mount: primaryDisk.mount,
        }
      : null,
    network: {
      rxBytes: net.rx,
      txBytes: net.tx,
    },
    uptime: os.uptime(),
  };
}

function startPolling(onUpdate) {
  if (pollTimer) return;

  const tick = async () => {
    try {
      cachedSnapshot = await collectSnapshot();
      onUpdate?.(cachedSnapshot);
    } catch (err) {
      console.error('Monitor poll failed:', err);
    }
  };

  tick();
  pollTimer = setInterval(tick, POLL_INTERVAL_MS);
}

function stopPolling() {
  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
}

function getSnapshot() {
  return cachedSnapshot;
}

async function runBenchmarks(onProgress) {
  const results = {};

  onProgress?.({ phase: 'cpu', progress: 0 });
  const cpuStart = performance.now();
  let hash = 0;
  const iterations = 8_000_000;
  for (let i = 0; i < iterations; i++) {
    hash = (hash * 31 + (i % 997)) % 1_000_003;
  }
  const cpuMs = performance.now() - cpuStart;
  results.cpu = {
    score: Math.round(1_000_000 / cpuMs),
    durationMs: Math.round(cpuMs),
    unit: 'ops/ms',
  };
  onProgress?.({ phase: 'cpu', progress: 33 });

  onProgress?.({ phase: 'memory', progress: 33 });
  const memStart = performance.now();
  const blocks = [];
  for (let i = 0; i < 64; i++) {
    blocks.push(new Float64Array(65536).fill(i));
  }
  let memSum = 0;
  for (const block of blocks) {
    for (let j = 0; j < block.length; j += 512) {
      memSum += block[j];
    }
  }
  const memMs = performance.now() - memStart;
  results.memory = {
    score: Math.round((blocks.length * 65536 * 8) / memMs / 1024),
    durationMs: Math.round(memMs),
    unit: 'MB/s',
    checksum: memSum,
  };
  onProgress?.({ phase: 'memory', progress: 66 });

  onProgress?.({ phase: 'disk', progress: 66 });
  const fs = require('fs');
  const path = require('path');
  const tmpFile = path.join(os.tmpdir(), `pulse-bench-${Date.now()}.tmp`);
  const chunkSize = 1024 * 1024;
  const chunks = 32;
  const buffer = Buffer.alloc(chunkSize, 0xab);

  const diskWriteStart = performance.now();
  const fd = fs.openSync(tmpFile, 'w');
  for (let i = 0; i < chunks; i++) {
    fs.writeSync(fd, buffer);
  }
  fs.closeSync(fd);
  const writeMs = performance.now() - diskWriteStart;

  const diskReadStart = performance.now();
  fs.readFileSync(tmpFile);
  const readMs = performance.now() - diskReadStart;
  fs.unlinkSync(tmpFile);

  results.disk = {
    writeScore: Math.round((chunks * chunkSize) / writeMs / 1024),
    readScore: Math.round((chunks * chunkSize) / readMs / 1024),
    writeMs: Math.round(writeMs),
    readMs: Math.round(readMs),
    unit: 'MB/s',
  };
  onProgress?.({ phase: 'disk', progress: 100 });

  const overall = Math.round(
    results.cpu.score * 0.4 + results.memory.score * 0.3 + results.disk.readScore * 0.3
  );

  return {
    ...results,
    overall,
    ranAt: Date.now(),
  };
}

module.exports = {
  startPolling,
  stopPolling,
  getSnapshot,
  collectSnapshot,
  runBenchmarks,
};
