/**
 * Vibe Browser - Client Mistral API
 * Gère tous les appels à l'API Mistral
 */

const MISTRAL_API_URL = 'https://api.mistral.ai/v1';

// ============================================
// Configuration
// ============================================

/**
 * Configuration du client
 */
export class MistralConfig {
  constructor(apiKey, options = {}) {
    this.apiKey = apiKey;
    this.model = options.model || 'mistral-tiny';
    this.maxTokens = options.maxTokens || 4096;
    this.temperature = options.temperature || 0.7;
    this.stream = options.stream || true;
  }
}

// ============================================
// Client principal
// ============================================

/**
 * Client principal pour l'API Mistral
 */
export class MistralClient {
  /**
   * @param {string} apiKey - Clé API Mistral
   * @param {object} options - Options de configuration
   */
  constructor(apiKey, options = {}) {
    this.config = new MistralConfig(apiKey, options);
    this.apiKey = apiKey;
  }

  /**
   * Effectue une requête à l'API Mistral
   * @param {string} endpoint - Endpoint de l'API (ex: '/chat/completions')
   * @param {object} options - Options de la requête
   * @returns {Promise} - Réponse de l'API
   */
  async request(endpoint, options = {}) {
    const {
      method = 'GET',
      headers = {},
      body = null
    } = options;

    const requestOptions = {
      method,
      headers: {
        'Authorization': `Bearer ${this.apiKey}`,
        'Content-Type': 'application/json',
        ...headers
      },
      body
    };

    const url = `${MISTRAL_API_URL}${endpoint}`;

    try {
      const response = await fetch(url, requestOptions);

      // Gérer les erreurs
      if (!response.ok) {
        const error = await this.handleError(response);
        throw error;
      }

      // Si c'est un streaming, retourner le stream directement
      if (options.stream && response.body) {
        return response.body;
      }

      // Sinon, retourner le JSON
      return await response.json();
    } catch (error) {
      // Erreurs réseau ou autres
      throw new MistralError(
        error.message || 'Network error',
        error.code || 'NETWORK_ERROR',
        error
      );
    }
  }

  /**
   * Gère les erreurs de l'API
   * @param {Response} response - Réponse HTTP
   * @returns {MistralError} - Erreur formatée
   */
  async handleError(response) {
    const status = response.status;
    let message = 'Unknown error';
    let code = `HTTP_${status}`;
    let details = null;

    try {
      details = await response.json();
      message = details.message || details.error || message;
      code = details.code || code;
    } catch (e) {
      // Si la réponse n'est pas du JSON
      try {
        message = await response.text();
      } catch (e2) {
        // Ignorer
      }
    }

    return new MistralError(message, code, details, status);
  }

  // ============================================
  // Méthodes de l'API
  // ============================================

  /**
   * Liste les modèles disponibles
   * @returns {Promise<Array>} - Liste des modèles
   */
  async listModels() {
    const response = await this.request('/models');
    return response.data || response.models || [];
  }

  /**
   * Récupère les informations d'un modèle
   * @param {string} modelId - ID du modèle
   * @returns {Promise<object>} - Informations du modèle
   */
  async getModel(modelId) {
    const response = await this.request(`/models/${modelId}`);
    return response.data || response;
  }

  /**
   * Envoie un message au chat avec streaming
   * @param {Array} messages - Historique des messages
   * @param {object} options - Options supplémentaires
   * @returns {Promise<ReadableStream>} - Stream SSE
   */
  async chat(messages, options = {}) {
    const {
      model = this.config.model,
      max_tokens = this.config.maxTokens,
      temperature = this.config.temperature,
      stream = true
    } = options;

    const requestBody = {
      model,
      messages,
      max_tokens,
      temperature,
      stream
    };

    // Filtrer les valeurs null/undefined
    Object.keys(requestBody).forEach(key => {
      if (requestBody[key] === undefined || requestBody[key] === null) {
        delete requestBody[key];
      }
    });

    return this.request('/chat/completions', {
      method: 'POST',
      body: JSON.stringify(requestBody),
      stream
    });
  }

  /**
   * Envoie un message au chat sans streaming
   * @param {Array} messages - Historique des messages
   * @param {object} options - Options supplémentaires
   * @returns {Promise<object>} - Réponse complète
   */
  async chatComplete(messages, options = {}) {
    const stream = await this.chat(messages, { ...options, stream: false });
    return stream;
  }

  /**
   * Récupère le streaming SSE
   * @param {ReadableStream} stream - Stream à traiter
   * @param {object} callbacks - Callbacks pour les événements
   */
  async processStream(stream, callbacks = {}) {
    const {
      onChunk = () => {},
      onComplete = () => {},
      onError = () => {}
    } = callbacks;

    const reader = stream.getReader();
    let fullResponse = '';

    try {
      while (true) {
        const { done, value } = await reader.read();

        if (done) {
          onComplete(fullResponse);
          break;
        }

        const text = new TextDecoder().decode(value);
        const lines = text.split('\n').filter(line => line.trim() !== '');

        for (const line of lines) {
          if (line.startsWith('data:')) {
            const data = line.slice(5).trim();

            if (data === '[DONE]') {
              onComplete(fullResponse);
              continue;
            }

            try {
              const parsed = JSON.parse(data);
              const content = parsed.choices?.[0]?.delta?.content || '';

              if (content) {
                fullResponse += content;
                onChunk(content);
              }
            } catch (e) {
              console.error('Error parsing SSE data:', e);
            }
          }
        }
      }
    } catch (error) {
      onError(error);
    }
  }

  /**
   * Génère du texte avec un prompt simple
   * @param {string} prompt - Le prompt
   * @param {object} options - Options supplémentaires
   * @returns {Promise<string>} - Texte généré
   */
  async generate(prompt, options = {}) {
    const messages = [
      {
        role: 'user',
        content: prompt
      }
    ];

    if (options.stream) {
      const stream = await this.chat(messages, options);
      return stream;
    }

    const response = await this.chatComplete(messages, options);
    return response.choices?.[0]?.message?.content || '';
  }

  /**
   * Vérifie si la clé API est valide
   * @returns {Promise<boolean>} - true si la clé est valide
   */
  async validateApiKey() {
    try {
      await this.request('/models');
      return true;
    } catch (error) {
      return false;
    }
  }

  /**
   * Récupère les statistiques de l'API (si disponible)
   * @returns {Promise<object>} - Statistiques
   */
  async getStats() {
    try {
      const response = await this.request('/stats');
      return response;
    } catch (error) {
      // L'API stats peut ne pas être disponible
      return { available: false };
    }
  }
}

// ============================================
// Erreur personnalisée
// ============================================

/**
 * Classe d'erreur pour le client Mistral
 */
export class MistralError extends Error {
  /**
   * @param {string} message - Message d'erreur
   * @param {string} code - Code d'erreur
   * @param {object} details - Détails supplémentaires
   * @param {number} status - Code HTTP
   */
  constructor(message, code, details = null, status = null) {
    super(message);
    this.name = 'MistralError';
    this.code = code;
    this.details = details;
    this.status = status;

    // Maintenir le stack trace
    if (Error.captureStackTrace) {
      Error.captureStackTrace(this, MistralError);
    }
  }

  /**
   * Convertit l'erreur en objet
   * @returns {object} - Objet de l'erreur
   */
  toJSON() {
    return {
      name: this.name,
      message: this.message,
      code: this.code,
      details: this.details,
      status: this.status
    };
  }
}

// ============================================
// Export par défaut
// ============================================

export default MistralClient;
