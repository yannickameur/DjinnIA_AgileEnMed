import OpenAI from 'openai';
import { request } from "node:http";
import { json } from "node:stream/consumers";
import { maxHtmlBytes, maxOutputTokens } from "./prompts.js";
export const containsServerSecret = value =>
  [process.env.OPENAI_API_KEY, process.env.ADMIN_SECRET].some(secret => secret && value.includes(secret));
export function validateHtml(html) {
  if (typeof html !== 'string' || Buffer.byteLength(html)>maxHtmlBytes || !/<html[\s>]/i.test(html) || !/<\/html\s*>/i.test(html) || !/<body[\s>]/i.test(html)) throw Error('Invalid document');
  if (containsServerSecret(html)) throw Error('Secret detected');
  if (/<(?:script|img|iframe|link)[^>]+(?:src|href)\s*=\s*["']?https?:/i.test(html)) throw Error('External resource');
  return html;
}
export function hasHtmlDocumentBoundary(html) {
  return /^(?:\s*<!doctype html>)?\s*<html(?:\s[^>]*)?>[\s\S]*<\/body\s*>\s*<\/html\s*>\s*$/i.test(html) &&
    !/<\/html\s*>\s*(?:<!doctype[^>]*>\s*)?<html[\s>]/i.test(html);
}
function openaiClient() {
  const testing = process.env.NODE_ENV === 'test';
  const testURL = testing && new URL(process.env.TEST_PROVIDER_URL ?? '');
  if (testURL && (testURL.protocol !== 'http:' || testURL.hostname !== '127.0.0.1'))
    throw Error('Local test provider required');
  return new OpenAI({apiKey:process.env.OPENAI_API_KEY,maxRetries:0,timeout:120000,logLevel:'off',
    // Local fake HTTP provider is allowed only in automated test processes.
    ...(testURL ? {baseURL:testURL.href} : {})});
}
export async function generateGame(prompt, config, maxTokens = maxOutputTokens) {
  const response=await openaiClient().responses.create({model:config.model,store:false,truncation:"disabled",max_output_tokens:maxTokens,...prompt,...(config.reasoning?{reasoning:{effort:config.reasoning}}:{}),
    ...(config.cachedRate !== undefined && {service_tier:"default"})});
  return {...response,output_text:response.output_text ?? (response.output||[]).filter(item=>item.type==='message').flatMap(item=>item.content||[]).filter(item=>item.type==='output_text').map(item=>item.text).join('')};
}
export async function countApiInput(prompt, config) {
  try {
    const { input_tokens } = await openaiClient().responses.inputTokens.count({
      model: config.model, ...prompt, truncation: "disabled",
      ...(config.reasoning && { reasoning: { effort: config.reasoning } }),
    }, { timeout: 2500 });
    if (Number.isSafeInteger(input_tokens) && input_tokens > 0) return input_tokens;
  } catch {
    // The generation request also disables provider truncation.
  }
  return null;
}
export function openAiFailure(error) {
  if (!(error instanceof OpenAI.APIError)) return null;
  const { status, code, param, requestID } = error;
  const details = {
    httpStatus: status,
    apiCode: ["invalid_request_error", "invalid_value", "unsupported_parameter", "model_not_found",
      "insufficient_quota", "rate_limit_exceeded", "invalid_api_key", "context_length_exceeded"].includes(code) ? code : undefined,
    parameter: ["input", "model", "text.format", "text.format.type", "text.format.schema",
      "reasoning.effort", "max_output_tokens", "service_tier"].includes(param) ? param : undefined,
    requestId: /^req_[a-f\d]{16,64}$/i.test(requestID ?? "") ? requestID : undefined,
  };
  const message = error instanceof OpenAI.APIConnectionTimeoutError ? "OpenAI n’a pas répondu à temps. Réessayez."
    : !status ? "Connexion à OpenAI impossible. Réessayez."
    : status === 401 || status === 403 ? "OpenAI refuse l’accès. Vérifiez la clé et les droits du projet."
    : status === 404 ? "Le modèle OpenAI est indisponible pour ce projet. Choisissez un autre modèle."
    : code === "context_length_exceeded" ? "Le jeu source et la consigne dépassent le contexte accepté par OpenAI."
    : code === "insufficient_quota" ? "Le quota du projet OpenAI est épuisé. Vérifiez sa facturation."
    : status === 429 ? "OpenAI limite temporairement les requêtes. Réessayez dans un instant."
    : status === 400 || status === 422 ? "OpenAI a rejeté la requête (HTTP " + status + "). Vérifiez le modèle et la configuration Génis."
    : "OpenAI n’a pas pu traiter la requête (HTTP " + status + "). Réessayez.";
  return { details, message };
}

const positive = (value) => Number.isFinite(value) && value > 0;
const budget = Number(process.env.BUDGET_EUR ?? 5);
export const budgetLimit = positive(budget) ? Math.min(100, budget) : null;
const apiModel = process.env.OPENAI_MODEL?.trim() || "";
// Standard USD per million tokens: input, cached input, output.
// https://developers.openai.com/api/docs/pricing
const workshopRates = new Map([
  ["gpt-5.4-mini", [0.75, 0.075, 4.5]],
  ["gpt-5.4", [2.5, 0.25, 15]],
  ["gpt-5.5", [5, 0.5, 30]],
]);
const euroPerDollar = Number(process.env.OPENAI_EUR_PER_USD ?? 1.35);
let modelInventory;
const timeoutSeconds = Number(process.env.OLLAMA_TIMEOUT_SECONDS ?? 1200);
const localTimeoutMs = Number.isInteger(timeoutSeconds) && timeoutSeconds >= 1 && timeoutSeconds <= 1800
  ? timeoutSeconds * 1000 : null;
let localURL;
try {
  const url = new URL(process.env.OLLAMA_URL || "http://127.0.0.1:11434");
  if (url.protocol === "http:" && ["127.0.0.1", "[::1]"].includes(url.hostname) &&
      !url.username && !url.password && url.pathname === "/" && !url.search && !url.hash)
    localURL = url.origin;
} catch {}
const contextLimit = (value, fallback, minimum = 1) => {
  const n = Number(value ?? fallback);
  return Number.isSafeInteger(n) && n >= minimum ? n : null;
};
const environmentApiConfig = {
  mode: "real", model: apiModel,
  inputRate: Number(process.env.INPUT_EUR_PER_MILLION),
  outputRate: Number(process.env.OUTPUT_EUR_PER_MILLION),
  reasoning: process.env.OPENAI_REASONING_EFFORT,
  context: contextLimit(process.env.OPENAI_CONTEXT_TOKENS, 262144),
};
export function generationConfig(mode, localModel = null, selectedApiModel = null) {
  if (mode === "local") return {
    mode, model: localModel, url: localURL,
    context: contextLimit(process.env.OLLAMA_CONTEXT_TOKENS, 32768),
    timeoutMs: localTimeoutMs,
  };
  if (mode === "real" && selectedApiModel) return workshopApiConfig(selectedApiModel) ?? {
    ...environmentApiConfig, model: selectedApiModel, inputRate: null, outputRate: null,
  };
  if (mode === "real") return environmentApiConfig;
  return { mode, model: null };
}
export function configIssues(config) {
  if (config.mode === "local") return [
    !config.url && "OLLAMA_URL", !config.model && "modèle Ollama à choisir dans Paramétrage",
    !config.context && "OLLAMA_CONTEXT_TOKENS", !(config.timeoutMs ?? localTimeoutMs) && "OLLAMA_TIMEOUT_SECONDS",
  ].filter(Boolean);
  if (config.mode === "real") return [
    !process.env.OPENAI_API_KEY?.trim() && "OPENAI_API_KEY",
    !config.model && "OPENAI_MODEL",
    !positive(config.inputRate) && "INPUT_EUR_PER_MILLION",
    !positive(config.outputRate) && "OUTPUT_EUR_PER_MILLION",
    !budgetLimit && "BUDGET_EUR", !config.context && "OPENAI_CONTEXT_TOKENS",
  ].filter(Boolean);
  return config.mode === "mock" ? [] : ["fournisseur Génis"];
}

export function workshopApiConfig(model) {
  const base = environmentApiConfig;
  const rates = workshopRates.get(model);
  if (!rates) return model && model === apiModel ? base : null;
  if (!positive(euroPerDollar)) return null;
  const [inputRate, cachedRate, outputRate] = rates.map(rate => rate * euroPerDollar);
  // The standard rates below the long-context threshold cover every workshop request.
  return { ...base, model, inputRate, cachedRate, outputRate,
    context: base.context && Math.min(base.context, 262144) };
}

export async function listWorkshopApiModels() {
  if (!process.env.OPENAI_API_KEY?.trim()) throw Error("Configurez la clé OpenAI côté serveur.");
  if (!modelInventory || modelInventory.expires <= Date.now()) {
    const promise = openaiClient().models.list({ timeout: 5000 }).then(({ data }) =>
      data.filter(model => !model.shutdown_date || Date.parse(model.shutdown_date) > Date.now()).map(model => model.id)
    );
    modelInventory = { promise, expires: Date.now() + 60000 };
    promise.catch(() => {
      if (modelInventory?.promise === promise) modelInventory = undefined;
    });
  }
  return (await modelInventory.promise).filter(model => {
    const config = workshopApiConfig(model);
    return config && !configIssues(config).length;
  }).sort();
}

function ollama(url, endpoint, signal, body) {
  const payload = body && JSON.stringify(body);
  // Ollama can wait more than fetch's fixed five minutes before sending JSON headers.
  return new Promise((resolve, reject) => {
    const req = request(new URL(endpoint, url), {
      signal,
      ...(payload && {
        method: "POST", headers: { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(payload) },
      }),
    }, resolve);
    req.on("error", reject);
    req.end(payload);
  });
}

const localOnly = (model) => !model.remote_host && !model.remote_model;
export const ollamaUnavailable = "Ollama est inaccessible. Démarrez Ollama sur le serveur DjinnIA et vérifiez OLLAMA_URL.";
export async function listLocalModels() {
  if (!localURL) return { models: [], error: "Configurez OLLAMA_URL avec une adresse HTTP de boucle locale sur le serveur DjinnIA." };
  try {
    const response = await ollama(localURL, "/api/tags", AbortSignal.timeout(2500));
    const { models } = await json(response);
    if (response.statusCode !== 200) throw Error("Ollama indisponible");
    const names = models.filter(localOnly).map(({ name }) => name)
      .filter((name) => typeof name === "string" && name.length > 0);
    return {
      models: [...new Set(names)].sort(),
      error: names.length ? null : "Aucun modèle local installé. Sur le serveur DjinnIA, lancez ollama pull qwen3.5:4b puis rechargez cette page.",
    };
  } catch {
    return { models: [], error: ollamaUnavailable };
  }
}

const localMessages = {
  unreachable: ollamaUnavailable,
  model_missing: "Le modèle configuré n’est pas installé dans Ollama.",
  memory: "Ollama manque de mémoire pour charger le modèle ou son contexte.",
  timeout: "Le délai de génération Ollama est dépassé.",
  context: "Le contexte Ollama est insuffisant pour cette demande.",
  incompatible: "Ce modèle Ollama doit être installé localement et permettre la génération de texte.",
  provider_http: "Ollama a signalé une erreur pendant le traitement.",
  provider_response: "Ollama a renvoyé une réponse illisible.",
};
export class OllamaError extends Error {
  constructor(code, stage, details = {}) {
    super(localMessages[code]);
    Object.assign(this, { code, stage, details });
  }
}

async function ollamaJson(config, endpoint, timeout, body, cancellation) {
  const stage = endpoint === "/api/show" ? "model" : "generation";
  const deadline = AbortSignal.timeout(timeout);
  const signal = cancellation ? AbortSignal.any([deadline, cancellation]) : deadline;
  let status;
  let data;
  try {
    const response = await ollama(config.url, endpoint, signal, body);
    status = response.statusCode;
    data = await json(response);
  } catch {
    if (signal.aborted)
      throw new OllamaError(stage === "generation" ? "timeout" : "unreachable", stage, { timeoutMs: timeout });
    if (!status) throw new OllamaError("unreachable", stage);
    if (status === 200) throw new OllamaError("provider_response", stage);
  }
  if (status !== 200 || data?.error) {
    const text = typeof data?.error === "string" ? data.error : "";
    let code = "provider_http";
    if (status === 404) code = "model_missing";
    else if (status === 408 || status === 504 || /timed? out|deadline exceeded/i.test(text)) code = "timeout";
    else if (/out[ _]of[ _]memory|requires more .*memory|insufficient .*memory|not enough .*memory|failed to allocate|cannot allocate memory/i.test(text)) code = "memory";
    else if (/context (length|window|size)|input length exceeds|input .*exceeds .*context/i.test(text)) code = "context";
    else if (status === 502 || status === 503) code = "unreachable";
    throw new OllamaError(code, stage, { httpStatus: status });
  }
  if (!data || typeof data !== "object" || Array.isArray(data))
    throw new OllamaError("provider_response", stage);
  return data;
}

export async function localContext(config, minimum = maxOutputTokens + 1) {
  const details = await ollamaJson(config, "/api/show", 2500, { model: config.model });
  if (!localOnly(details))
    throw new OllamaError("incompatible", "model");
  if (Array.isArray(details.capabilities) && !details.capabilities.includes("completion"))
    throw new OllamaError("incompatible", "model");
  const capacity = details.model_info?.[details.model_info?.["general.architecture"] + ".context_length"];
  const available = Math.min(config.context, capacity);
  if (!Number.isSafeInteger(available) || available < minimum)
    throw new OllamaError("context", "model", { requiredContext: minimum, availableContext: Number.isSafeInteger(available) ? available : null });
  return available;
}

export async function generateLocal(config, prompt, context, maxTokens = maxOutputTokens, cancellation) {
  const edits = prompt.text?.format?.name === "game_edits";
  const data = await ollamaJson(config, "/api/chat", config.timeoutMs ?? localTimeoutMs, {
    model: config.model, stream: false, think: false, truncate: false, shift: false,
    ...(prompt.text && { format: edits ? prompt.text.format.schema : "json" }),
    messages: [
      { role: "system", content: prompt.instructions },
      { role: "user", content: prompt.input },
    ],
    options: { num_ctx: context, num_predict: maxTokens, ...(edits && { temperature: 0 }) },
  }, cancellation);
  const reason = ["stop", "length", "load", "unload"].includes(data.done_reason) ? data.done_reason : "unknown";
  const count = (value) => Number.isSafeInteger(value) && value >= 0 ? value : null;
  return {
    status: data.done === true && reason === "stop" ? "completed" : "incomplete",
    reason,
    output_text: typeof data.message?.content === "string" ? data.message.content : "",
    totalMs: Number.isFinite(data.total_duration) ? Math.round(data.total_duration / 1e6) : null,
    loadMs: Number.isFinite(data.load_duration) ? Math.round(data.load_duration / 1e6) : null,
    usage: {
      input_tokens: count(data.prompt_eval_count), output_tokens: count(data.eval_count),
      input_tokens_details: { cached_tokens: count(data.prompt_eval_cached_count) },
    },
  };
}
