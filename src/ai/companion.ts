import { askJson as clientAskJson, type AskOptions } from '@/ai/client';
import { CAUSE_LABEL, fallbackHint, type FailCause } from '@/ai/hints';
import type { StoryContext } from '@/ai/storyMemory';
import type { StorageLike } from '@/systems/SaveManager';

/**
 * The AI story companion.
 *
 * Two characters can be voiced by a language model:
 *   - THE LAST OBSERVER adds a line or two that react to how this run is
 *     actually going (falls, coins, cores, what happened in earlier levels);
 *   - STATIC rewords the hint for whatever keeps beating the player.
 *
 * Everything here is built around one rule: the game must be exactly as
 * playable with no model at all.
 *
 *   - Nothing is requested unless the companion is switched on (an endpoint in
 *     `.env.local`, or the player turning it on in the pause menu).
 *   - Requests are fired ahead of time, in the background. The game loop only
 *     ever reads the cache; it never waits.
 *   - Every reply is validated and cleaned. Anything odd is thrown away.
 *   - No reply, a slow reply, a bad reply, a dead server: the caller gets the
 *     scripted / templated line instead, immediately.
 *   - After two failures in a row the companion stops asking for a while.
 *
 * It talks to the model only through `askJson` from src/ai/client.ts, so the
 * endpoint, key and model all come from environment variables.
 */

export const AI_KEY = 'decodify.ai.v1';

export const AI_LIMITS = {
  /** How long a reply may take before the scripted line is used instead. */
  budgetMs: 7000,
  /** Consecutive failures before the companion stops asking. */
  breakerFailures: 2,
  /** How long it stays quiet after that. */
  breakerMs: 45_000,
  maxInFlight: 2,
  maxLineChars: 110,
  minLineChars: 3,
  maxExtraLines: 2,
  maxCacheEntries: 24,
  maxSaid: 60,
} as const;

export type Tone = 'friendly' | 'ghost' | 'truth';

/** One conversation with the Observer. */
export interface Beat {
  /** Stable id, e.g. "l3-trail". Also the cache key. */
  id: string;
  /** What the conversation is for, in one sentence. Sent to the model. */
  intent: string;
  tone: Tone;
  /** The scripted lines. Always spoken first, exactly as written. */
  lines: string[];
}

export type AiStatus = 'off' | 'standby' | 'live' | 'offline';

export interface Spoken {
  lines: string[];
  /** True only when `lines` came from the model. */
  ai: boolean;
}

export interface SpokenHint {
  text: string;
  ai: boolean;
}

type AskJson = <T>(
  prompt: string,
  guard: (value: unknown) => value is T,
  options?: AskOptions,
) => Promise<T | null>;

export interface CompanionDeps {
  askJson: AskJson;
  storage: StorageLike | null;
  /** True when an endpoint was configured through the environment. */
  envEnabled: boolean;
  now: () => number;
  /** Resolves after `ms`. Injected so tests do not wait for real time. */
  wait: (ms: number) => { promise: Promise<void>; cancel: () => void };
}

interface CacheEntry {
  lines: string[];
  /** The context bucket the lines were written for. */
  bucket: string;
}

interface Stored {
  enabled?: boolean;
  cache?: Record<string, CacheEntry>;
}

/* ------------------------------------------------------------ validation */

const BANNED = [
  /\bas an ai\b/i,
  /\blanguage model\b/i,
  /\bopenai\b/i,
  /\bchatgpt\b/i,
  /\banthropic\b/i,
  /\bassistant\b/i,
  /\bi (?:cannot|can't|can not) (?:help|assist|comply)\b/i,
  /https?:\/\//i,
  /www\./i,
  /\b(?:fuck|shit|bitch|cunt|nigg|fag|rape)\w*/i,
];

/** Lower-case letters and digits only: how two lines are compared. */
export function normalise(line: string): string {
  return line.toLowerCase().replace(/[^a-z0-9]+/g, '');
}

/**
 * Turn one model-written line into something safe to show, or `null` when it
 * should not be shown at all.
 */
export function cleanLine(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  let line = raw
    // No control characters, no newlines.
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    // Markdown and stage directions.
    .replace(/[*_`#~]+/g, '')
    .replace(/\s*\([^)]*\)\s*/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  // Wrapping quotes, then a "Observer: ..." / "STATIC - ..." speaker prefix,
  // then quotes again ("Observer: 'hello'" and '"Observer: hello"' both occur).
  const unquote = (text: string): string => text.replace(/^["'“”‘’]+|["'“”‘’]+$/g, '').trim();
  line = unquote(line);
  line = line.replace(/^(?:the\s+)?(?:last\s+)?(?:observer|static)\s*[:\-–—]\s*/i, '');
  line = unquote(line);

  if (line.length < AI_LIMITS.minLineChars || line.length > AI_LIMITS.maxLineChars) return null;
  if (/[{}<>[\]\\|]/.test(line)) return null;
  // Emoji and other pictographs do not exist in the game's font.
  if (/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}]/u.test(line)) return null;
  if (!/[a-zA-Z]{2}/.test(line)) return null;
  if (BANNED.some((pattern) => pattern.test(line))) return null;
  return line;
}

/**
 * Keep the usable lines from a reply: cleaned, not something already said,
 * not a copy of the scripted lines, not a repeat of each other.
 */
export function usableLines(raw: unknown[], avoid: Iterable<string>, max: number): string[] {
  const seen = new Set<string>();
  for (const line of avoid) seen.add(normalise(line));
  const out: string[] = [];
  for (const item of raw) {
    const line = cleanLine(item);
    if (!line) continue;
    const key = normalise(line);
    if (key.length === 0 || seen.has(key)) continue;
    seen.add(key);
    out.push(line);
    if (out.length >= max) break;
  }
  return out;
}

function isLinesReply(value: unknown): value is { lines: unknown[] } {
  return (
    typeof value === 'object' &&
    value !== null &&
    Array.isArray((value as { lines?: unknown }).lines) &&
    (value as { lines: unknown[] }).lines.length > 0 &&
    (value as { lines: unknown[] }).lines.length <= 6
  );
}

function isHintReply(value: unknown): value is { hint: string } {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as { hint?: unknown }).hint === 'string'
  );
}

/** Coarse summary of a context: a different bucket means "ask again". */
export function contextBucket(ctx: StoryContext): string {
  const deaths = ctx.deaths === 0 ? 'd0' : ctx.deaths < 3 ? 'd1' : 'd3';
  const coins = ctx.coins < 20 ? 'c0' : ctx.coins < 80 ? 'c1' : 'c2';
  return [ctx.level, ctx.zone, deaths, coins, ctx.memory_cores, ctx.completed_levels.length].join(
    '|',
  );
}

/* ------------------------------------------------- deterministic fallback */

const CLOSING: Record<Tone, string> = {
  friendly: 'Keep to the trail. I will be further along.',
  ghost: 'Go on. You always do.',
  truth: 'I will be here. I always am.',
};

/**
 * The offline "reaction": templated lines chosen from the story memory. This
 * is what the Observer says when no model is available, so even the fallback
 * responds to how the run is going.
 */
export function reactionCandidates(tone: Tone, ctx: StoryContext): string[] {
  const out: string[] = [];
  const falls = (n: number): string => `${n} fall${n === 1 ? '' : 's'}`;
  if (tone === 'friendly') {
    if (ctx.deaths >= 3) out.push(`${falls(ctx.deaths)} on this trail already. Slow is fine.`);
    if (ctx.deaths === 0) out.push('Not one fall yet. You run like someone who knows the way.');
    if (ctx.coins >= 40) out.push(`${ctx.coins} coins. You always did pick the road clean.`);
    if (ctx.events.includes('won_race')) out.push('You beat every runner. They will be back.');
    if (ctx.events.includes('lost_race')) out.push('The runners got ahead of you. They often do.');
    out.push('Mind the snowmen. They were not here yesterday.');
  } else if (tone === 'ghost') {
    if (ctx.deaths >= 3)
      out.push(`${falls(ctx.deaths)} in this canyon so far. It is counting too.`);
    if (ctx.deaths === 0) out.push('No falls yet. The canyon is patient.');
    if (ctx.events.includes('escaped_wolves')) {
      out.push('You outran the pack in the pines. What lives here does not run. It follows.');
    }
    if (ctx.completed_levels.includes(3)) out.push('The pines let you leave. Remember that.');
    out.push('The lamps flicker when you pass. They know your step.');
  } else {
    if (ctx.memory_cores >= 3) out.push('All three cores. The gate remembers you now.');
    else if (ctx.memory_cores > 0) {
      out.push(`${ctx.memory_cores} of three. The gate can feel them already.`);
    }
    if (ctx.completed_levels.includes(3) && ctx.completed_levels.includes(4)) {
      out.push('The pines. The canyon. You finished both, and still you came here.');
    }
    if (ctx.deaths >= 3) out.push(`${falls(ctx.deaths)} in the archive. Every one is kept here.`);
    if (ctx.coins >= 40) out.push(`${ctx.coins} coins. You gather them the same way every time.`);
    out.push('Nothing in this place is lost. Only waiting to be seen again.');
  }
  return out;
}

/* ---------------------------------------------------------------- prompts */

const OBSERVER_SYSTEM = [
  'You write short in-game dialogue for THE LAST OBSERVER, a calm, mysterious human explorer',
  'in a winter parka, in the platform game "Decodify: Frozen Signal".',
  '',
  'Story facts you must never contradict:',
  '- The player runs the same roads again and again and never remembers the earlier runs.',
  '- The Observer has watched every run. He never explains everything at once.',
  '- Level 3 is a snowy pine forest: snowmen that seem to watch, rival runners, a wolf pack.',
  '- Level 4 is a dark canyon: archers, a Shadow that follows, sky coins that spell AGAIN,',
  "  and ghosts of the player's earlier runs.",
  '- Level 5 is a memory archive with three Memory Cores and a final gate.',
  '- The truth is only revealed in the last chamber of level 5: the player was racing their',
  '  own earlier runs. Before that you may only hint at it.',
  '',
  'Write 1 or 2 new lines the Observer says AFTER his scripted lines.',
  'React to the numbers in "memory" (falls, coins, memory cores, completed levels, events)',
  'when they are worth a remark. Match the given tone.',
  'Each line: one sentence, at most 90 characters, plain text. No emojis, no quotation marks,',
  'no stage directions, no real names. Never mention AI, models, games or players.',
  'Never repeat a line from "scripted_lines" or "already_said".',
  'Reply as JSON: {"lines": ["...", "..."]}',
].join('\n');

const HINT_SYSTEM = [
  'You are STATIC, a small friendly radio robot who guides the hero of the platform game',
  '"Decodify: Frozen Signal". The hero keeps failing at the same obstacle.',
  'Reword the hint in "base_hint" in your own voice. Keep its meaning exactly: do not',
  'invent controls or mechanics that are not in it. You may add brief encouragement that',
  'fits the numbers in "memory".',
  'One sentence or two short ones, at most 100 characters in total, plain text, no emojis.',
  'Reply as JSON: {"hint": "..."}',
].join('\n');

/* -------------------------------------------------------------- companion */

function detectStorage(): StorageLike | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    return localStorage;
  } catch {
    return null;
  }
}

function envConfigured(): boolean {
  try {
    const value: unknown = import.meta.env?.VITE_AI_BASE_URL;
    return typeof value === 'string' && value.length > 0;
  } catch {
    return false;
  }
}

function realWait(ms: number): { promise: Promise<void>; cancel: () => void } {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const promise = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, ms);
  });
  return { promise, cancel: () => clearTimeout(timer) };
}

export class Companion {
  private deps: CompanionDeps;
  private on: boolean;
  private cache = new Map<string, CacheEntry>();
  private hints = new Map<string, string>();
  private inFlight = new Set<string>();
  private said: string[] = [];
  private failures = 0;
  private blockedUntil = 0;
  private lastOk: boolean | null = null;
  /** Replies in a row that came back but held nothing usable. */
  private junk = 0;

  /** Counters for the tests, the pause menu and devtools. */
  readonly stats = { requests: 0, replies: 0, failures: 0, rejected: 0, cacheHits: 0 };

  constructor(deps: Partial<CompanionDeps> = {}) {
    this.deps = {
      askJson: deps.askJson ?? clientAskJson,
      storage: deps.storage === undefined ? detectStorage() : deps.storage,
      envEnabled: deps.envEnabled ?? envConfigured(),
      now: deps.now ?? (() => Date.now()),
      wait: deps.wait ?? realWait,
    };
    const stored = this.load();
    this.on = typeof stored.enabled === 'boolean' ? stored.enabled : this.deps.envEnabled;
    for (const [key, entry] of Object.entries(stored.cache ?? {})) {
      const lines = Array.isArray(entry?.lines) ? usableLines(entry.lines, [], 4) : [];
      if (lines.length > 0 && typeof entry.bucket === 'string') {
        this.cache.set(key, { lines, bucket: entry.bucket });
      }
    }
  }

  private load(): Stored {
    try {
      const raw = this.deps.storage?.getItem(AI_KEY);
      if (!raw) return {};
      const parsed: unknown = JSON.parse(raw);
      return typeof parsed === 'object' && parsed !== null ? (parsed as Stored) : {};
    } catch {
      return {};
    }
  }

  private persist(): void {
    try {
      const entries = [...this.cache.entries()].slice(-AI_LIMITS.maxCacheEntries);
      this.deps.storage?.setItem(
        AI_KEY,
        JSON.stringify({ enabled: this.on, cache: Object.fromEntries(entries) }),
      );
    } catch {
      // ignore
    }
  }

  /* ---------------------------------------------------------------- state */

  get enabled(): boolean {
    return this.on;
  }

  setEnabled(on: boolean): void {
    this.on = on;
    // Turning it back on is also "try again now".
    this.failures = 0;
    this.junk = 0;
    this.blockedUntil = 0;
    this.lastOk = null;
    this.persist();
  }

  /**
   * off      the companion never contacts a model
   * standby  switched on, nothing asked yet
   * live     the last request came back
   * offline  the model is not answering; scripted lines are in use
   */
  get status(): AiStatus {
    if (!this.on) return 'off';
    if (this.deps.now() < this.blockedUntil || this.lastOk === false) return 'offline';
    return this.lastOk === true ? 'live' : 'standby';
  }

  /** Remember a line that was shown, so nothing is ever said twice. */
  noteSaid(line: string): void {
    this.said.push(line);
    if (this.said.length > AI_LIMITS.maxSaid) this.said.shift();
  }

  private wasSaid(line: string): boolean {
    const key = normalise(line);
    return this.said.some((old) => normalise(old) === key);
  }

  private canRequest(key: string): boolean {
    return (
      this.on &&
      !this.inFlight.has(key) &&
      this.inFlight.size < AI_LIMITS.maxInFlight &&
      this.deps.now() >= this.blockedUntil
    );
  }

  /**
   * One request with a time budget. Resolves with the reply, or `null` when
   * the model did not answer usefully in time. Never throws.
   */
  private async request<T>(
    key: string,
    system: string,
    payload: unknown,
    guard: (value: unknown) => value is T,
    onLate: (value: T) => void,
  ): Promise<T | null> {
    this.inFlight.add(key);
    this.stats.requests += 1;

    // Whatever the client does (throw, reject, return the wrong shape), this
    // settles with a checked reply or `null`.
    let asked: Promise<T | null>;
    try {
      asked = this.deps.askJson(JSON.stringify(payload), guard, { system, temperature: 0.8 });
    } catch {
      asked = Promise.resolve(null);
    }
    const task: Promise<T | null> = Promise.resolve(asked).then(
      (value) => (value !== null && guard(value) ? value : null),
      () => null,
    );
    const budget = this.deps.wait(AI_LIMITS.budgetMs);
    let timedOut = false;
    const result = await Promise.race([
      task,
      budget.promise.then(() => {
        timedOut = true;
        return null;
      }),
    ]);
    budget.cancel();
    this.inFlight.delete(key);

    if (result === null) {
      this.stats.failures += 1;
      this.failures += 1;
      this.lastOk = false;
      if (this.failures >= AI_LIMITS.breakerFailures) {
        this.blockedUntil = this.deps.now() + AI_LIMITS.breakerMs;
      }
      // A reply that arrives after the budget is still worth keeping for later.
      if (timedOut) {
        void task.then((late) => {
          if (late === null) return;
          this.stats.replies += 1;
          this.lastOk = true;
          onLate(late);
        });
      }
      return null;
    }

    this.stats.replies += 1;
    this.failures = 0;
    this.lastOk = true;
    return result;
  }

  /** A reply arrived but nothing in it passed validation. */
  private rejectReply(): void {
    this.stats.rejected += 1;
    this.junk += 1;
    // A model that keeps answering with junk is left alone for a while too.
    if (this.junk >= AI_LIMITS.breakerFailures) {
      this.junk = 0;
      this.blockedUntil = this.deps.now() + AI_LIMITS.breakerMs;
    }
  }

  /* -------------------------------------------------------------- dialogue */

  private lineKey(beat: Beat, round: number): string {
    return `${beat.id}#${round}`;
  }

  /**
   * Ask, in the background, for the Observer's extra lines for this beat.
   * Call it when he comes into view; by the time the player has read the
   * scripted lines the reply is usually cached.
   */
  prepareLines(beat: Beat, ctx: StoryContext, round = 0): Promise<void> {
    const key = this.lineKey(beat, round);
    const bucket = contextBucket(ctx);
    if (this.cache.get(key)?.bucket === bucket) return Promise.resolve();
    if (!this.canRequest(key)) return Promise.resolve();

    const store = (reply: { lines: unknown[] }): void => {
      const lines = usableLines(
        reply.lines,
        [...beat.lines, ...this.said],
        AI_LIMITS.maxExtraLines,
      );
      if (lines.length === 0) {
        this.rejectReply();
        return;
      }
      this.junk = 0;
      this.cache.delete(key);
      this.cache.set(key, { lines, bucket });
      this.persist();
    };

    return this.request(
      key,
      OBSERVER_SYSTEM,
      {
        beat: beat.id,
        purpose: beat.intent,
        tone: beat.tone,
        memory: ctx,
        scripted_lines: beat.lines,
        already_said: this.said.slice(-6),
      },
      isLinesReply,
      store,
    ).then((reply) => {
      if (reply) store(reply);
    });
  }

  /**
   * The lines the Observer adds after his scripted ones. Synchronous: it
   * returns model lines when they are already cached and still unsaid, and
   * the templated reaction otherwise.
   */
  extraLines(beat: Beat, ctx: StoryContext, round = 0): Spoken {
    const cached = this.cache.get(this.lineKey(beat, round));
    if (cached) {
      const fresh = cached.lines.filter((line) => !this.wasSaid(line));
      if (fresh.length > 0) {
        this.stats.cacheHits += 1;
        return { lines: fresh, ai: true };
      }
    }
    const fallback = reactionCandidates(beat.tone, ctx).find((line) => !this.wasSaid(line));
    return { lines: [fallback ?? CLOSING[beat.tone]], ai: false };
  }

  /* ----------------------------------------------------------------- hints */

  private hintKey(levelId: string, cause: FailCause, turn: number): string {
    return `${levelId}:${cause}:${turn}`;
  }

  /** Ask ahead for Static's wording of the hint the player is about to earn. */
  prepareHint(levelId: string, cause: FailCause, turn: number, ctx: StoryContext): Promise<void> {
    const key = this.hintKey(levelId, cause, turn);
    if (this.hints.has(key) || !this.canRequest(key)) return Promise.resolve();
    const base = fallbackHint(cause, turn);

    const store = (reply: { hint: string }): void => {
      const text = cleanLine(reply.hint);
      if (!text || normalise(text) === normalise(base) || this.wasSaid(text)) {
        this.rejectReply();
        return;
      }
      this.junk = 0;
      this.hints.set(key, text);
    };

    return this.request(
      key,
      HINT_SYSTEM,
      {
        beaten_by: CAUSE_LABEL[cause],
        failures_so_far: (turn + 1) * 2,
        base_hint: base,
        memory: ctx,
      },
      isHintReply,
      store,
    ).then((reply) => {
      if (reply) store(reply);
    });
  }

  /** The hint to show right now: the model's wording if it is ready. */
  hint(levelId: string, cause: FailCause, turn: number): SpokenHint {
    const text = this.hints.get(this.hintKey(levelId, cause, turn));
    if (text) {
      this.stats.cacheHits += 1;
      return { text, ai: true };
    }
    return { text: fallbackHint(cause, turn), ai: false };
  }

  /** Forget cached replies (used by "reset progress" and the tests). */
  clear(): void {
    this.cache.clear();
    this.hints.clear();
    this.said = [];
    this.failures = 0;
    this.blockedUntil = 0;
    this.lastOk = null;
    this.persist();
  }
}

export const companion = new Companion();
