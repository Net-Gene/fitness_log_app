const chartScript = document.createElement('script');
chartScript.src = 'https://' + 'cdn.' + 'jsdelivr.net/npm/chart.js';
chartScript.onload = () => {
  if (!document.getElementById('view-graph').classList.contains('hidden')) {
    renderGraph();
  }
};
document.head.appendChild(chartScript);



let state = {
  logs: JSON.parse(localStorage.getItem('bt_logs') || '[]'),
  config: JSON.parse(localStorage.getItem('bt_config') || '[{"Metric":"Weight","Unit":"kg"},{"Metric":"Body fat","Unit":"%"},{"Metric":"Neck","Unit":"cm"},{"Metric":"Waist","Unit":"cm"},{"Metric":"Hips","Unit":"cm"},{"Metric":"Chest","Unit":"cm"},{"Metric":"Arms","Unit":"cm"},{"Metric":"Forearms","Unit":"cm"},{"Metric":"Thighs","Unit":"cm"}]'),
  apiUrl: localStorage.getItem('bt_api_url') || '',
  profile: JSON.parse(localStorage.getItem('bt_profile') || '{"name":"My Profile","height":175,"targetWeight":70,"targetDate":""}')
};

let chartInstance = null;
let editingId = null;

// Wheel & Ruler State
let wheelWholeVal = 75;
let wheelDecVal = 0;
let wheelBuilt = false;

let measDraft = {};
let activeMeasMetric = null;
let isSyncingRuler = false;

document.addEventListener('DOMContentLoaded', () => {
  loadProfileInputs();
  buildWeightWheels();
  displayCacheName();
  renderAll();
  if (state.apiUrl) {
    syncFromSheets();
  }
});

function getLocalToday() {
  return new Date().toLocaleDateString('en-CA');
}

function getLatestMetricValue(metricName, fallback) {
  const found = state.logs.find(l => l[metricName] !== '' && l[metricName] !== undefined && !isNaN(l[metricName]));
  return found ? parseFloat(found[metricName]) : fallback;
}

function switchView(view) {
  ['details', 'graph', 'history', 'settings'].forEach(v => {
    document.getElementById(`view-${v}`).classList.toggle('hidden', v !== view);
    document.getElementById(`nav-${v}`).classList.toggle('active', v === view);
  });
  if (view === 'graph') renderGraph();
  if (view === 'history') renderHistory();
  if (view === 'settings') displayCacheName();

}

function setStatus(msg) {
  document.getElementById('syncStatus').textContent = msg;
}

function loadProfileInputs() {
  document.getElementById('profName').value = state.profile.name || 'My Profile';
  document.getElementById('profHeight').value = state.profile.height || '';
  document.getElementById('profTargetWeight').value = state.profile.targetWeight || '';
  document.getElementById('profTargetDate').value = state.profile.targetDate || '';
  document.getElementById('apiUrlInput').value = state.apiUrl || '';
}

function saveProfile() {
  state.profile = {
    name: document.getElementById('profName').value.trim() || 'My Profile',
    height: parseFloat(document.getElementById('profHeight').value) || 0,
    targetWeight: parseFloat(document.getElementById('profTargetWeight').value) || 0,
    targetDate: document.getElementById('profTargetDate').value || ''
  };
  localStorage.setItem('bt_profile', JSON.stringify(state.profile));
  renderDashboard();
  switchView('details');
}

function saveApiAndSync() {
  state.apiUrl = document.getElementById('apiUrlInput').value.trim();
  localStorage.setItem('bt_api_url', state.apiUrl);
  syncFromSheets();
}

async function syncFromSheets() {
  if (!state.apiUrl) return;
  setStatus('Syncing...');
  try {
    const res = await fetch(state.apiUrl);
    const data = await res.json();
    if (data.config && data.config.length) state.config = data.config;
    if (data.logs) state.logs = data.logs.sort((a, b) => String(b.Date).localeCompare(String(a.Date)));
    localStorage.setItem('bt_config', JSON.stringify(state.config));
    localStorage.setItem('bt_logs', JSON.stringify(state.logs));
    renderAll();
    setStatus('Synced ✓');
  } catch (err) {
    setStatus('Offline (Cached)');
  }
}

function renderAll() {
  renderDashboard();
  const select = document.getElementById('chartMetricSelect');
  const prev = select.value;
  select.innerHTML = '';
  state.config.forEach(c => {
    const opt = document.createElement('option');
    opt.value = c.Metric;
    opt.textContent = `${c.Metric} (${c.Unit})`;
    select.appendChild(opt);
  });
  if (prev) select.value = prev;
}

function calcBMI(weightKg, heightCm) {
  if (!weightKg || !heightCm || heightCm <= 0) return null;
  const hM = heightCm / 100;
  return (weightKg / (hM * hM)).toFixed(1);
}

function getBmiCategory(bmi) {
  if (!bmi) return 'Set height in Settings';
  const b = parseFloat(bmi);
  if (b < 18.5) return 'Underweight';
  if (b < 25) return 'Normal Weight';
  if (b < 30) return 'Overweight';
  return 'Obese';
}

function renderDashboard() {
  document.getElementById('displayUserName').textContent = state.profile.name;
  const weightConf = state.config.find(c => c.Metric.toLowerCase() === 'weight') || { Metric: 'Weight', Unit: 'kg' };
  const unit = weightConf.Unit;

  const weightLogs = [...state.logs]
    .filter(l => !isNaN(toNum(l[weightConf.Metric])))
    .sort((a, b) => cleanDateStr(a.Date).localeCompare(cleanDateStr(b.Date)));

  const targetW = toNum(state.profile.targetWeight);
  const heightCm = toNum(state.profile.height);

  document.getElementById('statTargetWeight').textContent = !isNaN(targetW) && targetW > 0 ? `${targetW.toFixed(1)} ${unit}` : '-';
  const targetBmi = calcBMI(targetW, heightCm);
  document.getElementById('statTargetBmi').textContent = targetBmi ? `BMI: ${targetBmi}` : 'BMI: -';
  document.getElementById('statTargetDate').textContent = state.profile.targetDate || 'No date';

  if (weightLogs.length === 0) {
    document.getElementById('statStartWeight').textContent = '-';
    document.getElementById('statCurrentWeight').textContent = `- ${unit}`;
    document.getElementById('statLost').textContent = '-';
    document.getElementById('statRemaining').textContent = '-';
    renderMeasurementStrip();
    return;
  }

  const startEntry = weightLogs[0];
  const latestEntry = weightLogs[weightLogs.length - 1];
  const startW = toNum(startEntry[weightConf.Metric]);
  const currW = toNum(latestEntry[weightConf.Metric]);

  document.getElementById('statStartWeight').textContent = `${startW.toFixed(1)} ${unit}`;
  const startBmi = calcBMI(startW, heightCm);
  document.getElementById('statStartBmi').textContent = startBmi ? `BMI: ${startBmi}` : 'BMI: -';
  document.getElementById('statStartDate').textContent = cleanDateStr(startEntry.Date);

  document.getElementById('statCurrentWeight').textContent = `${currW.toFixed(1)} ${unit}`;
  const currBmi = calcBMI(currW, heightCm);
  document.getElementById('statCurrentBmi').textContent = currBmi || '-';
  document.getElementById('statBmiCategory').textContent = getBmiCategory(currBmi);

  const diff = startW - currW;
  document.getElementById('labelChange').textContent = diff >= 0 ? 'You lost' : 'You gained';
  document.getElementById('statLost').textContent = `${Math.abs(diff).toFixed(1)} ${unit}`;

  let progressPct = 0;
  if (!isNaN(targetW) && targetW > 0 && startW !== targetW) {
    const remaining = Math.abs(currW - targetW);
    document.getElementById('statRemaining').textContent = `${remaining.toFixed(1)} ${unit}`;
    progressPct = Math.max(0, Math.min(100, ((startW - currW) / (startW - targetW)) * 100));
  } else {
    document.getElementById('statRemaining').textContent = '-';
  }

  document.getElementById('progressPct').textContent = `${progressPct.toFixed(1)}%`;
  document.getElementById('progressBarFill').style.width = `${progressPct}%`;

  // Light up 1 to 6 green LED blocks inside the Current dial
  const activeLeds = progressPct > 0 ? Math.max(1, Math.round((progressPct / 100) * 6)) : 0;
  document.querySelectorAll('#ledBar .led').forEach((led, idx) => {
    led.classList.toggle('active', idx < activeLeds);
  });

  let timePct = 0;
  const startDateClean = cleanDateStr(startEntry.Date);
  if (state.profile.targetDate && state.profile.targetDate > startDateClean) {
    const tStart = new Date(startDateClean).getTime();
    const tEnd = new Date(state.profile.targetDate).getTime();
    const tNow = Date.now();
    timePct = Math.max(0, Math.min(100, ((tNow - tStart) / (tEnd - tStart)) * 100));
  }
  document.getElementById('timePct').textContent = `${timePct.toFixed(1)}%`;
  document.getElementById('timeBarFill').style.width = `${timePct}%`;

  const daysElapsed = Math.max(1, (new Date(cleanDateStr(latestEntry.Date)) - new Date(startDateClean)) / 86400000);
  const dailyLoss = diff / daysElapsed;
  const weeklyLoss = dailyLoss * 7;
  document.getElementById('statDailyLoss').textContent = `${dailyLoss.toFixed(2)} ${unit}`;
  document.getElementById('statWeeklyLoss').textContent = `${weeklyLoss.toFixed(2)} ${unit}`;

  const now = new Date();
  const calcRolling = (days) => {
    const cutoff = new Date(now.getTime() - days * 86400000).toLocaleDateString('en-CA');
    const sub = weightLogs.filter(l => cleanDateStr(l.Date) >= cutoff);
    if (!sub.length) return '-';
    const avg = sub.reduce((s, r) => s + toNum(r[weightConf.Metric]), 0) / sub.length;
    return `${avg.toFixed(1)} ${unit}`;
  };
  document.getElementById('statAvg7').textContent = calcRolling(7);
  document.getElementById('statAvg30').textContent = calcRolling(30);

  renderMeasurementStrip();
}



function renderMeasurementStrip() {
  const otherMetrics = state.config.filter(c => c.Metric.toLowerCase() !== 'weight');
  const strip = document.getElementById('latestMeasurementsStrip');
  strip.innerHTML = '';

  otherMetrics.forEach(m => {
    const latestWithVal = state.logs.find(l => l[m.Metric] !== '' && l[m.Metric] !== undefined);
    const val = latestWithVal ? `${latestWithVal[m.Metric]} ${m.Unit}` : '-';

    const pill = document.createElement('div');
    pill.className = 'm-pill';

    const nameEl = document.createElement('div');
    nameEl.className = 'm-name';
    nameEl.textContent = m.Metric;

    const numEl = document.createElement('div');
    numEl.className = 'm-num';
    numEl.textContent = val;

    pill.appendChild(nameEl);
    pill.appendChild(numEl);
    strip.appendChild(pill);
  });
}

/* ============================================================
   1. DRUM-ROLL WHEEL PICKER (ENTER WEIGHT)
   ============================================================ */
function buildWeightWheels() {
  if (wheelBuilt) return;
  const wholeCol = document.getElementById('wheelWhole');
  const decCol = document.getElementById('wheelDec');

  wholeCol.innerHTML = '';
  for (let w = 30; w <= 300; w++) {
    const div = document.createElement('div');
    div.className = 'wheel-item';
    div.dataset.val = w;
    div.textContent = w;
    wholeCol.appendChild(div);
  }

  decCol.innerHTML = '';
  for (let d = 0; d <= 9; d++) {
    const div = document.createElement('div');
    div.className = 'wheel-item';
    div.dataset.val = d;
    div.textContent = d;
    decCol.appendChild(div);
  }

  const updateWheelHighlight = () => {
    const wIdx = Math.round(wholeCol.scrollTop / 40);
    const dIdx = Math.round(decCol.scrollTop / 40);
    wheelWholeVal = Math.min(300, Math.max(30, 30 + wIdx));
    wheelDecVal = Math.min(9, Math.max(0, dIdx));

    wholeCol.querySelectorAll('.wheel-item').forEach((el, i) => el.classList.toggle('active', i === wIdx));
    decCol.querySelectorAll('.wheel-item').forEach((el, i) => el.classList.toggle('active', i === dIdx));

    const weightConf = state.config.find(c => c.Metric.toLowerCase() === 'weight') || { Unit: 'kg' };
    document.getElementById('wheelLiveDisplay').textContent = `${wheelWholeVal}.${wheelDecVal} ${weightConf.Unit}`;
  };

  wholeCol.addEventListener('scroll', updateWheelHighlight, { passive: true });
  decCol.addEventListener('scroll', updateWheelHighlight, { passive: true });
  wheelBuilt = true;
}

function setWheelPosition(val) {
  const whole = Math.floor(val);
  const dec = Math.round((val - whole) * 10);
  const wholeCol = document.getElementById('wheelWhole');
  const decCol = document.getElementById('wheelDec');

  wholeCol.scrollTop = (whole - 30) * 40;
  decCol.scrollTop = dec * 40;
  wheelWholeVal = whole;
  wheelDecVal = dec;

  const weightConf = state.config.find(c => c.Metric.toLowerCase() === 'weight') || { Unit: 'kg' };
  document.getElementById('wheelLiveDisplay').textContent = `${whole}.${dec} ${weightConf.Unit}`;
}

function openWeightModal(editEntry = null) {
  document.getElementById('weightModal').classList.remove('hidden');
  const weightConf = state.config.find(c => c.Metric.toLowerCase() === 'weight') || { Metric: 'Weight', Unit: 'kg' };

  if (editEntry) {
    editingId = editEntry.ID;
    document.getElementById('weightModalTitle').textContent = 'Edit Weight';
    document.getElementById('weightDateInput').value = editEntry.Date || getLocalToday();
    document.getElementById('weightNotesInput').value = editEntry.Notes || '';
    const wVal = parseFloat(editEntry[weightConf.Metric]) || getLatestMetricValue(weightConf.Metric, 75.0);
    setTimeout(() => setWheelPosition(wVal), 20);
  } else {
    editingId = null;
    document.getElementById('weightModalTitle').textContent = 'Enter Weight';
    document.getElementById('weightDateInput').value = getLocalToday();
    document.getElementById('weightNotesInput').value = '';
    const prevWeight = getLatestMetricValue(weightConf.Metric, 75.0);
    setTimeout(() => setWheelPosition(prevWeight), 20);
  }
}

function closeWeightModal() {
  document.getElementById('weightModal').classList.add('hidden');
}

async function saveWeightEntry() {
  const weightConf = state.config.find(c => c.Metric.toLowerCase() === 'weight') || { Metric: 'Weight' };
  const finalWeight = parseFloat(`${wheelWholeVal}.${wheelDecVal}`);
  const dateVal = document.getElementById('weightDateInput').value || getLocalToday();
  const notesVal = document.getElementById('weightNotesInput').value;

  const existing = editingId ? state.logs.find(l => l.ID === editingId) : null;
  const payload = {
    ...(existing || {}),
    action: editingId ? 'update' : 'create',
    ID: editingId || 'id_' + Date.now(),
    Date: dateVal,
    Notes: notesVal,
    [weightConf.Metric]: finalWeight
  };

  closeWeightModal();
  await commitPayload(payload);
}

/* ============================================================
   2. SLIDING TAPE RULER (BODY MEASUREMENTS)
   ============================================================ */
function openMeasModal(editEntry = null) {
  document.getElementById('measModal').classList.remove('hidden');
  const measConfigs = state.config.filter(c => c.Metric.toLowerCase() !== 'weight');
  measDraft = {};

  if (editEntry) {
    editingId = editEntry.ID;
    document.getElementById('measModalTitle').textContent = 'Edit Measurements';
    document.getElementById('measDateInput').value = editEntry.Date || getLocalToday();
    document.getElementById('measNotesInput').value = editEntry.Notes || '';
    measConfigs.forEach(c => {
      measDraft[c.Metric] = editEntry[c.Metric] !== '' && editEntry[c.Metric] !== undefined
        ? parseFloat(editEntry[c.Metric])
        : getLatestMetricValue(c.Metric, 80.0);
    });
  } else {
    editingId = null;
    document.getElementById('measModalTitle').textContent = 'Body Measurements';
    document.getElementById('measDateInput').value = getLocalToday();
    document.getElementById('measNotesInput').value = '';
    measConfigs.forEach(c => {
      measDraft[c.Metric] = getLatestMetricValue(c.Metric, 80.0);
    });
  }

  activeMeasMetric = measConfigs.length ? measConfigs[0].Metric : null;
  renderMeasRows();
  if (activeMeasMetric) {
    setTimeout(() => buildAndScrollRuler(measDraft[activeMeasMetric]), 20);
  }
}

function closeMeasModal() {
  document.getElementById('measModal').classList.add('hidden');
}

function renderMeasRows() {
  const measConfigs = state.config.filter(c => c.Metric.toLowerCase() !== 'weight');
  const container = document.getElementById('measListContainer');
  container.innerHTML = '';

  measConfigs.forEach(c => {
    const isSel = c.Metric === activeMeasMetric;
    const val = measDraft[c.Metric];

    const row = document.createElement('div');
    row.className = `ios-row selectable${isSel ? ' selected' : ''}`;
    row.onclick = () => selectMeasMetric(c.Metric);

    const labelSpan = document.createElement('span');
    labelSpan.className = 'm-label';
    labelSpan.textContent = c.Metric;

    const valSpan = document.createElement('span');
    valSpan.className = 'm-value';
    valSpan.id = `mval_${c.Metric}`;
    valSpan.textContent = `${val.toFixed(1)} ${c.Unit}`;

    row.appendChild(labelSpan);
    row.appendChild(valSpan);
    container.appendChild(row);
  });
}

function selectMeasMetric(metricName) {
  activeMeasMetric = metricName;
  renderMeasRows();
  buildAndScrollRuler(measDraft[metricName]);
}

function buildAndScrollRuler(currentVal) {
  const scroller = document.getElementById('rulerScroller');
  const minVal = 5;
  const maxVal = 220;
  const padPx = scroller.clientWidth / 2 || 180;

  scroller.innerHTML = '';

  const leftPad = document.createElement('div');
  leftPad.style.flex = `0 0 ${padPx}px`;
  scroller.appendChild(leftPad);

  const totalTicks = (maxVal - minVal) * 10;
  for (let i = 0; i <= totalTicks; i++) {
    const isMajor = i % 10 === 0;
    const isHalf = i % 5 === 0 && !isMajor;

    const tick = document.createElement('div');
    tick.className = 'ruler-tick';

    const line = document.createElement('div');
    line.className = `tick-line${isMajor ? ' major' : (isHalf ? ' half' : '')}`;
    tick.appendChild(line);

    if (isMajor) {
      const numLabel = document.createElement('span');
      numLabel.className = 'tick-num';
      numLabel.textContent = minVal + i / 10;
      tick.appendChild(numLabel);
    }

    scroller.appendChild(tick);
  }

  const rightPad = document.createElement('div');
  rightPad.style.flex = `0 0 ${padPx}px`;
  scroller.appendChild(rightPad);

  isSyncingRuler = true;
  scroller.scrollLeft = Math.round((currentVal - minVal) * 10) * 10;
  setTimeout(() => { isSyncingRuler = false; }, 50);

  scroller.onscroll = () => {
    if (isSyncingRuler || !activeMeasMetric) return;
    const tickIdx = Math.round(scroller.scrollLeft / 10);
    const val = Math.min(maxVal, Math.max(minVal, minVal + tickIdx / 10));
    measDraft[activeMeasMetric] = val;

    const conf = state.config.find(c => c.Metric === activeMeasMetric) || { Unit: '' };
    const valEl = document.getElementById(`mval_${activeMeasMetric}`);
    if (valEl) valEl.textContent = `${val.toFixed(1)} ${conf.Unit}`;
  };
}

async function saveMeasEntry() {
  const dateVal = document.getElementById('measDateInput').value || getLocalToday();
  const notesVal = document.getElementById('measNotesInput').value;
  const existing = editingId ? state.logs.find(l => l.ID === editingId) : null;

  const payload = {
    ...(existing || {}),
    action: editingId ? 'update' : 'create',
    ID: editingId || 'id_' + Date.now(),
    Date: dateVal,
    Notes: notesVal,
    ...measDraft
  };

  closeMeasModal();
  await commitPayload(payload);
}

/* ============================================================
   SHARED SAVE / EDIT / DELETE / CHART / EXPORT
   ============================================================ */
function cleanDateStr(d) {
  if (!d) return '';
  const str = String(d).trim();
  if (str.includes('T')) {
    const dt = new Date(str);
    if (!isNaN(dt)) return dt.toLocaleDateString('en-CA');
  }
  return str.slice(0, 10);
}

function toNum(val) {
  if (val === '' || val === null || val === undefined) return NaN;
  if (typeof val === 'number') return val;
  return parseFloat(String(val).replace(',', '.'));
}

async function commitPayload(payload) {
  const targetDate = cleanDateStr(payload.Date);
  payload.Date = targetDate;

  const sameDateRows = state.logs.filter(l => cleanDateStr(l.Date) === targetDate || (payload.ID && l.ID === payload.ID));
  let mergedEntry = {};

  // 1. Keep all existing non-empty values from that date (e.g. Weight or Measurements)
  sameDateRows.forEach(row => {
    Object.keys(row).forEach(k => {
      if (row[k] !== '' && row[k] !== undefined && row[k] !== null) {
        mergedEntry[k] = k === 'Date' ? cleanDateStr(row[k]) : row[k];
      }
    });
  });

  // 2. Overlay the new incoming values
  Object.keys(payload).forEach(k => {
    if (payload[k] !== '' && payload[k] !== undefined && payload[k] !== null) {
      mergedEntry[k] = k === 'Date' ? targetDate : payload[k];
    }
  });

  // 3. Reuse the first existing ID for that date so Sheets updates the exact same row
  mergedEntry.ID = sameDateRows.length ? sameDateRows[0].ID : (payload.ID || 'id_' + Date.now());
  mergedEntry.action = sameDateRows.length ? 'update' : 'create';

  // 4. Remove all residue rows for that date and store the single merged row
  state.logs = state.logs.filter(l => cleanDateStr(l.Date) !== targetDate && l.ID !== mergedEntry.ID);
  state.logs.unshift(mergedEntry);

  state.logs.sort((a, b) => cleanDateStr(b.Date).localeCompare(cleanDateStr(a.Date)));
  localStorage.setItem('bt_logs', JSON.stringify(state.logs));

  renderAll();
  renderHistory();
  setStatus('Saving...');

  if (state.apiUrl) {
    try {
      await fetch(state.apiUrl, { method: 'POST', body: JSON.stringify(mergedEntry) });
      setStatus('Synced ✓');
    } catch (err) {
      setStatus('Saved Locally');
    }
  } else {
    setStatus('Saved Locally');
  }
}


async function displayCacheName() {
  const el = document.getElementById('cacheVersionDisplay');
  if (!el) return;

  // Ask the active Service Worker directly
  if ('serviceWorker' in navigator && navigator.serviceWorker.controller) {
    const channel = new MessageChannel();
    channel.port1.onmessage = e => {
      el.textContent = e.data || 'Unknown';
    };
    navigator.serviceWorker.controller.postMessage('GET_CACHE_NAME', [channel.port2]);
    return;
  }

  // Fallback: read directly from Cache Storage API
  if ('caches' in window) {
    const keys = await caches.keys();
    el.textContent = keys.length ? keys[keys.length - 1] : 'No Cache (Live)';
  } else {
    el.textContent = 'Not Supported';
  }
}

async function forceClearCache() {
  if ('caches' in window) {
    const keys = await caches.keys();
    await Promise.all(keys.map(k => caches.delete(k)));
  }
  if ('serviceWorker' in navigator) {
    const regs = await navigator.serviceWorker.getRegistrations();
    await Promise.all(regs.map(r => r.unregister()));
  }
  window.location.reload(true);
}

function editFromHistory(id) {
  const entry = state.logs.find(l => l.ID === id);
  if (!entry) return;
  const weightConf = state.config.find(c => c.Metric.toLowerCase() === 'weight') || { Metric: 'Weight' };
  if (entry[weightConf.Metric] !== '' && entry[weightConf.Metric] !== undefined) {
    openWeightModal(entry);
  } else {
    openMeasModal(entry);
  }
}

async function deleteEntry(id) {
  if (!confirm('Delete this entry?')) return;
  state.logs = state.logs.filter(l => l.ID !== id);
  localStorage.setItem('bt_logs', JSON.stringify(state.logs));
  renderAll();
  renderHistory();
  if (state.apiUrl) {
    setStatus('Deleting...');
    try {
      await fetch(state.apiUrl, { method: 'POST', body: JSON.stringify({ action: 'delete', ID: id }) });
      setStatus('Deleted ✓');
    } catch (err) {
      setStatus('Deleted Locally');
    }
  }
}

function renderHistory() {
  const metrics = state.config.map(c => c.Metric);
  const headRow = document.getElementById('historyHead');
  const bodyEl = document.getElementById('historyBody');

  headRow.innerHTML = '';
  bodyEl.innerHTML = '';

  const headers = ['Date', ...metrics, 'Actions'];
  headers.forEach(title => {
    const th = document.createElement('th');
    th.textContent = title;
    headRow.appendChild(th);
  });

  state.logs.forEach(row => {
    const tr = document.createElement('tr');

    const dateTd = document.createElement('td');
    dateTd.textContent = cleanDateStr(row.Date) || '-';
    tr.appendChild(dateTd);

    metrics.forEach(m => {
      const td = document.createElement('td');
      const val = row[m];
      td.textContent = (val !== '' && val !== undefined) ? val : '-';
      tr.appendChild(td);
    });

    const actionTd = document.createElement('td');

    const editLink = document.createElement('a');
    editLink.className = 'action-link';
    editLink.textContent = 'Edit';
    editLink.onclick = () => editFromHistory(row.ID);

    const delLink = document.createElement('a');
    delLink.className = 'action-del';
    delLink.textContent = 'Del';
    delLink.onclick = () => deleteEntry(row.ID);

    actionTd.appendChild(editLink);
    actionTd.appendChild(delLink);
    tr.appendChild(actionTd);

    bodyEl.appendChild(tr);
  });
}

let graphRangeDays = 0;
let graphOffset = 0; // 0 = latest period, 1 = 1 period back, etc.

function setGraphRange(days) {
  graphRangeDays = days;
  graphOffset = 0; // Reset to most recent window when switching timeframe
  document.querySelectorAll('#graphRangePills .range-pill').forEach(btn => {
    btn.classList.toggle('active', Number(btn.dataset.days) === days);
  });
  renderGraph();
}

function shiftGraphWindow(delta) {
  if (graphRangeDays === 0) return;
  // delta = -1 goes back in time (increases offset); delta = +1 goes forward (decreases offset)
  graphOffset = Math.max(0, graphOffset - delta);
  renderGraph();
}

// Optional: support physical Left/Right arrow keys when viewing the Graph tab
document.addEventListener('keydown', (e) => {
  if (document.getElementById('view-graph').classList.contains('hidden')) return;
  if (e.key === 'ArrowLeft') shiftGraphWindow(-1);
  if (e.key === 'ArrowRight') shiftGraphWindow(1);
});

function formatRangeTitle(startIso, endIso) {
  const s = startIso.split('-');
  const e = endIso.split('-');
  if (s.length !== 3 || e.length !== 3) return `${startIso} – ${endIso}`;
  return `${s[2]}.${s[1]}.${s[0].slice(2)} – ${e[2]}.${e[1]}.${e[0].slice(2)}`;
}


function getWeekBucket(isoStr) {
  const d = new Date(isoStr + 'T12:00:00');
  const day = d.getDay() || 7; // Make Monday = 1, Sunday = 7
  d.setDate(d.getDate() - day + 1); // Snap to Monday of that week
  const mondayIso = d.toLocaleDateString('en-CA');
  const parts = mondayIso.split('-');
  return {
    key: mondayIso,
    label: `${parts[2]}.${parts[1]}`,
    tooltipTitle: `Week of ${mondayIso}`
  };
}

function getMonthBucket(isoStr) {
  const parts = isoStr.split('-');
  const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const mIdx = Math.max(0, Math.min(11, parseInt(parts[1], 10) - 1));
  const yrShort = parts[0].slice(2);
  return {
    key: `${parts[0]}-${parts[1]}`,
    label: `${monthNames[mIdx]} '${yrShort}`,
    tooltipTitle: `${monthNames[mIdx]} ${parts[0]}`
  };
}

function aggregateLogs(logs, metric, mode) {
  if (mode === 'daily') {
    return logs.map(l => {
      const d = cleanDateStr(l.Date);
      const parts = d.split('-');
      return {
        label: parts.length === 3 ? `${parts[2]}.${parts[1]}` : d,
        tooltipTitle: d,
        value: toNum(l[metric]),
        count: 1
      };
    });
  }

  const buckets = new Map();
  logs.forEach(l => {
    const d = cleanDateStr(l.Date);
    const val = toNum(l[metric]);
    if (isNaN(val)) return;

    const info = mode === 'weekly' ? getWeekBucket(d) : getMonthBucket(d);
    if (!buckets.has(info.key)) {
      buckets.set(info.key, { label: info.label, tooltipTitle: info.tooltipTitle, sum: 0, count: 0 });
    }
    const b = buckets.get(info.key);
    b.sum += val;
    b.count += 1;
  });

  return Array.from(buckets.values()).map(b => ({
    label: b.label,
    tooltipTitle: b.tooltipTitle,
    value: Number((b.sum / b.count).toFixed(2)),
    count: b.count
  }));
}



function formatShortDate(isoStr, includeYear) {
  const parts = cleanDateStr(isoStr).split('-');
  if (parts.length !== 3) return isoStr;
  return includeYear ? `${parts[2]}.${parts[1]}.${parts[0].slice(2)}` : `${parts[2]}.${parts[1]}`;
}

function renderGraph() {
  if (typeof Chart === 'undefined') return;

  const metricSelect = document.getElementById('chartMetricSelect');
  const metric = metricSelect.value || (state.config[0] && state.config[0].Metric) || 'Weight';
  const conf = state.config.find(c => c.Metric === metric) || { Unit: '' };

  const allMetricLogs = [...state.logs]
    .filter(l => !isNaN(toNum(l[metric])))
    .sort((a, b) => cleanDateStr(a.Date).localeCompare(cleanDateStr(b.Date)));

  let validLogs = allMetricLogs;
  const navRow = document.getElementById('graphNavRow');
  const windowLabel = document.getElementById('graphWindowLabel');
  const prevBtn = document.getElementById('graphPrevBtn');
  const nextBtn = document.getElementById('graphNextBtn');

  if (graphRangeDays === 0 || allMetricLogs.length === 0) {
    if (navRow) navRow.classList.add('hidden');
  } else {
    if (navRow) navRow.classList.remove('hidden');

    const latestMs = new Date(cleanDateStr(allMetricLogs[allMetricLogs.length - 1].Date) + 'T12:00:00').getTime();
    const earliestIso = cleanDateStr(allMetricLogs[0].Date);
    const windowMs = graphRangeDays * 86400000;

    // Clamp offset so user can't scroll past their very first recorded entry
    const maxOffset = Math.max(0, Math.floor((latestMs - new Date(earliestIso + 'T12:00:00').getTime()) / windowMs));
    if (graphOffset > maxOffset) graphOffset = maxOffset;

    const endMs = latestMs - graphOffset * windowMs;
    const startMs = endMs - windowMs;

    const startIso = new Date(startMs).toLocaleDateString('en-CA');
    const endIso = new Date(endMs).toLocaleDateString('en-CA');

    validLogs = allMetricLogs.filter(l => {
      const d = cleanDateStr(l.Date);
      return d >= startIso && d <= endIso;
    });

    if (windowLabel) windowLabel.textContent = formatRangeTitle(startIso, endIso);
    if (prevBtn) prevBtn.style.opacity = graphOffset >= maxOffset ? '0.25' : '1';
    if (nextBtn) nextBtn.style.opacity = graphOffset <= 0 ? '0.25' : '1';
  }

  let mode = 'monthly';
  if (graphRangeDays === 7) mode = 'daily';
  else if (graphRangeDays === 30 || graphRangeDays === 90) mode = 'weekly';

  const points = aggregateLogs(validLogs, metric, mode);

  const ctx = document.getElementById('trendChart').getContext('2d');
  if (chartInstance) chartInstance.destroy();

  const gradient = ctx.createLinearGradient(0, 0, 0, 280);
  gradient.addColorStop(0, 'rgba(229, 193, 88, 0.28)');
  gradient.addColorStop(1, 'rgba(229, 193, 88, 0.0)');

  chartInstance = new Chart(ctx, {
    type: 'line',
    data: {
      labels: points.map(p => p.label),
      datasets: [{
        label: `${metric} (${conf.Unit})`,
        data: points.map(p => p.value),
        borderColor: '#e5c158',
        borderWidth: 2.2,
        backgroundColor: gradient,
        pointRadius: points.length <= 24 ? 3.5 : 2,
        pointHoverRadius: 5,
        pointHitRadius: 14,
        pointBackgroundColor: '#ffffff',
        pointBorderColor: '#e5c158',
        tension: 0.3,
        fill: true
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: { display: false },
        tooltip: {
          backgroundColor: 'rgba(24, 26, 32, 0.94)',
          titleColor: '#e5c158',
          bodyColor: '#ffffff',
          padding: 10,
          cornerRadius: 8,
          callbacks: {
            title: (items) => points[items[0].dataIndex]?.tooltipTitle || '',
            label: (item) => {
              const pt = points[item.dataIndex];
              const suffix = pt && pt.count > 1 ? ` (avg of ${pt.count})` : '';
              return ` ${item.parsed.y} ${conf.Unit}${suffix}`;
            }
          }
        }
      },
      scales: {
        x: {
          grid: { display: false },
          ticks: {
            color: 'rgba(255,255,255,0.65)',
            maxTicksLimit: 7,
            maxRotation: 0,
            font: { size: 11 }
          }
        },
        y: {
          border: { display: false },
          grid: { color: 'rgba(255,255,255,0.07)' },
          ticks: {
            color: 'rgba(255,255,255,0.65)',
            maxTicksLimit: 6,
            font: { size: 11 }
          }
        }
      }
    }
  });
}



function exportCSV() {
  if (!state.logs.length) return alert('No data to export');
  const headers = Object.keys(state.logs[0]);
  const csv = [
    headers.join(','),
    ...state.logs.map(row => headers.map(h => JSON.stringify(row[h] ?? '')).join(','))
  ].join('\n');

  const blob = new Blob([csv], { type: 'text/csv' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `monitor-your-weight-${getLocalToday()}.csv`;
  a.click();
}
