/**
 * Vibe Browser - Sidebar JavaScript
 * Gère l'interface du panneau latéral de chat
 */

// ============================================
// État
// ============================================

let chatPort = null;
let conversationHistory = [];
let isWaitingForResponse = false;
// Texte brut accumulé pendant le streaming (null hors réponse en cours),
// pour re-rendre le markdown complet à la fin.
let pendingRawText = null;
// Chat noir : minuteur de rendormissement après la frappe, décor de patrouille.
let catIdleMs = 2500;
let catIdleTimer = null;
let catScenery = null;
let catGlideTimer = null;
let catActivity = null;
let catProp = null;
let responseTimer = null;
let pixelCat = null;
let pixelCatHost = null;
let pixelCatState = 'asleep';
let currentTabId = null;
let currentConversationId = null;
// Documents de contexte joints aux messages : { name, text }
let contextDocs = [];
let currentPermissionId = null;
let questionChoice = null;
let autoScroll = true;
const MAX_DOC_CHARS = 20000;

function renderContextChips() {
  elements.contextChips.hidden = contextDocs.length === 0;
  elements.contextChips.innerHTML = '';
  contextDocs.forEach((doc, i) => {
    const chip = document.createElement('span');
    chip.className = 'context-chip';
    chip.textContent = doc.name;
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'btn-tiny';
    remove.textContent = '×';
    remove.setAttribute('aria-label', `Retirer ${doc.name}`);
    remove.addEventListener('click', () => {
      contextDocs.splice(i, 1);
      renderContextChips();
    });
    chip.appendChild(remove);
    elements.contextChips.appendChild(chip);
  });
}

// Dictée : enregistrement du micro, transcription par Mistral (Voxtral), texte inséré pour relecture
let recorder = null;
let recordedChunks = [];

// Insère le texte dicté dans la zone de saisie, pour relecture
function insertDictatedText(text) {
  elements.messageInput.value = (elements.messageInput.value ? elements.messageInput.value + ' ' : '') + text.trim();
  resizeInput();
  enableInput(true);
  elements.messageInput.focus();
}

// Ouvre la page d'autorisation du micro (demande posée dans un onglet de l'extension)
function openMicPermissionPage() {
  chrome.tabs.create({ url: chrome.runtime.getURL('src/permission/micro.html') });
  showErrorMessage("Le micro n'est pas autorisé. Un onglet s'est ouvert : cliquez sur « Autoriser le micro », puis réessayez la dictée.");
}

// Sans clé Mistral : reconnaissance vocale du navigateur (Google, via Chrome ou Brave).
// Mode continu + résultats provisoires : les pauses ne coupent plus la dictée et le
// texte s'affiche au fur et à mesure. Si le navigateur termine quand même la session
// (silence long), on relance tant que l'utilisateur n'a pas appuyé sur le micro.
let speechRec = null;
let dictationActive = false;
let dictationPrefix = '';
let dictationCommitted = '';
let dictationSessionFinals = '';
let dictationInterim = '';

function renderDictation() {
  const parts = [dictationPrefix, dictationCommitted, dictationSessionFinals, dictationInterim]
    .map((part) => part.trim())
    .filter(Boolean);
  elements.messageInput.value = parts.join(' ');
  resizeInput();
}

/** Consolide l'acquis de la session en cours (finals + provisoire) avant relance ou arrêt. */
function commitDictationSession() {
  const acquired = [dictationSessionFinals.trim(), dictationInterim.trim()].filter(Boolean).join(' ');
  if (acquired) {
    dictationCommitted = [dictationCommitted.trim(), acquired].filter(Boolean).join(' ');
  }
  dictationSessionFinals = '';
  dictationInterim = '';
  renderDictation();
}

async function startBrowserDictation() {
  const Rec = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!Rec) {
    showErrorMessage('Dictée indisponible : ce navigateur ne propose pas la reconnaissance vocale.');
    return;
  }
  // Sans autorisation accordée à l'extension, la reconnaissance échoue : on demande d'abord l'accès
  const state = await navigator.permissions.query({ name: 'microphone' }).then(p => p.state).catch(() => 'prompt');
  if (state !== 'granted') {
    openMicPermissionPage();
    return;
  }
  const rec = new Rec();
  rec.lang = 'fr-FR';
  rec.continuous = true;
  rec.interimResults = true;
  rec.maxAlternatives = 1;
  dictationPrefix = elements.messageInput.value;
  dictationCommitted = '';
  dictationSessionFinals = '';
  dictationInterim = '';
  dictationActive = true;
  rec.onresult = (e) => {
    // Reconstruction complète de la session : idempotent, jamais de duplication.
    let finals = '';
    let interim = '';
    for (let i = 0; i < e.results.length; i++) {
      const result = e.results[i];
      const transcript = (result[0]?.transcript ?? '').trim();
      if (!transcript) continue;
      if (result.isFinal) finals += (finals ? ' ' : '') + transcript;
      else interim += (interim ? ' ' : '') + transcript;
    }
    dictationSessionFinals = finals;
    dictationInterim = interim;
    renderDictation();
  };
  rec.onerror = (e) => {
    if (e.error === 'not-allowed' || e.error === 'service-not-allowed') {
      dictationActive = false;
      openMicPermissionPage();
    } else if (e.error !== 'aborted' && e.error !== 'no-speech') {
      showErrorMessage(`Dictée du navigateur : ${e.error}.`);
    }
  };
  rec.onend = () => {
    commitDictationSession();
    // Temporisation : tant que l'utilisateur n'a pas arrêté, on relance.
    if (dictationActive && speechRec === rec) {
      try {
        rec.start();
        return;
      } catch {
        // Relance impossible : on termine proprement ci-dessous.
      }
    }
    speechRec = null;
    dictationActive = false;
    document.getElementById('micBtn').classList.remove('recording');
  };
  speechRec = rec;
  rec.start();
  document.getElementById('micBtn').classList.add('recording');
}

async function toggleDictation() {
  if (speechRec) {
    dictationActive = false;
    speechRec.stop();
    return;
  }
  if (recorder) {
    recorder.stop();
    return;
  }
  // Pas de clé Mistral : Voxtral est indisponible, on passe par le navigateur
  const { settings } = await chrome.runtime.sendMessage({ type: 'GET_SETTINGS' });
  if (!settings?.apiKey) {
    startBrowserDictation();
    return;
  }
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  } catch {
    // Le panneau ne peut pas afficher la demande du micro : on l'ouvre dans un onglet dédié
    chrome.tabs.create({ url: chrome.runtime.getURL('src/permission/micro.html') });
    showErrorMessage("Micro non autorisé. Un onglet s'est ouvert : acceptez le micro, puis réessayez la dictée.");
    return;
  }
  recordedChunks = [];
  recorder = new MediaRecorder(stream);
  recorder.ondataavailable = (e) => { if (e.data.size) recordedChunks.push(e.data); };
  recorder.onstop = async () => {
    stream.getTracks().forEach(t => t.stop());
    const blob = new Blob(recordedChunks, { type: recorder.mimeType });
    recorder = null;
    document.getElementById('micBtn').classList.remove('recording');
    const audio = await new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result).split(',')[1]);
      reader.readAsDataURL(blob);
    });
    const response = await chrome.runtime.sendMessage({ type: 'TRANSCRIBE', audio, mime: blob.type });
    if (response?.text) {
      insertDictatedText(response.text);
    } else {
      showErrorMessage(response?.error || 'Transcription impossible.');
    }
  };
  recorder.start();
  document.getElementById('micBtn').classList.add('recording');
}
let userInitials = 'U';

// Thème : 'auto' suit le navigateur, 'light' ou 'dark' forcent le mode
function applyTheme(theme) {
  if (theme === 'light' || theme === 'dark') {
    document.documentElement.setAttribute('data-theme', theme);
  } else {
    document.documentElement.removeAttribute('data-theme');
  }
}

chrome.storage.local.get('theme').then(({ theme }) => applyTheme(theme || 'auto'));
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes.theme) {
    applyTheme(changes.theme.newValue);
  }
  if (area === 'local' && changes.apiKey) {
    // La clé a changé (Options) : on revalide la connexion affichée
    updateConnectionStatus();
  }
});

// Initiales tirées du profil (Options → Profil) ; « U » si aucun profil
async function loadUserInitials() {
  const response = await chrome.runtime.sendMessage({ type: 'GET_PROFILE' });
  const profile = response?.profile;
  const initials = [profile?.prénom, profile?.nom]
    .map(part => part?.trim()?.[0])
    .filter(Boolean)
    .join('')
    .toUpperCase();
  if (initials) {
    userInitials = initials;
  }
}

// ============================================
// Éléments DOM
// ============================================

const elements = {
  chatMessages: document.getElementById('chatMessages'),
  scrollToBottomBtn: document.getElementById('scrollToBottomBtn'),
  messageInput: document.getElementById('messageInput'),
  sendBtn: document.getElementById('sendBtn'),
  contextChips: document.getElementById('contextChips'),
  addDocBtn: document.getElementById('addDocBtn'),
  docInput: document.getElementById('docInput'),
  modeSelect: document.getElementById('modeSelect'),
  modelSelect: document.getElementById('modelSelect'),
  modeBtn: document.getElementById('modeBtn'),
  modelBtn: document.getElementById('modelBtn'),
  loadingIndicator: document.getElementById('loadingIndicator'),
  stopButton: document.getElementById('stopAgentBtn'),
  connectionStatus: document.getElementById('connectionStatus'),
  clearChatBtn: document.getElementById('clearChatBtn'),
  apiKeySetup: document.getElementById('apiKeySetup'),
  apiKeyInput: document.getElementById('apiKeyInput'),
  apiKeySubmit: document.getElementById('apiKeySubmit'),
  apiKeyError: document.getElementById('apiKeyError'),
  inputContainer: document.getElementById('inputContainer'),
  chatContainer: document.getElementById('chatContainer'),
  historyBtn: document.getElementById('historyBtn'),
  historyPanel: document.getElementById('historyPanel'),
  historyList: document.getElementById('historyList'),
  historyEmpty: document.getElementById('historyEmpty'),
  permissionCard: document.getElementById('permissionCard'),
  permissionTitle: document.getElementById('permissionTitle'),
  permissionReason: document.getElementById('permissionReason'),
  permissionTarget: document.getElementById('permissionTarget'),
  permissionDeny: document.getElementById('permissionDeny'),
  permissionOnce: document.getElementById('permissionOnce'),
  permissionAlways: document.getElementById('permissionAlways'),
  permissionNote: document.getElementById('permissionNote'),
  questionCard: document.getElementById('questionCard'),
  questionText: document.getElementById('questionText'),
  questionOptions: document.getElementById('questionOptions'),
  questionOtherInput: document.getElementById('questionOtherInput'),
  questionSubmit: document.getElementById('questionSubmit'),
};

function formatResponseDuration(milliseconds) {
  const tenths = Math.max(0, Math.round(Number(milliseconds) / 100 || 0));
  const hours = Math.floor(tenths / 36000);
  if (hours > 0) {
    const minutes = Math.floor((tenths % 36000) / 600);
    return `${hours} h ${String(minutes).padStart(2, '0')} min`;
  }
  const minutes = Math.floor(tenths / 600);
  if (minutes > 0) {
    const remaining = tenths % 600;
    const seconds = String(Math.floor(remaining / 10)).padStart(2, '0');
    return `${minutes} min ${seconds},${remaining % 10} s`;
  }
  return `${Math.floor(tenths / 10)},${tenths % 10} s`;
}

// Ligne de métadonnées sous la bulle : heure, temps de réponse et actions sur une seule ligne
function metaRow(messageElement) {
  const content = messageElement.querySelector('.message-content');
  if (!content) return null;
  const existing = content.querySelector?.('.message-meta');
  if (existing) return existing;
  const row = document.createElement('div');
  row.className = 'message-meta';
  content.appendChild(row);
  return row;
}

function startResponseTimer(messageElement) {
  if (!messageElement) return null;
  stopResponseTimer();
  const row = metaRow(messageElement);
  if (!row) return null;

  const element = document.createElement('span');
  element.className = 'response-timer running';
  element.setAttribute('role', 'timer');
  element.setAttribute('aria-live', 'off');
  row.appendChild(element);

  const timer = { element, startedAt: Date.now(), intervalId: null };
  responseTimer = timer;
  const update = () => {
    const elapsed = Math.max(0, Date.now() - timer.startedAt);
    element.textContent = `En cours : ${formatResponseDuration(elapsed)}`;
  };
  update();
  timer.intervalId = setInterval(update, 200);
  return element;
}

function stopResponseTimer() {
  const timer = responseTimer;
  if (!timer) return null;
  responseTimer = null;
  clearInterval(timer.intervalId);
  const elapsed = Math.max(0, Date.now() - timer.startedAt);
  // Le total persistant est supprimé : le chat indique l'état, seul « En cours » reste pendant la génération.
  timer.element.hidden = true;
  timer.element.textContent = '';
  timer.element.removeAttribute('aria-label');
  return elapsed;
}

// Chat de profil à quatre pattes pour la patrouille (face à gauche par défaut,
// scaleX(-1) le tourne vers la droite). Groupes animables : .leg-fl/.leg-fr/
// .leg-bl/.leg-br (pattes), .tail (queue), .head (tête), .body (corps).
const PIXEL_CAT_WALK_SVG = `
  <svg class="pixel-cat-svg" viewBox="0 -5 20 18" width="40" height="36" shape-rendering="crispEdges" aria-hidden="true" data-eyes="open" data-view="side">
    <g class="tail" fill="currentColor">
      <rect x="15" y="2" width="1" height="2"/>
      <rect x="16" y="1" width="2" height="1"/>
      <rect x="18" y="1" width="1" height="2"/>
    </g>
    <g class="body" fill="currentColor">
      <rect x="5" y="3" width="10" height="1"/>
      <rect x="5" y="4" width="10" height="1"/>
      <rect x="5" y="5" width="10" height="1"/>
      <rect x="5" y="6" width="10" height="1"/>
      <rect x="6" y="7" width="8" height="1"/>
    </g>
    <g class="head" fill="currentColor">
      <rect x="1" y="1" width="1" height="1"/>
      <rect x="3" y="1" width="1" height="1"/>
      <rect x="1" y="2" width="4" height="1"/>
      <rect x="1" y="3" width="1" height="1"/>
      <rect x="3" y="3" width="2" height="1"/>
      <rect x="0" y="4" width="5" height="1"/>
      <rect x="1" y="5" width="4" height="1"/>
      <rect x="2" y="6" width="2" height="1"/>
    </g>
    <rect x="0" y="3" width="1" height="2" fill="#E10500"/>
    <g class="leg-fl" fill="currentColor">
      <rect x="5" y="8" width="1" height="3"/>
      <rect x="4" y="11" width="2" height="1"/>
    </g>
    <g class="leg-fr" fill="currentColor">
      <rect x="7" y="8" width="1" height="3"/>
      <rect x="6" y="11" width="2" height="1"/>
    </g>
    <g class="leg-bl" fill="currentColor">
      <rect x="12" y="8" width="1" height="3"/>
      <rect x="11" y="11" width="2" height="1"/>
    </g>
    <g class="leg-br" fill="currentColor">
      <rect x="14" y="8" width="1" height="3"/>
      <rect x="13" y="11" width="2" height="1"/>
    </g>
    <g class="cat-z cat-z-one">
      <rect x="4" y="-4" width="3" height="1"/>
      <rect x="6" y="-3" width="1" height="1"/>
      <rect x="5" y="-2" width="1" height="1"/>
      <rect x="4" y="-1" width="3" height="1"/>
    </g>
  </svg>`;

const PIXEL_CAT_SLEEP_SVG = `
  <svg class="pixel-cat-svg" viewBox="0 -7 16 17" width="32" height="34" shape-rendering="crispEdges" aria-hidden="true" data-eyes="closed">
    <g fill="currentColor">
      <rect x="3" y="0" width="1" height="1"/>
      <rect x="10" y="0" width="1" height="1"/>
      <rect x="3" y="1" width="2" height="1"/>
      <rect x="9" y="1" width="2" height="1"/>
      <rect x="3" y="2" width="8" height="1"/>
      <rect x="2" y="3" width="10" height="1"/>
      <rect x="2" y="4" width="10" height="1"/>
      <rect x="2" y="5" width="1" height="1"/>
      <rect x="5" y="5" width="4" height="1"/>
      <rect x="11" y="5" width="1" height="1"/>
      <rect x="2" y="6" width="4" height="1"/>
      <rect x="8" y="6" width="4" height="1"/>
      <rect x="2" y="7" width="10" height="1"/>
      <rect x="1" y="8" width="3" height="2"/>
    </g>
    <g class="cat-tail" fill="currentColor">
      <rect x="13" y="1" width="2" height="1"/>
      <rect x="14" y="2" width="1" height="6"/>
      <rect x="13" y="8" width="2" height="1"/>
    </g>
    <g class="cat-paw" fill="currentColor">
      <rect x="10" y="8" width="3" height="2"/>
    </g>
    <rect x="6" y="6" width="2" height="1" fill="#E10500"/>
    <g class="cat-z cat-z-one">
      <rect x="9" y="-6" width="3" height="1"/>
      <rect x="11" y="-5" width="1" height="1"/>
      <rect x="10" y="-4" width="1" height="1"/>
      <rect x="9" y="-3" width="1" height="1"/>
      <rect x="9" y="-2" width="3" height="1"/>
    </g>
    <g class="cat-z cat-z-two">
      <rect x="13" y="-3" width="2" height="1"/>
      <rect x="14" y="-2" width="1" height="1"/>
      <rect x="13" y="-1" width="2" height="1"/>
    </g>
  </svg>`;

function ensurePixelCat() {
  if (pixelCat) return pixelCat;
  pixelCat = document.createElement('div');
  pixelCat.className = 'pixel-cat sleeping';
  pixelCat.setAttribute('aria-hidden', 'true');
  pixelCat.innerHTML = PIXEL_CAT_SLEEP_SVG;
  pixelCatState = 'asleep';
  return pixelCat;
}

// Le chat noir vit sur le coin haut-droit de la case de saisie.
function hostPixelCatOnInput() {
  const cat = ensurePixelCat();
  const container = elements.inputContainer;
  if (!container) return null;
  const host = container.querySelector?.('.input-wrapper') ?? container;
  if (pixelCatHost !== host) {
    host.appendChild(cat);
    pixelCatHost = host;
  }
  cat.hidden = false;
  return cat;
}

function sleepPixelCat() {
  if (!pixelCat) return;
  pixelCat.className = 'pixel-cat sleeping';
  if (pixelCatState !== 'asleep') {
    pixelCat.innerHTML = PIXEL_CAT_SLEEP_SVG;
    pixelCatState = 'asleep';
  }
}

// Tête levée : le chat regarde ce qui se tape dans le champ.
const PIXEL_CAT_ALERT_SVG = `
  <svg class="pixel-cat-svg" viewBox="0 -7 16 17" width="32" height="34" shape-rendering="crispEdges" aria-hidden="true" data-eyes="open" data-head="up">
    <g fill="currentColor">
      <rect x="3" y="-2" width="1" height="1"/>
      <rect x="10" y="-2" width="1" height="1"/>
      <rect x="3" y="-1" width="2" height="1"/>
      <rect x="9" y="-1" width="2" height="1"/>
      <rect x="3" y="0" width="8" height="1"/>
      <rect x="2" y="1" width="10" height="1"/>
      <rect x="2" y="2" width="2" height="1"/>
      <rect x="5" y="2" width="4" height="1"/>
      <rect x="10" y="2" width="2" height="1"/>
      <rect x="2" y="3" width="2" height="1"/>
      <rect x="5" y="3" width="4" height="1"/>
      <rect x="10" y="3" width="2" height="1"/>
      <rect x="2" y="4" width="4" height="1"/>
      <rect x="8" y="4" width="4" height="1"/>
      <rect x="2" y="5" width="10" height="1"/>
      <rect x="4" y="6" width="4" height="1"/>
      <rect x="3" y="7" width="6" height="1"/>
      <rect x="1" y="8" width="3" height="2"/>
      <rect x="4" y="8" width="6" height="1"/>
    </g>
    <g class="cat-tail" fill="currentColor">
      <rect x="13" y="1" width="2" height="1"/>
      <rect x="14" y="2" width="1" height="6"/>
      <rect x="13" y="8" width="2" height="1"/>
    </g>
    <g class="cat-paw" fill="currentColor">
      <rect x="10" y="8" width="3" height="2"/>
    </g>
    <rect x="6" y="4" width="2" height="1" fill="#E10500"/>
  </svg>`;

// Décors pixel art qui défilent derrière le chat pendant le travail.
const SCENERY_VARIANTS = ['bird', 'trees', 'flowers'];

const SCENERY_SVGS = {
  bird: `
  <svg class="scenery-svg" viewBox="0 0 14 8" width="28" height="16" shape-rendering="crispEdges" aria-hidden="true">
    <g fill="currentColor">
      <rect x="5" y="3" width="5" height="2"/>
      <rect x="10" y="2" width="2" height="2"/>
      <rect x="12" y="3" width="2" height="1"/>
      <rect x="3" y="3" width="2" height="1"/>
      <rect x="1" y="2" width="2" height="1"/>
    </g>
    <g class="scenery-wing-up" fill="currentColor">
      <rect x="6" y="1" width="3" height="1"/>
      <rect x="7" y="0" width="2" height="1"/>
    </g>
    <g class="scenery-wing-down" fill="currentColor">
      <rect x="6" y="5" width="3" height="1"/>
      <rect x="7" y="6" width="2" height="1"/>
    </g>
  </svg>`,
  trees: `
  <svg class="scenery-svg" viewBox="0 0 12 16" width="24" height="32" shape-rendering="crispEdges" aria-hidden="true">
    <g fill="currentColor">
      <rect x="5" y="0" width="2" height="1"/>
      <rect x="4" y="1" width="4" height="1"/>
      <rect x="4" y="2" width="4" height="1"/>
      <rect x="3" y="3" width="6" height="1"/>
      <rect x="3" y="4" width="6" height="1"/>
      <rect x="2" y="5" width="8" height="1"/>
      <rect x="2" y="6" width="8" height="1"/>
      <rect x="1" y="7" width="10" height="1"/>
      <rect x="1" y="8" width="10" height="1"/>
      <rect x="0" y="9" width="12" height="1"/>
      <rect x="5" y="10" width="2" height="6"/>
    </g>
  </svg>`,
  flowers: `
  <svg class="scenery-svg" viewBox="0 0 10 14" width="20" height="28" shape-rendering="crispEdges" aria-hidden="true">
    <g fill="currentColor">
      <rect x="4" y="0" width="2" height="1"/>
      <rect x="3" y="1" width="4" height="1"/>
      <rect x="2" y="2" width="6" height="1"/>
      <rect x="3" y="3" width="4" height="1"/>
      <rect x="4" y="4" width="2" height="1"/>
      <rect x="4" y="5" width="1" height="9"/>
      <rect x="5" y="8" width="2" height="1"/>
      <rect x="6" y="9" width="2" height="1"/>
    </g>
  </svg>`,
};

// Trois objets à des vitesses différentes pour l'effet de profondeur.
function buildScenery(variant) {
  const svg = SCENERY_SVGS[variant];
  const items = [
    { duration: 11, delay: 0, size: 1 },
    { duration: 7, delay: -3.5, size: 0.75 },
    { duration: 15, delay: -8, size: 1.25 },
  ];
  return items.map((item) => (
    `<span class="scenery-item scenery-${variant}" style="animation-duration:${item.duration}s;animation-delay:${item.delay}s;transform:scale(${item.size})">${svg}</span>`
  )).join('');
}

function startScenery() {
  const host = pixelCatHost;
  if (!host) return;
  if (!catScenery) {
    catScenery = document.createElement('div');
    catScenery.className = 'cat-scenery';
    catScenery.setAttribute('aria-hidden', 'true');
    host.appendChild(catScenery);
  }
  // Variante tirée au sort à chaque mission.
  const variant = SCENERY_VARIANTS[Math.floor(Math.random() * SCENERY_VARIANTS.length)];
  catScenery.innerHTML = buildScenery(variant);
  catScenery.hidden = false;
}

function stopScenery() {
  if (catScenery) catScenery.hidden = true;
}

// Activités du chat pendant la patrouille, tirées au sort à chaque mission.
// La liste est pensée pour s'allonger (une centaine d'activités à terme).
const CAT_ACTIVITIES = ['marche', 'course', 'saute', 'creuse', 'souris', 'papillon', 'balle', 'fier', 'rampe', 'somnambule'];

// Accessoires de certaines activités (enfant du chat, suit ses déplacements).
const CAT_PROP_SVGS = {
  souris: `
  <svg class="cat-prop-svg" viewBox="0 0 10 6" width="20" height="12" shape-rendering="crispEdges" aria-hidden="true">
    <g fill="currentColor">
      <rect x="1" y="2" width="6" height="3"/>
      <rect x="7" y="3" width="2" height="2"/>
      <rect x="9" y="4" width="1" height="1"/>
      <rect x="1" y="1" width="2" height="1"/>
      <rect x="2" y="5" width="1" height="1"/>
      <rect x="5" y="5" width="1" height="1"/>
    </g>
  </svg>`,
  papillon: `
  <svg class="cat-prop-svg" viewBox="0 0 10 8" width="20" height="16" shape-rendering="crispEdges" aria-hidden="true">
    <g fill="currentColor">
      <rect x="1" y="1" width="3" height="2"/>
      <rect x="6" y="1" width="3" height="2"/>
      <rect x="2" y="3" width="2" height="2"/>
      <rect x="6" y="3" width="2" height="2"/>
      <rect x="4" y="2" width="2" height="4"/>
    </g>
  </svg>`,
  balle: `
  <svg class="cat-prop-svg" viewBox="0 0 8 8" width="16" height="16" shape-rendering="crispEdges" aria-hidden="true">
    <g fill="currentColor">
      <rect x="3" y="0" width="2" height="1"/>
      <rect x="2" y="1" width="4" height="1"/>
      <rect x="1" y="2" width="6" height="4"/>
      <rect x="2" y="6" width="4" height="1"/>
      <rect x="3" y="7" width="2" height="1"/>
    </g>
  </svg>`,
};

function startActivity() {
  const cat = pixelCat;
  if (!cat) return;
  for (const id of CAT_ACTIVITIES) cat.classList.remove(`act-${id}`);
  if (catProp) {
    catProp.remove?.();
    catProp = null;
  }
  const id = CAT_ACTIVITIES[Math.floor(Math.random() * CAT_ACTIVITIES.length)];
  catActivity = id;
  cat.classList.add(`act-${id}`);
  const propSvg = CAT_PROP_SVGS[id];
  if (propSvg) {
    catProp = document.createElement('span');
    catProp.className = `cat-prop prop-${id}`;
    catProp.setAttribute('aria-hidden', 'true');
    catProp.innerHTML = propSvg;
    cat.appendChild(catProp);
  }
}

function stopActivity() {
  if (!pixelCat) return;
  for (const id of CAT_ACTIVITIES) pixelCat.classList.remove(`act-${id}`);
  if (catProp) {
    catProp.remove?.();
    catProp = null;
  }
  catActivity = null;
}

function cancelCatGlide() {
  if (catGlideTimer) {
    clearTimeout(catGlideTimer);
    catGlideTimer = null;
  }
  if (pixelCat) {
    pixelCat.classList.remove('returning');
    pixelCat.style.left = '';
  }
}

// Rejoint en douceur le coin droit depuis sa position de patrouille.
// Sans getComputedStyle (tests vm), retour immédiat.
function glidePixelCatHome(cat, done) {
  if (typeof getComputedStyle !== 'function') {
    done();
    return;
  }
  const currentLeft = parseFloat(getComputedStyle(cat).left);
  if (!Number.isFinite(currentLeft)) {
    done();
    return;
  }
  cat.classList.add('returning');
  cat.style.left = `${currentLeft}px`;
  void cat.offsetWidth;
  cat.style.left = '';
  catGlideTimer = setTimeout(() => {
    catGlideTimer = null;
    if (pixelCat) {
      pixelCat.classList.remove('returning');
      pixelCat.style.left = '';
    }
    done();
  }, 750);
}

function setPixelCatState(state) {
  if (state !== 'sleeping') cancelCatGlide();
  const cat = hostPixelCatOnInput();
  if (!cat) return;
  if (state === 'walking') {
    cat.className = 'pixel-cat walking';
    if (pixelCatState !== 'awake') {
      cat.innerHTML = PIXEL_CAT_WALK_SVG;
      pixelCatState = 'awake';
    }
    // Décor et activité re-tirés au sort à chaque nouvelle mission.
    if (!catScenery || catScenery.hidden) {
      startScenery();
      startActivity();
    }
  } else if (state === 'attentive') {
    stopActivity();
    cat.className = 'pixel-cat attentive';
    if (pixelCatState !== 'alert') {
      cat.innerHTML = PIXEL_CAT_ALERT_SVG;
      pixelCatState = 'alert';
    }
    stopScenery();
  } else {
    stopScenery();
    stopActivity();
    if (catGlideTimer) return; // retour déjà en cours
    if (pixelCatState === 'awake') {
      // Laisse le chat revenir en douceur au coin droit avant de se recoucher.
      glidePixelCatHome(cat, () => sleepPixelCat());
    } else {
      sleepPixelCat();
    }
  }
}

// Patrouille pendant que l'agent travaille, dodo avec des Z sinon.
function updatePixelCatState() {
  setPixelCatState(isWaitingForResponse ? 'walking' : 'sleeping');
}

function clearCatIdleTimer() {
  if (catIdleTimer) {
    clearTimeout(catIdleTimer);
    catIdleTimer = null;
  }
}

// Rendort le chat quelques secondes après la dernière frappe si le champ est vide.
function restartCatIdleTimer() {
  clearCatIdleTimer();
  catIdleTimer = setTimeout(() => {
    catIdleTimer = null;
    if (isWaitingForResponse) return;
    if (elements.messageInput.value.trim() === '') setPixelCatState('sleeping');
  }, catIdleMs);
}


// ============================================
// Menus mode / modèle : boutons icônes + menus larges.
// Les <select> masqués restent la source de vérité pour l'envoi.
// ============================================

const MODE_OPTIONS = [
  {
    value: 'auto',
    label: 'Automatique',
    title: 'Mode : Automatique',
    icon: '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M9 1 3 9h4l-1 6 6-8H8l1-6z" fill="currentColor"/></svg>',
    desc: 'L’assistant lit ou agit sur la page selon votre demande, avec confirmation pour les actions engageantes.',
  },
  {
    value: 'question',
    label: 'Question',
    title: 'Mode : Question',
    icon: '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M2 3h12v8H8l-4 3v-3H2V3z" fill="currentColor"/></svg>',
    desc: 'Réponse uniquement, sans aucune action sur la page.',
  },
];

const MODEL_OPTIONS = [
  { value: 'mistral-medium-latest', label: 'Mistral Medium', icon: 'assets/icon-model-medium.svg', desc: 'Le meilleur équilibre qualité / vitesse / coût. Choix par défaut.' },
  { value: 'mistral-small-latest', label: 'Mistral Small', icon: 'assets/icon-model-small.svg', desc: 'Rapide et économique, pour les questions simples.' },
  { value: 'mistral-large-latest', label: 'Mistral Large', icon: 'assets/icon-model-large.svg', desc: 'Le plus capable, pour les tâches complexes.' },
];

let toolMenusBuilt = false;
let modeMenu = null;
let modelMenu = null;
let modelBtnIcon = null;
let modelBtnLabel = null;

function buildToolMenu(kind, title, options, onSelect) {
  const menu = document.createElement('div');
  menu.className = `tool-menu tool-menu-${kind}`;
  menu.hidden = true;
  menu.setAttribute('role', 'listbox');

  const heading = document.createElement('div');
  heading.className = 'tool-menu-title';
  heading.textContent = title;
  menu.appendChild(heading);

  for (const opt of options) {
    const item = document.createElement('button');
    item.type = 'button';
    item.className = 'tool-menu-item';
    item.value = opt.value;
    item.setAttribute('role', 'option');

    const icon = document.createElement('span');
    icon.className = 'tool-menu-icon';
    if (opt.icon.startsWith('<')) {
      icon.innerHTML = opt.icon;
    } else {
      const img = document.createElement('img');
      img.src = opt.icon;
      img.alt = '';
      icon.appendChild(img);
    }

    const text = document.createElement('span');
    text.className = 'tool-menu-text';
    const name = document.createElement('span');
    name.className = 'tool-menu-name';
    name.textContent = opt.label;
    const desc = document.createElement('span');
    desc.className = 'tool-menu-desc';
    desc.textContent = opt.desc;
    text.appendChild(name);
    text.appendChild(desc);

    const check = document.createElement('span');
    check.className = 'tool-menu-check';
    check.textContent = '✓';
    check.hidden = true;

    item.appendChild(icon);
    item.appendChild(text);
    item.appendChild(check);
    item.addEventListener('click', () => onSelect(opt.value));
    menu.appendChild(item);
  }
  return menu;
}

function updateMenuChecks(menu, value) {
  if (!menu) return;
  for (const item of Array.from(menu.children)) {
    const check = Array.from(item.children || []).find((c) => String(c.className).includes('tool-menu-check'));
    if (check) check.hidden = item.value !== value;
  }
}

function currentMode() {
  return MODE_OPTIONS.some((o) => o.value === elements.modeSelect.value) ? elements.modeSelect.value : 'auto';
}

function currentModel() {
  return MODEL_OPTIONS.some((o) => o.value === elements.modelSelect.value) ? elements.modelSelect.value : MODEL_OPTIONS[0].value;
}

function syncModeButton() {
  const btn = elements.modeBtn;
  if (!btn) return;
  const opt = MODE_OPTIONS.find((o) => o.value === currentMode());
  btn.innerHTML = opt.icon;
  btn.title = opt.title;
  btn.setAttribute('aria-label', opt.title);
  updateMenuChecks(modeMenu, opt.value);
}

function syncModelButton() {
  const btn = elements.modelBtn;
  if (!btn) return;
  if (!modelBtnIcon || !modelBtnLabel) {
    modelBtnIcon = document.createElement('img');
    modelBtnIcon.className = 'model-btn-icon';
    modelBtnIcon.alt = '';
    modelBtnLabel = document.createElement('span');
    modelBtnLabel.className = 'model-btn-label';
    btn.appendChild(modelBtnIcon);
    btn.appendChild(modelBtnLabel);
  }
  const opt = MODEL_OPTIONS.find((o) => o.value === currentModel());
  modelBtnIcon.src = opt.icon;
  modelBtnLabel.textContent = opt.label;
  btn.title = `Modèle : ${opt.label}`;
  btn.setAttribute('aria-label', `Modèle : ${opt.label}`);
  updateMenuChecks(modelMenu, opt.value);
}

function selectMode(value) {
  elements.modeSelect.value = value;
  elements.modeSelect.dispatchEvent(new Event('change'));
  closeToolMenus();
}

function selectModel(value) {
  elements.modelSelect.value = value;
  elements.modelSelect.dispatchEvent(new Event('change'));
  closeToolMenus();
}

function closeToolMenus() {
  if (modeMenu) modeMenu.hidden = true;
  if (modelMenu) modelMenu.hidden = true;
  elements.modeBtn?.setAttribute('aria-expanded', 'false');
  elements.modelBtn?.setAttribute('aria-expanded', 'false');
}

function toggleToolMenu(kind) {
  const menu = kind === 'mode' ? modeMenu : modelMenu;
  if (!menu) return;
  const willOpen = menu.hidden;
  closeToolMenus();
  if (willOpen) {
    menu.hidden = false;
    const btn = kind === 'mode' ? elements.modeBtn : elements.modelBtn;
    btn?.setAttribute('aria-expanded', 'true');
  }
}

function setupToolMenus() {
  if (toolMenusBuilt) return;
  toolMenusBuilt = true;
  const container = elements.inputContainer;
  if (!container) return;
  const host = container.querySelector?.('.input-wrapper') ?? container;

  modeMenu = buildToolMenu('mode', 'Mode d’interaction', MODE_OPTIONS, selectMode);
  modelMenu = buildToolMenu('model', 'Modèle Mistral', MODEL_OPTIONS, selectModel);
  host.appendChild(modeMenu);
  host.appendChild(modelMenu);

  elements.modeBtn?.addEventListener('click', () => toggleToolMenu('mode'));
  elements.modelBtn?.addEventListener('click', () => toggleToolMenu('model'));

  // Fermer au clic extérieur ou sur Échap.
  document.addEventListener('click', (event) => {
    const target = event.target;
    if (!target || typeof target.closest !== 'function') return;
    if (target.closest('.tool-menu') || target.closest('#modeBtn') || target.closest('#modelBtn')) return;
    closeToolMenus();
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') closeToolMenus();
  });

  syncModeButton();
  syncModelButton();
}

// ============================================
// Initialisation
// ============================================

async function init() {
  // Récupérer l'onglet actif
  const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
  if (tabs[0]) {
    currentTabId = tabs[0].id;
  }
  
  // Vérifier la connexion
  updateConnectionStatus();
  
  // Configurer les écouteurs
  setupEventListeners();
  
  // Se connecter au port de chat
  connectToChatPort();
  
  // Charger l'historique si nécessaire
  loadConversationHistory();
  loadUserInitials();
}

// ============================================
// Connexion au Service Worker
// ============================================

function connectToChatPort() {
  chatPort = chrome.runtime.connect({ name: 'chat' });
  
  chatPort.onMessage.addListener((message) => {
    handleChatMessage(message);
  });
  
  chatPort.onDisconnect.addListener(() => {
    chatPort = null;
    currentPermissionId = null;
    elements.permissionCard.hidden = true;
    hideQuestionCard();
    isWaitingForResponse = false;
    enableInput(true);
    updateLoadingIndicator(false);
  });
}

// ============================================
// Gestion des messages du Service Worker
// ============================================

function finalizeStoppedResponse(messageElement) {
  const text = messageElement?.querySelector('.message-text');
  if (!text) return 'Arrêté.';
  const displayed = (text.innerText || text.textContent || '').trim();
  if (displayed.includes('Arrêté.')) return displayed;
  text.insertAdjacentHTML('beforeend', `${displayed ? '<br>' : ''}Arrêté.`);
  return displayed ? `${displayed}\nArrêté.` : 'Arrêté.';
}

function handleChatMessage(message) {
  switch (message.type) {
    case 'PERMISSION_REQUEST':
      showPermissionRequest(message.id, message.request || {});
      break;

    case 'READY':
      console.log('Chat port ready');
      break;
      
    case 'CHUNK':
      appendMessageChunk(message.chunk);
      break;

    case 'PLAN':
      renderAgentPlan(message.items || []);
      break;

    case 'PLAN_STEP':
      tickAgentPlanStep(message.index);
      break;
      
    case 'COMPLETE':
      hidePermissionCard();
      isWaitingForResponse = false;
      updateLoadingIndicator(false);
      enableInput(true);
      const assistant = lastMessageOf('assistant');
      const responseContent = message.response === 'Arrêté.'
        ? finalizeStoppedResponse(assistant)
        : message.response;
      // Re-rendre le texte accumulé : le markdown (gras, tableaux) peut être coupé
      // par les chunks. La checklist du plan est préservée.
      if (message.response !== 'Arrêté.' && assistant && pendingRawText !== null) {
        const textDiv = assistant.querySelector('.message-text');
        if (textDiv) {
          const planHtml = textDiv.querySelector('.agent-plan')?.outerHTML ?? '';
          const raw = pendingRawText || responseContent;
          textDiv.innerHTML = formatMessageContent(raw);
          if (planHtml) textDiv.insertAdjacentHTML('afterbegin', planHtml);
        }
        pendingRawText = null;
      }
      conversationHistory.push({
        role: 'assistant',
        content: responseContent
      });
      addReplyActions(assistant);
      if (message.response !== 'Arrêté.') globalThis.VibeSound?.playComplete?.();
      saveCurrentConversation();
      // Rafraîchit l'indicateur de connexion validé (« Connecté · N modèles »)
      updateConnectionStatus();
      break;
      
    case 'ERROR':
      hidePermissionCard();
      isWaitingForResponse = false;
      updateLoadingIndicator(false);
      enableInput(true);
      if (message.error.includes('abonnement')) {
        showErrorMessage(message.error, { url: 'https://console.mistral.ai', label: 'Ouvrir la console Mistral' });
        setConnectionStatus('Facturation inactive', 'billing');
      } else {
        showErrorMessage(message.error);
      }
      break;
  }
}

// ============================================
// Arbitrage utilisateur (site, contenu ou action engageante)
// ============================================

function showPermissionRequest(id, request) {
  if (request.kind === 'question') {
    showQuestionCard(id, request);
    return;
  }
  if (currentPermissionId !== null) respondToPermission(false);
  currentPermissionId = id;
  const isSite = request.kind === 'site';
  const isAction = request.kind === 'action';
  const isCookie = request.kind === 'cookie';

  elements.permissionTitle.textContent = isSite
    ? 'Accès à un site requis'
    : isCookie
      ? 'Choix de cookies requis'
      : isAction ? 'Confirmation de cette action requise' : 'Contenu à vérifier';
  elements.permissionReason.textContent = request.reason || 'Ton autorisation est requise pour continuer.';
  elements.permissionTarget.textContent = isSite || isCookie
    ? request.hostname || request.url || ''
    : request.summary || request.url || request.tool || '';
  elements.permissionDeny.textContent = isCookie ? 'Ne pas accepter' : 'Refuser';
  elements.permissionOnce.textContent = isSite
    ? 'Autoriser une fois'
    : isCookie
      ? request.summary ? `Confirmer « ${request.summary} »` : 'Confirmer ce choix de cookies'
      : 'Confirmer cette action';
  elements.permissionAlways.hidden = !isSite;
  elements.permissionNote.textContent = isSite
    ? 'La règle s’applique au hostname exact. « Une fois » expire avec la session du navigateur.'
    : isCookie
      ? 'Ce choix exceptionnel est explicite et vaut uniquement pour cette page.'
      : 'Cette approbation vaut uniquement pour cette action ; elle ne sera pas mémorisée.';
  elements.permissionCard.hidden = false;
}

function hidePermissionCard() {
  currentPermissionId = null;
  elements.permissionCard.hidden = true;
  hideQuestionCard();
}

function showQuestionCard(id, request) {
  if (currentPermissionId !== null) respondToPermission(false);
  currentPermissionId = id;
  questionChoice = null;
  elements.permissionCard.hidden = true;
  elements.questionText.textContent = request.question || 'Question';
  elements.questionOptions.innerHTML = '';
  const options = (Array.isArray(request.options) ? request.options : [])
    .map((option) => String(option).trim())
    .filter(Boolean)
    .slice(0, 6);
  for (const option of options) addQuestionOption(option, option);
  addQuestionOption('__other__', 'Autre…');
  elements.questionOtherInput.value = '';
  elements.questionOtherInput.hidden = true;
  elements.questionCard.hidden = false;
}

function addQuestionOption(value, label) {
  const row = document.createElement('label');
  row.className = 'question-option';
  const input = document.createElement('input');
  input.type = 'radio';
  input.name = 'questionOption';
  input.value = value;
  input.addEventListener('change', () => {
    questionChoice = value;
    elements.questionOtherInput.hidden = value !== '__other__';
    if (value === '__other__') elements.questionOtherInput.focus();
  });
  const span = document.createElement('span');
  span.textContent = label;
  row.appendChild(input);
  row.appendChild(span);
  elements.questionOptions.appendChild(row);
}

function respondToQuestion() {
  if (currentPermissionId === null || !chatPort || !questionChoice) return;
  const answer = questionChoice === '__other__'
    ? elements.questionOtherInput.value.trim() || 'Autre (sans précision)'
    : questionChoice;
  chatPort.postMessage({
    type: 'PERMISSION_RESPONSE',
    id: currentPermissionId,
    approved: true,
    answer,
  });
  hidePermissionCard();
}

function hideQuestionCard() {
  questionChoice = null;
  elements.questionCard.hidden = true;
  elements.questionOptions.innerHTML = '';
}

function respondToPermission(approved, scope = 'once') {
  if (currentPermissionId === null || !chatPort) return;
  chatPort.postMessage({
    type: 'PERMISSION_RESPONSE',
    id: currentPermissionId,
    approved,
    scope,
  });
  hidePermissionCard();
}

// ============================================
// Gestion de l'interface
// ============================================

// state : 'ok' (vert), 'billing'/'error' (rouge), 'off' (gris)
function setConnectionStatus(label, state) {
  const dot = elements.connectionStatus.querySelector('.status-dot');
  dot.classList.toggle('disconnected', state === 'off');
  dot.classList.toggle('error', state === 'billing' || state === 'error');
  elements.connectionStatus.querySelector('.status-text').textContent = label;
}

// Masque une clé API pour l'infobulle : seuls les 4 derniers caractères restent visibles
function maskApiKey(apiKey) {
  if (!apiKey) return '';
  return `•••• ${String(apiKey).slice(-4)}`;
}

async function updateConnectionStatus() {
  const response = await chrome.runtime.sendMessage({ type: 'GET_SETTINGS' });
  const { engine } = await chrome.storage.local.get('engine');
  const local = engine === 'local';
  const apiKey = response?.settings?.apiKey || '';
  const hasKey = local || Boolean(apiKey);

  // Sans clé API, la première chose proposée est la saisie de la clé
  elements.apiKeySetup.hidden = hasKey;
  elements.inputContainer.hidden = !hasKey;

  if (local) {
    setConnectionStatus('Vibe (local)', 'ok');
    elements.connectionStatus.title = 'Moteur local : Vibe répond via l’hôte natif, sans clé API.';
    return hasKey;
  }
  if (!hasKey) {
    setConnectionStatus('Non configuré', 'off');
    elements.connectionStatus.title = 'Aucune clé API configurée — ajoutez-la dans les Options.';
    return hasKey;
  }

  // Validation réelle de la clé auprès de Mistral (GET /v1/models)
  let connection = null;
  try {
    connection = await chrome.runtime.sendMessage({ type: 'CHECK_CONNECTION' });
  } catch (error) {
    connection = { status: 'error', error: error?.message };
  }
  if (connection?.status === 'ok') {
    setConnectionStatus(`Connecté · ${connection.count} modèles`, 'ok');
    elements.connectionStatus.title = `Clé ${maskApiKey(apiKey)} · ${connection.count} modèles accessibles.`;
  } else if (connection?.status === 'invalid') {
    setConnectionStatus('Clé invalide', 'error');
    elements.connectionStatus.title = `Clé ${maskApiKey(apiKey)} refusée par Mistral (HTTP ${connection.httpStatus ?? '?'}). Vérifiez-la dans les Options.`;
  } else {
    setConnectionStatus('Vérification impossible', 'off');
    elements.connectionStatus.title = connection?.error || 'Réseau indisponible : la clé n’a pas pu être vérifiée.';
  }
  return hasKey;
}

async function submitApiKey(event) {
  event.preventDefault();
  const apiKey = elements.apiKeyInput.value.trim();
  if (!apiKey) return;

  elements.apiKeySubmit.disabled = true;
  elements.apiKeyError.hidden = true;

  const response = await chrome.runtime.sendMessage({ type: 'VALIDATE_API_KEY', apiKey });
  if (!response?.valid) {
    elements.apiKeyError.textContent = 'Clé refusée par Mistral (ou réseau indisponible). Vérifiez-la et réessayez.';
    elements.apiKeyError.hidden = false;
    elements.apiKeySubmit.disabled = false;
    return;
  }

  await chrome.runtime.sendMessage({ type: 'SAVE_SETTINGS', settings: { apiKey } });
  elements.apiKeyInput.value = '';
  elements.apiKeySubmit.disabled = false;
  await updateConnectionStatus();
  elements.messageInput.focus();
}

// ============================================
// Historique des discussions
// ============================================

async function saveCurrentConversation() {
  if (conversationHistory.length === 0) return;

  if (!currentConversationId) {
    currentConversationId = Date.now().toString();
  }

  const firstUserMessage = conversationHistory.find(m => m.role === 'user');
  await chrome.runtime.sendMessage({
    type: 'SAVE_CONVERSATION',
    conversation: {
      id: currentConversationId,
      title: (firstUserMessage?.content || 'Discussion').slice(0, 60),
      updatedAt: Date.now(),
      messages: conversationHistory
    }
  });
}

function openSettings() {
  const frame = document.getElementById('settingsFrame');
  if (!frame.src) {
    frame.src = chrome.runtime.getURL('src/options/options.html');
  }
  document.getElementById('settingsModal').hidden = false;
}

async function closeSettings() {
  document.getElementById('settingsModal').hidden = true;
  // La clé API a pu changer dans les paramètres : on rafraîchit l'état
  await updateConnectionStatus();
}

function hideHistory() {
  elements.historyPanel.hidden = true;
  elements.chatContainer.hidden = false;
  forceScrollToBottom();
}

async function showHistory() {
  const response = await chrome.runtime.sendMessage({ type: 'LIST_CONVERSATIONS' });
  const conversations = response?.conversations || [];

  elements.historyList.innerHTML = '';
  elements.historyEmpty.hidden = conversations.length > 0;

  for (const conversation of conversations) {
    const item = document.createElement('li');
    item.className = 'history-item';

    const openButton = document.createElement('button');
    openButton.className = 'history-item-open';
    openButton.addEventListener('click', () => openConversation(conversation));

    const title = document.createElement('span');
    title.className = 'history-item-title';
    title.textContent = conversation.title;

    const date = document.createElement('span');
    date.className = 'history-item-date';
    date.textContent = new Date(conversation.updatedAt).toLocaleString('fr-FR', {
      dateStyle: 'short',
      timeStyle: 'short'
    });

    openButton.append(title, date);

    const deleteButton = document.createElement('button');
    deleteButton.className = 'history-item-delete';
    deleteButton.title = 'Supprimer cette discussion';
    deleteButton.textContent = '✕';
    deleteButton.addEventListener('click', () => deleteConversation(conversation.id));

    item.append(openButton, deleteButton);
    elements.historyList.appendChild(item);
  }

  elements.chatContainer.hidden = true;
  elements.historyPanel.hidden = false;
}

function openConversation(conversation) {
  const wasWaiting = isWaitingForResponse;
  stopResponseTimer();
  isWaitingForResponse = false;
  enableInput(true);
  hidePermissionCard();
  if (wasWaiting && chatPort) chatPort.postMessage({ type: 'END' });
  currentConversationId = conversation.id;
  conversationHistory = [...conversation.messages];
  elements.chatMessages.innerHTML = '';
  for (const message of conversation.messages) {
    appendMessage(message.role, message.content);
    const element = lastMessageOf(message.role);
    if (message.role === 'user') {
      addQuestionActions(element);
    } else {
      addReplyActions(element);
    }
  }
  updatePixelCatState();
  hideHistory();
}

// Actions sous un message : copier (commun), puis les actions propres au rôle
const ICON_COPY = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
  <rect x="9" y="9" width="13" height="13" rx="2"/>
  <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>
</svg>`;
const ICON_EDIT = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
  <path d="M12 20h9"/>
  <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>
</svg>`;
const ICON_REFRESH = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
  <path d="M23 4v6h-6"/><path d="M1 20v-6h6"/>
  <path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"/>
</svg>`;

function addMessageActions(messageElement, buttons) {
  if (!messageElement) return;
  const actions = document.createElement('div');
  actions.className = 'message-actions';
  const copyBtn = document.createElement('button');
  copyBtn.type = 'button';
  copyBtn.className = 'btn-tiny';
  copyBtn.dataset.tip = 'Copier le texte';
  copyBtn.setAttribute('aria-label', 'Copier le texte');
  copyBtn.innerHTML = ICON_COPY;
  copyBtn.addEventListener('click', () => {
    navigator.clipboard.writeText(messageElement.querySelector('.message-text').innerText);
  });
  actions.appendChild(copyBtn);
  for (const { label, icon, onClick } of buttons) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn-tiny';
    btn.dataset.tip = label;
    btn.setAttribute('aria-label', label);
    btn.innerHTML = icon;
    btn.addEventListener('click', onClick);
    actions.appendChild(btn);
  }
  const row = metaRow(messageElement);
  if (!row) return;
  row.appendChild(actions);
}

// Sous une question : copier, et reformuler (remet la question dans la zone de saisie ;
// l'envoi suivant remplace le dernier échange au lieu de l'ajouter dessous)
let reformulatingElement = null;
const DEFAULT_PLACEHOLDER = 'Comment puis-je vous aider ?';

function addQuestionActions(messageElement) {
  addMessageActions(messageElement, [{
    label: 'Reformuler',
    icon: ICON_EDIT,
    onClick: () => {
      reformulatingElement = messageElement;
      elements.messageInput.value = messageElement.querySelector('.message-text').innerText;
      elements.messageInput.placeholder = 'Modifiez la question : elle remplacera le dernier échange';
      resizeInput();
      enableInput(true);
      elements.messageInput.focus();
    }
  }]);
}

// Sous une réponse : copier, et recommencer la recherche sur la même question
function addReplyActions(messageElement) {
  addMessageActions(messageElement, [{
    label: 'Recommencer',
    icon: ICON_REFRESH,
    onClick: regenerateLastReply
  }]);
}

// Retire le dernier échange (question et réponse), à l'écran comme dans l'historique
function removeLastExchange() {
  if (conversationHistory.at(-1)?.role === 'assistant') conversationHistory.pop();
  const userIndex = conversationHistory.findLastIndex(m => m.role === 'user');
  if (userIndex >= 0) conversationHistory.splice(userIndex, 1);
  // La réponse n'est retirée que si elle est bien la dernière bulle (sinon il n'y en a pas pour cet échange)
  const last = elements.chatMessages.lastElementChild;
  if (last?.classList.contains('assistant')) last.remove();
  lastMessageOf('user')?.remove();
}

// Dernier message d'un rôle, même si une réponse vient après (`:last-of-type` ne convient pas ici)
function lastMessageOf(role) {
  const all = elements.chatMessages.querySelectorAll(`.message.${role}`);
  return all[all.length - 1] ?? null;
}

// Recommencer : retire le dernier échange et renvoie la même question
function regenerateLastReply() {
  if (isWaitingForResponse) return;
  const question = conversationHistory.findLast(m => m.role === 'user')?.content;
  if (!question || conversationHistory.at(-1)?.role !== 'assistant') return;
  removeLastExchange();
  elements.messageInput.value = question;
  sendMessage();
}

async function deleteConversation(id) {
  await chrome.runtime.sendMessage({ type: 'DELETE_CONVERSATION', id });
  if (id === currentConversationId) {
    currentConversationId = null;
  }
  showHistory();
}

// Attente de la réponse : une bulle Vibe vide, logo qui tourne, en attendant le premier morceau
function updateLoadingIndicator(show) {
  if (!show) {
    stopResponseTimer();
    updatePixelCatState();
    const stopBtn = elements.stopButton;
    elements.loadingIndicator.appendChild(stopBtn);
    stopBtn.hidden = true;
  }
  elements.loadingIndicator.classList.remove('active');
  if (show) {
    showPendingReply();
  } else {
    clearPendingReply();
  }
}

function showPendingReply() {
  pendingRawText = '';
  appendMessage('assistant', '', false);
  const message = lastMessageOf('assistant');
  message.classList.add('pending');
  const pending = document.createElement('span');
  pending.className = 'reply-pending';
  pending.textContent = 'Vibe écrit...';
  message.querySelector('.message-text').appendChild(pending);
  const stopBtn = elements.stopButton;
  message.querySelector('.message-text').appendChild(stopBtn);
  stopBtn.hidden = false;
  updatePixelCatState();
  scrollToBottom();
}

// Retire le texte d'attente sans masquer Stop pendant le streaming
function clearPendingReply() {
  document.querySelectorAll('.reply-pending').forEach(el => el.remove());
  document.querySelectorAll('.message.pending').forEach(el => el.classList.remove('pending'));
}

function enableInput(enable) {
  elements.messageInput.disabled = !enable;
  elements.sendBtn.disabled = !enable || !elements.messageInput.value.trim();
}

// ============================================
// Historique de conversation
// ============================================

function loadConversationHistory() {
  // L'historique est géré par le service worker
  // On pourrait le sauvegarder localement aussi
}

function addToConversation(role, content) {
  conversationHistory.push({ role, content });
}

// ============================================
// Affichage des messages
// ============================================

function appendMessage(role, content, isStreaming = false) {
  // Supprimer le message de bienvenue
  const welcomeMessage = elements.chatMessages.querySelector('.welcome-message');
  if (welcomeMessage) {
    welcomeMessage.remove();
  }
  
  let messageElement = lastMessageOf(role);
  
  if (!messageElement || !isStreaming) {
    messageElement = document.createElement('div');
    messageElement.className = `message ${role}`;
    
    const avatar = document.createElement('div');
    avatar.className = 'message-avatar';
    if (role === 'user') {
      avatar.textContent = userInitials;
    } else {
      // L'IA est identifiée par le logo de l'application
      const logo = document.createElement('img');
      logo.src = '../../icons/logo.svg';
      logo.alt = 'Vibe';
      avatar.appendChild(logo);
    }
    messageElement.appendChild(avatar);
    
    const contentDiv = document.createElement('div');
    contentDiv.className = 'message-content';
    
    const textDiv = document.createElement('div');
    textDiv.className = 'message-text';
    contentDiv.appendChild(textDiv);
    
    const timeSpan = document.createElement('span');
    timeSpan.className = 'message-time';
    timeSpan.textContent = new Date().toLocaleTimeString('fr-FR', { 
      hour: '2-digit', 
      minute: '2-digit' 
    });
    const metaDiv = document.createElement('div');
    metaDiv.className = 'message-meta';
    metaDiv.appendChild(timeSpan);
    contentDiv.appendChild(metaDiv);
    
    messageElement.appendChild(contentDiv);
    elements.chatMessages.appendChild(messageElement);
  }
  
  const textDiv = messageElement.querySelector('.message-text');
  
  if (isStreaming) {
    // Le premier morceau remplace l'attente de la bulle
    clearPendingReply();
    // Ajouter le chunk
    textDiv.insertAdjacentHTML('beforeend', formatMessageContent(content));
  } else {
    textDiv.innerHTML = formatMessageContent(content);
  }
  
  // Scroll vers le bas
  scrollToBottom();
}

function appendMessageChunk(chunk) {
  if (pendingRawText !== null) pendingRawText += chunk;
  appendMessage('assistant', chunk, true);
}

// ============================================
// Plan numéroté de l'agent : checklist qui se coche étape par étape
// ============================================

let agentPlanSteps = [];

function renderAgentPlan(items) {
  const message = lastMessageOf('assistant');
  const textDiv = message?.querySelector?.('.message-text');
  if (!textDiv || !Array.isArray(items) || items.length === 0) return;
  agentPlanSteps = [];
  const plan = document.createElement('div');
  plan.className = 'agent-plan';
  const title = document.createElement('div');
  title.className = 'agent-plan-title';
  title.textContent = 'Plan';
  plan.appendChild(title);
  const list = document.createElement('ol');
  list.className = 'agent-plan-list';
  for (const item of items) {
    const li = document.createElement('li');
    li.className = 'agent-plan-step';
    li.textContent = String(item);
    list.appendChild(li);
    agentPlanSteps.push(li);
  }
  plan.appendChild(list);
  textDiv.appendChild(plan);
}

function tickAgentPlanStep(index) {
  const li = agentPlanSteps[index - 1];
  if (li) li.classList.add('done');
}

function formatMessageContent(content) {
  return applyMarkdown(escapeHtml(content));
}

// Transforme du texte déjà échappé en HTML : code, gras, italique, tableaux.
// Les blocs de code et le code en ligne sont mis de côté pour ne pas être
// retouchés par le markdown, puis restaurés à la fin.
function applyMarkdown(formatted) {
  const stash = [];
  const stashHtml = (html) => {
    stash.push(html);
    return `\u0000${stash.length - 1}\u0000`;
  };

  // Blocs de code
  formatted = formatted.replace(/```(\w*)\n?([\s\S]*?)```/g, (match, lang, code) => {
    return stashHtml(`<pre><code class="language-${lang}">${escapeHtml(code.trim())}</code></pre>`);
  });

  // Code en ligne
  formatted = formatted.replace(/`([^`]+)`/g, (match, code) => stashHtml(`<code>${code}</code>`));

  // Gras puis italique
  formatted = formatted.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  formatted = formatted.replace(/\*([^*\n]+)\*/g, '<em>$1</em>');

  // Tableaux markdown : ligne | ... | suivie d'une ligne de séparation | --- |
  formatted = renderMarkdownTables(formatted, stashHtml);

  // Séparateurs
  formatted = formatted.replace(/\n\n\n/g, '<br><br>');
  formatted = formatted.replace(/\n\n/g, '<br>');
  formatted = formatted.replace(/\n/g, '<br>');

  // Restaurer les blocs mis de côté
  return formatted.replace(/\u0000(\d+)\u0000/g, (match, index) => stash[Number(index)]);
}

// Convertit les tableaux markdown (lignes | ... | + séparation | --- |) en <table>.
function renderMarkdownTables(text, stashHtml) {
  const lines = text.split('\n');
  const isRow = (line) => line.trim().startsWith('|');
  const cells = (line) => line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());
  const isSeparator = (line) => {
    const parts = cells(line);
    return parts.length > 0 && parts.every((c) => /^:?-+:?$/.test(c));
  };

  const out = [];
  let i = 0;
  while (i < lines.length) {
    if (isRow(lines[i]) && i + 1 < lines.length && isSeparator(lines[i + 1])) {
      const header = cells(lines[i]);
      const rows = [];
      let j = i + 2;
      while (j < lines.length && isRow(lines[j])) {
        rows.push(cells(lines[j]));
        j += 1;
      }
      let html = '<table class="md-table"><thead><tr>';
      for (const h of header) html += `<th>${h}</th>`;
      html += '</tr></thead><tbody>';
      for (const row of rows) {
        html += '<tr>';
        for (const c of row) html += `<td>${c}</td>`;
        html += '</tr>';
      }
      html += '</tbody></table>';
      out.push(stashHtml(html));
      i = j;
    } else {
      out.push(lines[i]);
      i += 1;
    }
  }
  return out.join('\n');
}

function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

function showErrorMessage(error, link = null) {
  const errorDiv = document.createElement('div');
  errorDiv.className = 'error-message';
  errorDiv.textContent = `Erreur: ${error}`;
  if (link) {
    const anchor = document.createElement('a');
    anchor.href = link.url;
    anchor.target = '_blank';
    anchor.rel = 'noopener noreferrer';
    anchor.className = 'error-link';
    anchor.textContent = link.label;
    errorDiv.append(document.createElement('br'), anchor);
  }
  
  elements.chatMessages.appendChild(errorDiv);
  scrollToBottom();
}

function handleChatScroll() {
  const distance = elements.chatMessages.scrollHeight
    - elements.chatMessages.scrollTop
    - elements.chatMessages.clientHeight;
  autoScroll = distance <= 4;
  elements.scrollToBottomBtn.hidden = autoScroll;
}

function forceScrollToBottom() {
  autoScroll = true;
  elements.chatMessages.scrollTop = elements.chatMessages.scrollHeight;
  handleChatScroll();
}

function scrollToBottom() {
  if (!autoScroll) return;
  forceScrollToBottom();
}

// ============================================
// Envoi de message
// ============================================

async function sendMessage() {
  const message = elements.messageInput.value.trim();
  
  if (!message || isWaitingForResponse) {
    return;
  }

  // Débloque l'audio au premier geste utilisateur (politique des navigateurs)
  globalThis.VibeSound?.unlock?.();

  // F11 : raccourci « /nom » = exécuter un workflow approuvé
  if (message.startsWith('/')) {
    await runWorkflowShortcut(message);
    return;
  }

  // Reformulation du dernier message : l'ancien échange est remplacé, pas doublé
  if (reformulatingElement?.isConnected && reformulatingElement === lastMessageOf('user')) {
    removeLastExchange();
  }
  reformulatingElement = null;
  elements.messageInput.placeholder = DEFAULT_PLACEHOLDER;

  // Afficher le message de l'utilisateur
  appendMessage('user', message);
  addQuestionActions(lastMessageOf('user'));

  // Réinitialiser l'input
  elements.messageInput.value = '';
  resizeInput();
  
  // Désactiver l'input pendant l'attente
  enableInput(false);
  isWaitingForResponse = true;
  updateLoadingIndicator(true);
  startResponseTimer(lastMessageOf('assistant'));
  
  try {
    // Contexte de page automatique : la fenêtre active est jointe à chaque
    // message, dans les deux modes. Page illisible (chrome://, site sensible…) :
    // on envoie simplement sans contexte.
    let pageContext = null;
    try {
      const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
      const tabId = tabs[0]?.id;
      if (tabId) {
        const response = await chrome.runtime.sendMessage({ type: 'GET_PAGE_CONTEXT', tabId });
        if (response?.success && response.context) pageContext = response.context;
      }
    } catch {
      pageContext = null;
    }

    // Envoyer le message via le port de chat
    if (chatPort) {
      chatPort.postMessage({
        type: 'MESSAGE',
        content: message,
        conversationId: currentConversationId,
        context: pageContext,
        history: conversationHistory.slice(-10),
        mode: elements.modeSelect.value,
        model: elements.modelSelect.value,
        documents: contextDocs
      });
    } else {
      // Fallback: utiliser onMessage
      chrome.runtime.sendMessage({
        type: 'SEND_MESSAGE',
        message: message,
        context: pageContext,
        tabId: currentTabId
      });
    }
    
    addToConversation('user', message);
  } catch (error) {
    showErrorMessage(error.message);
    isWaitingForResponse = false;
    enableInput(true);
    updateLoadingIndicator(false);
  }
}

// ============================================
// Workflows (F11) : raccourcis /nom et enregistrement
// ============================================

async function runWorkflowShortcut(message) {
  const name = message.slice(1).trim();
  appendMessage('user', message);
  elements.messageInput.value = '';
  resizeInput();
  enableInput(false);
  isWaitingForResponse = true;
  try {
    const response = await chrome.runtime.sendMessage({ type: 'WORKFLOW_RUN', name, tabId: currentTabId });
    if (response?.success) {
      const results = response.results || [];
      const ok = results.filter((r) => r.success).length;
      appendMessage('assistant', `Workflow « ${name} » terminé : ${ok}/${results.length} étapes réussies.`);
      addToConversation('user', message);
    } else {
      showErrorMessage(response?.error || 'Workflow introuvable ou non approuvé');
    }
  } catch (error) {
    showErrorMessage(error.message);
  } finally {
    isWaitingForResponse = false;
    enableInput(true);
  }
}

let recording = false;

async function toggleRecording() {
  const btn = document.getElementById('recordBtn');
  if (!recording) {
    const response = await chrome.runtime.sendMessage({ type: 'WORKFLOW_RECORD_START' });
    if (response?.success) {
      recording = true;
      btn.classList.add('recording');
      btn.title = 'Arrêter l\'enregistrement du workflow';
      appendMessage('assistant', 'Enregistrement en cours : les actions rejouables (navigation, clics par texte, saisies, touches, défilements) sont capturées. Re-cliquez sur ● pour terminer.');
    }
    return;
  }
  const response = await chrome.runtime.sendMessage({ type: 'WORKFLOW_RECORD_STOP' });
  recording = false;
  btn.classList.remove('recording');
  btn.title = 'Enregistrer un workflow';
  if (response?.success) {
    appendMessage('assistant', `Workflow « ${response.workflow.name} » enregistré (${response.workflow.steps.length} étapes). Approuvez-le dans Options → Workflows, puis lancez-le avec /${response.workflow.name}.`);
  } else {
    showErrorMessage(response?.error || 'Enregistrement annulé');
  }
}

// ============================================
// Gestion de l'input
// ============================================

function resizeInput() {
  const input = elements.messageInput;
  input.style.height = 'auto';
  input.style.height = `${Math.min(input.scrollHeight, 120)}px`;
}

// ============================================
// Écouteurs d'événements
// ============================================

function setupEventListeners() {
  // Arbitrage utilisateur : aucune approbation d'action n'est persistante
  elements.permissionDeny.addEventListener('click', () => respondToPermission(false));
  elements.permissionOnce.addEventListener('click', () => respondToPermission(true, 'once'));
  elements.permissionAlways.addEventListener('click', () => respondToPermission(true, 'always'));
  elements.questionSubmit.addEventListener('click', respondToQuestion);
  elements.questionOtherInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      respondToQuestion();
    }
  });

  // Envoyer avec le bouton
  elements.sendBtn.addEventListener('click', sendMessage);
  
  // Envoyer avec Entrée (sans Shift)
  elements.messageInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  });
  
  // Saisie de la clé API
  elements.apiKeySetup.addEventListener('submit', submitApiKey);

  // Paramètres : modale dans le volet
  document.getElementById('openOptionsBtn').addEventListener('click', openSettings);

  // Arrêter la tâche en cours
  elements.stopButton.addEventListener('click', () => {
    stopResponseTimer();
    hidePermissionCard();
    if (chatPort) chatPort.postMessage({ type: 'STOP' });
  });

  // Dictée : enregistre, transcrit via Mistral, insère le texte pour relecture
  document.getElementById('micBtn').addEventListener('click', toggleDictation);

  // F11 : enregistrement de workflow
  document.getElementById('recordBtn').addEventListener('click', toggleRecording);

  // Mode et modèle : mémorisés, pris en compte à l'envoi suivant
  chrome.storage.local.get(['chatMode', 'model']).then(({ chatMode, model }) => {
    if (chatMode && MODE_OPTIONS.some((o) => o.value === chatMode)) elements.modeSelect.value = chatMode;
    if (model && MODEL_OPTIONS.some((o) => o.value === model)) elements.modelSelect.value = model;
    syncModeButton();
    syncModelButton();
  });
  elements.modeSelect.addEventListener('change', () => {
    chrome.storage.local.set({ chatMode: elements.modeSelect.value });
    syncModeButton();
  });
  elements.modelSelect.addEventListener('change', () => {
    chrome.storage.local.set({ model: elements.modelSelect.value });
    syncModelButton();
  });

  // Documents de contexte : ajoutés en texte, joints à chaque message
  elements.addDocBtn.addEventListener('click', () => elements.docInput.click());
  elements.docInput.addEventListener('change', async () => {
    for (const file of elements.docInput.files) {
      const text = (await file.text()).slice(0, MAX_DOC_CHARS);
      contextDocs.push({ name: file.name, text });
    }
    elements.docInput.value = '';
    renderContextChips();
  });
  // La fenêtre se ferme seulement par « Enregistrer » ou « Annuler » (pas de croix, pas de clic à côté)
  window.addEventListener('message', (e) => {
    if (e.source === document.getElementById('settingsFrame').contentWindow && e.data?.type === 'vibe-settings-close') {
      closeSettings();
    }
  });

  // Bouton d'envoi actif seulement s'il y a du texte
  elements.messageInput.addEventListener('input', () => {
    elements.sendBtn.disabled = !elements.messageInput.value.trim() || isWaitingForResponse;
  });

  // Resize de l'input
  elements.messageInput.addEventListener('input', resizeInput);
  // Chat noir de la case de saisie : tête levée pendant la frappe, patrouille
  // pendant le travail, dodo au repos.
  hostPixelCatOnInput();
  updatePixelCatState();
  elements.messageInput.addEventListener('input', () => {
    if (isWaitingForResponse) return;
    setPixelCatState('attentive');
    restartCatIdleTimer();
  });
  elements.messageInput.addEventListener('blur', () => {
    if (isWaitingForResponse) return;
    clearCatIdleTimer();
    setPixelCatState('sleeping');
  });
  setupToolMenus();
  elements.messageInput.addEventListener('paste', resizeInput);
  
  // Lecture du fil : ne pas arracher le scroll si l'utilisateur remonte
  elements.chatMessages.addEventListener('scroll', handleChatScroll, { passive: true });
  elements.scrollToBottomBtn.addEventListener('click', forceScrollToBottom);

  // Historique : bascule entre la liste et la conversation
  elements.historyBtn.addEventListener('click', () => {
    if (elements.historyPanel.hidden) {
      showHistory();
    } else {
      hideHistory();
    }
  });
  
  // Nouvelle conversation
  // Pas de confirm() : il ne s'affiche pas toujours dans le panneau, et chaque discussion est déjà dans l'historique
  elements.clearChatBtn.addEventListener('click', () => {
      stopResponseTimer();
      isWaitingForResponse = false;
      enableInput(true);
      hidePermissionCard();
      updatePixelCatState();
      elements.chatMessages.innerHTML = '';
      conversationHistory = [];
      currentConversationId = null;
      hideHistory();
      
      if (chatPort) {
        chatPort.postMessage({ type: 'END' });
      }
      
      // Réafficher le message de bienvenue
      const welcomeHtml = `
        <div class="welcome-message">
          <div class="welcome-icon">
            <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
              <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/>
              <polyline points="3.27 6.96 12 12.01 20.73 6.96"/>
              <line x1="12" y1="22.08" x2="12" y2="12"/>
            </svg>
          </div>
          <h2>Bonjour !</h2>
          <p>Je suis Vibe, votre assistant Mistral intégré au navigateur.</p>
        </div>
      `;
      elements.chatMessages.innerHTML = welcomeHtml;
  });
}

// ============================================
// Détection des actions dans les messages
// ============================================

// Cette fonction pourrait être étendue pour détecter et afficher
// des boutons d'action dans les messages de l'assistant

// ============================================
// Initialisation au chargement
// ============================================

document.addEventListener('DOMContentLoaded', init);

// Gérer le focus sur l'input
window.addEventListener('load', () => {
  setTimeout(() => {
    elements.messageInput.focus();
  }, 100);
});
