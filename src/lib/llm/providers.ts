import { VaultAIProvider } from '@/types';
import defaultProviderHosts from './providerHosts.json';

export const AI_PROVIDER_HOSTS: string[] = (() => {
  const raw =
    typeof process !== 'undefined' && process.env && process.env.NEXT_PUBLIC_AI_PROVIDER_HOSTS;
  if (raw && typeof raw === 'string' && raw.trim().length > 0) {
    const parsed = raw
      .trim()
      .split(/\s+/)
      .filter((h) => h.startsWith('https://'));
    if (parsed.length > 0) return parsed;
  }
  return defaultProviderHosts;
})();

export interface LlmMessage {
  role: 'user' | 'assistant' | 'system';
  content: string;
}

export interface BrowserLlmRequest {
  provider: VaultAIProvider;
  apiKey: string;
  model?: string;
  systemInstruction: string;
  messages: LlmMessage[];
  temperature?: number;
  responseMimeType?: 'application/json' | 'text/plain';
  jsonSchema?: Record<string, unknown>;
}

export interface BrowserLlmResponse {
  ok: true;
  provider: VaultAIProvider;
  model: string;
  rawText: string;
}

export interface BrowserLlmError {
  ok: false;
  provider: VaultAIProvider;
  model: string;
  error: string;
  code: 'MISSING_KEY' | 'INVALID_KEY' | 'CORS_BLOCKED' | 'RATE_LIMIT' | 'PROVIDER_ERROR';
}

export const VAULT_PROVIDER_META: Record<
  VaultAIProvider,
  {
    name: string;
    tag: string;
    defaultModel: string;
    getUrl: string;
    models: { id: string; label: string }[];
  }
> = {
  gemini: {
    name: 'Google Gemini',
    tag: 'Recommended default · Browser CORS supported',
    defaultModel: 'gemini-2.5-flash',
    getUrl: 'https://aistudio.google.com/app/apikey',
    models: [
      { id: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash (Fast)' },
      { id: 'gemini-2.5-pro', label: 'Gemini 2.5 Pro (Deep reasoning)' },
    ],
  },
  openrouter: {
    name: 'OpenRouter',
    tag: 'Multi-model · Browser CORS supported',
    defaultModel: 'openai/gpt-4o-mini',
    getUrl: 'https://openrouter.ai/keys',
    models: [
      { id: 'openai/gpt-4o-mini', label: 'GPT-4o Mini' },
      { id: 'google/gemini-2.5-flash', label: 'Gemini 2.5 Flash' },
      { id: 'anthropic/claude-3.5-sonnet', label: 'Claude 3.5 Sonnet' },
    ],
  },
  mistral: {
    name: 'Mistral AI',
    tag: 'European Open AI',
    defaultModel: 'mistral-small-latest',
    getUrl: 'https://console.mistral.ai/api-keys/',
    models: [
      { id: 'mistral-small-latest', label: 'Mistral Small' },
      { id: 'mistral-large-latest', label: 'Mistral Large' },
    ],
  },
  anthropic: {
    name: 'Anthropic Claude',
    tag: 'Direct browser access header enabled',
    defaultModel: 'claude-3-5-sonnet-latest',
    getUrl: 'https://console.anthropic.com/settings/keys',
    models: [
      { id: 'claude-3-5-sonnet-latest', label: 'Claude 3.5 Sonnet' },
      { id: 'claude-3-5-haiku-latest', label: 'Claude 3.5 Haiku' },
    ],
  },
};

export const BROWSER_BLOCKED_MESSAGE =
  'This provider does not allow calls from a browser. Choose Gemini or another provider that does.';

function sanitizeErrorText(text: string, apiKey: string): string {
  if (!text) return 'Provider request failed';
  let out = text;
  if (apiKey && apiKey.length >= 4) {
    out = out.split(apiKey).join('[redacted]');
  }
  return out;
}

function isLikelyCorsOrNetworkBlock(err: unknown): boolean {
  if (!err) return false;
  const msg = err instanceof Error ? err.message : String(err);
  return (
    err instanceof TypeError ||
    /failed to fetch|networkerror|cors|cross-origin|blocked/i.test(msg)
  );
}

/**
 * Execute an LLM request directly from the browser using the decrypted in-memory API key.
 * Keys are sent exclusively in HTTP headers (never in URLs) and NEVER sent to the app's own server.
 */
export async function callLlmFromBrowser(
  req: BrowserLlmRequest,
  fetchImpl: typeof fetch = fetch
): Promise<BrowserLlmResponse | BrowserLlmError> {
  const provider: VaultAIProvider = req.provider || 'gemini';
  const model = (req.model || '').trim() || VAULT_PROVIDER_META[provider].defaultModel;
  const apiKey = (req.apiKey || '').trim();

  if (!apiKey) {
    return {
      ok: false,
      provider,
      model,
      error: `Vault is locked or missing a key for ${VAULT_PROVIDER_META[provider].name}.`,
      code: 'MISSING_KEY',
    };
  }

  const temperature = typeof req.temperature === 'number' ? req.temperature : 0.3;

  try {
    if (provider === 'gemini') {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
        model
      )}:generateContent`;

      const contents: { role: 'user' | 'model'; parts: { text: string }[] }[] = [];
      for (const m of req.messages.filter((msg) => msg.role !== 'system')) {
        const role: 'user' | 'model' = m.role === 'assistant' ? 'model' : 'user';
        if (contents.length > 0 && contents[contents.length - 1].role === role) {
          contents[contents.length - 1].parts[0].text += `\n\n${m.content}`;
        } else {
          contents.push({ role, parts: [{ text: m.content }] });
        }
      }
      if (contents.length === 0) {
        contents.push({ role: 'user', parts: [{ text: 'Proceed.' }] });
      } else if (contents[0].role !== 'user') {
        contents.unshift({ role: 'user', parts: [{ text: 'Context:' }] });
      }

      const generationConfig: Record<string, unknown> = { temperature };
      if (req.responseMimeType === 'application/json') {
        generationConfig.responseMimeType = 'application/json';
      }

      const res = await fetchImpl(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey,
        },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: req.systemInstruction }] },
          contents,
          generationConfig,
        }),
      });

      const data = await res.json().catch(() => null);
      if (!res.ok) {
        if (res.status === 401 || res.status === 403) {
          return {
            ok: false,
            provider,
            model,
            error: 'Google Gemini rejected this API key (401/403). Verify your key and try again.',
            code: 'INVALID_KEY',
          };
        }
        if (res.status === 429) {
          return {
            ok: false,
            provider,
            model,
            error: 'Google Gemini rate limit reached (429). Please retry shortly.',
            code: 'RATE_LIMIT',
          };
        }
        const detail = sanitizeErrorText(data?.error?.message || `HTTP ${res.status}`, apiKey);
        return { ok: false, provider, model, error: `Gemini error: ${detail}`, code: 'PROVIDER_ERROR' };
      }

      const parts = data?.candidates?.[0]?.content?.parts;
      const rawText = Array.isArray(parts)
        ? parts.map((p: { text?: string }) => p.text || '').join('')
        : '';
      return { ok: true, provider, model, rawText };
    }

    if (provider === 'openrouter' || provider === 'mistral') {
      const endpoint =
        provider === 'openrouter'
          ? 'https://openrouter.ai/api/v1/chat/completions'
          : 'https://api.mistral.ai/v1/chat/completions';

      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      };
      if (provider === 'openrouter') {
        headers['X-Title'] = 'LottoBet';
      }

      const payload: Record<string, unknown> = {
        model,
        temperature,
        messages: [
          { role: 'system', content: req.systemInstruction },
          ...req.messages.map((m) => ({
            role: m.role === 'assistant' ? 'assistant' : m.role === 'system' ? 'system' : 'user',
            content: m.content,
          })),
        ],
      };
      if (req.responseMimeType === 'application/json') {
        payload.response_format = { type: 'json_object' };
      }

      const res = await fetchImpl(endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
      });

      const data = await res.json().catch(() => null);
      if (!res.ok) {
        if (res.status === 401 || res.status === 403) {
          return {
            ok: false,
            provider,
            model,
            error: `${VAULT_PROVIDER_META[provider].name} rejected this API key (${res.status}).`,
            code: 'INVALID_KEY',
          };
        }
        if (res.status === 429) {
          return {
            ok: false,
            provider,
            model,
            error: `${VAULT_PROVIDER_META[provider].name} rate limit reached (429).`,
            code: 'RATE_LIMIT',
          };
        }
        const detail = sanitizeErrorText(
          data?.error?.message || data?.message || `HTTP ${res.status}`,
          apiKey
        );
        return {
          ok: false,
          provider,
          model,
          error: `${VAULT_PROVIDER_META[provider].name} error: ${detail}`,
          code: 'PROVIDER_ERROR',
        };
      }

      const rawText = data?.choices?.[0]?.message?.content || '';
      return { ok: true, provider, model, rawText };
    }

    if (provider === 'anthropic') {
      const res = await fetchImpl('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': apiKey,
          'anthropic-version': '2023-06-01',
          'anthropic-dangerous-direct-browser-access': 'true',
        },
        body: JSON.stringify({
          model,
          max_tokens: 1800,
          temperature,
          system: req.systemInstruction,
          messages: req.messages
            .filter((m) => m.role !== 'system')
            .map((m) => ({
              role: m.role === 'assistant' ? 'assistant' : 'user',
              content: m.content,
            })),
        }),
      });

      const data = await res.json().catch(() => null);
      if (!res.ok) {
        if (res.status === 401 || res.status === 403) {
          return {
            ok: false,
            provider,
            model,
            error: 'Anthropic rejected this API key (401/403).',
            code: 'INVALID_KEY',
          };
        }
        if (res.status === 429) {
          return {
            ok: false,
            provider,
            model,
            error: 'Anthropic rate limit reached (429).',
            code: 'RATE_LIMIT',
          };
        }
        const detail = sanitizeErrorText(data?.error?.message || `HTTP ${res.status}`, apiKey);
        return { ok: false, provider, model, error: `Anthropic error: ${detail}`, code: 'PROVIDER_ERROR' };
      }

      const rawText = Array.isArray(data?.content)
        ? data.content.map((c: { text?: string }) => c.text || '').join('')
        : '';
      return { ok: true, provider, model, rawText };
    }

    return {
      ok: false,
      provider,
      model,
      error: BROWSER_BLOCKED_MESSAGE,
      code: 'CORS_BLOCKED',
    };
  } catch (err) {
    if (isLikelyCorsOrNetworkBlock(err)) {
      return {
        ok: false,
        provider,
        model,
        error: BROWSER_BLOCKED_MESSAGE,
        code: 'CORS_BLOCKED',
      };
    }
    return {
      ok: false,
      provider,
      model,
      error: sanitizeErrorText(err instanceof Error ? err.message : String(err), apiKey),
      code: 'PROVIDER_ERROR',
    };
  }
}

export async function testProviderConnection(
  provider: VaultAIProvider,
  apiKey: string,
  model?: string,
  fetchImpl: typeof fetch = fetch
): Promise<{ ok: boolean; message: string }> {
  const res = await callLlmFromBrowser(
    {
      provider,
      apiKey,
      model,
      systemInstruction: 'Respond concisely with OK.',
      messages: [{ role: 'user', content: 'Reply with OK' }],
      temperature: 0,
      responseMimeType: 'text/plain',
    },
    fetchImpl
  );
  if (!res.ok) {
    return { ok: false, message: res.error };
  }
  return {
    ok: true,
    message: `Connected directly from browser to ${VAULT_PROVIDER_META[provider].name} (${res.model}).`,
  };
}
