// Scene-only API. The host supplies Three.js, placement, lighting and the frame clock.
import { Box3, Group, Vector3 } from 'three';
import { normalizeDog } from '../config.js';
import { buildDog, disposeDog } from '../model.js';
import { createPlayer as createDogPlayer } from '../player.js';
import { normalizeCat } from '../../cat_editor/src/normalize.js';
import { buildCat, disposeCat } from '../../cat_editor/src/model.js';
import { createCatPlayer } from '../../cat_editor/src/player.js';
import { createExpressionOverlay } from '../expressions.js';
import { createReactions } from '../reactions.js';
import { createCompanionJump } from '../companion-jump.js';

const noPointer = { enabled: false };

export function createCompanion(species, config) {
  const dog = species === 'dog';
  const saved = dog ? normalizeDog(config) : species === 'cat' && normalizeCat(config);
  if (!saved) throw new Error('Unknown pet design');
  const model = dog ? buildDog(saved) : buildCat(saved);
  const release = dog ? disposeDog : disposeCat;
  const root = new Group();
  root.name = 'VoxelPet';
  // Keep the original proportions and breed differences within the Space avatar scale.
  const size = new Box3().setFromObject(model).getSize(new Vector3());
  const height = Math.min(.94, Math.max(dog ? .55 : .52, size.y * (dog ? 1 / 3 : .24)));
  root.scale.setScalar(height / size.y);
  const reactions = createReactions(species);
  let gait = 'idle';
  let player, expressions;
  let disposed = false;

  function dispose() {
    if (disposed) return;
    disposed = true;
    root.removeFromParent();
    expressions?.dispose();
    player?.dispose?.();
    release(model);
  }

  try {
    const jump = createCompanionJump(model);
    player = dog ? createDogPlayer(model, gait) : createCatPlayer(model);
    if (!dog) player.play(gait, { immediate: true });
    expressions = createExpressionOverlay(model, { petKind: species, options: saved, continuous: true });
    // Keep the decals outside the animated rig and present before the host hooks materials.
    root.add(model, expressions.group);
    return {
      root, height, dispose,
      update(dt, speed, camera, seated = false, air) {
        if (disposed || !root.visible || !(dt >= 0)) return;
        jump.restore();
        const stride = speed / height;
        // Use different entry and exit speeds to avoid restarting blends near a threshold.
        const next = seated ? 'sit' : stride >= (gait === 'run' ? 2.6 : 4) ? 'run'
          : stride >= (gait === 'idle' || gait === 'sit' ? .2 : .1) ? 'walk' : 'idle';
        if (next !== gait) {
          if (gait === 'idle') reactions.reset();
          gait = next;
          // Plant the paws on the shoulder on the very first frame, then let
          // the seated clip breathe at its own pace regardless of flight speed.
          player.play(gait, { immediate: seated });
        }
        if (gait === 'idle') {
          if (!air) reactions.update(dt, player, 'auto', true);
          else if (!reactions.resting) reactions.reset(player);
          else reactions.defer();
        }
        const rate = gait === 'idle' || seated ? 1 : Math.min(1.9, Math.max(.65, stride / (gait === 'walk' ? 2.25 : 6)));
        player.update(dt * rate, noPointer);
        if (!seated && air) jump.apply(air);
        expressions.update(dt, gait === 'idle' ? reactions.motion : gait, undefined, camera);
      },
    };
  } catch (error) {
    dispose();
    throw error;
  }
}
