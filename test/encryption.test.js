/**
 * Tests unitaires pour le chiffrement (F8, S8)
 */

import { describe, it, before, after } from 'node:test';
import assert from 'node:assert';

// ============================================
// Note: Ces tests testent la logique de chiffrement
// Dans le navigateur, on utilise WebCrypto (AES-GCM)
// Dans Node.js, on utilise crypto.nodeWebCrypto pour simuler WebCrypto
// ============================================

// On va créer une implémentation simplifiée pour Node.js
// car le code original utilise window.crypto.subtle qui n'existe pas dans Node.js standard

/**
 * Génère une clé AES-GCM
 */
async function generateEncryptionKey() {
  const keyMaterial = await crypto.subtle.generateKey(
    { name: 'AES-GCM', length: 256 },
    true,
    ['encrypt', 'decrypt']
  );
  
  const exportedKey = await crypto.subtle.exportKey('jwk', keyMaterial);
  return exportedKey;
}

/**
 * Chiffre des données avec AES-GCM
 */
async function encryptData(data, keyJwk) {
  const key = await crypto.subtle.importKey(
    'jwk',
    keyJwk,
    { name: 'AES-GCM' },
    false,
    ['encrypt']
  );
  
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encodedData = new TextEncoder().encode(JSON.stringify(data));
  
  const encrypted = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    encodedData
  );
  
  return {
    iv: Array.from(iv),
    data: Array.from(new Uint8Array(encrypted))
  };
}

/**
 * Déchiffre des données avec AES-GCM
 */
async function decryptData(encrypted, keyJwk) {
  const key = await crypto.subtle.importKey(
    'jwk',
    keyJwk,
    { name: 'AES-GCM' },
    false,
    ['decrypt']
  );
  
  const iv = new Uint8Array(encrypted.iv);
  const encryptedData = new Uint8Array(encrypted.data);
  
  const decrypted = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv },
    key,
    encryptedData
  );
  
  return JSON.parse(new TextDecoder().decode(decrypted));
}

// ============================================
// Tests
// ============================================

describe('Chiffrement AES-GCM (S8)', () => {
  let keyJwk;

  before(async () => {
    // Générer une clé pour tous les tests
    keyJwk = await generateEncryptionKey();
  });

  it('devrait générer une clé valide', async () => {
    assert.ok(keyJwk);
    assert.strictEqual(keyJwk.kty, 'oct');
    assert.strictEqual(keyJwk.alg, 'A256GCM');
    assert.ok(typeof keyJwk.k === 'string' && keyJwk.k.length > 0);
    assert.strictEqual(keyJwk.ext, true);
    assert.ok(Array.isArray(keyJwk.key_ops));
  });

  describe('Chiffrement/Déchiffrement', () => {
    it('devrait chiffrer et déchiffrer un objet simple', async () => {
      const data = { nom: 'Test', prénom: 'User', email: 'test@example.com' };
      
      const encrypted = await encryptData(data, keyJwk);
      
      assert.ok(encrypted.iv);
      assert.ok(Array.isArray(encrypted.iv));
      assert.strictEqual(encrypted.iv.length, 12);
      assert.ok(encrypted.data);
      assert.ok(Array.isArray(encrypted.data));
      assert.ok(encrypted.data.length > 0);
      
      const decrypted = await decryptData(encrypted, keyJwk);
      
      assert.deepStrictEqual(decrypted, data);
    });

    it('devrait chiffrer et déchiffrer un profil complet (F8)', async () => {
      const profile = {
        nom: 'Cramatte',
        prénom: 'Yoann',
        email: 'yoann.cramatte@example.com',
        téléphone: '+33 1 23 45 67 89',
        adresse: '123 Rue de Test, 75000 Paris'
      };
      
      const encrypted = await encryptData(profile, keyJwk);
      const decrypted = await decryptData(encrypted, keyJwk);
      
      assert.deepStrictEqual(decrypted, profile);
    });

    it('devrait produire des résultats différents pour le même texte avec des IV différents', async () => {
      const data = { test: 'data' };
      
      const encrypted1 = await encryptData(data, keyJwk);
      const encrypted2 = await encryptData(data, keyJwk);
      
      // Les IV devraient être différents
      assert.notDeepStrictEqual(encrypted1.iv, encrypted2.iv);
      
      // Les données chiffrées devraient être différentes
      assert.notDeepStrictEqual(encrypted1.data, encrypted2.data);
      
      // Mais le déchiffrement devrait donner le même résultat
      const decrypted1 = await decryptData(encrypted1, keyJwk);
      const decrypted2 = await decryptData(encrypted2, keyJwk);
      
      assert.deepStrictEqual(decrypted1, decrypted2);
      assert.deepStrictEqual(decrypted1, data);
    });

    it('devrait produire le même résultat avec le même IV', async () => {
      const data = { test: 'data' };
      const iv = crypto.getRandomValues(new Uint8Array(12));
      
      // Chiffrer avec un IV spécifique
      const key = await crypto.subtle.importKey(
        'jwk',
        keyJwk,
        { name: 'AES-GCM' },
        false,
        ['encrypt']
      );
      
      const encodedData = new TextEncoder().encode(JSON.stringify(data));
      
      const encrypted1 = await crypto.subtle.encrypt(
        { name: 'AES-GCM', iv },
        key,
        encodedData
      );
      
      const encrypted2 = await crypto.subtle.encrypt(
        { name: 'AES-GCM', iv },
        key,
        encodedData
      );
      
      // Les données chiffrées devraient être identiques avec le même IV
      assert.deepStrictEqual(
        Array.from(new Uint8Array(encrypted1)),
        Array.from(new Uint8Array(encrypted2))
      );
    });

    it('devrait échouer le déchiffrement avec une clé incorrecte', async () => {
      const data = { test: 'data' };
      const wrongKeyJwk = await generateEncryptionKey();
      
      const encrypted = await encryptData(data, keyJwk);
      
      // Cela devrait échouer (lancer une erreur ou retourner null)
      // Dans WebCrypto, ça lance une erreur
      try {
        await decryptData(encrypted, wrongKeyJwk);
        assert.fail('Devrait échouer avec une clé incorrecte');
      } catch (e) {
        assert.ok(e instanceof Error, 'Une erreur WebCrypto est attendue');
      }
    });

    it('devrait échouer le déchiffrement avec un IV incorrect', async () => {
      const data = { test: 'data' };
      
      const encrypted = await encryptData(data, keyJwk);
      
      // Modifier l'IV
      encrypted.iv[0] = (encrypted.iv[0] + 1) % 256;
      
      try {
        await decryptData(encrypted, keyJwk);
        assert.fail('Devrait échouer avec un IV incorrect');
      } catch (e) {
        assert.ok(e instanceof Error, 'Une erreur WebCrypto est attendue');
      }
    });

    it('devrait chiffrer des données vides', async () => {
      const data = {};
      
      const encrypted = await encryptData(data, keyJwk);
      const decrypted = await decryptData(encrypted, keyJwk);
      
      assert.deepStrictEqual(decrypted, data);
    });

    it('devrait chiffrer des chaînes longues', async () => {
      const longText = 'a'.repeat(10000);
      const data = { text: longText };
      
      const encrypted = await encryptData(data, keyJwk);
      const decrypted = await decryptData(encrypted, keyJwk);
      
      assert.deepStrictEqual(decrypted, data);
      assert.strictEqual(decrypted.text.length, 10000);
    });

    it('devrait chiffrer des données complexes', async () => {
      const complexData = {
        string: 'test',
        number: 42,
        boolean: true,
        null: null,
        array: [1, 2, 3],
        nested: {
          deep: {
            value: 'nested'
          }
        },
        specialChars: 'éèàçû^$*()@!#'
      };
      
      const encrypted = await encryptData(complexData, keyJwk);
      const decrypted = await decryptData(encrypted, keyJwk);
      
      assert.deepStrictEqual(decrypted, complexData);
    });

    it('devrait gérer les caractères unicode', async () => {
      const unicodeData = {
        emoji: '😀🎉🌟',
        chinese: '你好世界',
        arabic: 'مرحبا',
        hebrew: 'שלום',
        russian: 'Привет',
        french: 'Café au lait'
      };
      
      const encrypted = await encryptData(unicodeData, keyJwk);
      const decrypted = await decryptData(encrypted, keyJwk);
      
      assert.deepStrictEqual(decrypted, unicodeData);
    });
  });

  // ============================================
  // Tests de sécurité (S8)
  // ============================================

  describe('Sécurité du chiffrement', () => {
    it('devrait utiliser AES-GCM avec une clé de 256 bits', async () => {
      const key = await generateEncryptionKey();
      assert.strictEqual(key.alg, 'A256GCM');
      assert.strictEqual(key.kty, 'oct');
      // 256 bits = 32 octets = 43 caractères base64url sans padding
      assert.strictEqual(key.k.length, 43);
    });

    it('devrait utiliser des IV de 12 octets (96 bits)', async () => {
      const data = { test: 'data' };
      const encrypted = await encryptData(data, keyJwk);
      assert.strictEqual(encrypted.iv.length, 12);
    });

    it('les clés devraient être différentes à chaque génération', async () => {
      const key1 = await generateEncryptionKey();
      const key2 = await generateEncryptionKey();
      
      assert.notDeepStrictEqual(key1, key2);
    });
  });

  // ============================================
  // Tests de performance
  // ============================================

  describe('Performance', () => {
    it('devrait chiffrer et déchiffrer rapidement', async () => {
      const data = { 
        nom: 'Test', 
        email: 'test@example.com', 
        texte: 'a'.repeat(1000)
      };
      
      const start = Date.now();
      
      for (let i = 0; i < 100; i++) {
        const encrypted = await encryptData(data, keyJwk);
        await decryptData(encrypted, keyJwk);
      }
      
      const duration = Date.now() - start;
      assert.ok(duration < 5000, `100 cycles de chiffrement/déchiffrement devraient prendre moins de 5 secondes (${duration}ms)`);
    });
  });
});

// ============================================
// Tests d'intégration (si crypto est disponible)
// ============================================

describe('Intégration avec crypto', () => {
  it('devrait avoir crypto disponible', () => {
    assert.ok(typeof crypto !== 'undefined');
    assert.ok(typeof crypto.subtle !== 'undefined');
    assert.ok(typeof crypto.getRandomValues !== 'undefined');
  });

  it('devrait avoir les algorithmes nécessaires', () => {
    assert.ok(crypto.subtle.generateKey);
    assert.ok(crypto.subtle.encrypt);
    assert.ok(crypto.subtle.decrypt);
    assert.ok(crypto.subtle.importKey);
    assert.ok(crypto.subtle.exportKey);
  });
});
