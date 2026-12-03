/**
 * Tests unitaires pour les contrats de messages
 */

import { describe, it } from 'node:test';
import assert from 'node:assert';

// On doit importer les fonctions depuis le module
// Pour Node.js, on utilise import()

// ============================================
// Tests des types de messages
// ============================================

describe('Contrats de messages', async () => {
  // Import dynamique car c'est un module ES
  const messagesModule = await import('../src/shared/messages.js');
  
  const {
    MessageTypes,
    ActionTypes,
    startChatMessage,
    sendMessageMessage,
    getPageContextMessage,
    validateActionsMessage,
    executeActionsMessage,
    isSensitiveUrlMessage,
    getSettingsMessage,
    saveSettingsMessage,
    validateApiKeyMessage,
    saveProfileMessage,
    getProfileMessage,
    fillFormMessage,
    clearMemoryMessage,
    saveTemplateMessage,
    getTemplatesMessage,
    deleteTemplateMessage,
    applyTemplateMessage,
    navigateAction,
    clickAction,
    fillAction,
    scrollAction,
    createTemplate,
    createPageContext,
    ProfileFields
  } = messagesModule;

  it('devrait exporter tous les types de messages', () => {
    assert.ok(MessageTypes);
    assert.ok(ActionTypes);
    assert.ok(MessageTypes.START_CHAT);
    assert.ok(MessageTypes.SEND_MESSAGE);
    assert.ok(MessageTypes.CHAT_CHUNK);
    assert.ok(MessageTypes.GET_PAGE_CONTEXT);
    assert.ok(MessageTypes.VALIDATE_ACTIONS);
    assert.ok(MessageTypes.EXECUTE_ACTIONS);
    assert.ok(MessageTypes.IS_SENSITIVE_URL);
    assert.ok(MessageTypes.GET_SETTINGS);
    assert.ok(MessageTypes.SAVE_SETTINGS);
    assert.ok(MessageTypes.VALIDATE_API_KEY);
    assert.ok(MessageTypes.SAVE_PROFILE);
    assert.ok(MessageTypes.GET_PROFILE);
    assert.ok(MessageTypes.FILL_FORM);
    assert.ok(MessageTypes.CLEAR_MEMORY);
    assert.ok(MessageTypes.SAVE_TEMPLATE);
    assert.ok(MessageTypes.GET_TEMPLATES);
    assert.ok(MessageTypes.DELETE_TEMPLATE);
    assert.ok(MessageTypes.APPLY_TEMPLATE);
  });

  it('devrait exporter tous les types d\'actions', () => {
    assert.ok(ActionTypes.NAVIGATE);
    assert.ok(ActionTypes.CLICK);
    assert.ok(ActionTypes.FILL);
    assert.ok(ActionTypes.SCROLL);
  });

  // ============================================
  // Tests des factory functions
  // ============================================

  describe('Factory functions', () => {
    it('startChatMessage devrait créer un message valide', () => {
      const message = startChatMessage();
      assert.strictEqual(message.type, MessageTypes.START_CHAT);
    });

    it('sendMessageMessage devrait créer un message valide', () => {
      const message = sendMessageMessage('Hello', null, 123);
      assert.strictEqual(message.type, MessageTypes.SEND_MESSAGE);
      assert.strictEqual(message.message, 'Hello');
      assert.strictEqual(message.context, null);
      assert.strictEqual(message.tabId, 123);
    });

    it('getPageContextMessage devrait créer un message valide', () => {
      const message = getPageContextMessage(456);
      assert.strictEqual(message.type, MessageTypes.GET_PAGE_CONTEXT);
      assert.strictEqual(message.tabId, 456);
    });

    it('validateActionsMessage devrait créer un message valide', () => {
      const actions = [
        { type: 'click', selector: 'button' },
        { type: 'fill', selector: 'input', value: 'test' }
      ];
      const message = validateActionsMessage(actions);
      assert.strictEqual(message.type, MessageTypes.VALIDATE_ACTIONS);
      assert.deepStrictEqual(message.actions, actions);
    });

    it('executeActionsMessage devrait créer un message valide', () => {
      const actions = [{ type: 'click', selector: 'button' }];
      const message = executeActionsMessage(789, actions);
      assert.strictEqual(message.type, MessageTypes.EXECUTE_ACTIONS);
      assert.strictEqual(message.tabId, 789);
      assert.deepStrictEqual(message.actions, actions);
    });

    it('isSensitiveUrlMessage devrait créer un message valide', () => {
      const message = isSensitiveUrlMessage('https://example.com');
      assert.strictEqual(message.type, MessageTypes.IS_SENSITIVE_URL);
      assert.strictEqual(message.url, 'https://example.com');
    });

    it('getSettingsMessage devrait créer un message valide', () => {
      const message = getSettingsMessage();
      assert.strictEqual(message.type, MessageTypes.GET_SETTINGS);
    });

    it('saveSettingsMessage devrait créer un message valide', () => {
      const settings = { apiKey: 'test', model: 'test' };
      const message = saveSettingsMessage(settings);
      assert.strictEqual(message.type, MessageTypes.SAVE_SETTINGS);
      assert.deepStrictEqual(message.settings, settings);
    });

    it('validateApiKeyMessage devrait créer un message valide', () => {
      const message = validateApiKeyMessage('test-key');
      assert.strictEqual(message.type, MessageTypes.VALIDATE_API_KEY);
      assert.strictEqual(message.apiKey, 'test-key');
    });

    it('saveProfileMessage devrait créer un message valide', () => {
      const profile = { nom: 'Test', prénom: 'User' };
      const message = saveProfileMessage(profile);
      assert.strictEqual(message.type, MessageTypes.SAVE_PROFILE);
      assert.deepStrictEqual(message.profile, profile);
    });

    it('getProfileMessage devrait créer un message valide', () => {
      const message = getProfileMessage();
      assert.strictEqual(message.type, MessageTypes.GET_PROFILE);
    });

    it('fillFormMessage devrait créer un message valide', () => {
      const profile = { nom: 'Test' };
      const message = fillFormMessage(123, profile, { confirm: true });
      assert.strictEqual(message.type, MessageTypes.FILL_FORM);
      assert.strictEqual(message.tabId, 123);
      assert.deepStrictEqual(message.profile, profile);
      assert.deepStrictEqual(message.options, { confirm: true });
    });

    it('clearMemoryMessage devrait créer un message valide', () => {
      const message = clearMemoryMessage();
      assert.strictEqual(message.type, MessageTypes.CLEAR_MEMORY);
    });

    it('saveTemplateMessage devrait créer un message valide', () => {
      const template = { id: '1', name: 'Test', content: 'Hello' };
      const message = saveTemplateMessage(template);
      assert.strictEqual(message.type, MessageTypes.SAVE_TEMPLATE);
      assert.deepStrictEqual(message.template, template);
    });

    it('getTemplatesMessage devrait créer un message valide', () => {
      const message = getTemplatesMessage();
      assert.strictEqual(message.type, MessageTypes.GET_TEMPLATES);
    });

    it('deleteTemplateMessage devrait créer un message valide', () => {
      const message = deleteTemplateMessage('123');
      assert.strictEqual(message.type, MessageTypes.DELETE_TEMPLATE);
      assert.strictEqual(message.id, '123');
    });

    it('applyTemplateMessage devrait créer un message valide', () => {
      const template = { content: 'Hello {{name}}' };
      const variables = { name: 'World' };
      const message = applyTemplateMessage(template, variables);
      assert.strictEqual(message.type, MessageTypes.APPLY_TEMPLATE);
      assert.deepStrictEqual(message.template, template);
      assert.deepStrictEqual(message.variables, variables);
    });
  });

  // ============================================
  // Tests des actions
  // ============================================

  describe('Action creators', () => {
    it('navigateAction devrait créer une action valide', () => {
      const action = navigateAction('https://example.com');
      assert.strictEqual(action.type, ActionTypes.NAVIGATE);
      assert.strictEqual(action.url, 'https://example.com');
    });

    it('clickAction devrait créer une action valide', () => {
      const action = clickAction('#button');
      assert.strictEqual(action.type, ActionTypes.CLICK);
      assert.strictEqual(action.selector, '#button');
    });

    it('fillAction devrait créer une action valide', () => {
      const action = fillAction('#input', 'test value');
      assert.strictEqual(action.type, ActionTypes.FILL);
      assert.strictEqual(action.selector, '#input');
      assert.strictEqual(action.value, 'test value');
    });

    it('scrollAction devrait créer une action valide', () => {
      const action = scrollAction('#element', 'bottom');
      assert.strictEqual(action.type, ActionTypes.SCROLL);
      assert.strictEqual(action.selector, '#element');
      assert.strictEqual(action.value, 'bottom');
    });
  });

  // ============================================
  // Tests des structures
  // ============================================

  describe('Data structures', () => {
    it('createTemplate devrait créer un template valide', () => {
      const template = createTemplate('123', 'Test Template', 'Content', '2024-01-01');
      assert.strictEqual(template.id, '123');
      assert.strictEqual(template.name, 'Test Template');
      assert.strictEqual(template.content, 'Content');
      assert.strictEqual(template.createdAt, '2024-01-01');
    });

    it('createTemplate devrait utiliser la date actuelle par défaut', () => {
      const template = createTemplate('123', 'Test');
      assert.ok(template.createdAt);
      assert.ok(new Date(template.createdAt).getTime() > 0);
    });

    it('createPageContext devrait créer un contexte valide', () => {
      const context = createPageContext('Title', 'https://example.com', 'Text', 'Selection');
      assert.strictEqual(context.title, 'Title');
      assert.strictEqual(context.url, 'https://example.com');
      assert.strictEqual(context.text, 'Text');
      assert.strictEqual(context.selection, 'Selection');
    });
  });

  // ============================================
  // Tests des champs de profil
  // ============================================

  describe('ProfileFields', () => {
    it('devrait exporter tous les champs de profil', () => {
      assert.ok(ProfileFields.NOM);
      assert.ok(ProfileFields.PRENOM);
      assert.ok(ProfileFields.EMAIL);
      assert.ok(ProfileFields.TELEPHONE);
      assert.ok(ProfileFields.ADRESSE);
    });

    it('les valeurs devraient être correctes', () => {
      assert.strictEqual(ProfileFields.NOM, 'nom');
      assert.strictEqual(ProfileFields.PRENOM, 'prénom');
      assert.strictEqual(ProfileFields.EMAIL, 'email');
      assert.strictEqual(ProfileFields.TELEPHONE, 'téléphone');
      assert.strictEqual(ProfileFields.ADRESSE, 'adresse');
    });
  });
});
