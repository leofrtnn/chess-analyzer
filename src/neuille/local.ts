/**
 * A language model running on the player's own graphics card (WebLLM over WebGPU). No server, no key, no quota.
 * The library and the model files are downloaded on request, then kept by the browser.
 */
const LIBRARY = 'https://cdn.jsdelivr.net/npm/@mlc-ai/web-llm@0.2.85/+esm';

export const MODELS = {
  light: { label: 'Léger', size: 'environ 1 Go', f16: 'Qwen3.5-0.8B-q4f16_1-MLC', f32: 'Qwen3.5-0.8B-q4f32_1-MLC' },
  standard: { label: 'Standard (conseillé)', size: 'environ 1,5 à 2,5 Go', f16: 'Qwen3.5-2B-q4f16_1-MLC', f32: 'Qwen3.5-2B-q4f32_1-MLC' },
  strong: { label: 'Meilleur (bon PC)', size: 'environ 3 à 4 Go', f16: 'Qwen3.5-4B-q4f16_1-MLC', f32: 'Qwen3.5-4B-q4f32_1-MLC' },
} as const;
export type ModelKey = keyof typeof MODELS;
export type Chat = { role: 'system' | 'user' | 'assistant'; content: string }[];

let engine: any = null, loaded: ModelKey | null = null;

export const chosen = (): ModelKey | '' => { try { const v = localStorage.getItem('neuille.model'); return v && v in MODELS ? (v as ModelKey) : ''; } catch { return ''; } };
export const choose = (v: ModelKey | '') => { try { v ? localStorage.setItem('neuille.model', v) : localStorage.removeItem('neuille.model'); } catch { /* ignore */ } };
export const isReady = (k: ModelKey | '') => !!engine && loaded === k;

/** The graphics adapter, or null when this browser cannot run a model. */
export async function adapter(): Promise<{ f16: boolean } | null> {
  try {
    const a = await (navigator as any).gpu?.requestAdapter();
    return a ? { f16: a.features.has('shader-f16') } : null;
  } catch { return null; }
}

export async function load(key: ModelKey, onProgress: (text: string) => void): Promise<void> {
  if (isReady(key)) return;
  const gpu = await adapter();
  if (!gpu) throw new Error('Ce navigateur ne permet pas de faire tourner l’IA (WebGPU indisponible).');
  const lib: any = await import(LIBRARY);
  await engine?.unload?.();
  engine = null; loaded = null;
  engine = await lib.CreateMLCEngine(MODELS[key][gpu.f16 ? 'f16' : 'f32'], { initProgressCallback: (p: { progress: number; text: string }) => onProgress(`Préparation de l’IA : ${Math.round((p.progress ?? 0) * 100)} %`) });
  loaded = key;
}

/** Hidden reasoning some models write before answering. */
export const visible = (s: string) => s.replace(/<think>[\s\S]*?(<\/think>|$)/g, '').trim();

export async function generate(messages: Chat, signal: AbortSignal, onText: (sofar: string) => void): Promise<string> {
  const stop = () => engine?.interruptGenerate();
  signal.addEventListener('abort', stop);
  let text = '';
  try {
    const stream = await engine.chat.completions.create({ messages, stream: true, temperature: 0.4, max_tokens: 500, extra_body: { enable_thinking: false } });
    for await (const part of stream) { text += part.choices[0]?.delta?.content ?? ''; onText(visible(text)); }
  } finally { signal.removeEventListener('abort', stop); }
  if (signal.aborted) throw new DOMException('aborted', 'AbortError');
  return visible(text);
}
