import { describe, expect, it } from 'vitest';
import { LIMITS, RateLimiter, handle, sameSite, sanitise, type Deps } from '../../api/llm';

/**
 * The Vercel proxy function (api/llm.ts), called directly with a fake
 * upstream. The secret used here is a made-up test value.
 */
const SECRET = 'unit-test-secret-value';
const SITE = 'https://decodify.example';

const CHAT = {
  model: 'whatever-the-browser-asked-for',
  messages: [
    { role: 'system', content: 'Reply as JSON.' },
    { role: 'user', content: '{"beat":"l5-observer"}' },
  ],
  temperature: 0.8,
};

interface Sent {
  url: string;
  headers: Record<string, string>;
  body: { model: string; messages: unknown[]; temperature: number; [key: string]: unknown };
}

function setup(options: { env?: Deps['env']; upstream?: () => Response | Promise<Response> } = {}) {
  const sent: Sent[] = [];
  const clock = { ms: 1_000_000 };
  const deps: Deps = {
    env: options.env ?? { AI_API_KEY: SECRET },
    now: () => clock.ms,
    fetch: (async (url: string, init: RequestInit) => {
      sent.push({
        url,
        headers: init.headers as Record<string, string>,
        body: JSON.parse(String(init.body)),
      });
      return options.upstream
        ? options.upstream()
        : new Response(
            JSON.stringify({ choices: [{ message: { content: '{"lines":["Hello."]}' } }] }),
            { status: 200 },
          );
    }) as unknown as typeof fetch,
  };
  return { deps, sent, clock, limits: new RateLimiter() };
}

function post(body: unknown, headers: Record<string, string> = {}): Request {
  return new Request(`${SITE}/llm/v1beta/openai/chat/completions`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin: SITE,
      host: 'decodify.example',
      'x-forwarded-for': '203.0.113.7',
      ...headers,
    },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

async function message(response: Response): Promise<string> {
  const data = (await response.json()) as { error?: { message?: string } };
  return data.error?.message ?? '';
}

describe('api/llm: forwarding', () => {
  it('adds the key on the server and returns the model reply', async () => {
    const { deps, sent, limits } = setup();
    const response = await handle(post(CHAT), deps, limits);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      choices: [{ message: { content: '{"lines":["Hello."]}' } }],
    });
    expect(sent).toHaveLength(1);
    expect(sent[0].headers.authorization).toBe(`Bearer ${SECRET}`);
    expect(sent[0].url).toContain('generativelanguage.googleapis.com');
  });

  it('always uses the server-side model and drops unknown fields', async () => {
    const { deps, sent, limits } = setup({ env: { AI_API_KEY: SECRET, AI_MODEL: 'server-model' } });
    await handle(post({ ...CHAT, tools: [{}], max_tokens: 99_999, stream: true }), deps, limits);

    expect(sent[0].body.model).toBe('server-model');
    expect(Object.keys(sent[0].body).sort()).toEqual(['messages', 'model', 'temperature']);
    expect(sent[0].body.messages).toEqual(CHAT.messages);
  });

  it('honours AI_UPSTREAM_URL', async () => {
    const env = {
      AI_API_KEY: SECRET,
      AI_UPSTREAM_URL: 'https://gateway.example/v1/chat/completions',
    };
    const { deps, sent, limits } = setup({ env });
    await handle(post(CHAT), deps, limits);
    expect(sent[0].url).toBe('https://gateway.example/v1/chat/completions');
  });

  it('never puts the key in any response', async () => {
    const cases: Array<[Request, Parameters<typeof setup>[0]]> = [
      [post(CHAT), {}],
      [post(CHAT), { upstream: () => new Response(`bad key ${SECRET}`, { status: 401 }) }],
      [post('not json'), {}],
      [post(CHAT, { origin: 'https://elsewhere.example' }), {}],
    ];
    for (const [request, options] of cases) {
      const { deps, limits } = setup(options);
      const response = await handle(request, deps, limits);
      expect(await response.text()).not.toContain(SECRET);
      expect(JSON.stringify([...response.headers])).not.toContain(SECRET);
    }
  });
});

describe('api/llm: what it refuses', () => {
  it('anything but POST', async () => {
    const { deps, sent, limits } = setup();
    const response = await handle(
      new Request(`${SITE}/llm/x`, { headers: { origin: SITE, host: 'decodify.example' } }),
      deps,
      limits,
    );
    expect(response.status).toBe(405);
    expect(sent).toHaveLength(0);
  });

  it('requests from another site, or with no Origin at all', async () => {
    const { deps, sent, limits } = setup();
    const other = await handle(post(CHAT, { origin: 'https://elsewhere.example' }), deps, limits);
    expect(other.status).toBe(403);

    const bare = new Request(`${SITE}/llm/x`, {
      method: 'POST',
      headers: { host: 'decodify.example' },
      body: JSON.stringify(CHAT),
    });
    expect((await handle(bare, deps, limits)).status).toBe(403);
    expect(sent).toHaveLength(0);
  });

  it('a deployment with no key answers 503 and calls nothing', async () => {
    const { deps, sent, limits } = setup({ env: {} });
    const response = await handle(post(CHAT), deps, limits);
    expect(response.status).toBe(503);
    expect(sent).toHaveLength(0);
  });

  it('bodies that are too large or not JSON', async () => {
    const { deps, sent, limits } = setup();
    const huge = post('x'.repeat(LIMITS.maxBodyBytes + 1));
    expect((await handle(huge, deps, limits)).status).toBe(413);
    expect((await handle(post('{nope'), deps, limits)).status).toBe(400);
    expect(sent).toHaveLength(0);
  });

  it('requests that are not a small plain chat', async () => {
    const { deps, sent, limits } = setup();
    const bad: unknown[] = [
      [],
      {},
      { messages: [] },
      { messages: Array.from({ length: LIMITS.maxMessages + 1 }, () => CHAT.messages[1]) },
      { messages: [{ role: 'tool', content: 'x' }] },
      { messages: [{ role: 'user', content: '' }] },
      { messages: [{ role: 'user', content: 42 }] },
      { messages: [{ role: 'user', content: 'y'.repeat(LIMITS.maxMessageChars + 1) }] },
      { messages: ['hello'] },
    ];
    for (const body of bad) {
      const response = await handle(post(body), deps, limits);
      expect([400, 413], JSON.stringify(body).slice(0, 60)).toContain(response.status);
    }
    expect(sent).toHaveLength(0);
  });
});

describe('api/llm: upstream trouble', () => {
  it('an upstream error becomes a 502 without the upstream body', async () => {
    const { deps, limits } = setup({
      upstream: () => new Response('{"error":"internal detail"}', { status: 500 }),
    });
    const response = await handle(post(CHAT), deps, limits);
    expect(response.status).toBe(502);
    expect(await message(response)).toBe('The model did not answer.');
  });

  it('an upstream 429 stays a 429', async () => {
    const { deps, limits } = setup({ upstream: () => new Response('', { status: 429 }) });
    expect((await handle(post(CHAT), deps, limits)).status).toBe(429);
  });

  it('a network failure becomes a 504, never a throw', async () => {
    const { deps, limits } = setup({
      upstream: () => {
        throw new Error('socket hang up');
      },
    });
    expect((await handle(post(CHAT), deps, limits)).status).toBe(504);
  });
});

describe('api/llm: rate limit', () => {
  it('stops one visitor after the per-minute limit, then lets them back in', async () => {
    const { deps, sent, clock, limits } = setup();
    for (let i = 0; i < LIMITS.perVisitor; i++) {
      expect((await handle(post(CHAT), deps, limits)).status).toBe(200);
    }
    const blocked = await handle(post(CHAT), deps, limits);
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get('retry-after')).toBe('60');
    expect(sent).toHaveLength(LIMITS.perVisitor);

    // Someone else is not affected.
    const other = await handle(post(CHAT, { 'x-forwarded-for': '198.51.100.9' }), deps, limits);
    expect(other.status).toBe(200);

    clock.ms += LIMITS.windowMs + 1;
    expect((await handle(post(CHAT), deps, limits)).status).toBe(200);
  });

  it('caps the whole instance too', async () => {
    const { deps, limits } = setup();
    let ok = 0;
    for (let i = 0; i < LIMITS.perInstance + 10; i++) {
      const response = await handle(post(CHAT, { 'x-forwarded-for': `10.0.${i}.1` }), deps, limits);
      if (response.status === 200) ok += 1;
    }
    expect(ok).toBe(LIMITS.perInstance);
  });
});

describe('api/llm: helpers', () => {
  it('sanitise clamps the temperature and keeps only known fields', () => {
    const hot = sanitise({ ...CHAT, temperature: 9 }, 'm');
    const cold = sanitise({ ...CHAT, temperature: -3 }, 'm');
    const none = sanitise({ messages: CHAT.messages }, 'm');
    const odd = sanitise({ ...CHAT, temperature: Number.NaN }, 'm');
    expect(hot).toMatchObject({ model: 'm', temperature: 1.5 });
    expect(cold).toMatchObject({ temperature: 0 });
    expect(none).toMatchObject({ temperature: 0.7 });
    expect(odd).toMatchObject({ temperature: 0.7 });
  });

  it('sameSite compares the Origin host with the host the request came to', () => {
    const make = (headers: Record<string, string>) =>
      new Request('https://a.example/llm', { method: 'POST', headers });
    expect(sameSite(make({ origin: 'https://a.example', host: 'a.example' }))).toBe(true);
    expect(sameSite(make({ origin: 'https://a.example', 'x-forwarded-host': 'a.example' }))).toBe(
      true,
    );
    expect(sameSite(make({ origin: 'https://b.example', host: 'a.example' }))).toBe(false);
    expect(sameSite(make({ origin: 'not a url', host: 'a.example' }))).toBe(false);
    expect(sameSite(make({ host: 'a.example' }))).toBe(false);
  });

  it('the game’s real requests fit inside the limits', async () => {
    // The longest system prompt the game sends is under 2,000 characters and
    // the story payload under 1,500; leave generous room.
    expect(LIMITS.maxMessageChars).toBeGreaterThanOrEqual(4_000);
    expect(LIMITS.maxBodyBytes).toBeGreaterThanOrEqual(8_000);
    expect(LIMITS.maxMessages).toBeGreaterThanOrEqual(2);
  });
});
