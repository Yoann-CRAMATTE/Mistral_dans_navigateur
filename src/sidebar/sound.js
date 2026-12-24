// Son délicat de fin de réponse — Web Audio, aucun fichier audio.
// Script classique chargé avant sidebar.js ; les appelants utilisent
// globalThis.VibeSound?.… pour rester silencieux si le module est absent.
(() => {
  let context = null;
  let enabled = true;

  function audioContext() {
    if (!context) {
      const AudioContextClass = globalThis.AudioContext || globalThis.webkitAudioContext;
      if (!AudioContextClass) return null;
      context = new AudioContextClass();
    }
    if (context.state === 'suspended') context.resume().catch(() => {});
    return context;
  }

  // À appeler sur un geste utilisateur (envoi d'un message) : les navigateurs
  // bloquent l'audio tant qu'aucun geste n'a eu lieu.
  function unlock() {
    const ac = audioContext();
    if (ac && ac.state === 'suspended') ac.resume().catch(() => {});
  }

  function setEnabled(value) {
    enabled = Boolean(value);
  }

  // Deux notes douces (do5 puis sol5) : attaque rapide, décroissance exponentielle.
  function playComplete() {
    if (!enabled) return;
    try {
      const ac = audioContext();
      if (!ac) return;
      const now = ac.currentTime;
      for (const [frequency, delay] of [[523.25, 0], [783.99, 0.09]]) {
        const osc = ac.createOscillator();
        const gain = ac.createGain();
        osc.type = 'sine';
        osc.frequency.value = frequency;
        gain.gain.setValueAtTime(0.0001, now + delay);
        gain.gain.linearRampToValueAtTime(0.06, now + delay + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + delay + 0.5);
        osc.connect(gain);
        gain.connect(ac.destination);
        osc.start(now + delay);
        osc.stop(now + delay + 0.55);
      }
    } catch {
      // Audio indisponible : on reste silencieux.
    }
  }

  globalThis.VibeSound = { unlock, playComplete, setEnabled };

  // Préférence utilisateur (défaut : activé), rechargée si elle change.
  if (globalThis.chrome?.storage?.local) {
    chrome.storage.local.get('soundEnabled').then(({ soundEnabled }) => {
      if (soundEnabled !== undefined) enabled = soundEnabled !== false;
    }).catch(() => {});
    chrome.storage.onChanged?.addListener?.((changes, area) => {
      if (area === 'local' && changes.soundEnabled) {
        enabled = changes.soundEnabled.newValue !== false;
      }
    });
  }
})();
