const DEFAULT_GEMINI_MODEL = 'gemini-2.0-flash';
const DEFAULT_OLLAMA_MODEL = 'llama3.2';
const DEFAULT_OLLAMA_URL = 'http://localhost:11434';
const DEFAULT_TIMEOUT_MS = 20000;
const RATE_LIMIT_MAX_CALLS = 10;
const RATE_LIMIT_WINDOW_MS = 60 * 1000;

// Sliding window timestamps (in ms) for in-memory free-tier rate limiting
let recentCallTimestamps = [];

function getProvider() {
  const raw = String(process.env.LLM_PROVIDER || 'none').trim().toLowerCase();
  if (raw === 'gemini' || raw === 'ollama') return raw;
  return 'none';
}

function getGeminiApiKey() {
  return String(process.env.GEMINI_API_KEY || '').trim();
}

function getOllamaBaseUrl() {
  const raw = process.env.OLLAMA_URL || process.env.OLLAMA_BASE_URL || DEFAULT_OLLAMA_URL;
  return String(raw).trim().replace(/\/+$/, '');
}

function isAvailable() {
  const provider = getProvider();
  if (provider === 'gemini') {
    return Boolean(getGeminiApiKey());
  }
  if (provider === 'ollama') {
    return Boolean(getOllamaBaseUrl());
  }
  return false;
}

function redactSecrets(text, secret) {
  let out = String(text || '');
  if (secret) {
    out = out.split(secret).join('[REDACTED]');
  }
  const envKey = getGeminiApiKey();
  if (envKey) {
    out = out.split(envKey).join('[REDACTED]');
  }
  out = out.replace(/([?&]key=)[^&\s]+/gi, '$1[REDACTED]');
  return out;
}

function checkAndConsumeRateLimit() {
  const now = Date.now();
  recentCallTimestamps = recentCallTimestamps.filter((ts) => now - ts < RATE_LIMIT_WINDOW_MS);
  if (recentCallTimestamps.length >= RATE_LIMIT_MAX_CALLS) {
    console.warn(`[LLM] Rate limit exceeded (max ${RATE_LIMIT_MAX_CALLS} calls per minute); skipping request.`);
    return false;
  }
  recentCallTimestamps.push(now);
  return true;
}

function stripCodeFences(rawText) {
  if (typeof rawText !== 'string') return '';
  let text = rawText.trim();
  const fenceMatch = text.match(/^```(?:json|JSON)?\s*\r?\n?([\s\S]*?)\r?\n?```$/);
  if (fenceMatch) {
    text = fenceMatch[1].trim();
  }
  return text;
}

async function fetchWithTimeoutAndRetry(url, fetchOptions, { timeoutMs = DEFAULT_TIMEOUT_MS, secret = '' } = {}) {
  const maxAttempts = 2; // initial try + 1 retry on network/abort error
  const effectiveTimeout = Number.isFinite(Number(timeoutMs)) && Number(timeoutMs) > 0
    ? Number(timeoutMs)
    : DEFAULT_TIMEOUT_MS;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), effectiveTimeout);

    try {
      const response = await global.fetch(url, {
        ...fetchOptions,
        signal: controller.signal
      });
      clearTimeout(timer);

      if (!response || !response.ok) {
        const status = response ? response.status : 'unknown';
        console.warn(`[LLM] Provider returned HTTP status ${status}.`);
        return null;
      }

      return await response.json();
    } catch (err) {
      clearTimeout(timer);
      const isLast = attempt === maxAttempts - 1;
      const safeErr = redactSecrets(err && err.message ? err.message : String(err), secret);
      if (isLast) {
        console.warn(`[LLM] Request failed after retry: ${safeErr}`);
        return null;
      }
    }
  }

  return null;
}

async function invokeProvider({ system = '', prompt = '', jsonMode = false, schemaHint = '', timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
  if (!isAvailable()) return null;
  if (!prompt || typeof prompt !== 'string' || !prompt.trim()) return null;
  if (!checkAndConsumeRateLimit()) return null;

  const provider = getProvider();
  const effectiveSystem = [
    system ? String(system).trim() : '',
    jsonMode ? 'Respond with valid JSON only.' : '',
    jsonMode && schemaHint ? `Schema hint: ${String(schemaHint).trim()}` : ''
  ]
    .filter(Boolean)
    .join('\n');

  if (provider === 'gemini') {
    const apiKey = getGeminiApiKey();
    const model = String(process.env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL).trim();
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;

    const payload = {
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: jsonMode
        ? { responseMimeType: 'application/json', temperature: 0.1 }
        : { temperature: 0.3 }
    };
    if (effectiveSystem) {
      payload.systemInstruction = { parts: [{ text: effectiveSystem }] };
    }

    const data = await fetchWithTimeoutAndRetry(
      url,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey
        },
        body: JSON.stringify(payload)
      },
      { timeoutMs, secret: apiKey }
    );

    if (!data) return null;
    const parts = data?.candidates?.[0]?.content?.parts;
    if (!Array.isArray(parts)) return null;
    const text = parts.map((p) => (p && typeof p.text === 'string' ? p.text : '')).join('').trim();
    return text || null;
  }

  if (provider === 'ollama') {
    const baseUrl = getOllamaBaseUrl();
    const model = String(process.env.OLLAMA_MODEL || DEFAULT_OLLAMA_MODEL).trim();
    const url = `${baseUrl}/api/generate`;

    const payload = {
      model,
      prompt,
      stream: false
    };
    if (effectiveSystem) payload.system = effectiveSystem;
    if (jsonMode) payload.format = 'json';

    const data = await fetchWithTimeoutAndRetry(
      url,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      },
      { timeoutMs }
    );

    if (!data || typeof data.response !== 'string') return null;
    return data.response.trim() || null;
  }

  return null;
}

async function generateText({ system = '', prompt = '', timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
  try {
    return await invokeProvider({ system, prompt, jsonMode: false, timeoutMs });
  } catch (err) {
    console.warn(`[LLM] Unexpected generateText failure: ${redactSecrets(err.message)}`);
    return null;
  }
}

async function generateJson({ system = '', prompt = '', schemaHint = '', timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
  try {
    const raw = await invokeProvider({ system, prompt, jsonMode: true, schemaHint, timeoutMs });
    if (!raw) return null;

    const cleaned = stripCodeFences(raw);
    try {
      return JSON.parse(cleaned);
    } catch (parseErr) {
      console.warn('[LLM] Failed to parse JSON response from provider.');
      return null;
    }
  } catch (err) {
    console.warn(`[LLM] Unexpected generateJson failure: ${redactSecrets(err.message)}`);
    return null;
  }
}

function resetRateLimit() {
  recentCallTimestamps = [];
}

module.exports = {
  isAvailable,
  generateText,
  generateJson,
  stripCodeFences,
  getProvider,
  resetRateLimit
};
