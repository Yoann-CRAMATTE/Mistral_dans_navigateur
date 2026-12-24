import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { describe, it } from 'node:test';

const source = readFileSync(new URL('../src/sidebar/sound.js', import.meta.url), 'utf8');

function loadSound({ soundEnabled, state = 'running', withAudio = true } = {}) {
  const oscillators = [];
  const contexts = [];
  class FakeAudioContext {
    constructor() {
      this.state = state;
      this.currentTime = 0;
      this.destination = {};
      this.resumeCount = 0;
      contexts.push(this);
    }
    resume() {
      this.resumeCount += 1;
      this.state = 'running';
      return Promise.resolve();
    }
    createOscillator() {
      const osc = {
        type: '',
        frequency: { value: 0 },
        started: [],
        stopped: [],
        connect() {},
        start(t) { this.started.push(t); },
        stop(t) { this.stopped.push(t); },
      };
      oscillators.push(osc);
      return osc;
    }
    createGain() {
      return {
        gain: {
          calls: [],
          setValueAtTime(...args) { this.calls.push(['set', ...args]); },
          linearRampToValueAtTime(...args) { this.calls.push(['linear', ...args]); },
          exponentialRampToValueAtTime(...args) { this.calls.push(['exp', ...args]); },
        },
        connect() {},
      };
    }
  }
  const sandbox = {
    chrome: {
      storage: {
        local: { get: async () => (soundEnabled === undefined ? {} : { soundEnabled }) },
        onChanged: { addListener() {} },
      },
    },
    console,
  };
  if (withAudio) sandbox.AudioContext = FakeAudioContext;
  vm.createContext(sandbox);
  vm.runInContext(source, sandbox);
  return { sandbox, oscillators, contexts };
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('Son de fin de réponse', () => {
  it('joue deux notes douces (do5 puis sol5) avec enveloppe décroissante', async () => {
    const { sandbox, oscillators } = loadSound();
    await tick();
    sandbox.VibeSound.playComplete();
    assert.strictEqual(oscillators.length, 2);
    assert.deepStrictEqual(oscillators.map((o) => o.frequency.value), [523.25, 783.99]);
    for (const osc of oscillators) {
      assert.strictEqual(osc.type, 'sine');
      assert.strictEqual(osc.started.length, 1);
      assert.strictEqual(osc.stopped.length, 1);
      assert.ok(osc.stopped[0] > osc.started[0]);
    }
  });

  it('ne joue rien quand le son est désactivé (préférence ou setEnabled)', async () => {
    const off = loadSound({ soundEnabled: false });
    await tick();
    off.sandbox.VibeSound.playComplete();
    assert.strictEqual(off.oscillators.length, 0);

    const { sandbox, oscillators } = loadSound();
    await tick();
    sandbox.VibeSound.setEnabled(false);
    sandbox.VibeSound.playComplete();
    assert.strictEqual(oscillators.length, 0);
    sandbox.VibeSound.setEnabled(true);
    sandbox.VibeSound.playComplete();
    assert.strictEqual(oscillators.length, 2);
  });

  it('débloque un contexte audio suspendu au geste utilisateur', async () => {
    const { sandbox, contexts } = loadSound({ state: 'suspended' });
    await tick();
    sandbox.VibeSound.unlock();
    assert.strictEqual(contexts.length, 1);
    assert.ok(contexts[0].resumeCount >= 1);
    assert.strictEqual(contexts[0].state, 'running');
  });

  it('reste silencieux sans API AudioContext', async () => {
    const { sandbox, oscillators } = loadSound({ withAudio: false });
    await tick();
    assert.doesNotThrow(() => sandbox.VibeSound.playComplete());
    assert.strictEqual(oscillators.length, 0);
  });
});
