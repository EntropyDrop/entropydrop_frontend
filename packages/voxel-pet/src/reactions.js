// Only the workshop plays these short sequences. The selected animation
// remains "auto", and neither the saved design nor the export gains a clip.
const DOG = {
  quiet: ['tilt', 'bow', 'sniff', 'sit', 'scratch', 'shakeoff'],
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
  touch: {
    head: ['knead', 'happy'], nose: ['listen'],
    paw: ['bat'], body: ['roll', 'knead', 'stretch'], tail: ['stalk', 'bat'],
  },
  face: {
    happy: ['knead', 'roll'], grin: ['knead', 'happy'], sparkle: ['bat', 'happy'],
    love: ['happy', 'knead'], wink: ['bat', 'sit'], teary: ['listen', 'loaf'],
    angry: ['stalk', 'bat'], dizzy: ['roll'], shy: ['loaf', 'sit'],
    surprised: ['listen'], sleepy: ['loaf', 'sleep'], smug: ['sit', 'stretch'],
  },
};

export function createReactions(kind, random = Math.random) {
  const catalog = kind === 'cat' ? CAT : DOG;
  let motion = 'idle';
  let previous;
  let remaining = 0;
  let cooldown = 0;
  let quietTime = 0;
  let nextAction = 0;
  let hover = null;
  let dwell = 0;

  function rest() {
    motion = 'idle';
    remaining = 0;
    quietTime = 0;
    nextAction = 9 + random() * 7;
    hover = null;
    dwell = 0;
  }
  rest();

  function start(player, face, zone) {
    const touched = catalog.touch[zone === 'pawL' || zone === 'pawR' ? 'paw' : zone];
    const matched = catalog.face[face];
    // A locked sleepy face should never jump for a hug. Prefer a response
    // that also fits the touched part whenever the two sets overlap.
    const both = matched && touched?.filter(name => matched.includes(name));
    const choices = both?.length ? both : matched ?? touched ?? catalog.quiet;
    const pool = choices.length > 1 ? choices.filter(name => name !== previous) : choices;
    motion = pool[Math.floor(random() * pool.length)];
    previous = motion;
    player.play(motion, { shakeSide: zone === 'pawR' ? -1 : 1 });
    remaining = Math.max(3.1, player.reactionDuration ?? 3.5);
    hover = null;
  }

  return {
    get motion() { return motion; },
    get ready() { return !remaining && !cooldown; },
    // Explicit mode changes take priority over a playing reaction.
    reset(player, face = 'auto') {
      rest();
      cooldown = 0;
      if (player && catalog.face[face]) start(player, face);
      else player?.play('idle');
    },
    touch(player, face, zone) {
      if (zone && !remaining && !cooldown) start(player, face, zone);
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
    update(dt, player, face, allowStart) {
      if (remaining) {
        remaining -= dt;
        if (remaining <= 0) {
          rest();
          cooldown = 3;
          player.play('idle');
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
