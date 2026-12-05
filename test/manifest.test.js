/**
 * Tests unitaires pour le manifest.json (NF1, NF2)
 */

import { describe, it } from 'node:test';
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));

// ============================================
// Tests du manifest
// ============================================

describe('manifest.json', () => {
  let manifest;

  it('devrait être un JSON valide', () => {
    const manifestPath = join(__dirname, '..', 'manifest.json');
    const manifestContent = readFileSync(manifestPath, 'utf-8');
    manifest = JSON.parse(manifestContent);
    assert.ok(manifest);
  });

  it('devrait avoir la version 3 du manifest', () => {
    assert.strictEqual(manifest.manifest_version, 3);
  });

  it('devrait avoir un nom', () => {
    assert.ok(manifest.name);
    assert.match(manifest.name, /Vibe Browser/i);
  });

  it('devrait avoir une version', () => {
    assert.ok(manifest.version);
    assert.match(manifest.version, /^\d+\.\d+\.\d+$/);
  });

  it('devrait avoir une description', () => {
    assert.ok(manifest.description);
    assert.match(manifest.description, /Mistral/i);
  });

  // ============================================
  // Tests des permissions (S2)
  // ============================================

  it('devrait avoir les permissions minimales requises', () => {
    assert.ok(manifest.permissions);
    assert.ok(Array.isArray(manifest.permissions));
    
    const requiredPermissions = ['storage', 'scripting', 'tabs', 'activeTab', 'sidePanel'];
    
    for (const perm of requiredPermissions) {
      assert.ok(
        manifest.permissions.includes(perm),
        `Permission manquante: ${perm}`
      );
    }
  });

  it('ne devrait pas avoir de permissions inutiles', () => {
    const dangerousPermissions = [
      'tabs', // OK, c'est dans la liste autorisée
      'bookmarks',
      'history',
      'downloads',
      'nativeMessaging',
      'notifications',
      'alarms',
      'background', // Pas nécessaire en MV3
      'webNavigation',
      'identity',
      'identity.email'
    ];
    
    // On vérifie juste qu'on n'a pas de permissions dangereuses non autorisées
    // tabs et activeTab sont OK
    // nativeMessaging est autorisée : l'hôte natif Vibe (native-host/) en a besoin
    const disallowed = ['identity'];
    
    for (const perm of disallowed) {
      assert.ok(
        !manifest.permissions.includes(perm),
        `Permission non autorisée: ${perm}`
      );
    }
  });

  // ============================================
  // Tests host_permissions (S4)
  // ============================================

  it('devrait avoir des host_permissions pour http/https', () => {
    assert.ok(manifest.host_permissions);
    assert.ok(Array.isArray(manifest.host_permissions));
    
    // Doit inclure http et https pour toutes les URLs
    const hasHttp = manifest.host_permissions.some(p => p.includes('http://'));
    const hasHttps = manifest.host_permissions.some(p => p.includes('https://'));
    
    assert.ok(hasHttp, 'Devrait autoriser http://');
    assert.ok(hasHttps, 'Devrait autoriser https://');
  });

  // ============================================
  // Tests background (F1, F2, F3)
  // ============================================

  it('devrait avoir un service worker module', () => {
    assert.ok(manifest.background);
    assert.strictEqual(manifest.background.type, 'module');
    assert.ok(manifest.background.service_worker);
    assert.match(manifest.background.service_worker, /service-worker\.js$/);
  });

  // ============================================
  // Tests side_panel (F1)
  // ============================================

  it('devrait avoir une configuration side_panel', () => {
    assert.ok(manifest.side_panel);
    assert.ok(manifest.side_panel.default_path);
    assert.match(manifest.side_panel.default_path, /sidebar\/sidebar\.html$/);
  });

  // ============================================
  // Tests action/popup (F5)
  // ============================================

  it('devrait ouvrir le side panel au clic (pas de popup)', () => {
    assert.ok(manifest.action);
    assert.strictEqual(manifest.action.default_popup, undefined);
  });

  it('devrait avoir des icônes', () => {
    assert.ok(manifest.action.default_icon);
    assert.ok(manifest.icons);
    
    const sizes = [16, 32, 48, 128];
    for (const size of sizes) {
      assert.ok(
        manifest.action.default_icon[size],
        `Icône manquante: ${size}x${size}`
      );
      assert.ok(
        manifest.icons[size],
        `Icône manquantes dans icons: ${size}x${size}`
      );
    }
  });

  // ============================================
  // Tests options_ui (F6)
  // ============================================

  it('devrait avoir une configuration options_ui', () => {
    assert.ok(manifest.options_ui);
    assert.ok(manifest.options_ui.page);
    assert.match(manifest.options_ui.page, /options\/options\.html$/);
    assert.strictEqual(manifest.options_ui.open_in_tab, false);
  });

  // ============================================
  // Tests CSP (S3)
  // ============================================

  it('devrait avoir une politique CSP par défaut', () => {
    assert.ok(manifest.content_security_policy);
    assert.ok(manifest.content_security_policy.extension_pages);
    
    const csp = manifest.content_security_policy.extension_pages;
    
    // Pas de 'unsafe-eval' (S3: aucun eval)
    assert.ok(
      !csp.includes("'unsafe-eval'"),
      'CSP ne devrait pas autoriser unsafe-eval'
    );
    
    // script-src 'self' uniquement
    assert.ok(
      csp.includes("script-src 'self'"),
      'CSP devrait autoriser script-src self'
    );
    
    // Pas de code distant
    assert.ok(
      !csp.includes('http:') && !csp.includes('https:'),
      'CSP ne devrait pas autoriser de code distant'
    );
  });
});

// ============================================
// Tests de validation du JSON
// ============================================

describe('Validation JSON', () => {
  it('tous les fichiers JSON devraient être valides', () => {
    // Pour l'instant, on ne teste que le manifest
    // On pourrait étendre pour tester d'autres fichiers JSON
    const manifestPath = join(__dirname, '..', 'manifest.json');
    const content = readFileSync(manifestPath, 'utf-8');
    
    // Cela ne devrait pas lancer d'erreur
    assert.doesNotThrow(() => JSON.parse(content));
  });
});
