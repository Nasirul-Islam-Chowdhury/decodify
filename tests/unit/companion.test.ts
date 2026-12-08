import { describe, expect, it } from 'vitest';
import {
  AI_KEY,
  AI_LIMITS,
  Companion,
  cleanLine,
  contextBucket,
  normalise,
  reactionCandidates,
  usableLines,
  type Beat,
  type CompanionDeps,
  type Tone,
} from '@/ai/companion';
import { CAUSE_LABEL, HINTS, fallbackHint } from '@/ai/hints';
import { StoryMemory, type LiveState, type StoryContext } from '@/ai/storyMemory';

/* ------------------------------------------------------------------ fakes */

function memoryStorage() {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    removeItem: (key: string) => void data.delete(key),
  };
}

type AskJson = CompanionDeps['askJson'];
type Wait = CompanionDeps['wait'];

interface Call {
  prompt: string;
  system: string | undefined;
  temperature: number | undefined;
}

/**
 * A stand-in for `askJson` from src/ai/client.ts. Like the real one it runs
 * the guard itself: a reply of the wrong shape comes back as `null`.
 */
function fakeAsk(reply: unknown) {
  const calls: Call[] = [];
  const state = { reply };
  const askJson: AskJson = (prompt, guard, options) => {
    calls.push({ prompt, system: options?.system, temperature: options?.temperature });
    const value = state.reply;
    return Promise.resolve(guard(value) ? value : null);
  };
  return { askJson, calls, state };
}

/** A model that takes the request and never answers. */
function silentAsk() {
  const calls: string[] = [];
  const askJson: AskJson = <T>(prompt: string) => {
    calls.push(prompt);
    return new Promise<T | null>(() => {});
  };
  return { askJson, calls };
}

/** A model whose answer is delivered by hand, whenever the test says so. */
function slowAsk() {
  const calls: string[] = [];
  let release: (value: unknown) => void = () => {};
  const askJson: AskJson = <T>(prompt: string, guard: (value: unknown) => value is T) => {
    calls.push(prompt);
    return new Promise<T | null>((resolve) => {
      release = (value) => resolve(guard(value) ? value : null);
    });
  };
  return { askJson, calls, answer: (value: unknown) => release(value) };
}

/** A time budget that never runs out. */
const patient: Wait = () => ({ promise: new Promise<void>(() => {}), cancel: () => {} });

/** A time budget that runs out at once, and counts how often it was cancelled. */
function impatient() {
  const seen = { waits: [] as number[], cancelled: 0 };
  const wait: Wait = (ms) => {
    seen.waits.push(ms);
    return { promise: Promise.resolve(), cancel: () => void (seen.cancelled += 1) };
  };
  return { wait, seen };
}

/** Let promise callbacks that are already queued run. */
const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

const ctx = (over: Partial<StoryContext> = {}): StoryContext => ({
  level: 3,
  zone: '3-1',
  coins: 0,
  deaths: 0,
  memory_cores: 0,
  completed_levels: [],
  events: [],
  ...over,
});

const beat: Beat = {
  id: 'l3-trail',
  intent: 'The Observer greets the runner at the start of the pine trail.',
  tone: 'friendly',
  lines: ['You made it to the pines.', 'Stay on the trail.'],
};

const otherBeat: Beat = {
  id: 'l4-canyon',
  intent: 'The Observer warns the runner about the canyon.',
  tone: 'ghost',
  lines: ['The canyon is listening.'],
};

const MODEL_LINES = ['The snow kept your footprints.', 'It always does.'];

function make(deps: Partial<CompanionDeps> = {}) {
  const storage = memoryStorage();
  const companion = new Companion({
    storage,
    envEnabled: true,
    now: () => 0,
    wait: patient,
    ...deps,
  });
  return { companion, storage };
}

/* ---------------------------------------------------------- pure helpers */

describe('normalise', () => {
  it('keeps lower-case letters and digits only', () => {
    expect(normalise('Hello, World! 42')).toBe('helloworld42');
    expect(normalise('  ...  ')).toBe('');
  });

  it('makes lines that differ only in case and punctuation equal', () => {
    expect(normalise('Stay on the trail.')).toBe(normalise('stay on the TRAIL!!'));
    expect(normalise('Stay on the trail.')).not.toBe(normalise('Stay off the trail.'));
  });
});

describe('cleanLine', () => {
  it('passes an ordinary sentence through untouched', () => {
    expect(cleanLine('The snow kept your footprints.')).toBe('The snow kept your footprints.');
  });

  it('only accepts strings', () => {
    for (const value of [null, undefined, 42, true, {}, ['A line.'], () => 'A line.']) {
      expect(cleanLine(value)).toBeNull();
    }
  });

  it('strips wrapping quotes', () => {
    expect(cleanLine('"You came back."')).toBe('You came back.');
    expect(cleanLine("'You came back.'")).toBe('You came back.');
    expect(cleanLine('“You came back.”')).toBe('You came back.');
    expect(cleanLine('""You came back.""')).toBe('You came back.');
  });

  it('keeps quotes and apostrophes inside the line', () => {
    expect(cleanLine("It's quiet. Don't stop.")).toBe("It's quiet. Don't stop.");
  });

  it('strips speaker prefixes', () => {
    expect(cleanLine('Observer: You came back.')).toBe('You came back.');
    expect(cleanLine('The Last Observer: You came back.')).toBe('You came back.');
    expect(cleanLine('THE LAST OBSERVER — You came back.')).toBe('You came back.');
    expect(cleanLine('STATIC - Jump now.')).toBe('Jump now.');
    expect(cleanLine('Static: "Jump now."')).toBe('Jump now.');
  });

  it('does not strip a speaker name that is part of the sentence', () => {
    expect(cleanLine('Static fills the radio tonight.')).toBe('Static fills the radio tonight.');
  });

  it('strips markdown', () => {
    expect(cleanLine('**Keep** _going_ `now`.')).toBe('Keep going now.');
    expect(cleanLine('# The trail ~bends~ here.')).toBe('The trail bends here.');
  });

  it('strips stage directions', () => {
    expect(cleanLine('(sighs) You are late.')).toBe('You are late.');
    expect(cleanLine('You are late. (he turns away)')).toBe('You are late.');
    expect(cleanLine('You are (pause) late.')).toBe('You are late.');
  });

  it('flattens newlines, tabs and repeated spaces', () => {
    expect(cleanLine('  The snow\nkept\tyour   footprints.  ')).toBe(
      'The snow kept your footprints.',
    );
  });

  it('rejects lines that are too short', () => {
    expect(cleanLine('')).toBeNull();
    expect(cleanLine('Hi')).toBeNull();
    expect(cleanLine('   a   ')).toBeNull();
    expect(cleanLine('x'.repeat(AI_LIMITS.minLineChars - 1))).toBeNull();
    expect(cleanLine('x'.repeat(AI_LIMITS.minLineChars))).toBe('x'.repeat(AI_LIMITS.minLineChars));
    // Short once the wrapping is gone.
    expect(cleanLine('"**Hi**"')).toBeNull();
  });

  it('rejects lines that are too long', () => {
    expect(cleanLine('x'.repeat(AI_LIMITS.maxLineChars))).toBe('x'.repeat(AI_LIMITS.maxLineChars));
    expect(cleanLine('x'.repeat(AI_LIMITS.maxLineChars + 1))).toBeNull();
    expect(cleanLine('The trail goes on and on. '.repeat(10))).toBeNull();
  });

  it('rejects URLs', () => {
    expect(cleanLine('Read more at https://example.com today.')).toBeNull();
    expect(cleanLine('Read more at HTTP://example.com today.')).toBeNull();
    expect(cleanLine('Read more at www.example.com today.')).toBeNull();
  });

  it('rejects braces, brackets, angle brackets, pipes and backslashes', () => {
    expect(cleanLine('{"lines": "nope"}')).toBeNull();
    expect(cleanLine('Keep going } soon.')).toBeNull();
    expect(cleanLine('<b>Keep going.</b>')).toBeNull();
    expect(cleanLine('Keep going > soon.')).toBeNull();
    expect(cleanLine('Keep [going] soon.')).toBeNull();
    expect(cleanLine('Keep going | soon.')).toBeNull();
    expect(cleanLine('Keep going \\ soon.')).toBeNull();
  });

  it('rejects emoji and other pictographs', () => {
    expect(cleanLine('Well done \u{1F389}')).toBeNull();
    expect(cleanLine('The snowman ☃ is watching.')).toBeNull();
    expect(cleanLine('I am fond of you ❤️')).toBeNull();
  });

  it('rejects lines with no words in them', () => {
    expect(cleanLine('12345')).toBeNull();
    expect(cleanLine('... ... ...')).toBeNull();
    expect(cleanLine('1 2 3 a 4')).toBeNull();
  });

  it('rejects lines that break character or refuse', () => {
    expect(cleanLine('As an AI I should not say.')).toBeNull();
    expect(cleanLine('I am a large language model.')).toBeNull();
    expect(cleanLine('Your assistant is here to help.')).toBeNull();
    expect(cleanLine("I can't help with that request.")).toBeNull();
  });
});

describe('usableLines', () => {
  it('cleans every line it keeps', () => {
    expect(usableLines(['Observer: "You came back."', '**Stay** close.'], [], 4)).toEqual([
      'You came back.',
      'Stay close.',
    ]);
  });

  it('drops lines that fail validation and anything that is not a string', () => {
    expect(
      usableLines(
        [42, null, '{bad}', 'https://example.com', 'Hi', { text: 'A line.' }, 'A good line.'],
        [],
        4,
      ),
    ).toEqual(['A good line.']);
  });

  it('drops lines that were already said', () => {
    const said = ['Stay on the trail.', 'You made it to the pines.'];
    expect(usableLines(['Stay on the trail.', 'Something new.'], said, 4)).toEqual([
      'Something new.',
    ]);
  });

  it('compares loosely: case, punctuation and quotes do not make a line new', () => {
    const said = ['Stay on the trail.'];
    expect(usableLines(['"STAY ON THE TRAIL!"', 'stay, on the trail...'], said, 4)).toEqual([]);
  });

  it('drops repeats within one reply', () => {
    expect(usableLines(['Something new.', 'something NEW!', 'Something else.'], [], 4)).toEqual([
      'Something new.',
      'Something else.',
    ]);
  });

  it('respects the maximum', () => {
    const raw = ['Line one.', 'Line two.', 'Line three.', 'Line four.'];
    expect(usableLines(raw, [], 2)).toEqual(['Line one.', 'Line two.']);
    expect(usableLines(raw, [], 1)).toEqual(['Line one.']);
    expect(usableLines(raw, [], 10)).toEqual(raw);
  });

  it('the maximum counts kept lines, not lines looked at', () => {
    expect(
      usableLines(['{bad}', 'Line one.', 'Line one.', 'Line two.', 'Line three.'], [], 2),
    ).toEqual(['Line one.', 'Line two.']);
  });

  it('accepts any iterable as the avoid list', () => {
    expect(usableLines(['Line one.', 'Line two.'], new Set(['Line one.']), 4)).toEqual([
      'Line two.',
    ]);
  });

  it('returns nothing for an empty reply', () => {
    expect(usableLines([], [], 4)).toEqual([]);
  });
});

describe('contextBucket', () => {
  it('is the same for contexts that differ only a little', () => {
    expect(contextBucket(ctx({ deaths: 1, coins: 20 }))).toBe(
      contextBucket(ctx({ deaths: 2, coins: 79 })),
    );
    expect(contextBucket(ctx({ events: ['won_race'] }))).toBe(contextBucket(ctx()));
  });

  it('changes when the deaths cross 1 and 3', () => {
    const at = (deaths: number): string => contextBucket(ctx({ deaths }));
    expect(at(0)).not.toBe(at(1));
    expect(at(1)).toBe(at(2));
    expect(at(2)).not.toBe(at(3));
    expect(at(3)).toBe(at(50));
  });

  it('changes when the coins cross 20 and 80', () => {
    const at = (coins: number): string => contextBucket(ctx({ coins }));
    expect(at(0)).toBe(at(19));
    expect(at(19)).not.toBe(at(20));
    expect(at(20)).toBe(at(79));
    expect(at(79)).not.toBe(at(80));
    expect(at(80)).toBe(at(500));
  });

  it('changes with the level, zone, cores and number of finished levels', () => {
    const base = contextBucket(ctx());
    expect(contextBucket(ctx({ level: 4 }))).not.toBe(base);
    expect(contextBucket(ctx({ zone: '3-2' }))).not.toBe(base);
    expect(contextBucket(ctx({ memory_cores: 1 }))).not.toBe(base);
    expect(contextBucket(ctx({ completed_levels: [3] }))).not.toBe(base);
  });
});

describe('reactionCandidates', () => {
  const tones: Tone[] = ['friendly', 'ghost', 'truth'];
  const samples: StoryContext[] = [
    ctx(),
    ctx({ deaths: 1 }),
    ctx({ deaths: 7, coins: 150, memory_cores: 2, completed_levels: [3] }),
    ctx({
      level: 5,
      zone: '5-3',
      deaths: 123,
      coins: 9999,
      memory_cores: 3,
      completed_levels: [3, 4],
      events: ['won_race', 'lost_race', 'escaped_wolves'],
    }),
  ];

  it('always has something to say, whatever the tone and the run', () => {
    for (const tone of tones) {
      for (const sample of samples) {
        expect(reactionCandidates(tone, sample).length).toBeGreaterThan(0);
      }
    }
  });

  it('only produces lines that would pass the same checks as a model line', () => {
    for (const tone of tones) {
      for (const sample of samples) {
        for (const line of reactionCandidates(tone, sample)) expect(cleanLine(line)).toBe(line);
      }
    }
  });

  it('is deterministic', () => {
    for (const tone of tones) {
      expect(reactionCandidates(tone, samples[2])).toEqual(reactionCandidates(tone, samples[2]));
    }
  });

  it('reacts to the falls', () => {
    expect(reactionCandidates('friendly', ctx({ deaths: 0 }))[0]).toMatch(/Not one fall/);
    expect(reactionCandidates('friendly', ctx({ deaths: 5 }))[0]).toMatch(/^5 falls /);
    expect(reactionCandidates('ghost', ctx({ deaths: 4 }))[0]).toMatch(/^4 falls /);
    // One or two falls are not worth a remark.
    expect(reactionCandidates('friendly', ctx({ deaths: 2 })).join(' ')).not.toMatch(/fall/);
  });

  it('reacts to coins, cores, earlier levels and story events', () => {
    expect(reactionCandidates('friendly', ctx({ coins: 40 })).join(' ')).toContain('40 coins');
    expect(reactionCandidates('friendly', ctx({ coins: 39 })).join(' ')).not.toContain('coins');
    expect(reactionCandidates('friendly', ctx({ events: ['won_race'] })).join(' ')).toMatch(
      /beat every runner/,
    );
    expect(reactionCandidates('ghost', ctx({ events: ['escaped_wolves'] })).join(' ')).toMatch(
      /outran the pack/,
    );
    expect(reactionCandidates('ghost', ctx({ completed_levels: [3] })).join(' ')).toMatch(/pines/);
    expect(reactionCandidates('truth', ctx({ memory_cores: 3 }))[0]).toMatch(/All three cores/);
    expect(reactionCandidates('truth', ctx({ memory_cores: 2 }))[0]).toMatch(/^2 of three/);
    expect(reactionCandidates('truth', ctx({ completed_levels: [3, 4] })).join(' ')).toMatch(
      /finished both/,
    );
  });
});

/* ------------------------------------------------------------- companion */

describe('Companion: switched off', () => {
  it('is off when nothing is configured and nothing is stored', () => {
    const { companion } = make({ envEnabled: false });
    expect(companion.enabled).toBe(false);
    expect(companion.status).toBe('off');
  });

  it('never calls the model', async () => {
    const { askJson, calls } = fakeAsk({ lines: MODEL_LINES });
    const { companion } = make({ askJson, envEnabled: false });

    await companion.prepareLines(beat, ctx());
    await companion.prepareLines(otherBeat, ctx({ deaths: 4 }), 1);
    await companion.prepareHint('1-3', 'pit', 0, ctx());
    await companion.prepareHint('1-5', 'core', 1, ctx());

    expect(calls).toHaveLength(0);
    expect(companion.stats).toEqual({
      requests: 0,
      replies: 0,
      failures: 0,
      rejected: 0,
      cacheHits: 0,
    });
    expect(companion.status).toBe('off');
  });

  it('extraLines gives the templated reaction, not a model line', async () => {
    const { askJson } = fakeAsk({ lines: MODEL_LINES });
    const { companion } = make({ askJson, envEnabled: false });
    const context = ctx({ deaths: 5, coins: 60 });
    await companion.prepareLines(beat, context);

    const spoken = companion.extraLines(beat, context);

    expect(spoken).toEqual({ lines: [reactionCandidates('friendly', context)[0]], ai: false });
    // Deterministic: asking again gives the same answer.
    expect(companion.extraLines(beat, context)).toEqual(spoken);
  });

  it('hint gives the scripted hint', async () => {
    const { askJson } = fakeAsk({ hint: 'Jump twice and spin across that gap.' });
    const { companion } = make({ askJson, envEnabled: false });
    await companion.prepareHint('1-3', 'pit', 0, ctx());

    expect(companion.hint('1-3', 'pit', 0)).toEqual({
      text: 'Try using your second jump to perform a flip.',
      ai: false,
    });
  });

  it('writes nothing to storage just by being used', async () => {
    const { companion, storage } = make({ envEnabled: false });
    await companion.prepareLines(beat, ctx());
    companion.extraLines(beat, ctx());
    companion.hint('1-3', 'pit', 0);
    expect(storage.data.size).toBe(0);
  });

  it('works with no storage at all', () => {
    const companion = new Companion({ storage: null, envEnabled: false, wait: patient });
    expect(companion.status).toBe('off');
    expect(companion.extraLines(beat, ctx()).ai).toBe(false);
    expect(() => companion.setEnabled(true)).not.toThrow();
    expect(companion.enabled).toBe(true);
  });
});

describe('Companion: fallback lines', () => {
  it('does not say the same templated line twice', () => {
    const { companion } = make({ envEnabled: false });
    const context = ctx({ deaths: 5, coins: 60 });
    const candidates = reactionCandidates('friendly', context);
    expect(candidates.length).toBeGreaterThan(2);

    const heard: string[] = [];
    for (let i = 0; i < candidates.length; i++) {
      const spoken = companion.extraLines(beat, context);
      expect(spoken.ai).toBe(false);
      expect(spoken.lines).toHaveLength(1);
      heard.push(spoken.lines[0]);
      companion.noteSaid(spoken.lines[0]);
    }

    expect(heard).toEqual(candidates);
  });

  it('falls back to a closing line once every reaction has been said', () => {
    const { companion } = make({ envEnabled: false });
    const context = ctx();
    const candidates = reactionCandidates('friendly', context);
    for (const line of candidates) companion.noteSaid(line);

    const spoken = companion.extraLines(beat, context);

    expect(spoken.ai).toBe(false);
    expect(spoken.lines).toHaveLength(1);
    expect(candidates).not.toContain(spoken.lines[0]);
    expect(cleanLine(spoken.lines[0])).toBe(spoken.lines[0]);
    // The closing line is the one thing that may repeat.
    companion.noteSaid(spoken.lines[0]);
    expect(companion.extraLines(beat, context)).toEqual(spoken);
  });

  it('uses the tone of the beat', () => {
    const { companion } = make({ envEnabled: false });
    const context = ctx({ deaths: 4 });
    expect(companion.extraLines(otherBeat, context).lines).toEqual([
      reactionCandidates('ghost', context)[0],
    ]);
  });
});

describe('Companion: switched on', () => {
  it('is on standby until it has asked for something', () => {
    const { companion } = make();
    expect(companion.enabled).toBe(true);
    expect(companion.status).toBe('standby');
  });

  it('extraLines returns the model lines once they have been prepared', async () => {
    const { askJson, calls } = fakeAsk({ lines: MODEL_LINES });
    const { companion } = make({ askJson });

    // Before the reply: the templated reaction.
    expect(companion.extraLines(beat, ctx()).ai).toBe(false);

    await companion.prepareLines(beat, ctx());

    expect(calls).toHaveLength(1);
    expect(companion.extraLines(beat, ctx())).toEqual({ lines: MODEL_LINES, ai: true });
    expect(companion.status).toBe('live');
  });

  it('does not ask again for the same beat and context', async () => {
    const { askJson, calls } = fakeAsk({ lines: MODEL_LINES });
    const { companion } = make({ askJson });

    await companion.prepareLines(beat, ctx());
    await companion.prepareLines(beat, ctx());
    // Same bucket: one more fall and a few coins change nothing.
    await companion.prepareLines(beat, ctx({ deaths: 1, coins: 5 }));
    await companion.prepareLines(beat, ctx({ deaths: 2, coins: 19 }));

    expect(calls).toHaveLength(2);
    expect(contextBucket(ctx())).not.toBe(contextBucket(ctx({ deaths: 1 })));
  });

  it('counts requests, replies and cache hits', async () => {
    const { askJson } = fakeAsk({ lines: MODEL_LINES });
    const { companion } = make({ askJson });

    await companion.prepareLines(beat, ctx());
    await companion.prepareLines(beat, ctx());
    expect(companion.stats).toEqual({
      requests: 1,
      replies: 1,
      failures: 0,
      rejected: 0,
      cacheHits: 0,
    });

    companion.extraLines(beat, ctx());
    companion.extraLines(beat, ctx());
    expect(companion.stats.cacheHits).toBe(2);
    expect(companion.stats.requests).toBe(1);
  });

  it('asks again when the run has changed enough', async () => {
    const { askJson, calls, state } = fakeAsk({ lines: MODEL_LINES });
    const { companion } = make({ askJson });
    await companion.prepareLines(beat, ctx());

    state.reply = { lines: ['Five falls, and still you get up.'] };
    await companion.prepareLines(beat, ctx({ deaths: 5 }));

    expect(calls).toHaveLength(2);
    expect(companion.extraLines(beat, ctx({ deaths: 5 }))).toEqual({
      lines: ['Five falls, and still you get up.'],
      ai: true,
    });
  });

  it('keeps a separate reply per beat and per round', async () => {
    const { askJson, calls, state } = fakeAsk({ lines: MODEL_LINES });
    const { companion } = make({ askJson });
    await companion.prepareLines(beat, ctx());

    state.reply = { lines: ['A second visit, a second thought.'] };
    await companion.prepareLines(beat, ctx(), 1);
    state.reply = { lines: ['The canyon counts your steps.'] };
    await companion.prepareLines(otherBeat, ctx());

    expect(calls).toHaveLength(3);
    expect(companion.extraLines(beat, ctx()).lines).toEqual(MODEL_LINES);
    expect(companion.extraLines(beat, ctx(), 1).lines).toEqual([
      'A second visit, a second thought.',
    ]);
    expect(companion.extraLines(otherBeat, ctx()).lines).toEqual(['The canyon counts your steps.']);
    // A round nobody prepared has no model lines.
    expect(companion.extraLines(beat, ctx(), 2).ai).toBe(false);
  });

  it('cleans the model lines and keeps at most the allowed number', async () => {
    const { askJson } = fakeAsk({
      lines: [
        '"Hello again."',
        'Observer: **The snow** kept your footprints.',
        '(quietly) It always does.',
        'A third line that is perfectly fine.',
        'A fourth line that is perfectly fine.',
      ],
    });
    const { companion } = make({ askJson });
    await companion.prepareLines(beat, ctx());

    const spoken = companion.extraLines(beat, ctx());

    expect(spoken.ai).toBe(true);
    expect(spoken.lines).toHaveLength(AI_LIMITS.maxExtraLines);
    expect(spoken.lines).toEqual(['Hello again.', 'The snow kept your footprints.']);
  });

  it('never repeats a model line that has been shown', async () => {
    const { askJson } = fakeAsk({ lines: MODEL_LINES });
    const { companion } = make({ askJson });
    await companion.prepareLines(beat, ctx());

    companion.noteSaid(MODEL_LINES[0]);
    expect(companion.extraLines(beat, ctx())).toEqual({ lines: [MODEL_LINES[1]], ai: true });

    companion.noteSaid(MODEL_LINES[1]);
    const spoken = companion.extraLines(beat, ctx());
    expect(spoken.ai).toBe(false);
    expect(spoken.lines).toEqual([reactionCandidates('friendly', ctx())[0]]);
  });

  it('asks for at most a few things at once, and never twice for the same one', async () => {
    const { askJson, calls } = silentAsk();
    const { companion } = make({ askJson });
    const beats = Array.from({ length: AI_LIMITS.maxInFlight + 2 }, (_, i) => ({
      ...beat,
      id: `beat-${i}`,
    }));

    void companion.prepareLines(beats[0], ctx());
    void companion.prepareLines(beats[0], ctx());
    expect(calls).toHaveLength(1);

    for (const each of beats) void companion.prepareLines(each, ctx());
    void companion.prepareHint('1-3', 'pit', 0, ctx());
    await settle();

    expect(calls).toHaveLength(AI_LIMITS.maxInFlight);
    expect(companion.stats.requests).toBe(AI_LIMITS.maxInFlight);
    // Nothing has come back, so the game still gets its scripted lines.
    expect(companion.extraLines(beats[0], ctx()).ai).toBe(false);
  });

  it('clear forgets the cached replies', async () => {
    const { askJson, calls } = fakeAsk({ lines: MODEL_LINES });
    const { companion, storage } = make({ askJson });
    await companion.prepareLines(beat, ctx());
    await companion.prepareHint('1-3', 'pit', 0, ctx());
    companion.noteSaid(MODEL_LINES[0]);

    companion.clear();

    expect(companion.extraLines(beat, ctx()).ai).toBe(false);
    expect(companion.hint('1-3', 'pit', 0).ai).toBe(false);
    expect(companion.status).toBe('standby');
    expect(JSON.parse(storage.data.get(AI_KEY) ?? '')).toEqual({ enabled: true, cache: {} });

    // And it asks again, with a clean "already said" list.
    await companion.prepareLines(beat, ctx());
    expect(calls).toHaveLength(3);
    expect(companion.extraLines(beat, ctx())).toEqual({ lines: MODEL_LINES, ai: true });
  });
});

describe('Companion: replies it cannot use', () => {
  const expectFallback = (companion: Companion): void => {
    expect(companion.extraLines(beat, ctx())).toEqual({
      lines: [reactionCandidates('friendly', ctx())[0]],
      ai: false,
    });
  };

  it('no reply at all counts as a failure', async () => {
    const { askJson } = fakeAsk(null);
    const { companion } = make({ askJson });

    await expect(companion.prepareLines(beat, ctx())).resolves.toBeUndefined();

    expectFallback(companion);
    expect(companion.stats).toMatchObject({ requests: 1, replies: 0, failures: 1, cacheHits: 0 });
    expect(companion.status).toBe('offline');
  });

  it('a reply of the wrong shape counts as a failure', async () => {
    const wrong: unknown[] = [
      'just text',
      42,
      [],
      {},
      { lines: 'not an array' },
      { lines: [] },
      { lines: Array.from({ length: 7 }, (_, i) => `Line number ${i} is fine.`) },
      { hint: 'This is a hint, not dialogue.' },
    ];
    for (const reply of wrong) {
      const { askJson } = fakeAsk(reply);
      const { companion } = make({ askJson });

      await expect(companion.prepareLines(beat, ctx())).resolves.toBeUndefined();

      expectFallback(companion);
      expect(companion.stats, JSON.stringify(reply)).toMatchObject({
        requests: 1,
        replies: 0,
        failures: 1,
      });
    }
  });

  it('lines that fail validation are rejected', async () => {
    const { askJson } = fakeAsk({
      lines: ['{"oops": true}', 'See https://example.com', 'Hi', 42, 'Party time \u{1F389}'],
    });
    const { companion, storage } = make({ askJson });

    await companion.prepareLines(beat, ctx());

    expectFallback(companion);
    expect(companion.stats).toEqual({
      requests: 1,
      replies: 1,
      failures: 0,
      rejected: 1,
      cacheHits: 0,
    });
    // The model did answer, so it is not treated as being down.
    expect(companion.status).toBe('live');
    expect(storage.data.has(AI_KEY)).toBe(false);
  });

  it('a reply that only repeats the scripted lines is rejected', async () => {
    const { askJson } = fakeAsk({ lines: ['You made it to the pines!', '"stay on the trail"'] });
    const { companion } = make({ askJson });

    await companion.prepareLines(beat, ctx());

    expectFallback(companion);
    expect(companion.stats.rejected).toBe(1);
  });

  it('a reply that only repeats what was already shown is rejected', async () => {
    const { askJson } = fakeAsk({ lines: MODEL_LINES });
    const { companion } = make({ askJson });
    for (const line of MODEL_LINES) companion.noteSaid(line);

    await companion.prepareLines(beat, ctx());

    expectFallback(companion);
    expect(companion.stats).toMatchObject({ replies: 1, rejected: 1 });
  });

  it('keeps the good lines of a mixed reply', async () => {
    const { askJson } = fakeAsk({ lines: ['<bad>', 'Stay on the trail.', MODEL_LINES[0]] });
    const { companion } = make({ askJson });

    await companion.prepareLines(beat, ctx());

    expect(companion.extraLines(beat, ctx())).toEqual({ lines: [MODEL_LINES[0]], ai: true });
    expect(companion.stats.rejected).toBe(0);
  });

  it('a request that blows up is a failure, not an exception', async () => {
    const askJson: AskJson = () => Promise.reject(new Error('network down'));
    const { companion } = make({ askJson });

    await expect(companion.prepareLines(beat, ctx())).resolves.toBeUndefined();
    await expect(companion.prepareHint('1-3', 'pit', 0, ctx())).resolves.toBeUndefined();

    expectFallback(companion);
    expect(companion.hint('1-3', 'pit', 0).ai).toBe(false);
    expect(companion.stats).toMatchObject({ requests: 2, replies: 0, failures: 2 });
  });

  it('asks again later for a beat whose reply was unusable', async () => {
    const { askJson, calls, state } = fakeAsk({ lines: ['{bad}'] });
    const { companion } = make({ askJson });
    await companion.prepareLines(beat, ctx());

    state.reply = { lines: MODEL_LINES };
    await companion.prepareLines(beat, ctx());

    expect(calls).toHaveLength(2);
    expect(companion.extraLines(beat, ctx()).ai).toBe(true);
  });
});

describe('Companion: time budget', () => {
  it('gives every request the documented budget and cancels the timer afterwards', async () => {
    const { askJson } = fakeAsk({ lines: MODEL_LINES });
    const seen = { waits: [] as number[], cancelled: 0 };
    const wait: Wait = (ms) => {
      seen.waits.push(ms);
      return { promise: new Promise<void>(() => {}), cancel: () => void (seen.cancelled += 1) };
    };
    const { companion } = make({ askJson, wait });

    await companion.prepareLines(beat, ctx());

    expect(seen.waits).toEqual([AI_LIMITS.budgetMs]);
    expect(seen.cancelled).toBe(1);
  });

  it('falls back when the model never answers, and does not throw', async () => {
    const { askJson, calls } = silentAsk();
    const { wait, seen } = impatient();
    const { companion } = make({ askJson, wait });

    await expect(companion.prepareLines(beat, ctx())).resolves.toBeUndefined();
    await expect(companion.prepareHint('1-3', 'pit', 0, ctx())).resolves.toBeUndefined();

    expect(calls).toHaveLength(2);
    expect(seen.waits).toEqual([AI_LIMITS.budgetMs, AI_LIMITS.budgetMs]);
    expect(seen.cancelled).toBe(2);
    expect(companion.extraLines(beat, ctx())).toEqual({
      lines: [reactionCandidates('friendly', ctx())[0]],
      ai: false,
    });
    expect(companion.hint('1-3', 'pit', 0)).toEqual({ text: fallbackHint('pit', 0), ai: false });
    expect(companion.stats).toMatchObject({ requests: 2, replies: 0, failures: 2 });
    expect(companion.status).toBe('offline');
  });

  it('a timed-out request no longer blocks the next one for the same beat', async () => {
    const { askJson, calls } = silentAsk();
    const { wait } = impatient();
    const { companion } = make({ askJson, wait });

    await companion.prepareLines(beat, ctx());
    await companion.prepareLines(beat, ctx());

    expect(calls).toHaveLength(2);
  });

  it('keeps a reply that arrives after the budget for the next time', async () => {
    const { askJson, answer } = slowAsk();
    const { wait } = impatient();
    const { companion, storage } = make({ askJson, wait });

    await companion.prepareLines(beat, ctx());
    expect(companion.extraLines(beat, ctx()).ai).toBe(false);
    expect(companion.stats.failures).toBe(1);

    answer({ lines: MODEL_LINES });
    await settle();

    expect(companion.extraLines(beat, ctx())).toEqual({ lines: MODEL_LINES, ai: true });
    expect(storage.data.has(AI_KEY)).toBe(true);
    // It still counted as a failure when it mattered, and as a reply once it came.
    expect(companion.stats).toMatchObject({ requests: 1, replies: 1, failures: 1 });
    expect(companion.status).toBe('live');
  });

  it('ignores a late reply that turns out to be useless', async () => {
    const { askJson, answer } = slowAsk();
    const { wait } = impatient();
    const { companion } = make({ askJson, wait });
    await companion.prepareLines(beat, ctx());

    answer({ lines: 'nope' });
    await settle();

    expect(companion.extraLines(beat, ctx()).ai).toBe(false);
  });
});

describe('Companion: circuit breaker', () => {
  function setup(reply: unknown = null) {
    const clock = { ms: 10_000 };
    const fake = fakeAsk(reply);
    const { companion } = make({ askJson: fake.askJson, now: () => clock.ms });
    return { clock, companion, ...fake };
  }

  async function trip(companion: Companion): Promise<void> {
    for (let i = 0; i < AI_LIMITS.breakerFailures; i++) await companion.prepareLines(beat, ctx());
  }

  it('keeps asking until the failures reach the limit', async () => {
    const { companion, calls } = setup();
    for (let i = 0; i < AI_LIMITS.breakerFailures; i++) {
      expect(calls).toHaveLength(i);
      await companion.prepareLines(beat, ctx());
    }
    expect(calls).toHaveLength(AI_LIMITS.breakerFailures);
  });

  it('then makes no further requests of any kind', async () => {
    const { companion, calls } = setup();
    await trip(companion);

    await companion.prepareLines(beat, ctx());
    await companion.prepareLines(otherBeat, ctx());
    await companion.prepareHint('1-3', 'pit', 0, ctx());

    expect(calls).toHaveLength(AI_LIMITS.breakerFailures);
    expect(companion.stats.requests).toBe(AI_LIMITS.breakerFailures);
    expect(companion.status).toBe('offline');
    expect(companion.extraLines(beat, ctx()).ai).toBe(false);
  });

  it('stays quiet until the clock passes the breaker time', async () => {
    const { companion, calls, clock } = setup();
    await trip(companion);
    const before = calls.length;

    clock.ms += AI_LIMITS.breakerMs - 1;
    await companion.prepareLines(beat, ctx());
    expect(calls).toHaveLength(before);

    clock.ms += 1;
    await companion.prepareLines(beat, ctx());
    expect(calls).toHaveLength(before + 1);
  });

  it('recovers when the first request after the pause works', async () => {
    const { companion, calls, clock, state } = setup();
    await trip(companion);

    clock.ms += AI_LIMITS.breakerMs;
    state.reply = { lines: MODEL_LINES };
    await companion.prepareLines(beat, ctx());

    expect(companion.status).toBe('live');
    expect(companion.extraLines(beat, ctx())).toEqual({ lines: MODEL_LINES, ai: true });

    // Fully recovered: it takes the full number of failures to trip again.
    state.reply = null;
    const before = calls.length;
    for (let i = 0; i < AI_LIMITS.breakerFailures; i++)
      await companion.prepareLines(otherBeat, ctx());
    expect(calls).toHaveLength(before + AI_LIMITS.breakerFailures);
    await companion.prepareLines(otherBeat, ctx());
    expect(calls).toHaveLength(before + AI_LIMITS.breakerFailures);
  });

  it('goes quiet again at once when the first request after the pause fails', async () => {
    const { companion, calls, clock } = setup();
    await trip(companion);

    clock.ms += AI_LIMITS.breakerMs;
    await companion.prepareLines(beat, ctx());
    const after = calls.length;
    expect(after).toBe(AI_LIMITS.breakerFailures + 1);

    await companion.prepareLines(beat, ctx());
    clock.ms += AI_LIMITS.breakerMs - 1;
    await companion.prepareLines(beat, ctx());
    expect(calls).toHaveLength(after);
  });

  it('a success in between resets the count', async () => {
    const { companion, calls, state } = setup();
    for (let i = 0; i < AI_LIMITS.breakerFailures - 1; i++)
      await companion.prepareLines(beat, ctx());

    state.reply = { lines: MODEL_LINES };
    await companion.prepareLines(beat, ctx());
    state.reply = null;
    for (let i = 0; i < AI_LIMITS.breakerFailures - 1; i++) {
      await companion.prepareLines(otherBeat, ctx());
    }
    const before = calls.length;

    // Not tripped: the next request still goes out.
    await companion.prepareLines(otherBeat, ctx());
    expect(calls).toHaveLength(before + 1);
  });

  it('timeouts trip it too', async () => {
    const { askJson, calls } = silentAsk();
    const { wait } = impatient();
    const { companion } = make({ askJson, wait });

    await trip(companion);
    await companion.prepareLines(beat, ctx());

    expect(calls).toHaveLength(AI_LIMITS.breakerFailures);
  });

  it('a model that keeps answering with junk is left alone for a while too', async () => {
    const { companion, calls } = setup({ lines: ['{bad}'] });
    for (let i = 0; i < AI_LIMITS.breakerFailures + 2; i++)
      await companion.prepareLines(beat, ctx());
    // Asked until the junk limit, then no more.
    expect(calls).toHaveLength(AI_LIMITS.breakerFailures);
    expect(companion.stats.rejected).toBe(AI_LIMITS.breakerFailures);
    expect(companion.status).toBe('offline');
    expect(companion.extraLines(beat, ctx()).ai).toBe(false);
  });

  it('never rejects when the client misbehaves', async () => {
    // A client that throws synchronously, and one that ignores the guard.
    const thrower = make({
      askJson: (() => {
        throw new Error('boom');
      }) as never,
    });
    await expect(thrower.companion.prepareLines(beat, ctx())).resolves.toBeUndefined();
    await expect(thrower.companion.prepareLines(beat, ctx())).resolves.toBeUndefined();
    expect(thrower.companion.stats.failures).toBe(2);

    const liar = make({ askJson: (async () => ({ lines: 'not an array' })) as never });
    await expect(liar.companion.prepareLines(beat, ctx())).resolves.toBeUndefined();
    expect(liar.companion.extraLines(beat, ctx()).ai).toBe(false);
    expect(liar.companion.stats).toMatchObject({ replies: 0, failures: 1 });
  });

  it('cleanLine gives the same answer for a quoted line with a speaker prefix', () => {
    expect(cleanLine('"Observer: hello there"')).toBe('hello there');
    expect(cleanLine("Observer: 'hello there'")).toBe('hello there');
    expect(cleanLine(cleanLine('"Observer: hello there"'))).toBe('hello there');
  });

  it('switching the companion on again is "try again now"', async () => {
    const { companion, calls } = setup();
    await trip(companion);
    expect(companion.status).toBe('offline');

    companion.setEnabled(true);

    expect(companion.status).toBe('standby');
    await companion.prepareLines(beat, ctx());
    expect(calls).toHaveLength(AI_LIMITS.breakerFailures + 1);
  });
});

describe('Companion: settings and storage', () => {
  it('setEnabled persists under AI_KEY', () => {
    const { companion, storage } = make({ envEnabled: false });
    expect(storage.data.has(AI_KEY)).toBe(false);

    companion.setEnabled(true);

    expect(AI_KEY).toBe('decodify.ai.v1');
    expect([...storage.data.keys()]).toEqual([AI_KEY]);
    expect(JSON.parse(storage.data.get(AI_KEY) ?? '')).toEqual({ enabled: true, cache: {} });
    expect(companion.enabled).toBe(true);
    expect(companion.status).toBe('standby');
  });

  it('a new companion with the same storage reads the choice back', () => {
    const storage = memoryStorage();
    new Companion({ storage, envEnabled: false, wait: patient }).setEnabled(true);
    expect(new Companion({ storage, envEnabled: false, wait: patient }).enabled).toBe(true);
  });

  it("the player's choice wins over the environment, both ways", () => {
    const storage = memoryStorage();
    const first = new Companion({ storage, envEnabled: true, wait: patient });
    expect(first.enabled).toBe(true);

    first.setEnabled(false);

    const second = new Companion({ storage, envEnabled: true, wait: patient });
    expect(second.enabled).toBe(false);
    expect(second.status).toBe('off');
  });

  it('switching it off stops the requests, switching it on starts them', async () => {
    const { askJson, calls } = fakeAsk({ lines: MODEL_LINES });
    const { companion } = make({ askJson, envEnabled: false });

    await companion.prepareLines(beat, ctx());
    expect(calls).toHaveLength(0);

    companion.setEnabled(true);
    await companion.prepareLines(beat, ctx());
    expect(calls).toHaveLength(1);

    companion.setEnabled(false);
    await companion.prepareLines(otherBeat, ctx());
    await companion.prepareHint('1-3', 'pit', 0, ctx());
    expect(calls).toHaveLength(1);
    expect(companion.status).toBe('off');
  });

  it('persists the model lines, so a reload does not ask again', async () => {
    const { askJson, calls } = fakeAsk({ lines: MODEL_LINES });
    const { companion, storage } = make({ askJson });
    await companion.prepareLines(beat, ctx());

    expect(JSON.parse(storage.data.get(AI_KEY) ?? '')).toEqual({
      enabled: true,
      cache: { 'l3-trail#0': { lines: MODEL_LINES, bucket: contextBucket(ctx()) } },
    });

    const reloaded = new Companion({ askJson, storage, envEnabled: true, wait: patient });
    expect(reloaded.extraLines(beat, ctx())).toEqual({ lines: MODEL_LINES, ai: true });
    await reloaded.prepareLines(beat, ctx());
    expect(calls).toHaveLength(1);
    expect(reloaded.stats.requests).toBe(0);
  });

  it('stores no more replies than the cache limit, keeping the newest', async () => {
    const { askJson } = fakeAsk({ lines: MODEL_LINES });
    const { companion, storage } = make({ askJson });
    const total = AI_LIMITS.maxCacheEntries + 3;
    for (let i = 0; i < total; i++)
      await companion.prepareLines({ ...beat, id: `beat-${i}` }, ctx());

    const stored = JSON.parse(storage.data.get(AI_KEY) ?? '') as { cache: Record<string, unknown> };
    const keys = Object.keys(stored.cache);
    expect(keys).toHaveLength(AI_LIMITS.maxCacheEntries);
    expect(keys).not.toContain('beat-0#0');
    expect(keys.at(-1)).toBe(`beat-${total - 1}#0`);
  });

  it('checks stored lines again when it loads them', () => {
    const storage = memoryStorage();
    storage.setItem(
      AI_KEY,
      JSON.stringify({
        enabled: true,
        cache: {
          'l3-trail#0': { lines: ['<script>', MODEL_LINES[0], 42], bucket: contextBucket(ctx()) },
          'l4-canyon#0': { lines: ['{bad}', 'https://example.com'], bucket: 'x' },
          'no-bucket#0': { lines: ['A perfectly fine line.'] },
          'not-an-entry#0': 'text',
          'null-entry#0': null,
        },
      }),
    );

    const companion = new Companion({ storage, envEnabled: false, wait: patient });

    expect(companion.enabled).toBe(true);
    expect(companion.extraLines(beat, ctx())).toEqual({ lines: [MODEL_LINES[0]], ai: true });
    expect(companion.extraLines(otherBeat, ctx()).ai).toBe(false);
    expect(companion.extraLines({ ...beat, id: 'no-bucket' }, ctx()).ai).toBe(false);
    expect(companion.extraLines({ ...beat, id: 'not-an-entry' }, ctx()).ai).toBe(false);
  });

  it('corrupted storage does not throw and falls back to the environment', () => {
    for (const raw of ['{not json', 'null', '42', '"text"', '[]', '{"enabled":"yes","cache":7}']) {
      const storage = memoryStorage();
      storage.setItem(AI_KEY, raw);
      let off: Companion | undefined;
      let on: Companion | undefined;
      expect(() => {
        off = new Companion({ storage, envEnabled: false, wait: patient });
        on = new Companion({ storage, envEnabled: true, wait: patient });
      }, raw).not.toThrow();
      expect(off?.enabled, raw).toBe(false);
      expect(on?.enabled, raw).toBe(true);
      expect(on?.extraLines(beat, ctx()).ai, raw).toBe(false);
    }
  });

  it('keeps working when storage throws', async () => {
    const broken = {
      getItem: (): string | null => {
        throw new Error('denied');
      },
      setItem: (): void => {
        throw new Error('quota');
      },
      removeItem: (): void => {
        throw new Error('denied');
      },
    };
    const { askJson } = fakeAsk({ lines: MODEL_LINES });
    const companion = new Companion({ askJson, storage: broken, envEnabled: true, wait: patient });

    expect(() => companion.setEnabled(true)).not.toThrow();
    await expect(companion.prepareLines(beat, ctx())).resolves.toBeUndefined();
    expect(companion.extraLines(beat, ctx())).toEqual({ lines: MODEL_LINES, ai: true });
    expect(() => companion.clear()).not.toThrow();
  });
});

describe('Companion: hints', () => {
  it('the fallback for (pit, turn 0) is the first hint in src/ai/hints.ts', () => {
    const { companion } = make({ envEnabled: false });
    expect(companion.hint('1-3', 'pit', 0)).toEqual({ text: HINTS.pit[0], ai: false });
    expect(HINTS.pit[0]).toBe('Try using your second jump to perform a flip.');
  });

  it('the fallback follows fallbackHint for every turn', () => {
    const { companion } = make({ envEnabled: false });
    for (let turn = 0; turn < 5; turn++) {
      expect(companion.hint('1-5', 'core', turn)).toEqual({
        text: fallbackHint('core', turn),
        ai: false,
      });
      expect(companion.hint('1-3', 'icicle', turn).text).toBe(fallbackHint('icicle', turn));
    }
    expect(companion.stats.cacheHits).toBe(0);
  });

  it("uses the model's wording once it has been prepared", async () => {
    const { askJson, calls } = fakeAsk({ hint: 'STATIC: "Jump twice and spin across that gap!"' });
    const { companion } = make({ askJson });

    await companion.prepareHint('1-3', 'pit', 0, ctx());

    expect(calls).toHaveLength(1);
    expect(companion.hint('1-3', 'pit', 0)).toEqual({
      text: 'Jump twice and spin across that gap!',
      ai: true,
    });
    expect(companion.stats).toEqual({
      requests: 1,
      replies: 1,
      failures: 0,
      rejected: 0,
      cacheHits: 1,
    });
    expect(companion.status).toBe('live');
  });

  it('caches per level, cause and turn', async () => {
    const { askJson, calls } = fakeAsk({ hint: 'Jump twice and spin across that gap!' });
    const { companion } = make({ askJson });

    await companion.prepareHint('1-3', 'pit', 0, ctx());
    await companion.prepareHint('1-3', 'pit', 0, ctx({ deaths: 9 }));
    expect(calls).toHaveLength(1);

    // Nothing was prepared for these.
    expect(companion.hint('1-3', 'pit', 1)).toEqual({ text: HINTS.pit[1], ai: false });
    expect(companion.hint('1-4', 'pit', 0).ai).toBe(false);
    expect(companion.hint('1-3', 'spike', 0).ai).toBe(false);

    await companion.prepareHint('1-3', 'pit', 1, ctx());
    await companion.prepareHint('1-4', 'pit', 0, ctx());
    expect(calls).toHaveLength(3);
  });

  it('tells the model what beat the player and which hint to reword', async () => {
    const { askJson, calls } = fakeAsk({ hint: 'Let it stop shaking, then go.' });
    const { companion } = make({ askJson });
    const context = ctx({ deaths: 4 });

    await companion.prepareHint('1-3', 'icicle', 1, context);

    expect(JSON.parse(calls[0].prompt)).toEqual({
      beaten_by: CAUSE_LABEL.icicle,
      failures_so_far: 4,
      base_hint: fallbackHint('icicle', 1),
      memory: context,
    });
    expect(calls[0].prompt).not.toContain('@');
    expect(calls[0].system).toContain('STATIC');
  });

  it('rejects wording it cannot show, and wording that changes nothing', async () => {
    const replies: unknown[] = [
      { hint: 'https://example.com/hints' },
      { hint: '{"hint": "nested"}' },
      { hint: 'ok' },
      { hint: 'x'.repeat(AI_LIMITS.maxLineChars + 1) },
      // The scripted hint again, dressed up.
      { hint: '"TRY using your second jump to perform a flip!"' },
    ];
    for (const reply of replies) {
      const { askJson } = fakeAsk(reply);
      const { companion } = make({ askJson });

      await companion.prepareHint('1-3', 'pit', 0, ctx());

      expect(companion.hint('1-3', 'pit', 0), JSON.stringify(reply)).toEqual({
        text: HINTS.pit[0],
        ai: false,
      });
      expect(companion.stats, JSON.stringify(reply)).toMatchObject({ replies: 1, rejected: 1 });
    }
  });

  it('a hint reply of the wrong shape is a failure', async () => {
    for (const reply of [null, {}, { hint: 42 }, { lines: MODEL_LINES }, 'Jump twice.']) {
      const { askJson } = fakeAsk(reply);
      const { companion } = make({ askJson });

      await expect(companion.prepareHint('1-3', 'pit', 0, ctx())).resolves.toBeUndefined();

      expect(companion.hint('1-3', 'pit', 0).ai).toBe(false);
      expect(companion.stats, JSON.stringify(reply)).toMatchObject({ replies: 0, failures: 1 });
    }
  });

  it('does not reuse wording that was already shown', async () => {
    const { askJson } = fakeAsk({ hint: 'Jump twice and spin across that gap!' });
    const { companion } = make({ askJson });
    companion.noteSaid('Jump twice and spin across that gap!');

    await companion.prepareHint('1-3', 'pit', 0, ctx());

    expect(companion.hint('1-3', 'pit', 0).ai).toBe(false);
    expect(companion.stats.rejected).toBe(1);
  });
});

describe('Companion: what is sent to the model', () => {
  it('sends the beat and the structured story context, and nothing else', async () => {
    const { askJson, calls } = fakeAsk({ lines: MODEL_LINES });
    const { companion } = make({ askJson });
    const context = ctx({
      level: 5,
      zone: '5-3',
      coins: 120,
      deaths: 2,
      memory_cores: 3,
      completed_levels: [3, 4],
      events: ['escaped_wolves', 'won_race'],
    });

    await companion.prepareLines(beat, context);

    expect(calls).toHaveLength(1);
    const { prompt } = calls[0];
    expect(prompt).not.toContain('@');
    expect(prompt).toContain(beat.id);
    expect(JSON.parse(prompt)).toEqual({
      beat: 'l3-trail',
      purpose: beat.intent,
      tone: 'friendly',
      memory: context,
      scripted_lines: beat.lines,
      already_said: [],
    });
  });

  it('nothing personal gets through the story memory into the request', async () => {
    const { askJson, calls } = fakeAsk({ lines: MODEL_LINES });
    const { companion } = make({ askJson });
    const memory = new StoryMemory(memoryStorage());
    memory.mark('escaped_wolves');
    memory.mark('someone@example.com');
    memory.complete(3);
    const liveState = {
      level: 4,
      zone: 'someone@example.com',
      coins: 55,
      deaths: 1,
      cores: 0,
      playerName: 'Someone',
      email: 'someone@example.com',
    } as LiveState;

    await companion.prepareLines(beat, memory.context(liveState));

    const { prompt } = calls[0];
    expect(prompt).not.toContain('@');
    expect(prompt).not.toContain('Someone');
    const sent = JSON.parse(prompt) as { memory: Record<string, unknown> };
    expect(Object.keys(sent).sort()).toEqual(
      ['already_said', 'beat', 'memory', 'purpose', 'scripted_lines', 'tone'].sort(),
    );
    expect(sent.memory).toEqual({
      level: 4,
      zone: '',
      coins: 55,
      deaths: 1,
      memory_cores: 0,
      completed_levels: [3],
      events: ['escaped_wolves'],
    });
  });

  it('passes the instructions as the system prompt, not in the payload', async () => {
    const { askJson, calls } = fakeAsk({ lines: MODEL_LINES });
    const { companion } = make({ askJson });

    await companion.prepareLines(beat, ctx());

    expect(calls[0].system).toContain('THE LAST OBSERVER');
    expect(calls[0].system).not.toContain('@');
    expect(calls[0].temperature).toBeGreaterThan(0);
    expect(calls[0].prompt).not.toContain('THE LAST OBSERVER');
  });

  it('tells the model the last few lines that were shown, so it can avoid them', async () => {
    const { askJson, calls } = fakeAsk({ lines: MODEL_LINES });
    const { companion } = make({ askJson });
    const shown = Array.from({ length: 9 }, (_, i) => `Shown line number ${i}.`);
    for (const line of shown) companion.noteSaid(line);

    await companion.prepareLines(beat, ctx());

    const sent = JSON.parse(calls[0].prompt) as { already_said: string[] };
    expect(sent.already_said).toEqual(shown.slice(-6));
  });

  it('remembers only a bounded number of shown lines', async () => {
    const { askJson } = fakeAsk({ lines: ['Shown line number 0.'] });
    const { companion } = make({ askJson });
    // Line 0 is pushed out of the "said" list by the lines after it.
    for (let i = 0; i <= AI_LIMITS.maxSaid; i++) companion.noteSaid(`Shown line number ${i}.`);

    await companion.prepareLines(beat, ctx());

    expect(companion.extraLines(beat, ctx())).toEqual({
      lines: ['Shown line number 0.'],
      ai: true,
    });
  });
});
