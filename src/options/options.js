/**
 * Vibe Browser - Options JavaScript
 * Gère toute la configuration de l'extension
 */

// ============================================
// État
// ============================================

let currentSettings = {
  apiKey: '',
  model: 'mistral-tiny',
  maxTokens: 4096,
  streamingEnabled: true,
  additionalBlockedSites: [],
  autoConsent: false,
  allowSensitiveActions: false
};

let currentProfile = {
  nom: '',
  prénom: '',
  email: '',
  téléphone: '',
  adresse: ''
};

let templates = [];
let selectedFile = null;
let workflows = [];
// Importé dynamiquement dans init() (script classique, pas un module)
let isHighRiskAction = () => false;
let schedules = [];
let scheduleJournal = [];

// ============================================
// Éléments DOM
// ============================================

const elements = {
  // Navigation
  navItems: document.querySelectorAll('.nav-item'),
  sections: document.querySelectorAll('.options-section'),
  
  // Settings
  apiKey: document.getElementById('apiKey'),
  toggleApiKey: document.getElementById('toggleApiKey'),
  model: document.getElementById('model'),
  maxTokens: document.getElementById('maxTokens'),
  streamingEnabled: document.getElementById('streamingEnabled'),
  theme: document.getElementById('theme'),
  testConnectionBtn: document.getElementById('testConnectionBtn'),
  connectionStatus: document.getElementById('connectionStatus'),
  
  // Profile
  profileNom: document.getElementById('profileNom'),
  profilePrenom: document.getElementById('profilePrenom'),
  profileEmail: document.getElementById('profileEmail'),
  profileTelephone: document.getElementById('profileTelephone'),
  profileAdresse: document.getElementById('profileAdresse'),
  saveProfileBtn: document.getElementById('saveProfileBtn'),
  clearProfileBtn: document.getElementById('clearProfileBtn'),
  
  // Templates
  templatesList: document.getElementById('templatesList'),
  templateFileInput: document.getElementById('templateFileInput'),
  importTemplateBtn: document.getElementById('importTemplateBtn'),
  addTemplateBtn: document.getElementById('addTemplateBtn'),
  fileName: document.getElementById('fileName'),
  
  // Blocked
  blockedList: document.getElementById('blockedList'),
  newBlockedSite: document.getElementById('newBlockedSite'),
  addBlockedSiteBtn: document.getElementById('addBlockedSiteBtn'),
  
  // Security
  autoConsent: document.getElementById('autoConsent'),
  allowSensitiveActions: document.getElementById('allowSensitiveActions'),
  clearAllDataBtn: document.getElementById('clearAllDataBtn'),
  
  // Global
  saveBtn: document.getElementById('saveBtn')
};

// ============================================
// Initialisation
// ============================================

// Rubrique « À propos » : les informations viennent de AppInfo.json (convention du projet)
async function loadAbout() {
  const info = await fetch(chrome.runtime.getURL('AppInfo.json')).then(r => r.json());
  const set = (id, value) => { document.getElementById(id).textContent = value ?? ''; };
  set('aboutName', info.name);
  set('aboutDescription', info.description);
  set('aboutVersion', info.version);
  set('aboutCompany', info.company);
  set('aboutDeveloper', info.developer);
  set('aboutCopyright', info.copyright);
  const site = document.getElementById('aboutWebsite');
  site.textContent = info.website ?? '';
  site.href = info.website ?? '#';

  const log = document.getElementById('aboutChangelog');
  for (const entry of info.changelog ?? []) {
    const block = document.createElement('div');
    const title = document.createElement('p');
    const strong = document.createElement('strong');
    strong.textContent = `${entry.version} · ${entry.date}`;
    title.appendChild(strong);
    const list = document.createElement('ul');
    for (const change of entry.changes ?? []) {
      const li = document.createElement('li');
      li.textContent = change;
      list.appendChild(li);
    }
    block.append(title, list);
    log.appendChild(block);
  }
}

async function init() {
  // Screening S13 réutilisé pour la confirmation des workflows à haut risque
  try {
    const guard = await import('../../shared/prompt-guard.js');
    isHighRiskAction = guard.isHighRiskAction;
  } catch { /* repli : pas de détection de haut risque */ }

  // Charger les réglages
  await loadSettings();
  loadAbout().catch(() => { /* la rubrique reste vide si le fichier manque */ });

  // Charger le profil
  await loadProfile();
  
  // Charger les modèles
  await loadTemplates();

  // F11 : charger les workflows
  await loadWorkflows();

  // F12 : charger les planifications
  await loadSchedules();

  // F13 : stratégies administrateur éventuelles
  try {
    const { policies } = await chrome.runtime.sendMessage({ type: 'ADMIN_POLICIES_GET' });
    if (policies?.lockSettings) {
      document.getElementById('saveBtn').disabled = true;
      showConnectionStatus('Réglages verrouillés par la stratégie administrateur (F13).', 'warning');
    } else if (policies?.blockedSites?.length || policies?.allowedSites?.length) {
      showConnectionStatus('Des stratégies administrateur sont actives sur ce navigateur (F13).', 'warning');
    }
  } catch { /* pas de politique déployée */ }
  
  
  // Charger les sites bloqués
  await loadBlockedSites();
  
  // Configurer les écouteurs
  setupEventListeners();
  
  // Mettre à jour l'interface
  updateUI();
}

// ============================================
// Chargement des données
// ============================================

async function loadSettings() {
  const response = await chrome.runtime.sendMessage({ type: 'GET_SETTINGS' });
  
  if (response.error) {
    console.error('Error loading settings:', response.error);
    return;
  }
  
  currentSettings = {
    apiKey: response.settings.apiKey || '',
    model: response.settings.model || 'mistral-tiny',
    maxTokens: response.settings.maxTokens || 4096,
    streamingEnabled: response.settings.streamingEnabled !== false,
    additionalBlockedSites: response.settings.additionalBlockedSites || [],
    autoConsent: response.settings.autoConsent || false,
    allowSensitiveActions: response.settings.allowSensitiveActions || false
  };
  
  updateSettingsUI();
}

async function loadProfile() {
  const response = await chrome.runtime.sendMessage({ type: 'GET_PROFILE' });
  
  if (response.error) {
    console.error('Error loading profile:', response.error);
    return;
  }
  
  currentProfile = response.profile || {
    nom: '',
    prénom: '',
    email: '',
    téléphone: '',
    adresse: ''
  };
  
  updateProfileUI();
}

async function loadTemplates() {
  const response = await chrome.runtime.sendMessage({ type: 'GET_TEMPLATES' });
  
  if (response.error) {
    console.error('Error loading templates:', response.error);
    return;
  }
  
  templates = response.templates || [];
  renderTemplates();
}

async function loadBlockedSites() {
  renderBlockedSites();
}

// ============================================
// Mise à jour de l'interface
// ============================================

function updateSettingsUI() {
  elements.apiKey.value = currentSettings.apiKey;
  elements.model.value = currentSettings.model;
  elements.maxTokens.value = currentSettings.maxTokens;
  elements.streamingEnabled.checked = currentSettings.streamingEnabled;
  elements.autoConsent.checked = currentSettings.autoConsent;
  elements.allowSensitiveActions.checked = currentSettings.allowSensitiveActions;
}

function updateProfileUI() {
  elements.profileNom.value = currentProfile.nom || '';
  elements.profilePrenom.value = currentProfile.prénom || '';
  elements.profileEmail.value = currentProfile.email || '';
  elements.profileTelephone.value = currentProfile.téléphone || '';
  elements.profileAdresse.value = currentProfile.adresse || '';
}

function updateUI() {
  updateSettingsUI();
  updateProfileUI();
}

// ============================================
// Rendu des listes
// ============================================

function renderTemplates() {
  if (templates.length === 0) {
    elements.templatesList.innerHTML = '<p class="empty-state">Aucun modèle importé</p>';
    return;
  }
  
  elements.templatesList.innerHTML = templates.map(template => `
    <div class="template-item" data-id="${template.id}">
      <span class="template-name">${escapeHtml(template.name || 'Modèle sans nom')}</span>
      <div class="template-actions">
        <button class="btn-action-template use" data-id="${template.id}" title="Utiliser">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <polyline points="20,6 9,17 4,12"/>
          </svg>
        </button>
        <button class="btn-action-template delete" data-id="${template.id}" title="Supprimer">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <polyline points="3,6 5,6 21,6"/>
            <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>
          </svg>
        </button>
      </div>
    </div>
  `).join('');
  
  // Ajouter les écouteurs
  document.querySelectorAll('.btn-action-template.delete').forEach(btn => {
    btn.addEventListener('click', (e) => {
      const id = e.currentTarget.getAttribute('data-id');
      deleteTemplate(id);
    });
  });
}

function renderBlockedSites() {
  if (currentSettings.additionalBlockedSites.length === 0) {
    elements.blockedList.innerHTML = '<p class="empty-state">Aucun site bloqué additionnel</p>';
    return;
  }
  
  elements.blockedList.innerHTML = currentSettings.additionalBlockedSites.map(site => `
    <div class="blocked-item" data-site="${escapeHtml(site)}">
      <span class="blocked-site">${escapeHtml(site)}</span>
      <div class="blocked-actions">
        <button class="btn-action-blocked delete" data-site="${escapeHtml(site)}" title="Supprimer">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <polyline points="3,6 5,6 21,6"/>
            <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>
          </svg>
        </button>
      </div>
    </div>
  `).join('');
  
  // Ajouter les écouteurs
  document.querySelectorAll('.btn-action-blocked.delete').forEach(btn => {
    btn.addEventListener('click', (e) => {
      const site = e.currentTarget.getAttribute('data-site');
      removeBlockedSite(site);
    });
  });
}

// ============================================
// Workflows (F11, S7 amendée)
// ============================================

async function loadWorkflows() {
  const response = await chrome.runtime.sendMessage({ type: 'WORKFLOW_LIST' });
  workflows = response?.workflows || [];
  renderWorkflows();
  renderScheduleWorkflowSelect();
}

function renderWorkflows() {
  const list = document.getElementById('workflowsList');
  if (!list) return;
  if (workflows.length === 0) {
    list.innerHTML = '<p class="empty-state">Aucun workflow enregistré. Enregistrez-en un depuis le panneau de chat (bouton ●).</p>';
    return;
  }
  list.innerHTML = workflows.map((w) => `
    <div class="template-item" data-id="${w.id}">
      <span class="template-name">${escapeHtml(w.name)}
        <span class="subtle"> — ${w.steps.length} étape(s) · ${w.approved ? 'approuvé' : 'en attente d\'approbation'}${w.readOnly ? ' · lecture seule' : ''}</span>
      </span>
      <div class="template-actions">
        <button class="btn-action-template approve" data-id="${w.id}" title="${w.approved ? 'Réapprouver' : 'Approuver'}">✓</button>
        <button class="btn-action-template run" data-id="${w.id}" title="Exécuter maintenant">▶</button>
        <button class="btn-action-template rename" data-id="${w.id}" title="Renommer">✎</button>
        <button class="btn-action-template delete" data-id="${w.id}" title="Supprimer">✕</button>
      </div>
    </div>
  `).join('');

  list.querySelectorAll('.btn-action-template.approve').forEach((btn) => {
    btn.addEventListener('click', () => approveWorkflowById(btn.getAttribute('data-id')));
  });
  list.querySelectorAll('.btn-action-template.run').forEach((btn) => {
    btn.addEventListener('click', () => runWorkflowById(btn.getAttribute('data-id')));
  });
  list.querySelectorAll('.btn-action-template.rename').forEach((btn) => {
    btn.addEventListener('click', () => renameWorkflowById(btn.getAttribute('data-id')));
  });
  list.querySelectorAll('.btn-action-template.delete').forEach((btn) => {
    btn.addEventListener('click', () => deleteWorkflowById(btn.getAttribute('data-id')));
  });
}

async function approveWorkflowById(id) {
  await chrome.runtime.sendMessage({ type: 'WORKFLOW_APPROVE', id });
  await loadWorkflows();
  showConnectionStatus('Workflow approuvé : il peut s\'exécuter sans confirmation à chaque étape (screening S13 actif).', 'success');
}

async function runWorkflowById(id) {
  const wf = workflows.find((w) => w.id === id);
  if (!wf) return;
  // S7 : les workflows à haut risque exigent une confirmation explicite à chaque exécution
  let confirmHighRisk = false;
  if (wf.steps.some((s) => isHighRiskAction(s))) {
    confirmHighRisk = confirm(`Le workflow « ${wf.name} » contient une action à haut risque (achat, paiement, suppression ou envoi).\n\nConfirmez-vous son exécution explicite ?`);
    if (!confirmHighRisk) return;
  }
  const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
  const response = await chrome.runtime.sendMessage({
    type: 'WORKFLOW_RUN',
    id,
    tabId: tabs[0]?.id,
    confirmHighRisk,
  });
  if (response?.success) {
    const results = response.results || [];
    showConnectionStatus(`Workflow terminé : ${results.filter((r) => r.success).length}/${results.length} étapes réussies.`, 'success');
  } else {
    showConnectionStatus(response?.error || 'Exécution impossible', 'error');
  }
}

async function renameWorkflowById(id) {
  const wf = workflows.find((w) => w.id === id);
  if (!wf) return;
  const name = prompt('Nouveau nom du workflow :', wf.name);
  if (!name || !name.trim()) return;
  await chrome.runtime.sendMessage({ type: 'WORKFLOW_RENAME', id, name: name.trim() });
  await loadWorkflows();
}

async function deleteWorkflowById(id) {
  if (!confirm('Supprimer ce workflow ?')) return;
  await chrome.runtime.sendMessage({ type: 'WORKFLOW_DELETE', id });
  await loadWorkflows();
  showConnectionStatus('Workflow supprimé', 'success');
}

// ============================================
// Tâches planifiées (F12, S14)
// ============================================

async function loadSchedules() {
  const [schedResponse, journalResponse] = await Promise.all([
    chrome.runtime.sendMessage({ type: 'SCHEDULE_LIST' }),
    chrome.runtime.sendMessage({ type: 'SCHEDULE_JOURNAL' }),
  ]);
  schedules = schedResponse?.schedules || [];
  scheduleJournal = journalResponse?.journal || [];
  renderSchedules();
  renderScheduleJournal();
  renderScheduleWorkflowSelect();
}

function renderScheduleWorkflowSelect() {
  const select = document.getElementById('scheduleWorkflow');
  if (!select) return;
  const approved = workflows.filter((w) => w.approved);
  select.innerHTML = approved.length === 0
    ? '<option value="">Aucun workflow approuvé</option>'
    : approved.map((w) => `<option value="${w.id}">${escapeHtml(w.name)}</option>`).join('');
}

function renderSchedules() {
  const list = document.getElementById('schedulesList');
  if (!list) return;
  if (schedules.length === 0) {
    list.innerHTML = '<p class="empty-state">Aucune tâche planifiée</p>';
    return;
  }
  const labels = { daily: 'chaque jour', weekly: 'chaque semaine', monthly: 'chaque mois' };
  list.innerHTML = schedules.map((s) => `
    <div class="template-item" data-id="${s.id}">
      <span class="template-name">${escapeHtml(s.workflowName)}
        <span class="subtle"> — ${labels[s.interval] || s.interval} · ${s.enabled ? 'active' : 'en pause'}${s.lastRun ? ` · dernier passage : ${new Date(s.lastRun).toLocaleString('fr-FR')}` : ''}</span>
      </span>
      <div class="template-actions">
        <button class="btn-action-template toggle" data-id="${s.id}" data-enabled="${s.enabled}" title="${s.enabled ? 'Mettre en pause' : 'Activer'}">${s.enabled ? 'II' : '▶'}</button>
        <button class="btn-action-template run" data-id="${s.id}" title="Exécuter maintenant">▶</button>
        <button class="btn-action-template delete" data-id="${s.id}" title="Supprimer">✕</button>
      </div>
    </div>
  `).join('');

  list.querySelectorAll('.btn-action-template.toggle').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = btn.getAttribute('data-id');
      const enabled = btn.getAttribute('data-enabled') !== 'true';
      await chrome.runtime.sendMessage({ type: 'SCHEDULE_TOGGLE', id, enabled });
      await loadSchedules();
    });
  });
  list.querySelectorAll('.btn-action-template.run').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
      const response = await chrome.runtime.sendMessage({ type: 'SCHEDULE_RUN_NOW', id: btn.getAttribute('data-id'), tabId: tabs[0]?.id });
      showConnectionStatus(response?.success ? 'Exécution terminée.' : (response?.error || 'Échec de l\'exécution'), response?.success ? 'success' : 'error');
      await loadSchedules();
    });
  });
  list.querySelectorAll('.btn-action-template.delete').forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (!confirm('Supprimer cette planification ?')) return;
      await chrome.runtime.sendMessage({ type: 'SCHEDULE_DELETE', id: btn.getAttribute('data-id') });
      await loadSchedules();
    });
  });
}

function renderScheduleJournal() {
  const list = document.getElementById('scheduleJournal');
  if (!list) return;
  if (scheduleJournal.length === 0) {
    list.innerHTML = '<p class="empty-state">Aucune exécution</p>';
    return;
  }
  list.innerHTML = scheduleJournal.slice(0, 20).map((e) => `
    <div class="template-item">
      <span class="template-name">
        <span class="subtle">${new Date(e.timestamp).toLocaleString('fr-FR')} · ${e.status === 'success' ? 'succès' : `échec : ${escapeHtml(e.error || '')}`}</span>
      </span>
    </div>
  `).join('');
}

async function addSchedule() {
  const workflowId = document.getElementById('scheduleWorkflow').value;
  const interval = document.getElementById('scheduleInterval').value;
  if (!workflowId) {
    showConnectionStatus('Aucun workflow approuvé à planifier. Approuvez d\'abord un workflow dans l\'onglet Workflows.', 'warning');
    return;
  }
  const response = await chrome.runtime.sendMessage({ type: 'SCHEDULE_SAVE', workflowId, interval });
  if (response?.success) {
    showConnectionStatus('Tâche planifiée. Elle s\'exécutera uniquement lorsque le navigateur est ouvert.', 'success');
    await loadSchedules();
  } else {
    showConnectionStatus(response?.error || 'Planification impossible', 'error');
  }
}

// ============================================
// Navigation
// ============================================

function setupNavigation() {
  elements.navItems.forEach(navItem => {
    navItem.addEventListener('click', () => {
      // Retirer la classe active des autres
      elements.navItems.forEach(item => item.classList.remove('active'));
      elements.sections.forEach(section => section.classList.remove('active'));
      
      // Ajouter la classe active
      navItem.classList.add('active');
      const sectionId = navItem.getAttribute('data-section') + 'Section';
      document.getElementById(sectionId).classList.add('active');
      
      // Sauvegarder la section active
      chrome.storage.local.set({ activeOptionsSection: sectionId });
    });
  });
  
  // Charger la section active
  chrome.storage.local.get(['activeOptionsSection'], (result) => {
    if (result.activeOptionsSection) {
      const navItem = document.querySelector(`[data-section="${result.activeOptionsSection.replace('Section', '')}"]`);
      if (navItem) {
        elements.navItems.forEach(item => item.classList.remove('active'));
        elements.sections.forEach(section => section.classList.remove('active'));
        navItem.classList.add('active');
        document.getElementById(result.activeOptionsSection).classList.add('active');
      }
    }
  });
}

// ============================================
// Paramètres API
// ============================================

function setupSettings() {
  // Toggle visibilité clé API
  elements.toggleApiKey.addEventListener('click', () => {
    const type = elements.apiKey.type === 'password' ? 'text' : 'password';
    elements.apiKey.type = type;
    elements.toggleApiKey.innerHTML = type === 'password' ? `
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
        <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/>
        <circle cx="12" cy="12" r="3"/>
      </svg>
    ` : `
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
        <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"/>
        <line x1="1" y1="1" x2="23" y2="23"/>
      </svg>
    `;
  });
  
  // Thème du panneau : enregistré tout de suite, appliqué en direct par le panneau
  chrome.storage.local.get('theme').then(({ theme }) => {
    elements.theme.value = theme || 'auto';
  });
  // Moteur (prototype) : « api » par défaut, « local » = Vibe via l'hôte natif
  const engineSelect = document.getElementById('engine');
  chrome.storage.local.get('engine').then(({ engine }) => {
    engineSelect.value = engine || 'api';
  });

  // Test de connexion
  elements.testConnectionBtn.addEventListener('click', testConnection);

  // Rien n'est enregistré avant « Enregistrer » : « Annuler » doit pouvoir tout défaire
}

async function testConnection() {
  const apiKey = elements.apiKey.value;
  
  if (!apiKey) {
    showConnectionStatus('Veuillez entrer une clé API', 'error');
    return;
  }
  
  elements.testConnectionBtn.disabled = true;
  elements.testConnectionBtn.textContent = 'Test en cours...';
  
  try {
    const response = await chrome.runtime.sendMessage({
      type: 'VALIDATE_API_KEY',
      apiKey: apiKey
    });
    
    if (response.valid) {
      showConnectionStatus('Connexion réussie ! Cliquez sur Enregistrer pour garder cette clé.', 'success');
      currentSettings.apiKey = apiKey;
    } else {
      showConnectionStatus('Clé API invalide', 'error');
    }
  } catch (error) {
    showConnectionStatus(`Erreur: ${error.message}`, 'error');
  } finally {
    setTimeout(() => {
      elements.testConnectionBtn.disabled = false;
      elements.testConnectionBtn.innerHTML = `
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/>
          <polyline points="3.27 6.96 12 12.01 20.73 6.96"/>
          <line x1="12" y1="22.08" x2="12" y2="12"/>
        </svg>
        Tester la connexion
      `;
    }, 1000);
  }
}

function showConnectionStatus(message, type) {
  elements.connectionStatus.textContent = message;
  elements.connectionStatus.className = `connection-status ${type}`;
}

// ============================================
// Profil
// ============================================

function setupProfile() {
  // Sauvegarde du profil
  elements.saveProfileBtn.addEventListener('click', saveProfile);
  
  // Effacer le profil
  elements.clearProfileBtn.addEventListener('click', () => {
    if (confirm('Voulez-vous vraiment effacer votre profil ? Cette action est irréversible.')) {
      currentProfile = {
        nom: '',
        prénom: '',
        email: '',
        téléphone: '',
        adresse: ''
      };
      updateProfileUI();
      chrome.runtime.sendMessage({ type: 'SAVE_PROFILE', profile: currentProfile });
      showConnectionStatus('Profil effacé', 'success');
    }
  });
}

function saveProfile() {
  currentProfile = {
    nom: elements.profileNom.value.trim(),
    prénom: elements.profilePrenom.value.trim(),
    email: elements.profileEmail.value.trim(),
    téléphone: elements.profileTelephone.value.trim(),
    adresse: elements.profileAdresse.value.trim()
  };
  
  chrome.runtime.sendMessage({ type: 'SAVE_PROFILE', profile: currentProfile }, (response) => {
    if (response.error) {
      showConnectionStatus(`Erreur: ${response.error}`, 'error');
    } else {
      showConnectionStatus('Profil sauvegardé', 'success');
    }
  });
}

// ============================================
// Modèles
// ============================================

function setupTemplates() {
  // Importer un fichier
  elements.importTemplateBtn.addEventListener('click', () => {
    elements.templateFileInput.click();
  });
  
  elements.templateFileInput.addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (file) {
      selectedFile = file;
      elements.fileName.textContent = file.name;
      elements.addTemplateBtn.disabled = false;
    }
  });
  
  // Ajouter le modèle
  elements.addTemplateBtn.addEventListener('click', addTemplate);
}

async function addTemplate() {
  if (!selectedFile) return;
  
  try {
    const content = await readFile(selectedFile);
    
    // Demander le nom du modèle
    const name = prompt('Entrez un nom pour ce modèle:', selectedFile.name);
    if (!name) return;
    
    const template = {
      id: Date.now().toString(),
      name: name.trim(),
      content: content,
      createdAt: new Date().toISOString()
    };
    
    // Sauvegarder via le service worker
    await chrome.runtime.sendMessage({ type: 'SAVE_TEMPLATE', template });
    
    // Mettre à jour la liste
    templates.push(template);
    renderTemplates();
    
    // Réinitialiser
    selectedFile = null;
    elements.templateFileInput.value = '';
    elements.fileName.textContent = 'Aucun fichier sélectionné';
    elements.addTemplateBtn.disabled = true;
    
    showConnectionStatus('Modèle ajouté avec succès !', 'success');
  } catch (error) {
    showConnectionStatus(`Erreur: ${error.message}`, 'error');
  }
}

async function deleteTemplate(id) {
  if (!confirm('Voulez-vous vraiment supprimer ce modèle ?')) return;
  
  try {
    await chrome.runtime.sendMessage({ type: 'DELETE_TEMPLATE', id });
    templates = templates.filter(t => t.id !== id);
    renderTemplates();
    showConnectionStatus('Modèle supprimé', 'success');
  } catch (error) {
    showConnectionStatus(`Erreur: ${error.message}`, 'error');
  }
}

function readFile(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsText(file);
  });
}

// ============================================
// Sites bloqués
// ============================================

function setupBlockedSites() {
  elements.addBlockedSiteBtn.addEventListener('click', addBlockedSite);
  
  elements.newBlockedSite.addEventListener('keypress', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      addBlockedSite();
    }
  });
}

function addBlockedSite() {
  const site = elements.newBlockedSite.value.trim();
  
  if (!site) return;
  
  if (currentSettings.additionalBlockedSites.includes(site)) {
    showConnectionStatus('Ce site est déjà dans la liste', 'warning');
    return;
  }
  
  currentSettings.additionalBlockedSites.push(site);
  chrome.storage.local.set({
    additionalBlockedSites: currentSettings.additionalBlockedSites
  });
  
  elements.newBlockedSite.value = '';
  renderBlockedSites();
  showConnectionStatus('Site ajouté aux sites bloqués', 'success');
}

function removeBlockedSite(site) {
  currentSettings.additionalBlockedSites = currentSettings.additionalBlockedSites.filter(s => s !== site);
  chrome.storage.local.set({
    additionalBlockedSites: currentSettings.additionalBlockedSites
  });
  
  renderBlockedSites();
  showConnectionStatus('Site retiré des sites bloqués', 'success');
}

// ============================================
// Sécurité
// ============================================

function setupSecurity() {
  // Auto consent
  // Enregistrés seulement par « Enregistrer » (voir setupGlobalSave)
  elements.autoConsent.addEventListener('change', () => {
    currentSettings.autoConsent = elements.autoConsent.checked;
  });

  // Allow sensitive actions
  elements.allowSensitiveActions.addEventListener('change', () => {
    currentSettings.allowSensitiveActions = elements.allowSensitiveActions.checked;
  });
  
  // Clear all data
  elements.clearAllDataBtn.addEventListener('click', () => {
    if (confirm('Voulez-vous EFFACER TOUTES LES DONNÉES ? Cette action est IRRÉVERSIBLE et supprimera :\n\n- Votre clé API\n- Votre profil\n- Vos modèles\n- Vos sites bloqués additionnels\n- Vos préférences')) {
      clearAllData();
    }
  });
}

async function clearAllData() {
  try {
    // Effacer toutes les données
    await chrome.storage.local.clear();
    
    // Effacer les modèles (IndexedDB)
    // Le service worker gère ça
    await chrome.runtime.sendMessage({ type: 'CLEAR_ALL_TEMPLATES' });
    
    // Réinitialiser l'état
    currentSettings = {
      apiKey: '',
      model: 'mistral-tiny',
      maxTokens: 4096,
      streamingEnabled: true,
      additionalBlockedSites: [],
      autoConsent: false,
      allowSensitiveActions: false
    };
    
    currentProfile = {
      nom: '',
      prénom: '',
      email: '',
      téléphone: '',
      adresse: ''
    };
    
    templates = [];
    
    // Mettre à jour l'UI
    updateUI();
    renderTemplates();
    renderBlockedSites();
    
    showConnectionStatus('Toutes les données ont été effacées', 'success');
  } catch (error) {
    showConnectionStatus(`Erreur: ${error.message}`, 'error');
  }
}

// ============================================
// Sauvegarde globale
// ============================================

// Dans la modale du volet, la page est une iframe : on demande au volet de la fermer
function closeEmbedded() {
  if (window.parent !== window) {
    window.parent.postMessage({ type: 'vibe-settings-close' }, location.origin);
  }
}

function setupGlobalSave() {
  elements.saveBtn.addEventListener('click', () => {
    // Sauvegarder les paramètres
    currentSettings.apiKey = elements.apiKey.value;
    currentSettings.model = elements.model.value;
    currentSettings.maxTokens = Math.max(1, Math.min(32768, parseInt(elements.maxTokens.value) || 4096));
    currentSettings.streamingEnabled = elements.streamingEnabled.checked;
    currentSettings.autoConsent = elements.autoConsent.checked;
    currentSettings.allowSensitiveActions = elements.allowSensitiveActions.checked;

    chrome.storage.local.set({
      apiKey: currentSettings.apiKey,
      model: currentSettings.model,
      maxTokens: currentSettings.maxTokens,
      streamingEnabled: currentSettings.streamingEnabled,
      autoConsent: currentSettings.autoConsent,
      allowSensitiveActions: currentSettings.allowSensitiveActions,
      additionalBlockedSites: currentSettings.additionalBlockedSites,
      theme: elements.theme.value,
      engine: document.getElementById('engine').value
    });

    // Sauvegarder le profil
    saveProfile();

    closeEmbedded();
    showConnectionStatus('Paramètres sauvegardés !', 'success');
  });

  // Annuler : on repart de ce qui est enregistré, sans rien garder
  document.getElementById('cancelBtn').addEventListener('click', () => {
    closeEmbedded();
    location.reload();
  });
}

// ============================================
// Écouteurs d'événements
// ============================================

function setupEventListeners() {
  setupNavigation();
  setupSettings();
  setupProfile();
  setupTemplates();
  setupBlockedSites();
  setupSecurity();
  setupGlobalSave();
  document.getElementById('addScheduleBtn').addEventListener('click', addSchedule);
}

// ============================================
// Utilitaires
// ============================================

function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

// ============================================
// Initialisation au chargement
// ============================================

document.addEventListener('DOMContentLoaded', init);
