// Sprint 3, Feature 1 (AI Schedule Builder): the one place the server talks to a language model.
//
// The model runs on this machine: Gemma 4 served by LM Studio (or any server with an OpenAI-compatible
// /v1/chat/completions endpoint, such as Ollama or llama.cpp). Nothing leaves the computer, and no API key is needed.
//   AI_BASE_URL     default http://127.0.0.1:1234/v1   (LM Studio's "Developer" tab shows the port)
//   AI_MODEL        default google/gemma-4-12b          (`lms ls` lists the model identifiers)
//   AI_TIMEOUT_MS   default 45000
//   AI_ENABLED      set to "false" to switch the AI off (the builder then works from checkboxes only)
//
// Gemma 4 "thinks" before it answers; for these short, structured tasks that only costs time, so it is switched off
// with reasoning_effort: "none". JSON answers are constrained with a JSON schema (response_format), and parsed
// defensively anyway: whatever the model returns is checked again by our own code before it is used.
const { HttpError } = require('./httpError');

const config = () => ({
  baseUrl: String(process.env.AI_BASE_URL || 'http://127.0.0.1:1234/v1').replace(/\/+$/, ''),
  model: process.env.AI_MODEL || 'google/gemma-4-12b',
  timeoutMs: Number(process.env.AI_TIMEOUT_MS) || 45000,
  enabled: String(process.env.AI_ENABLED ?? 'true').toLowerCase() !== 'false',
});

/** The AI could not answer (switched off, not running, too slow, or an unusable reply). Callers fall back. */
class AiUnavailableError extends HttpError {
  constructor(message = 'The AI assistant is not available right now. Use the checkboxes instead.') {
    super(503, message);
    this.name = 'AiUnavailableError';
  }
}

async function post(path, body, timeoutMs) {
  const { baseUrl } = config();
  let response;
  try {
    response = await fetch(`${baseUrl}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    const reason = error.name === 'TimeoutError' ? 'took too long to answer' : 'is not running';
    throw new AiUnavailableError(`The AI assistant ${reason}. Use the checkboxes instead.`);
  }
  if (!response.ok) throw new AiUnavailableError(`The AI assistant returned an error (${response.status}). Use the checkboxes instead.`);
  return response.json();
}

/** One chat completion. Returns the text of the answer. */
async function chat({ system, user, schema = null, maxTokens = 600, temperature = 0, timeoutMs: callTimeout = null }) {
  const { model, timeoutMs: defaultTimeout, enabled } = config();
  // Long answers (a study plan) may take longer than the default; AI_TIMEOUT_MS still caps short ones.
  const timeoutMs = callTimeout ? Math.max(callTimeout, defaultTimeout) : defaultTimeout;
  if (!enabled) throw new AiUnavailableError('The AI assistant is switched off (AI_ENABLED=false). Use the checkboxes instead.');
  const body = {
    model,
    temperature,
    max_tokens: maxTokens,
    reasoning_effort: 'none',
    messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
  };
  if (schema) body.response_format = { type: 'json_schema', json_schema: { name: 'answer', strict: true, schema } };
  const data = await post('/chat/completions', body, timeoutMs);
  const text = data?.choices?.[0]?.message?.content;
  if (typeof text !== 'string' || !text.trim()) throw new AiUnavailableError('The AI assistant gave an empty answer. Use the checkboxes instead.');
  return text.trim();
}

/** The first JSON object in `text` (models sometimes wrap it in ```json fences). */
function parseJsonObject(text) {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start === -1 || end <= start) return null;
  try { return JSON.parse(text.slice(start, end + 1)); } catch { return null; }
}

async function chatJson(options) {
  const parsed = parseJsonObject(await chat(options));
  if (!parsed || typeof parsed !== 'object') throw new AiUnavailableError('The AI assistant did not answer in the expected format. Use the checkboxes instead.');
  return parsed;
}

/** Is the model server up, and is the configured model on it? Never throws. */
async function status() {
  const { baseUrl, model, enabled } = config();
  if (!enabled) return { available: false, model, reason: 'Switched off (AI_ENABLED=false).' };
  try {
    const response = await fetch(`${baseUrl}/models`, { signal: AbortSignal.timeout(2500) });
    if (!response.ok) return { available: false, model, reason: `The model server answered ${response.status}.` };
    const ids = ((await response.json())?.data || []).map((m) => m.id);
    if (ids.length && !ids.includes(model)) return { available: false, model, reason: `${model} is not loaded on the model server.` };
    return { available: true, model, reason: null };
  } catch {
    return { available: false, model, reason: 'The local model server is not running.' };
  }
}

module.exports = { chat, chatJson, status, parseJsonObject, AiUnavailableError };
