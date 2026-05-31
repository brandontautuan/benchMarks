const cpuHistory = [];
const MAX_HISTORY = 60;
let latestSnapshot = null;
let benchmarkInFlight = false;

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => document.querySelectorAll(sel);

function formatBytes(bytes) {
  if (!bytes && bytes !== 0) return '—';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let i = 0;
  let val = bytes;
  while (val >= 1024 && i < units.length - 1) {
    val /= 1024;
    i++;
  }
  return `${val.toFixed(i > 0 ? 1 : 0)} ${units[i]}`;
}

function formatUptime(seconds) {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  return `${h}h ${m}m`;
}

function formatTime(ts) {
  return new Date(ts).toLocaleTimeString();
}

function setBar(el, pct) {
  if (!el) return;
  el.style.width = `${Math.min(100, Math.max(0, pct))}%`;
}

function drawSparkline(canvas, data, color) {
  if (!canvas || !data.length) return;
  const ctx = canvas.getContext('2d');
  const dpr = window.devicePixelRatio || 1;
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  canvas.width = w * dpr;
  canvas.height = h * dpr;
  ctx.scale(dpr, dpr);
  ctx.clearRect(0, 0, w, h);

  const max = Math.max(...data, 1);
  ctx.beginPath();
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.5;
  ctx.lineJoin = 'round';

  data.forEach((val, i) => {
    const x = (i / (data.length - 1 || 1)) * w;
    const y = h - (val / max) * (h - 4) - 2;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.stroke();

  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, color.replace(')', ', 0.25)').replace('rgb', 'rgba'));
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.lineTo(w, h);
  ctx.lineTo(0, h);
  ctx.closePath();
  ctx.fillStyle = grad;
  ctx.fill();
}

function renderOverview(snapshot) {
  const { cpu, memory, battery, disk, apps } = snapshot;

  cpuHistory.push(cpu.load);
  if (cpuHistory.length > MAX_HISTORY) cpuHistory.shift();
  drawSparkline($('#cpuSpark'), cpuHistory, 'rgb(245, 158, 11)');

  $('#cpuLoad').textContent = `${cpu.load.toFixed(1)}%`;
  $('#cpuDetail').textContent = `${cpu.brand} · ${cpu.cores} cores @ ${cpu.speed} GHz`;

  $('#memUsed').textContent = `${memory.usedPercent.toFixed(1)}%`;
  setBar($('#memBar'), memory.usedPercent);
  $('#memDetail').textContent = `${formatBytes(memory.used)} / ${formatBytes(memory.total)}`;

  if (battery.hasBattery) {
    $('#powerStatus').textContent = `${battery.percent}%`;
    setBar($('#batteryBar'), battery.percent);
    const state = battery.isCharging ? 'Charging' : battery.acConnected ? 'On AC' : 'On battery';
    const watts = battery.watts != null ? ` · ${battery.watts.toFixed(1)} W` : '';
    $('#powerDetail').textContent = `${state}${watts}`;
  } else {
    $('#powerStatus').textContent = 'Desktop';
    setBar($('#batteryBar'), 100);
    $('#powerDetail').textContent = 'No battery detected';
  }

  if (disk) {
    $('#diskUsed').textContent = `${disk.usePercent.toFixed(1)}%`;
    setBar($('#diskBar'), disk.usePercent);
    $('#diskDetail').textContent = `${formatBytes(disk.used)} used · ${formatBytes(disk.available)} free`;
  }

  const coreBars = $('#coreBars');
  coreBars.innerHTML = '';
  (cpu.perCore || []).forEach((load, i) => {
    const wrap = document.createElement('div');
    wrap.className = 'core-bar-wrap';
    wrap.innerHTML = `
      <div class="core-bar" style="height: ${Math.max(4, load)}%"></div>
      <span class="core-label">C${i}</span>
    `;
    coreBars.appendChild(wrap);
  });

  renderAppList($('#topPowerList'), apps.slice(0, 6));
}

function renderAppList(container, apps) {
  if (!container) return;
  container.innerHTML = apps
    .map(
      (app) => `
    <div class="app-row">
      <span class="app-name" title="${app.name}">${app.name}</span>
      <div class="app-bar-wrap"><div class="app-bar" style="width: ${app.powerShare.toFixed(1)}%"></div></div>
      <span class="app-stat">${app.powerShare.toFixed(0)}%</span>
    </div>`
    )
    .join('');
}

function renderProcesses(snapshot) {
  const filter = ($('#processSearch')?.value || '').toLowerCase();
  const apps = snapshot.apps.filter((a) => !filter || a.name.toLowerCase().includes(filter));

  $('#processCount').textContent = `${apps.length} apps · ${snapshot.processes.all} total processes`;

  const tbody = $('#processTable');
  tbody.innerHTML = apps
    .map(
      (app) => `
    <tr>
      <td>${app.name}</td>
      <td class="${app.cpu > 15 ? 'num-high' : ''}">${app.cpu.toFixed(1)}</td>
      <td>${app.mem.toFixed(1)}</td>
      <td>${app.memRssMB} MB</td>
      <td>${app.powerShare.toFixed(1)}%</td>
      <td>${app.pids.length}</td>
    </tr>`
    )
    .join('');
}

function renderPower(snapshot) {
  const { battery, apps } = snapshot;

  if (battery.hasBattery) {
    $('#batteryPercent').textContent = `${battery.percent}%`;
    $('#batteryWatts').textContent = battery.watts != null ? `${battery.watts.toFixed(1)} W` : '—';
    $('#batteryState').textContent = battery.isCharging
      ? 'Charging'
      : battery.acConnected
        ? 'AC Power'
        : 'Discharging';
    $('#batteryCycles').textContent = battery.cycleCount ?? '—';
  } else {
    $('#batteryPercent').textContent = 'N/A';
    $('#batteryWatts').textContent = '—';
    $('#batteryState').textContent = 'Desktop';
    $('#batteryCycles').textContent = '—';
  }

  const powerBars = $('#powerBars');
  powerBars.innerHTML = apps
    .slice(0, 20)
    .map(
      (app) => `
    <div class="power-bar-row">
      <span class="name" title="${app.name}">${app.name}</span>
      <div class="power-bar-track"><div class="power-bar-fill" style="width: ${app.powerShare}%"></div></div>
      <span class="pct">${app.powerShare.toFixed(1)}%</span>
    </div>`
    )
    .join('');
}

function renderStatus(snapshot) {
  $('#statusUptime').textContent = `Uptime ${formatUptime(snapshot.uptime)}`;
  $('#statusProcesses').textContent = `${snapshot.processes.all} processes (${snapshot.processes.running} running)`;
  $('#statusUpdated').textContent = `Updated ${formatTime(snapshot.timestamp)}`;
}

function renderSnapshot(snapshot) {
  if (!snapshot) return;
  latestSnapshot = snapshot;
  renderOverview(snapshot);
  renderProcesses(snapshot);
  renderPower(snapshot);
  renderStatus(snapshot);
}

function renderBenchmarkResults(result) {
  if (!result || result.error) return;

  $('#overallScore').textContent = result.overall;
  $('#benchCpu').textContent = result.cpu.score;
  $('#benchCpuMeta').textContent = `${result.cpu.durationMs} ms · ${result.cpu.unit}`;
  $('#benchMem').textContent = result.memory.score;
  $('#benchMemMeta').textContent = `${result.memory.durationMs} ms · ${result.memory.unit}`;
  $('#benchDiskRead').textContent = result.disk.readScore;
  $('#benchDiskWrite').textContent = result.disk.writeScore;
  $('#benchDiskMeta').textContent = `Read ${result.disk.readMs} ms`;
  $('#benchDiskWriteMeta').textContent = `Write ${result.disk.writeMs} ms`;
  $('#benchmarkRan').textContent = `Last run: ${formatTime(result.ranAt)}`;
}

async function runBenchmark() {
  if (benchmarkInFlight) return;
  benchmarkInFlight = true;

  const progressEl = $('#benchmarkProgress');
  const progressFill = $('#progressFill');
  const progressLabel = $('#progressLabel');
  progressEl.hidden = false;
  progressFill.style.width = '0%';

  const unsub = window.pulseAPI.onBenchmarkProgress(({ phase, progress }) => {
    progressFill.style.width = `${progress}%`;
    const labels = { cpu: 'CPU compute…', memory: 'Memory bandwidth…', disk: 'Disk I/O…' };
    progressLabel.textContent = labels[phase] || 'Running…';
  });

  try {
    const result = await window.pulseAPI.runBenchmarks();
    renderBenchmarkResults(result);
    $$('.tab').forEach((t) => t.classList.remove('active'));
    $$('.panel').forEach((p) => p.classList.remove('active'));
    $('[data-tab="benchmarks"]').classList.add('active');
    $('#panel-benchmarks').classList.add('active');
  } finally {
    unsub();
    progressEl.hidden = true;
    benchmarkInFlight = false;
  }
}

function setupTabs() {
  $$('.tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      $$('.tab').forEach((t) => t.classList.remove('active'));
      $$('.panel').forEach((p) => p.classList.remove('active'));
      tab.classList.add('active');
      $(`#panel-${tab.dataset.tab}`).classList.add('active');
    });
  });
}

async function init() {
  setupTabs();

  $('#benchmarkBtn').addEventListener('click', runBenchmark);
  $('#refreshBtn').addEventListener('click', async () => {
    const snap = await window.pulseAPI.getSnapshot();
    renderSnapshot(snap);
  });

  $('#processSearch')?.addEventListener('input', () => {
    if (latestSnapshot) renderProcesses(latestSnapshot);
  });

  const settings = await window.pulseAPI.getSettings();
  const launchCheckbox = $('#launchAtLogin');
  launchCheckbox.checked = settings.launchAtLogin;
  launchCheckbox.addEventListener('change', async () => {
    await window.pulseAPI.setLaunchAtLogin(launchCheckbox.checked);
  });

  const snap = await window.pulseAPI.getSnapshot();
  renderSnapshot(snap);

  window.pulseAPI.onUpdate((data) => renderSnapshot(data));

  if (window.pulseAPI.onBenchmarkRequest) {
    window.pulseAPI.onBenchmarkRequest(() => runBenchmark());
  }
}

init();
