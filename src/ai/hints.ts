/**
 * Adaptive hints: when the player keeps failing at the same thing, Static
 * says something useful about *that* thing.
 *
 * This file is the deterministic half. It counts failures by cause and owns
 * the hand-written hint for every cause, so the feature works with no network
 * at all. The AI companion may reword a hint (src/ai/companion.ts); when it
 * cannot, the line from the table below is what the player sees.
 */

export type FailCause =
  | 'pit'
  | 'spike'
  | 'fire'
  | 'jet'
  | 'icicle'
  | 'branch'
  | 'boar'
  | 'wolf'
  | 'enemy'
  | 'arrow'
  | 'laser'
  | 'pack'
  | 'shadow'
  | 'beam'
  | 'firewall'
  | 'fade'
  | 'signal'
  | 'core';

/** What the player was beaten by, in words the model can use. */
export const CAUSE_LABEL: Record<FailCause, string> = {
  pit: 'falling into a pit',
  spike: 'spikes',
  fire: 'a campfire on the path',
  jet: 'a fire vent that bursts on a timer',
  icicle: 'a falling icicle',
  branch: 'a low branch',
  boar: 'a charging boar',
  wolf: 'a pouncing wolf',
  enemy: 'walking into an enemy',
  arrow: "an archer's arrow",
  laser: "a sentinel's energy bolt",
  pack: 'the wolf pack chasing from behind',
  shadow: 'the Shadow chasing from behind',
  beam: 'a low energy beam',
  firewall: 'a wall of digital fire',
  fade: 'glass platforms that fade after being stepped on',
  signal: 'platforms that switch on and off with a signal lamp',
  core: 'missing the moving platform under a Memory Core',
};

/**
 * The offline hints. Every line states a mechanic that really exists in the
 * game, so it is also the grounding the model is given when it rewords one.
 */
export const HINTS: Record<FailCause, string[]> = {
  pit: [
    'Try using your second jump to perform a flip.',
    'Jump from the very edge. A flip in mid-air carries you much further.',
  ],
  spike: ['Spikes always hurt. Jump early and clear them completely.'],
  fire: [
    'Flip through the flames, or jump clean over them.',
    'A flip makes you untouchable for a moment. Use it right at the fire.',
  ],
  jet: [
    'Vents glow before they burst. Go right after the flame drops.',
    'Stand back, count the rhythm of the vent, then run through.',
  ],
  icicle: [
    'Wait until the icicle finishes shaking.',
    'Keep moving under the shelf. An icicle only falls where you linger.',
  ],
  branch: ['Hold DOWN while running to slide under the branch.'],
  boar: ['Land on the boar from above, or simply jump over it.'],
  wolf: ['The wolf crouches before it pounces. Jump the moment it leaps.'],
  enemy: ['Land on enemies from above to beat them.'],
  arrow: [
    'Hold K to block with the shield. Tap K just before the arrow lands to parry.',
    'The archer shows a "!" before every shot. Jump or slide when it disappears.',
  ],
  laser: [
    'The red line stops moving just before the shot. Jump or flip right then.',
    'A parry sends the bolt back. Tap K the instant the red line locks.',
  ],
  pack: [
    'Do not stop for coins. Flip the moment the lead wolf rears up.',
    'A slide or a flip during its wind-up turns the bite into a close call.',
  ],
  shadow: [
    'Keep running. Flip or slide the moment its eyes flash.',
    'Raise the shield towards it with K if you cannot dodge in time.',
  ],
  beam: ['Hold DOWN while running to slide under the beam.'],
  firewall: [
    'Jump, then jump again: a flip passes straight through the firewall.',
    'Start the flip just before the wall. You are untouchable while you spin.',
  ],
  fade: [
    'Glass platforms fade after you land. Keep hopping, do not wait.',
    'A faded platform comes back. Wait on solid ground until it returns.',
  ],
  signal: [
    'Wait for the next platform to light up, then jump. Yours stays a moment longer.',
    'The platforms take turns with the lamp. Watch one full cycle before you cross.',
  ],
  core: [
    'Look for the glowing fragment above the platform.',
    'Ride the platform to the middle of the gap, then jump for the core.',
  ],
};

/** A hint is offered on the 2nd failure of a kind, then every 2nd after that. */
export function hintTurn(count: number): number | null {
  if (count < 2 || count % 2 !== 0) return null;
  return count / 2 - 1;
}

/** The scripted hint for the `turn`-th time this cause earns one. */
export function fallbackHint(cause: FailCause, turn: number): string {
  const lines = HINTS[cause];
  return lines[turn % lines.length];
}

/**
 * Counts failures per level and cause. It lives for the whole browser session
 * so the count survives respawns and "Try again", which is exactly when a
 * stuck player needs the hint.
 */
export class HintTracker {
  private counts = new Map<string, number>();
  /** A hint earned while dying, shown once the hero is back on their feet. */
  pending: { levelId: string; cause: FailCause; turn: number } | null = null;

  /** Record one failure; returns how many times this has now happened. */
  record(levelId: string, cause: FailCause): number {
    const key = `${levelId}:${cause}`;
    const count = (this.counts.get(key) ?? 0) + 1;
    this.counts.set(key, count);
    return count;
  }

  count(levelId: string, cause: FailCause): number {
    return this.counts.get(`${levelId}:${cause}`) ?? 0;
  }

  reset(): void {
    this.counts.clear();
    this.pending = null;
  }
}

export const hintTracker = new HintTracker();
