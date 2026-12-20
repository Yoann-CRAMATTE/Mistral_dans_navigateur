/* Panneau « Accès sites », isolé du script historique des options. */
(() => {
  const form = document.getElementById('siteAccessForm');
  const hostnameInput = document.getElementById('siteAccessHostname');
  const decisionInput = document.getElementById('siteAccessDecision');
  const scopeInput = document.getElementById('siteAccessScope');
  const list = document.getElementById('siteAccessList');
  const clearButton = document.getElementById('siteAccessClear');
  const status = document.getElementById('siteAccessStatus');

  const decisionLabels = { allow: 'Autorisé', ask: 'Demande requise', block: 'Bloqué' };

  function showStatus(message, isError = false) {
    status.textContent = message;
    status.classList.toggle('error', isError);
  }

  function render(permissions) {
    list.replaceChildren();
    if (!permissions.length) {
      const empty = document.createElement('p');
      empty.className = 'empty-state';
      empty.textContent = 'Aucune règle personnalisée';
      list.appendChild(empty);
      clearButton.disabled = true;
      return;
    }

    clearButton.disabled = false;
    for (const rule of permissions) {
      const item = document.createElement('div');
      item.className = 'site-access-item';

      const description = document.createElement('div');
      description.className = 'site-access-description';
      const hostname = document.createElement('strong');
      hostname.textContent = rule.hostname;
      const detail = document.createElement('span');
      detail.textContent = `${decisionLabels[rule.decision] || rule.decision} · ${rule.scope === 'once' ? 'session' : 'toujours'}`;
      description.append(hostname, detail);

      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'btn-secondary';
      remove.textContent = 'Retirer';
      remove.addEventListener('click', async () => {
        const response = await chrome.runtime.sendMessage({ type: 'SITE_ACCESS_REMOVE', hostname: rule.hostname });
        if (response?.success) {
          render(response.permissions || []);
          showStatus(`Règle retirée pour ${rule.hostname}.`);
        } else {
          showStatus(response?.error || 'Suppression impossible.', true);
        }
      });

      item.append(description, remove);
      list.appendChild(item);
    }
  }

  async function refresh() {
    const response = await chrome.runtime.sendMessage({ type: 'SITE_ACCESS_LIST' });
    if (response?.success) render(response.permissions || []);
    else showStatus(response?.error || 'Chargement impossible.', true);
  }

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const response = await chrome.runtime.sendMessage({
      type: 'SITE_ACCESS_SET',
      hostname: hostnameInput.value.trim(),
      decision: decisionInput.value,
      scope: scopeInput.value,
    });
    if (!response?.success) {
      showStatus(response?.error || 'Règle invalide.', true);
      return;
    }
    render(response.permissions || []);
    hostnameInput.value = '';
    showStatus('Règle enregistrée.');
  });

  clearButton.addEventListener('click', async () => {
    if (!confirm('Effacer toutes les autorisations et tous les blocages personnalisés ?')) return;
    const response = await chrome.runtime.sendMessage({ type: 'SITE_ACCESS_CLEAR' });
    if (response?.success) {
      render([]);
      showStatus('Règles personnalisées effacées.');
    } else {
      showStatus(response?.error || 'Effacement impossible.', true);
    }
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if ((area === 'local' && changes.sitePermissions) || (area === 'session' && changes.siteSessionPermissions)) {
      refresh().catch(() => {});
    }
  });

  refresh().catch((error) => showStatus(error.message, true));
})();
