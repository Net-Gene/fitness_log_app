let state = {
  logs: JSON.parse(localStorage.getItem('bt_logs') || '[]'),
  config: JSON.parse(localStorage.getItem('bt_config') || '[{"Metric":"Weight","Unit":"kg"},{"Metric":"Waist","Unit":"cm"}]'),
  apiUrl: localStorage.getItem('bt_api_url') || ''
};

let chartInstance = null;

document.addEventListener('DOMContentLoaded', () => {
  document.getElementById('entryDate').valueAsDate = new Date();
  document.getElementById('apiUrlInput').value = state.apiUrl;
  renderApp();
  if (state.apiUrl) {
    syncFromSheets();
  } else {
    showTab('settings');
  }
});

function showTab(tabName) {
  ['log', 'trends', 'history', 'settings'].forEach(t => {
    document.getElementById(`view-${t}`).classList.toggle('hidden', t !== tabName);
    document.getElementById(`tab-${t}`).classList.toggle('outline', t !== tabName);
  });
  if (tabName === 'trends') renderTrends();
  if (tabName === 'history') renderHistory();
}

function setStatus(msg) {
  document.getElementById('syncStatus').textContent = msg;
}

function saveSettings() {
  const url = document.getElementById('apiUrlInput').value.trim();
  state.apiUrl = url;
  localStorage.setItem('bt_api_url', url);
  syncFromSheets();
  showTab('log');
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
    renderApp();
    setStatus('Synced ✓');
  } catch (err) {
    setStatus('Offline (using cached data)');
  }
}

function renderApp() {
  // Build dynamic form inputs
  const fieldsDiv = document.getElementById('dynamicFields');
  fieldsDiv.innerHTML = state.config.map(c => `
    <label>${c.Metric} (${c.Unit})
      <input type="number" step="0.1" id="field_${c.Metric}" name="${c.Metric}">
    </label>
  `).join('');

  // Populate chart selector
  const select = document.getElementById('chartMetricSelect');
  const currentVal = select.value;
  select.innerHTML = state.config.map(c => `<option value="${c.Metric}">${c.Metric} (${c.Unit})</option>`).join('');
  if (currentVal) select.value = currentVal;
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

  // Optimistic UI update
  if (isUpdate) {
    const idx = state.logs.findIndex(l => l.ID === editId);
    if (idx > -1) state.logs[idx] = payload;
  } else {
    state.logs.unshift(payload);
  }
  state.logs.sort((a, b) => b.Date.localeCompare(a.Date));
  localStorage.setItem('bt_logs', JSON.stringify(state.logs));
  resetForm();
  setStatus('Saving to Google Sheets...');

  if (state.apiUrl) {
    try {
      await fetch(state.apiUrl, {
        method: 'POST',
        body: JSON.stringify(payload)
      });
      setStatus('Saved to Sheets ✓');
    } catch (err) {
      setStatus('Saved locally (Sync failed)');
    }
  }
});

function editEntry(id) {
  const entry = state.logs.find(l => l.ID === id);
  if (!entry) return;
  document.getElementById('entryId').value = entry.ID;
  document.getElementById('entryDate').value = entry.Date;
  document.getElementById('entryNotes').value = entry.Notes || '';
  state.config.forEach(c => {
    document.getElementById(`field_${c.Metric}`).value = entry[c.Metric] || '';
  });
  document.getElementById('formTitle').textContent = `Editing (${entry.Date})`;
  document.getElementById('saveBtn').textContent = 'Update Entry';
  document.getElementById('cancelEditBtn').classList.remove('hidden');
  showTab('log');
}

async function deleteEntry(id) {
  if (!confirm('Delete this entry?')) return;
  state.logs = state.logs.filter(l => l.ID !== id);
  localStorage.setItem('bt_logs', JSON.stringify(state.logs));
  renderHistory();
  if (state.apiUrl) {
    setStatus('Deleting...');
    await fetch(state.apiUrl, { method: 'POST', body: JSON.stringify({ action: 'delete', ID: id }) });
    setStatus('Deleted ✓');
  }
}

function resetForm() {
  document.getElementById('entryForm').reset();
  document.getElementById('entryId').value = '';
  document.getElementById('entryDate').valueAsDate = new Date();
  document.getElementById('formTitle').textContent = 'New Entry';
  document.getElementById('saveBtn').textContent = 'Save Entry';
  document.getElementById('cancelEditBtn').classList.add('hidden');
}

function renderHistory() {
  const metrics = state.config.map(c => c.Metric);
  document.getElementById('historyHead').innerHTML = 
    `<th>Date</th>` + metrics.map(m => `<th>${m}</th>`).join('') + `<th>Actions</th>`;

  document.getElementById('historyBody').innerHTML = state.logs.map(row => `
    <tr>
      <td>${row.Date}</td>
      ${metrics.map(m => `<td>${row[m] || '-'}</td>`).join('')}
      <td>
        <a href="#" onclick="editEntry('${row.ID}'); return false;">Edit</a> | 
        <a href="#" onclick="deleteEntry('${row.ID}'); return false;">Del</a>
      </td>
    </tr>
  `).join('');
}

function renderTrends() {
  const metric = document.getElementById('chartMetricSelect').value;
  const conf = state.config.find(c => c.Metric === metric) || { Unit: '' };
  
  const validLogs = [...state.logs]
    .filter(l => l[metric] !== '' && l[metric] !== undefined && !isNaN(l[metric]))
    .sort((a, b) => a.Date.localeCompare(b.Date));

  // Calculate 7-day and 30-day averages
  const now = new Date();
  const calcAvg = (days) => {
    const cutoff = new Date(now.getTime() - days * 86400000).toISOString().split('T')[0];
    const subset = validLogs.filter(l => l.Date >= cutoff);
    if (!subset.length) return '-';
    const sum = subset.reduce((acc, cur) => acc + Number(cur[metric]), 0);
    return (sum / subset.length).toFixed(1) + ' ' + conf.Unit;
  };

  document.getElementById('avg7').textContent = calcAvg(7);
  document.getElementById('avg30').textContent = calcAvg(30);

  const ctx = document.getElementById('trendChart').getContext('2d');
  if (chartInstance) chartInstance.destroy();

  chartInstance = new Chart(ctx, {
    type: 'line',
    data: {
      labels: validLogs.map(l => l.Date),
      datasets: [{
        label: `${metric} (${conf.Unit})`,
        data: validLogs.map(l => l[metric]),
        borderColor: '#3b82f6',
        backgroundColor: 'rgba(59, 130, 246, 0.2)',
        tension: 0.25,
        fill: true
      }]
    },
    options: { responsive: true }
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
  a.download = `body-tracker-backup-${new Date().toISOString().split('T')[0]}.csv`;
  a.click();
}
