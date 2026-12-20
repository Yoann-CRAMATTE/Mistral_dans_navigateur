// Indicateurs visuels injectés dans les pages pendant le travail de l'assistant.

export const CURSOR_SIZE = 48;
export const CURSOR_COLOR = '#FA500F';
export const BORDER_WIDTH = 4;
export const BORDER_COLOR = '#FA500F';

let currentTabId = null;

async function execute(tabId, func, args = []) {
  if (typeof chrome === 'undefined' || !chrome.scripting) return false;
  try {
    await chrome.scripting.executeScript({ target: { tabId }, func, args });
    return true;
  } catch {
    return false;
  }
}

function moveWorkCursor(px, py, size, color) {
  let cursor = document.getElementById('__vibe_cursor');
  if (!cursor) {
    cursor = document.createElement('div');
    cursor.id = '__vibe_cursor';
    cursor.innerHTML = `<svg width="${size}" height="${size}" viewBox="0 0 24 24"><path d="M3 3l7 17 2.5-7.5L20 10z" fill="${color}" stroke="#FFFFFF" stroke-width="1.5"/></svg>`;
    Object.assign(cursor.style, {
      position: 'fixed',
      zIndex: '2147483647',
      pointerEvents: 'none',
      transition: 'left .35s ease, top .35s ease',
      left: '0px',
      top: '0px',
      width: `${size}px`,
      height: `${size}px`,
    });
    document.documentElement.appendChild(cursor);
  }
  cursor.style.left = `${px}px`;
  cursor.style.top = `${py}px`;
  setTimeout(() => cursor.remove(), 1800);
}

function installWorkBorder(width, color) {
  let border = document.getElementById('__vibe_work_border');
  if (!border) {
    border = document.createElement('div');
    border.id = '__vibe_work_border';
    document.documentElement.appendChild(border);
  }
  Object.assign(border.style, {
    position: 'fixed',
    inset: '0',
    border: `${width}px solid ${color}`,
    boxSizing: 'border-box',
    pointerEvents: 'none',
    zIndex: '2147483646',
  });
}

function removeWorkBorder() {
  document.getElementById('__vibe_work_border')?.remove();
}

export function showWorkCursor(tabId, x, y) {
  return execute(tabId, moveWorkCursor, [x, y, CURSOR_SIZE, CURSOR_COLOR]);
}

export async function startWorkIndicator(tabId) {
  if (currentTabId !== null && currentTabId !== tabId) {
    await stopWorkIndicator(currentTabId);
  }
  const installed = await execute(tabId, installWorkBorder, [BORDER_WIDTH, BORDER_COLOR]);
  if (installed) currentTabId = tabId;
  return installed;
}

export async function stopWorkIndicator(tabId) {
  const removed = await execute(tabId, removeWorkBorder);
  if (currentTabId === tabId) currentTabId = null;
  return removed;
}

export async function stopAllWorkIndicators() {
  if (currentTabId === null) return;
  const tabId = currentTabId;
  currentTabId = null;
  await execute(tabId, removeWorkBorder);
}
