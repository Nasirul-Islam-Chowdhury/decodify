/**
 * Vercel serverless function: the hosted twin of the Vite dev proxy.
 *
 * `npm run dev` and `npm run preview` forward `/llm/...` to the model gateway
 * and add the API key on the server side (see vite.config.ts). A static
 * deployment has no such proxy, so on Vercel this function does the same job:
 * `vercel.json` rewrites `/llm/*` to it, it adds `AI_API_KEY` from the
 * project's environment variables, and forwards the request.
 *
 * The key never reaches the browser. Because the endpoint is public, it is
 * deliberately narrow:
 *   - POST only, and only from a page on the same site (Origin must match);
 *   - one fixed upstream URL and one fixed model, both set on the server;
 *   - small chat requests only (size, message count and length are capped);
 *   - a best-effort rate limit per visitor and per server instance.
 * None of that is real authentication: it limits abuse, it does not prevent
 * it. Keep a quota on the key itself.
 *
 * Environment variables (Vercel > Project > Settings > Environment Variables):
 *   AI_API_KEY        required. Without it this function answers 503 and the
 *                     game uses its scripted lines.
 *   AI_UPSTREAM_URL   optional. Full chat-completions URL.
 *   AI_MODEL          optional. Model id sent upstream.
 *
 * Self-contained on purpose: no imports, so it deploys without any bundling
 * surprises and can be unit-tested by calling `handle()` directly.
 */

const DEFAULT_UPSTREAM = 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions';
const DEFAULT_MODEL = 'gemini-3.5-flash-lite';

export const LIMITS = {
  maxBodyBytes: 16_000,
  maxMessages: 4,
  maxMessageChars: 8_000,
  upstreamTimeoutMs: 20_000,
  /** Requests per minute from one visitor. */
  perVisitor: 20,
  /** Requests per minute through one server instance, all visitors. */
  perInstance: 90,
  windowMs: 60_000,
} as const;

const ROLES = new Set(['system', 'user', 'assistant']);

interface ChatMessage {
  role: string;
  content: string;
}

export interface UpstreamBody {
  model: string;
  messages: ChatMessage[];
  temperature: number;
}

/** What the function needs from its surroundings; replaced in the tests. */
export interface Deps {
  env: Record<string, string | undefined>;
  fetch: typeof fetch;
  now: () => number;
}

function json(status: number, message: string, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify({ error: { message } }), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...extra },
  });
}

/**
 * Build the only request this proxy is willing to send upstream. Everything
 * the browser sent is rebuilt field by field; unknown fields are dropped and
 * the model is always the server's choice. Returns an error message instead
 * when the request is not a small, plain chat request.
 */
export function sanitise(raw: unknown, model: string): UpstreamBody | string {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw))
    return 'Expected a JSON object.';
  const body = raw as { messages?: unknown; temperature?: unknown };

  if (!Array.isArray(body.messages) || body.messages.length === 0) return 'Expected messages.';
  if (body.messages.length > LIMITS.maxMessages) return 'Too many messages.';

  const messages: ChatMessage[] = [];
  for (const item of body.messages as unknown[]) {
    if (typeof item !== 'object' || item === null) return 'Bad message.';
    const { role, content } = item as { role?: unknown; content?: unknown };
    if (typeof role !== 'string' || !ROLES.has(role)) return 'Bad message role.';
    if (typeof content !== 'string' || content.length === 0) return 'Bad message content.';
    if (content.length > LIMITS.maxMessageChars) return 'Message too long.';
    messages.push({ role, content });
  }

  const asked = typeof body.temperature === 'number' ? body.temperature : 0.7;
  const temperature = Number.isFinite(asked) ? Math.min(1.5, Math.max(0, asked)) : 0.7;
  return { model, messages, temperature };
}

/**
 * True when the request comes from a page served by this same site. Browsers
 * always send `Origin` on a POST made with fetch, so a missing header means
 * the caller is not the game.
 */
export function sameSite(request: Request): boolean {
  const origin = request.headers.get('origin');
  if (!origin) return false;
  const host = request.headers.get('x-forwarded-host') ?? request.headers.get('host');
  try {
    return Boolean(host) && new URL(origin).host === host;
  } catch {
    return false;
  }
}

/** Sliding-window counters. Per server instance, so best effort only. */
export class RateLimiter {
  private hits = new Map<string, number[]>();

  /** Record one request for `key`; false when it is over `max` per window. */
  allow(key: string, max: number, now: number): boolean {
    const recent = (this.hits.get(key) ?? []).filter((at) => now - at < LIMITS.windowMs);
    if (recent.length >= max) {
      this.hits.set(key, recent);
      return false;
    }
    recent.push(now);
    this.hits.set(key, recent);
    // Do not let the table grow without bound.
    if (this.hits.size > 2000) {
      for (const [other, times] of this.hits) {
        if (times.every((at) => now - at >= LIMITS.windowMs)) this.hits.delete(other);
      }
    }
    return true;
  }
}

const limiter = new RateLimiter();

function visitor(request: Request): string {
  const forwarded = request.headers.get('x-forwarded-for') ?? '';
  return forwarded.split(',')[0]?.trim() || 'unknown';
}

/** The whole proxy. Never throws; never puts the key in a response. */
export async function handle(
  request: Request,
  deps: Deps,
  limits: RateLimiter = limiter,
): Promise<Response> {
  if (request.method !== 'POST') return json(405, 'POST only.', { allow: 'POST' });
  if (!sameSite(request)) return json(403, 'This endpoint only serves the game it ships with.');

  const key = deps.env.AI_API_KEY;
  if (!key) return json(503, 'The AI companion is not configured on this deployment.');

  const now = deps.now();
  if (
    !limits.allow(`visitor:${visitor(request)}`, LIMITS.perVisitor, now) ||
    !limits.allow('instance', LIMITS.perInstance, now)
  ) {
    return json(429, 'Too many requests. Try again in a minute.', { 'retry-after': '60' });
  }

  let text: string;
  try {
    text = await request.text();
  } catch {
    return json(400, 'Could not read the request.');
  }
  if (text.length > LIMITS.maxBodyBytes) return json(413, 'Request too large.');

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return json(400, 'Expected JSON.');
  }
  const body = sanitise(parsed, deps.env.AI_MODEL || DEFAULT_MODEL);
  if (typeof body === 'string') return json(400, body);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), LIMITS.upstreamTimeoutMs);
  try {
    const upstream = await deps.fetch(deps.env.AI_UPSTREAM_URL || DEFAULT_UPSTREAM, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    // Upstream error bodies are not passed on: the status is all the game needs.
    if (!upstream.ok) return json(upstream.status === 429 ? 429 : 502, 'The model did not answer.');
    return new Response(await upstream.text(), {
      status: 200,
      headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
    });
  } catch {
    return json(504, 'The model did not answer in time.');
  } finally {
    clearTimeout(timer);
  }
}

export default {
  fetch(request: Request): Promise<Response> {
    return handle(request, { env: process.env, fetch, now: () => Date.now() });
  },
};
