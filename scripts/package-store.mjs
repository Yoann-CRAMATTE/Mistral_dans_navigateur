#!/usr/bin/env node
// Paquet store (Chrome Web Store / Edge Add-ons) : clé API Mistral uniquement.
// Copie l'extension dans un dossier temporaire, y applique les patchs store,
// vérifie le résultat puis produit dist/vibe-browser-store-<version>.zip.
// Le dépôt et le paquet GitHub (npm run package) ne sont pas modifiés :
// le moteur local « compte Vibe » y reste disponible.
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(path.join(os.tmpdir(), 'vibe-store-'));

function patch(file, replacements) {
  const target = path.join(tmp, file);
  let content = readFileSync(target, 'utf8');
  for (const [from, to] of replacements) {
    const found = from instanceof RegExp ? from.test(content) : content.includes(from);
    if (!found) throw new Error(`Patch introuvable dans ${file} : ${String(from).slice(0, 60)}`);
    content = content.replace(from, to);
  }
  writeFileSync(target, content);
}

try {
  // 1. Copie des fichiers de l'extension (sans native-host : inutile en clé API seule)
  for (const entry of ['manifest.json', 'AppInfo.json', 'README.md', 'src', 'icons']) {
    cpSync(path.join(root, entry), path.join(tmp, entry), { recursive: true });
  }

  // 2. Drapeau de build store
  patch('src/shared/build-flag.js', [['export const STORE_BUILD = false;', 'export const STORE_BUILD = true;']]);

  // 3. Manifeste : retrait de la permission nativeMessaging (plus d'hôte natif)
  const manifestPath = path.join(tmp, 'manifest.json');
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  manifest.permissions = manifest.permissions.filter((p) => p !== 'nativeMessaging');
  writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n');

  // 4. Options : masquer le moteur local (option + note + valeur forcée à « api »)
  patch('src/options/options.html', [
    ['            <option value="local">Compte Mistral via Vibe (programme local, prototype)</option>\n', ''],
    [/          <p class="help-text">\n            Le moteur « Vibe »[^\n]*\n          <\/p>\n/, ''],
  ]);
  patch('src/options/options.js', [["engineSelect.value = engine || 'api';", "engineSelect.value = 'api';"]]);

  // 5. Vérifications avant zippage
  const flag = readFileSync(path.join(tmp, 'src/shared/build-flag.js'), 'utf8');
  if (!flag.includes('STORE_BUILD = true')) throw new Error('Drapeau store non activé');
  const checkManifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  if (checkManifest.permissions.includes('nativeMessaging')) throw new Error('nativeMessaging encore présent');
  const checkOptions = readFileSync(path.join(tmp, 'src/options/options.html'), 'utf8');
  if (checkOptions.includes('value="local"')) throw new Error('Option moteur local encore présente');

  // 6. Zip
  const version = checkManifest.version;
  mkdirSync(path.join(root, 'dist'), { recursive: true });
  const out = path.join(root, 'dist', `vibe-browser-store-${version}.zip`);
  rmSync(out, { force: true });
  const zip = spawnSync('zip', ['-r', out, '.', '-x', '*.DS_Store'], { cwd: tmp, encoding: 'utf8' });
  if (zip.status !== 0) throw new Error(`zip a échoué : ${zip.stderr}`);
  const listing = spawnSync('unzip', ['-l', out], { encoding: 'utf8' });
  console.log(`Paquet store créé : ${out}`);
  console.log(listing.stdout.trim().split('\n').slice(-2).join('\n'));
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
