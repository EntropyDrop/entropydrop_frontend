// The workshop and live companions share these short sequences. Neither
// the saved design nor the export gains a clip.
const DOG = {
  quiet: ['tilt', 'bow', 'sniff', 'sit', 'scratch', 'shakeoff'],
  tap: { head: 'happy', ear: 'tilt', nose: 'sniff', paw: 'shake', body: 'bow', tail: 'spin' },
  stroke: { head: 'pant', ear: 'scratch', nose: 'sneeze', paw: 'beg', body: 'belly', tail: 'shakeoff' },
  touch: {
    head: ['hug', 'happy', 'beg'], nose: ['tilt', 'sniff'],
    paw: ['shake'], body: ['belly', 'roll'], tail: ['spin', 'bow'],
  },
  face: {
    happy: ['happy', 'belly', 'roll'], grin: ['bow', 'scratch'], sparkle: ['bow', 'dig'],
    love: ['hug', 'happy'], wink: ['shake', 'tilt'], teary: ['beg', 'guilty'],
    angry: ['bark'], dizzy: ['spin'], shy: ['guilty', 'sit'],
    surprised: ['tilt', 'sniff'], sleepy: ['sleep'], smug: ['sit', 'shake'],
  },
};

const CAT = {
  quiet: ['listen', 'knead', 'groom', 'sit', 'stretch', 'yawn'],
  tap: { head: 'happy', ear: 'listen', nose: 'groom', paw: 'bat', body: 'roll', tail: 'stalk' },
  stroke: { head: 'knead', ear: 'sleep', nose: 'yawn', paw: 'loaf', body: 'stretch', tail: 'sit' },
  touch: {
    head: ['knead', 'happy'], nose: ['listen'],
    paw: ['shake'], body: ['roll', 'knead', 'stretch'], tail: ['stalk', 'bat'],
  },
  face: {
    happy: ['knead', 'roll'], grin: ['knead', 'happy'], sparkle: ['bat', 'happy'],
    love: ['happy', 'knead'], wink: ['shake', 'bat', 'sit'], teary: ['listen', 'loaf'],
    angry: ['stalk', 'bat'], dizzy: ['roll'], shy: ['loaf', 'sit'],
    surprised: ['listen'], sleepy: ['loaf', 'sleep'], smug: ['sit', 'stretch'],
  },
};

const part = zone => zone === 'pawL' || zone === 'pawR' ? 'paw' : zone;

export function createReactions(kind, random = Math.random) {
  const catalog = kind === 'cat' ? CAT : DOG;
  let baseline = 'idle';
  let motion = baseline;
  let previous;
  let pawSide;
  let tailSpin = false;
  let remaining = 0;
  let cooldown = 0;
  let quietTime = 0;
  let nextAction = 0;
  let hover = null;
  let dwell = 0;

  function rest() {
    motion = baseline;
    remaining = 0;
    quietTime = 0;
    nextAction = 9 + random() * 7;
    hover = null;
    dwell = 0;
  }
  rest();

  function start(player, face, zone, touched = catalog.touch[part(zone)]) {
    const matched = catalog.face[face];
    // A locked sleepy face should never jump for a hug. Prefer a response
    // that also fits the touched part whenever the two sets overlap.
    const both = matched && touched?.filter(name => matched.includes(name));
    const choices = both?.length ? both : matched ?? touched ?? catalog.quiet;
    const side = zone === 'pawR' ? -1 : 1;
    // Repeated passes over the same spot shouldn't restart or extend the
    // current clip. Reaching with the other paw is a distinct response.
    if (remaining && choices.includes(motion) &&
        (pawSide === side || (motion !== 'shake' && motion !== 'bat'))) return false;
    const pool = choices.length > 1 ? choices.filter(name => name !== previous) : choices;
    motion = pool[Math.floor(random() * pool.length)];
    tailSpin = zone === 'tail' && motion === 'spin';
    previous = motion;
    pawSide = side;
    player.play(motion, { shakeSide: side });
    remaining = Math.max(3.1, player.reactionDuration ?? 3.5);
    hover = null;
    return true;
  }

  return {
    get motion() { return motion; },
    get resting() { return !remaining; },
    get ready() { return !remaining && !cooldown; },
    // Explicit mode changes take priority over a playing reaction.
    reset(player, face = 'auto', pose = baseline) {
      baseline = pose;
      rest();
      cooldown = 0;
      if (player && catalog.face[face]) start(player, face);
      else player?.play(baseline);
    },
    touch(player, face, zone) {
      if (zone && !remaining && !cooldown) start(player, face, zone);
    },
    // Direct gestures can interrupt an ambient action or its cooldown.
    // Companions and greetings still respect the cooldown in touch().
    interact(player, face, zone, gesture) {
      if (gesture !== 'tap' && gesture !== 'stroke') return false;
      const response = catalog[gesture][part(zone)];
      return typeof response === 'string' && start(player, face, zone, [response]);
    },
    // A stationary pointer is never re-armed by a moving mesh. Only a
    // fresh pointer movement can start another dwell after a reaction.
    point(zone) {
      if (remaining || cooldown || zone === hover) return;
      hover = zone;
      dwell = 0;
    },
    defer() {
      hover = null;
      quietTime = 0;
    },
    seek(delta) {
      if (remaining) remaining = Math.max(Number.EPSILON, remaining - delta);
    },
    update(dt, player, face, allowStart) {
      if (remaining) {
        remaining -= dt;
        // Release before the first wrap so the exit spring lands facing
        // forward, even when the dog had to finish rolling before turning.
        if (remaining <= 0 || (tailSpin && player.spinSecondsLeft <= dt)) {
          rest();
          cooldown = 3;
          player.play(baseline);
        }
        return;
      }
      cooldown = Math.max(0, cooldown - dt);
      if (!allowStart) {
        hover = null;
        quietTime = 0;
      } else if (hover) {
        dwell += dt;
        if (dwell >= .7) start(player, face, hover);
      } else if ((quietTime += dt) >= nextAction) {
        start(player, face);
      }
    },
  };
}
