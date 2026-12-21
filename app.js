let state = {
  logs: JSON.parse(localStorage.getItem('bt_logs') || '[]'),
  config: JSON.parse(localStorage.getItem('bt_config') || '[{"Metric":"Weight","Unit":"kg"},{"Metric":"Waist","Unit":"cm"},{"Metric":"Hips","Unit":"cm"},{"Metric":"Chest","Unit":"cm"},{"Metric":"Arms","Unit":"cm"},{"Metric":"Thighs","Unit":"cm"}]'),
  apiUrl: localStorage.getItem('bt_api_url') || '',
  profile: JSON.parse(localStorage.getItem('bt_profile') || '{"name":"My Profile","height":175,"targetWeight":70,"targetDate":""}')
};

let chartInstance = null;

document.addEventListener('DOMContentLoaded', () => {
  loadProfileInputs();
  renderAll();
  if (state.apiUrl) {
    syncFromSheets();
  }
});

function switchView(view) {
  ['details', 'graph', 'history', 'settings'].forEach(v => {
    document.getElementById(`view-${v}`).classList.toggle('hidden', v !== view);
    document.getElementById(`nav-${v}`).classList.toggle('active', v === view);
  });
  if (view === 'graph') renderGraph();
  if (view === 'history') renderHistory();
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
    if (data.logs) state.logs = data.logs.sort((a, b) => b.Date.localeCompare(a.Date));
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
  populateFormAndSelect();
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

  // Chronological weight entries
  const weightLogs = [...state.logs]
    .filter(l => l[weightConf.Metric] !== '' && l[weightConf.Metric] !== undefined && !isNaN(l[weightConf.Metric]))
    .sort((a, b) => a.Date.localeCompare(b.Date));

  const targetW = state.profile.targetWeight;
  const heightCm = state.profile.height;

  document.getElementById('statTargetWeight').textContent = targetW ? `${targetW.toFixed(1)} ${unit}` : '-';
  const targetBmi = calcBMI(targetW, heightCm);
  document.getElementById('statTargetBmi').textContent = targetBmi ? `BMI: ${targetBmi}` : 'BMI: -';
  document.getElementById('statTargetDate').textContent = state.profile.targetDate || 'No date';

  if (weightLogs.length === 0) {
    document.getElementById('statStartWeight').textContent = '-';
    document.getElementById('statCurrentWeight').innerHTML = `- <small>${unit}</small>`;
    document.getElementById('statLost').textContent = '-';
    document.getElementById('statRemaining').textContent = '-';
    renderMeasurementStrip();
    return;
  }

  const startEntry = weightLogs[0];
  const latestEntry = weightLogs[weightLogs.length - 1];
  const startW = Number(startEntry[weightConf.Metric]);
  const currW = Number(latestEntry[weightConf.Metric]);

  document.getElementById('statStartWeight').textContent = `${startW.toFixed(1)} ${unit}`;
  const startBmi = calcBMI(startW, heightCm);
  document.getElementById('statStartBmi').textContent = startBmi ? `BMI: ${startBmi}` : 'BMI: -';
  document.getElementById('statStartDate').textContent = startEntry.Date;

  document.getElementById('statCurrentWeight').innerHTML = `${currW.toFixed(1)} <small>${unit}</small>`;
  const currBmi = calcBMI(currW, heightCm);
  document.getElementById('statCurrentBmi').textContent = currBmi || '-';
  document.getElementById('statBmiCategory').textContent = getBmiCategory(currBmi);

  // Lost / Gained & Remaining
  const diff = startW - currW;
  document.getElementById('labelChange').textContent = diff >= 0 ? 'You lost' : 'You gained';
  document.getElementById('statLost').innerHTML = `${Math.abs(diff).toFixed(1)} <small>${unit}</small>`;

  let progressPct = 0;
  if (targetW && startW !== targetW) {
    const remaining = Math.abs(currW - targetW);
    document.getElementById('statRemaining').innerHTML = `${remaining.toFixed(1)} <small>${unit}</small>`;
    progressPct = Math.max(0, Math.min(100, ((startW - currW) / (startW - targetW)) * 100));
  } else {
    document.getElementById('statRemaining').textContent = '-';
  }

  document.getElementById('progressPct').textContent = `${progressPct.toFixed(1)}%`;
  document.getElementById('progressBarFill').style.width = `${progressPct}%`;

  // Light up 1 to 6 LEDs based on progress
  const activeLeds = Math.round((progressPct / 100) * 6);
  document.querySelectorAll('#ledBar .led').forEach((led, idx) => {
    led.classList.toggle('active', idx < activeLeds);
  });

  // Time Bar Calculation
  let timePct = 0;
  if (state.profile.targetDate && state.profile.targetDate > startEntry.Date) {
    const tStart = new Date(startEntry.Date).getTime();
    const tEnd = new Date(state.profile.targetDate).getTime();
    const tNow = Date.now();
    timePct = Math.max(0, Math.min(100, ((tNow - tStart) / (tEnd - tStart)) * 100));
  }
  document.getElementById('timePct').textContent = `${timePct.toFixed(1)}%`;
  document.getElementById('timeBarFill').style.width = `${timePct}%`;

  // Daily & Weekly Average Loss
  const daysElapsed = Math.max(1, (new Date(latestEntry.Date) - new Date(startEntry.Date)) / 86400000);
  const dailyLoss = diff / daysElapsed;
  const weeklyLoss = dailyLoss * 7;
  document.getElementById('statDailyLoss').innerHTML = `${dailyLoss.toFixed(2)} <small>${unit}</small>`;
  document.getElementById('statWeeklyLoss').innerHTML = `${weeklyLoss.toFixed(2)} <small>${unit}</small>`;

  // 7-Day & 30-Day Moving Averages
  const now = new Date();
  const calcRolling = (days) => {
    const cutoff = new Date(now.getTime() - days * 86400000).toISOString().split('T')[0];
    const sub = weightLogs.filter(l => l.Date >= cutoff);
    if (!sub.length) return '-';
    const avg = sub.reduce((s, r) => s + Number(r[weightConf.Metric]), 0) / sub.length;
    return `${avg.toFixed(1)} <small>${unit}</small>`;
  };
  document.getElementById('statAvg7').innerHTML = calcRolling(7);
  document.getElementById('statAvg30').innerHTML = calcRolling(30);

  renderMeasurementStrip();
}

function renderMeasurementStrip() {
  const otherMetrics = state.config.filter(c => c.Metric.toLowerCase() !== 'weight');
  const strip = document.getElementById('latestMeasurementsStrip');
  strip.innerHTML = otherMetrics.map(m => {
    const latestWithVal = state.logs.find(l => l[m.Metric] !== '' && l[m.Metric] !== undefined);
    const val = latestWithVal ? `${latestWithVal[m.Metric]} ${m.Unit}` : '-';
    return `<div class="m-pill"><div class="m-name">${m.Metric}</div><div class="m-num">${val}</div></div>`;
  }).join('');
}

function populateFormAndSelect() {
  const fieldsDiv = document.getElementById('dynamicFields');
  fieldsDiv.innerHTML = state.config.map(c => `
    <label>${c.Metric} (${c.Unit})
      <input type="number" step="0.1" id="field_${c.Metric}">
    </label>
  `).join('');

  const select = document.getElementById('chartMetricSelect');
  const prev = select.value;
  select.innerHTML = state.config.map(c => `<option value="${c.Metric}">${c.Metric} (${c.Unit})</option>`).join('');
  if (prev) select.value = prev;
}

function openEntryModal(editId = null) {
  document.getElementById('entryForm').reset();
  if (editId) {
    const entry = state.logs.find(l => l.ID === editId);
    if (!entry) return;
    document.getElementById('modalTitle').textContent = `Edit Entry (${entry.Date})`;
    document.getElementById('entryId').value = entry.ID;
    document.getElementById('entryDate').value = entry.Date;
    document.getElementById('entryNotes').value = entry.Notes || '';
    state.config.forEach(c => {
      document.getElementById(`field_${c.Metric}`).value = entry[c.Metric] ?? '';
    });
  } else {
    document.getElementById('modalTitle').textContent = 'Enter Weight & Measurements';
    document.getElementById('entryId').value = '';
    document.getElementById('entryDate').valueAsDate = new Date();
  }
  document.getElementById('entryModal').classList.remove('hidden');
}

function closeEntryModal() {
  document.getElementById('entryModal').classList.add('hidden');
}

document.getElementById('entryForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const editId = document.getElementById('entryId').value;
  const isUpdate = Boolean(editId);

  const payload = {
    action: isUpdate ? 'update' : 'create',
    ID: isUpdate ? editId : 'id_' + Date.now(),
    Date: document.getElementById('entryDate').value,
    Notes: document.getElementById('entryNotes').value
  };

  state.config.forEach(c => {
    const val = document.getElementById(`field_${c.Metric}`).value;
    payload[c.Metric] = val !== '' ? parseFloat(val) : '';
  });

  if (isUpdate) {
    const idx = state.logs.findIndex(l => l.ID === editId);
    if (idx > -1) state.logs[idx] = payload;
  } else {
    state.logs.unshift(payload);
  }

  state.logs.sort((a, b) => b.Date.localeCompare(a.Date));
  localStorage.setItem('bt_logs', JSON.stringify(state.logs));

  closeEntryModal();
  renderAll();
  renderHistory();
  setStatus('Saving...');

  if (state.apiUrl) {
    try {
      await fetch(state.apiUrl, { method: 'POST', body: JSON.stringify(payload) });
      setStatus('Synced ✓');
    } catch (err) {
      setStatus('Saved Locally');
    }
  } else {
    setStatus('Saved Locally');
  }
});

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
  document.getElementById('historyHead').innerHTML =
    `<th>Date</th>` + metrics.map(m => `<th>${m}</th>`).join('') + `<th>Actions</th>`;

  document.getElementById('historyBody').innerHTML = state.logs.map(row => `
    <tr>
      <td>${row.Date}</td>
      ${metrics.map(m => `<td>${row[m] !== '' && row[m] !== undefined ? row[m] : '-'}</td>`).join('')}
      <td>
        <a class="action-link" onclick="openEntryModal('${row.ID}')">Edit</a>
        <a class="action-del" onclick="deleteEntry('${row.ID}')">Del</a>
      </td>
    </tr>
  `).join('');
}

function renderGraph() {
  const metric = document.getElementById('chartMetricSelect').value;
  const conf = state.config.find(c => c.Metric === metric) || { Unit: '' };
  const validLogs = [...state.logs]
    .filter(l => l[metric] !== '' && l[metric] !== undefined && !isNaN(l[metric]))
    .sort((a, b) => a.Date.localeCompare(b.Date));

  const ctx = document.getElementById('trendChart').getContext('2d');
  if (chartInstance) chartInstance.destroy();

  chartInstance = new Chart(ctx, {
    type: 'line',
    data: {
      labels: validLogs.map(l => l.Date),
      datasets: [{
        label: `${metric} (${conf.Unit})`,
        data: validLogs.map(l => l[metric]),
        borderColor: '#e5c158',
        backgroundColor: 'rgba(229, 193, 88, 0.18)',
        pointBackgroundColor: '#ffffff',
        tension: 0.25,
        fill: true
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: { legend: { labels: { color: '#ffffff' } } },
      scales: {
        x: { ticks: { color: 'rgba(255,255,255,0.7)' }, grid: { color: 'rgba(255,255,255,0.08)' } },
        y: { ticks: { color: 'rgba(255,255,255,0.7)' }, grid: { color: 'rgba(255,255,255,0.08)' } }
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
  a.download = `monitor-your-weight-${new Date().toISOString().split('T')[0]}.csv`;
  a.click();
}
