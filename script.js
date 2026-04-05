// ===== STATE =====
let currentResearch = null;
let currentTopic = '';
let allContent = {};

// ===== INIT =====
window.addEventListener('DOMContentLoaded', () => {
  createParticles();
  loadApiKey();
  renderHistory();
  renderSaved();

  document.getElementById('search-input').addEventListener('keydown', e => {
    if (e.key === 'Enter') startResearch();
  });
  document.getElementById('followup-input').addEventListener('keydown', e => {
    if (e.key === 'Enter') askFollowUp();
  });
});

// ===== PARTICLES =====
function createParticles() {
  const container = document.getElementById('particles');
  for (let i = 0; i < 20; i++) {
    const p = document.createElement('div');
    p.className = 'particle';
    const size = Math.random() * 4 + 2;
    p.style.cssText = `
      width:${size}px; height:${size}px;
      left:${Math.random()*100}%;
      animation-duration:${Math.random()*20+15}s;
      animation-delay:${Math.random()*10}s;
    `;
    container.appendChild(p);
  }
}

// ===== TAB NAVIGATION =====
function switchTab(tab) {
  document.querySelectorAll('.tab-content').forEach(t => t.classList.remove('active'));
  document.querySelectorAll('.nav-btn').forEach(b => b.classList.remove('active'));
  document.getElementById(`tab-${tab}`).classList.add('active');
  document.querySelector(`[data-tab="${tab}"]`).classList.add('active');
  if (tab === 'history') renderHistory();
  if (tab === 'saved') renderSaved();
}

// ===== SUGGESTIONS =====
function fillSuggestion(text) {
  document.getElementById('search-input').value = text;
  document.getElementById('search-input').focus();
}

// ===== API KEY =====
function loadApiKey() {
  const key = localStorage.getItem('researchai_key');
  if (key) {
    document.getElementById('api-key-input').value = key;
    document.getElementById('api-saved-msg').textContent = '✓ API key loaded';
  }
}

function saveApiKey() {
  const key = document.getElementById('api-key-input').value.trim();
  if (!key) { showToast('Please enter an API key'); return; }
  localStorage.setItem('researchai_key', key);
  document.getElementById('api-saved-msg').textContent = '✓ API key saved successfully!';
  showToast('✅ API key saved!');
}

function getApiKey() {
  return localStorage.getItem('researchai_key') || '';
}

// ===== MAIN RESEARCH =====
async function startResearch() {
  const topic = document.getElementById('search-input').value.trim();
  if (!topic) { showToast('Please enter a research topic'); return; }

  const apiKey = getApiKey();
  if (!apiKey) {
    showToast('⚠️ Please add your Gemini API key in Settings');
    switchTab('settings');
    return;
  }

  const opts = {
    outline:    document.getElementById('opt-outline').checked,
    summary:    document.getElementById('opt-summary').checked,
    keypoints:  document.getElementById('opt-keypoints').checked,
    citations:  document.getElementById('opt-citations').checked,
    questions:  document.getElementById('opt-questions').checked,
  };

  const depth = document.querySelector('input[name="depth"]:checked').value;

  currentTopic = topic;
  allContent = {};

  // Show loading
  document.getElementById('empty-state').style.display = 'none';
  document.getElementById('results-area').style.display = 'none';
  document.getElementById('loading-state').style.display = 'flex';
  document.getElementById('followup-answer').classList.remove('visible');

  const steps = [];
  if (opts.outline)   steps.push('📋 Generating research outline...');
  if (opts.summary)   steps.push('📝 Writing comprehensive summary...');
  if (opts.keypoints) steps.push('⚡ Extracting key insights...');
  if (opts.citations) steps.push('📌 Compiling citations...');
  if (opts.questions) steps.push('❓ Generating research questions...');
  steps.push('✅ Finalizing report...');

  const stepsEl = document.getElementById('loading-steps');
  stepsEl.innerHTML = '';

  try {
    // Animate steps while fetching
    let stepIndex = 0;
    const stepInterval = setInterval(() => {
      if (stepIndex < steps.length) {
        // Mark previous as done
        const prev = stepsEl.querySelector('.active');
        if (prev) { prev.classList.remove('active'); prev.classList.add('done'); prev.innerHTML = '✓ ' + prev.dataset.text; }
        // Add new step
        const div = document.createElement('div');
        div.className = 'loading-step active';
        div.dataset.text = steps[stepIndex].replace(/^[^\s]+\s/, '');
        div.textContent = steps[stepIndex];
        stepsEl.appendChild(div);
        stepIndex++;
      }
    }, 800);

    // Build prompt
    const depthMap = { brief: 'brief (2-3 sentences each)', standard: 'standard (4-5 sentences each)', detailed: 'detailed and comprehensive' };
    const sections = [];
    if (opts.outline)   sections.push('OUTLINE: A structured research outline with 4-5 main sections, each with 3-4 subsections (JSON array format: [{title, subsections:[]}])');
    if (opts.summary)   sections.push('SUMMARY: A ' + depthMap[depth] + ' overview of the topic split into 3-4 paragraphs');
    if (opts.keypoints) sections.push('KEYPOINTS: 6-8 key insights/facts (JSON array: [{title, point}])');
    if (opts.citations) sections.push('CITATIONS: 6 realistic academic-style APA citations relevant to this topic (JSON array of strings)');
    if (opts.questions) sections.push('QUESTIONS: 6 interesting research questions to explore further (JSON array of strings)');

    const prompt = `You are an expert research assistant. Research the topic: "${topic}"

Generate the following sections in ${depthMap[depth]} depth. 
Return ONLY a valid JSON object with these exact keys (only include keys that are requested):
${sections.map(s => '- ' + s).join('\n')}

Return ONLY the JSON object, no markdown, no explanation. Example structure:
{
  "outline": [...],
  "summary": "...",
  "keypoints": [...],
  "citations": [...],
  "questions": [...]
}`;

    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent?key=${apiKey}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: { temperature: 0.7, maxOutputTokens: 4000 }
        })
      }
    );

    clearInterval(stepInterval);

    if (!response.ok) {
      const err = await response.json();
      throw new Error(err.error?.message || 'API request failed');
    }

    const data = await response.json();
    const rawText = data.candidates?.[0]?.content?.parts?.[0]?.text || '';

    // Parse JSON
    let parsed;
    try {
      const clean = rawText.replace(/```json|```/g, '').trim();
      parsed = JSON.parse(clean);
    } catch {
      // Try to extract JSON
      const match = rawText.match(/\{[\s\S]*\}/);
      if (match) parsed = JSON.parse(match[0]);
      else throw new Error('Could not parse AI response');
    }

    allContent = parsed;
    currentResearch = { topic, parsed, opts, timestamp: new Date().toISOString(), depth };

    // Save to history
    saveToHistory(topic, opts, depth);

    // Hide loading, show results
    document.getElementById('loading-state').style.display = 'none';
    renderResults(topic, parsed, opts);
    document.getElementById('results-area').style.display = 'block';

  } catch (error) {
    document.getElementById('loading-state').style.display = 'none';
    document.getElementById('empty-state').style.display = 'block';
    showToast('❌ Error: ' + error.message);
    console.error(error);
  }
}

// ===== RENDER RESULTS =====
function renderResults(topic, data, opts) {
  document.getElementById('results-topic').textContent = topic;
  document.getElementById('results-meta').textContent =
    `Generated ${new Date().toLocaleString()} · ${Object.keys(data).length} sections`;

  const tabsEl = document.getElementById('result-tabs');
  const panelsEl = document.getElementById('result-panels');
  tabsEl.innerHTML = '';
  panelsEl.innerHTML = '';

  const sections = [];
  if (opts.outline   && data.outline)    sections.push({ key: 'outline',    label: '📋 Outline' });
  if (opts.summary   && data.summary)    sections.push({ key: 'summary',    label: '📝 Summary' });
  if (opts.keypoints && data.keypoints)  sections.push({ key: 'keypoints',  label: '⚡ Key Points' });
  if (opts.citations && data.citations)  sections.push({ key: 'citations',  label: '📌 Citations' });
  if (opts.questions && data.questions)  sections.push({ key: 'questions',  label: '❓ Questions' });

  sections.forEach((sec, i) => {
    // Tab
    const tab = document.createElement('button');
    tab.className = 'result-tab' + (i === 0 ? ' active' : '');
    tab.textContent = sec.label;
    tab.onclick = () => switchResultTab(sec.key);
    tabsEl.appendChild(tab);

    // Panel
    const panel = document.createElement('div');
    panel.className = 'result-panel' + (i === 0 ? ' active' : '');
    panel.id = `panel-${sec.key}`;
    panel.innerHTML = buildPanel(sec.key, data[sec.key]);
    panelsEl.appendChild(panel);
  });
}

function switchResultTab(key) {
  document.querySelectorAll('.result-tab').forEach(t => t.classList.remove('active'));
  document.querySelectorAll('.result-panel').forEach(p => p.classList.remove('active'));
  document.querySelector(`[onclick="switchResultTab('${key}')"]`)?.classList.add('active');
  document.getElementById(`panel-${key}`)?.classList.add('active');
}

function buildPanel(key, data) {
  if (!data) return '<div class="panel-card"><p>No data available.</p></div>';

  switch (key) {
    case 'outline':
      if (!Array.isArray(data)) return '<div class="panel-card"><p>' + data + '</p></div>';
      return `<div class="panel-card">${data.map((section, i) => `
        <div class="outline-section">
          <h3>${i + 1}. ${section.title || section}</h3>
          ${section.subsections ? `<div class="outline-sub">${section.subsections.map(sub =>
            `<div class="outline-sub-item">${sub}</div>`
          ).join('')}</div>` : ''}
        </div>
      `).join('')}</div>`;

    case 'summary':
      const paras = typeof data === 'string' ? data.split('\n\n').filter(p => p.trim()) : [data];
      return `<div class="panel-card"><div class="summary-text">${paras.map(p =>
        `<p>${p}</p>`
      ).join('')}</div></div>`;

    case 'keypoints':
      if (!Array.isArray(data)) return '<div class="panel-card"><p>' + data + '</p></div>';
      return `<div class="keypoints-grid">${data.map(kp => `
        <div class="keypoint-card">
          <h4>${kp.title || '💡 Insight'}</h4>
          <p>${kp.point || kp}</p>
        </div>
      `).join('')}</div>`;

    case 'citations':
      if (!Array.isArray(data)) return '<div class="panel-card"><p>' + data + '</p></div>';
      return `<div class="panel-card">${data.map((cite, i) => `
        <div class="citation-item">
          <span class="citation-num">[${i + 1}]</span>${cite}
        </div>
      `).join('')}</div>`;

    case 'questions':
      if (!Array.isArray(data)) return '<div class="panel-card"><p>' + data + '</p></div>';
      return `<div class="panel-card">${data.map(q => `
        <div class="question-item" onclick="fillFollowup('${q.replace(/'/g, "\\'")}')">
          <span class="q-icon">❓</span>${q}
        </div>
      `).join('')}</div>`;

    default:
      return `<div class="panel-card"><p>${JSON.stringify(data)}</p></div>`;
  }
}

function fillFollowup(q) {
  document.getElementById('followup-input').value = q;
  document.getElementById('followup-input').focus();
  document.getElementById('followup-input').scrollIntoView({ behavior: 'smooth' });
}

// ===== FOLLOW UP =====
async function askFollowUp() {
  const question = document.getElementById('followup-input').value.trim();
  if (!question) return;

  const apiKey = getApiKey();
  if (!apiKey) { showToast('⚠️ Add API key in Settings'); return; }

  const answerEl = document.getElementById('followup-answer');
  answerEl.classList.add('visible');
  answerEl.textContent = '⏳ Thinking...';

  try {
    const prompt = `Research topic: "${currentTopic}"\n\nQuestion: ${question}\n\nProvide a clear, informative answer in 3-5 sentences.`;
    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent?key=${apiKey}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] })
      }
    );
    const data = await response.json();
    const text = data.candidates?.[0]?.content?.parts?.[0]?.text || 'No response.';
    answerEl.textContent = text;
  } catch (e) {
    answerEl.textContent = '❌ Error: ' + e.message;
  }
}

// ===== SAVE / HISTORY =====
function saveToHistory(topic, opts, depth) {
  const history = getHistory();
  history.unshift({ topic, opts, depth, timestamp: new Date().toISOString(), data: allContent });
  localStorage.setItem('researchai_history', JSON.stringify(history.slice(0, 20)));
}

function getHistory() {
  try { return JSON.parse(localStorage.getItem('researchai_history')) || []; }
  catch { return []; }
}

function renderHistory() {
  const list = document.getElementById('history-list');
  const history = getHistory();
  if (!history.length) {
    list.innerHTML = '<div class="empty-msg">📭 No research history yet. Start exploring!</div>';
    return;
  }
  list.innerHTML = history.map((item, i) => `
    <div class="history-item">
      <div>
        <div class="history-topic">${item.topic}</div>
        <div class="history-meta">${new Date(item.timestamp).toLocaleString()} · ${item.depth || 'standard'}</div>
      </div>
      <div class="history-actions">
        <button class="hist-btn" onclick="loadFromHistory(${i})">🔍 View</button>
        <button class="hist-btn" onclick="deleteHistory(${i})">🗑</button>
      </div>
    </div>
  `).join('');
}

function loadFromHistory(index) {
  const history = getHistory();
  const item = history[index];
  if (!item) return;
  currentTopic = item.topic;
  allContent = item.data;
  document.getElementById('search-input').value = item.topic;
  switchTab('research');
  document.getElementById('empty-state').style.display = 'none';
  renderResults(item.topic, item.data, item.opts || { outline:true, summary:true, keypoints:true, citations:true });
  document.getElementById('results-area').style.display = 'block';
}

function deleteHistory(index) {
  const history = getHistory();
  history.splice(index, 1);
  localStorage.setItem('researchai_history', JSON.stringify(history));
  renderHistory();
}

function clearHistory() {
  if (confirm('Clear all research history?')) {
    localStorage.removeItem('researchai_history');
    renderHistory();
  }
}

// ===== SAVED =====
function saveCurrentResearch() {
  if (!currentResearch && !allContent) { showToast('No research to save'); return; }
  const saved = getSaved();
  saved.unshift({
    topic: currentTopic,
    data: allContent,
    timestamp: new Date().toISOString()
  });
  localStorage.setItem('researchai_saved', JSON.stringify(saved.slice(0, 10)));
  showToast('🔖 Research saved!');
}

function getSaved() {
  try { return JSON.parse(localStorage.getItem('researchai_saved')) || []; }
  catch { return []; }
}

function renderSaved() {
  const list = document.getElementById('saved-list');
  const saved = getSaved();
  if (!saved.length) {
    list.innerHTML = '<div class="empty-msg">🔖 No saved research yet. Save your research to access it later!</div>';
    return;
  }
  list.innerHTML = saved.map((item, i) => `
    <div class="saved-item">
      <div>
        <div class="history-topic">${item.topic}</div>
        <div class="history-meta">Saved ${new Date(item.timestamp).toLocaleString()}</div>
      </div>
      <div class="history-actions">
        <button class="hist-btn" onclick="loadFromSaved(${i})">🔍 View</button>
        <button class="hist-btn" onclick="deleteSaved(${i})">🗑</button>
      </div>
    </div>
  `).join('');
}

function loadFromSaved(index) {
  const saved = getSaved();
  const item = saved[index];
  if (!item) return;
  currentTopic = item.topic;
  allContent = item.data;
  document.getElementById('search-input').value = item.topic;
  switchTab('research');
  document.getElementById('empty-state').style.display = 'none';
  renderResults(item.topic, item.data, { outline:true, summary:true, keypoints:true, citations:true, questions:true });
  document.getElementById('results-area').style.display = 'block';
}

function deleteSaved(index) {
  const saved = getSaved();
  saved.splice(index, 1);
  localStorage.setItem('researchai_saved', JSON.stringify(saved));
  renderSaved();
}

function clearSaved() {
  if (confirm('Clear all saved research?')) {
    localStorage.removeItem('researchai_saved');
    renderSaved();
  }
}

// ===== EXPORT & COPY =====
function copyAllContent() {
  if (!allContent || !Object.keys(allContent).length) { showToast('Nothing to copy'); return; }
  let text = `RESEARCH REPORT: ${currentTopic}\n`;
  text += `Generated: ${new Date().toLocaleString()}\n`;
  text += '='.repeat(60) + '\n\n';

  if (allContent.outline) {
    text += 'OUTLINE\n' + '-'.repeat(40) + '\n';
    allContent.outline.forEach((s, i) => {
      text += `${i+1}. ${s.title || s}\n`;
      if (s.subsections) s.subsections.forEach(sub => text += `   • ${sub}\n`);
    });
    text += '\n';
  }
  if (allContent.summary) {
    text += 'SUMMARY\n' + '-'.repeat(40) + '\n' + allContent.summary + '\n\n';
  }
  if (allContent.keypoints) {
    text += 'KEY POINTS\n' + '-'.repeat(40) + '\n';
    allContent.keypoints.forEach(k => text += `• ${k.title || ''}: ${k.point || k}\n`);
    text += '\n';
  }
  if (allContent.citations) {
    text += 'CITATIONS\n' + '-'.repeat(40) + '\n';
    allContent.citations.forEach((c, i) => text += `[${i+1}] ${c}\n`);
    text += '\n';
  }
  if (allContent.questions) {
    text += 'RESEARCH QUESTIONS\n' + '-'.repeat(40) + '\n';
    allContent.questions.forEach((q, i) => text += `${i+1}. ${q}\n`);
  }

  navigator.clipboard.writeText(text).then(() => showToast('📋 Copied to clipboard!'));
}

function exportToPDF() {
  if (!allContent || !Object.keys(allContent).length) { showToast('Nothing to export'); return; }

  const win = window.open('', '_blank');
  const html = `<!DOCTYPE html><html><head>
    <title>Research: ${currentTopic}</title>
    <style>
      body { font-family: Georgia, serif; max-width: 800px; margin: 40px auto; padding: 20px; color: #1a1a2e; line-height: 1.7; }
      h1 { font-size: 2rem; color: #0a3d62; border-bottom: 3px solid #0a3d62; padding-bottom: 10px; }
      h2 { font-size: 1.3rem; color: #0a3d62; margin-top: 32px; border-left: 4px solid #0a3d62; padding-left: 12px; }
      h3 { color: #1e5799; margin-top: 16px; }
      p { margin: 10px 0; }
      .meta { color: #666; font-size: 0.85rem; margin-bottom: 30px; }
      .citation { background: #f5f5f5; padding: 10px 14px; border-radius: 6px; margin: 6px 0; font-family: monospace; font-size: 0.82rem; }
      .keypoint { background: #e8f4fd; padding: 14px; border-radius: 8px; margin: 8px 0; border-left: 3px solid #2a9df4; }
      .keypoint strong { color: #0a3d62; }
      ul { padding-left: 20px; }
      li { margin: 6px 0; }
      .question { padding: 10px 14px; background: #f0faf0; border-radius: 6px; margin: 6px 0; }
      @media print { body { margin: 0; } }
    </style>
  </head><body>
    <h1>📚 ${currentTopic}</h1>
    <p class="meta">Research Report · Generated ${new Date().toLocaleString()}</p>
    ${allContent.outline ? `<h2>📋 Research Outline</h2>
      ${allContent.outline.map((s,i) => `<h3>${i+1}. ${s.title||s}</h3>
        ${s.subsections ? `<ul>${s.subsections.map(sub=>`<li>${sub}</li>`).join('')}</ul>` : ''}`).join('')}` : ''}
    ${allContent.summary ? `<h2>📝 Summary</h2><p>${allContent.summary.replace(/\n\n/g,'</p><p>')}</p>` : ''}
    ${allContent.keypoints ? `<h2>⚡ Key Points</h2>
      ${allContent.keypoints.map(k=>`<div class="keypoint"><strong>${k.title||'Insight'}:</strong> ${k.point||k}</div>`).join('')}` : ''}
    ${allContent.citations ? `<h2>📌 Citations</h2>
      ${allContent.citations.map((c,i)=>`<div class="citation">[${i+1}] ${c}</div>`).join('')}` : ''}
    ${allContent.questions ? `<h2>❓ Research Questions</h2>
      ${allContent.questions.map(q=>`<div class="question">❓ ${q}</div>`).join('')}` : ''}
  </body></html>`;

  win.document.write(html);
  win.document.close();
  setTimeout(() => win.print(), 500);
  showToast('📄 Opening PDF export...');
}

// ===== THEME =====
function setTheme(theme) {
  document.body.classList.toggle('light', theme === 'light');
}

// ===== TOAST =====
function showToast(msg) {
  const toast = document.getElementById('toast');
  toast.textContent = msg;
  toast.classList.add('show');
  setTimeout(() => toast.classList.remove('show'), 3000);
}
