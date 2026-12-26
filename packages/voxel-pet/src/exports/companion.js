// Scene-only API. The host supplies Three.js, placement, lighting and the frame clock.
import { AnimationMixer, Box3, Group, Vector3 } from 'three';
import { normalizeDog } from '../config.js';
import { buildDog, disposeDog } from '../model.js';
import { buildDogAnimations } from '../animations.js';
import { normalizeCat } from '../../cat_editor/src/normalize.js';
import { buildCat, disposeCat } from '../../cat_editor/src/model.js';
import { buildCatAnimations } from '../../cat_editor/src/animations.js';

export function createCompanion(species, config) {
  const dog = species === 'dog';
  const saved = dog ? normalizeDog(config) : species === 'cat' && normalizeCat(config);
  if (!saved) throw new Error('Unknown pet design');
  const model = dog ? buildDog(saved) : buildCat(saved);
  const clips = dog ? buildDogAnimations : buildCatAnimations;
  const release = dog ? disposeDog : disposeCat;
  const root = new Group();
  root.name = 'VoxelPet';
  // Keep the original proportions and breed differences within the Space avatar scale.
  const size = new Box3().setFromObject(model).getSize(new Vector3());
  const height = Math.min(.94, Math.max(dog ? .55 : .52, size.y * (dog ? 1 / 3 : .24)));
  root.scale.setScalar(height / size.y);
  const mixer = new AnimationMixer(model);
  try {
    const actions = ['idle', 'walk', 'run'].map((key, i) =>
      mixer.clipAction(clips(model, key)[key]).setEffectiveWeight(i ? 0 : 1).play());
    root.add(model);
    return {
      root, height,
      update(dt, speed) {
        const stride = speed / height;
        const moving = Math.min(1, stride / .85);
        const run = Math.min(1, Math.max(0, (stride - 2.6) / 2.4));
        const blend = 1 - Math.exp(-14 * dt);
        const weights = [1 - moving, moving - run, run];
        actions.forEach((action, i) => {
          action.weight += (weights[i] - action.weight) * blend;
          if (i) action.timeScale = Math.min(1.9, Math.max(.65, stride / (i === 1 ? 2.25 : 6)));
        });
        mixer.update(dt);
      },
      dispose() {
        root.removeFromParent();
        mixer.stopAllAction();
        mixer.uncacheRoot(model);
        release(model);
      },
    };
  } catch (error) {
    release(model);
    throw error;
  }
}
