const DEFAULT_URL = 'about:blank';

const dom = {
  addressForm: document.getElementById('addressForm'),
  addressInput: document.getElementById('addressInput'),
  alwaysOnTopToggle: document.getElementById('alwaysOnTopToggle'),
  borderlessToggle: document.getElementById('borderlessToggle'),
  openButton: document.getElementById('openButton'),
  resetDrmButton: document.getElementById('resetDrmButton'),
  statusHint: document.getElementById('statusHint'),
  serviceButtons: Array.from(document.querySelectorAll('.service-chip[data-url]'))
};

let currentState;

function normalizeUrl(value) {
  const trimmed = value.trim();

  if (!trimmed) {
    return DEFAULT_URL;
  }

  if (/^(https?:\/\/|about:)/i.test(trimmed)) {
    return trimmed;
  }

  return `https://${trimmed}`;
}

function setStatus(text) {
  dom.statusHint.textContent = text;
}

async function openPlayback(url) {
  const normalizedUrl = normalizeUrl(url);

  if (normalizedUrl === DEFAULT_URL) {
    setStatus('Escribe una URL o usa uno de los accesos rapidos.');
    return;
  }

  dom.addressInput.value = normalizedUrl;
  setStatus('Abriendo reproductor...');
  await window.onTopAPI.setLastUrl(normalizedUrl);

  try {
    const result = await window.onTopAPI.openDrmPlayer(normalizedUrl);
    const browserName = result?.browser?.name || 'el navegador';
    setStatus(`Reproductor abierto en ${browserName}. Los checks afectan esa ventana.`);
  } catch (error) {
    setStatus(error?.message || 'No se pudo abrir el reproductor.');
  }
}

async function resetDrmProfiles() {
  try {
    const result = await window.onTopAPI.resetDrmProfiles();
    const total = result?.removed?.length || 0;
    const failed = result?.failed?.length || 0;

    if (failed > 0) {
      setStatus('No se pudieron borrar algunos perfiles. Cierra Edge/Chrome y reintenta.');
      return;
    }

    setStatus(total > 0 ? 'Se reinicio la sesion DRM.' : 'No habia perfiles DRM para limpiar.');
  } catch (error) {
    setStatus(error?.message || 'No se pudo reiniciar la sesion DRM.');
  }
}

async function boot() {
  currentState = await window.onTopAPI.getWindowState();

  dom.addressInput.value = currentState.lastUrl || '';
  dom.alwaysOnTopToggle.checked = Boolean(currentState.playerAlwaysOnTop);
  dom.borderlessToggle.checked = Boolean(currentState.playerBorderless);

  if (currentState.drmBrowser) {
    setStatus(
      `Abrira el reproductor en ${currentState.drmBrowser.name}. Siempre visible y sin bordes afectan la ventana externa.`
    );
  } else {
    setStatus('No se encontro Edge ni Chrome instalados.');
  }

  dom.addressForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    await openPlayback(dom.addressInput.value);
  });

  for (const button of dom.serviceButtons) {
    button.addEventListener('click', async () => {
      await openPlayback(button.dataset.url);
    });
  }

  dom.alwaysOnTopToggle.addEventListener('change', async (event) => {
    currentState = await window.onTopAPI.setPlayerAlwaysOnTop(event.target.checked);
    const browserName = currentState?.appliedToBrowser?.name;

    if (browserName) {
      setStatus(`Siempre visible actualizado para ${browserName}.`);
    }
  });

  dom.borderlessToggle.addEventListener('change', async (event) => {
    currentState = await window.onTopAPI.setPlayerBorderless(event.target.checked);
    const browserName = currentState?.appliedToBrowser?.name;

    if (browserName) {
      setStatus(`Sin bordes actualizado para ${browserName}.`);
    }
  });

  dom.resetDrmButton.addEventListener('click', async () => {
    await resetDrmProfiles();
  });

  window.addEventListener('keydown', (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'l') {
      event.preventDefault();
      dom.addressInput.focus();
      dom.addressInput.select();
    }
  });
}

boot();
