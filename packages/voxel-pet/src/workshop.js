import * as THREE from 'three';
import { framePet, standingBounds, INITIAL_AZIMUTH, INITIAL_ELEVATION } from './framing.js';
import { STAGE_STYLES, lights, createGrid, shadowFloor, createContactGroup, createShuffleReveal } from './studio.js';
import { repaint } from './voxel.js';
import { createExpressionOverlay } from './expressions.js';
import { createReactions } from './reactions.js';
import { createTapTracker, pickPetZone } from './pet-touch.js';

const PORTRAIT = 1; // editor-only camera layer; the GLB rig is unchanged
const ZOOM_MIN = .5;
const ZOOM_MAX = 3.5;

export function createWorkshop(canvas, { onZoom, onCamera, onError, onNeckView, onFaceView, onPlayback, initialAnimation = 'idle', interactive = false },
    { build, dispose, createPlayer }) {
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  } catch {
    return null;
  }
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1.02;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;

  const scene = new THREE.Scene();
  lights(scene, true);
  scene.traverse(node => { if (node.isLight) node.layers.enable(PORTRAIT); });
  const grid = createGrid();
  const shadow = shadowFloor();
  const contact = createContactGroup(STAGE_STYLES.teal.contactOpacity, STAGE_STYLES.teal.pawOpacity);
  scene.add(grid, shadow, contact.group);
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 60);
  const pointers = new Map();
  const taps = createTapTracker();
  let reactions;
  let hoverDirty = false;
  let hoverZone = null;
  let lastMotion, lastFace, lastReady;
  let model;
  let player;
  let expressionOverlay = null;
  let randomTarget;
  let reveal;
  let neckView = false;
  let head;
  let portrait;
  let savedView = null;
  let trueScale = false;
  let customView = false;
  let hoverNdcX = 0;
  let hoverNdcY = 0;
  let hoverInside = false;
  let currentAnim = initialAnimation;
  let currentExpr = 'auto';
  let backdrop = 'teal';
  let size;
  let center;
  let azimuth = INITIAL_AZIMUTH;
  let elevation = INITIAL_ELEVATION;
  let zoom = 1;
  let renderWidth = 0;
  let renderHeight = 0;
  let frameId = null;
  let expressionTimer;
  const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)');
  let lastTick = 0;
  let contextLost = false;

  // The preview camera follows the user's selection. A temporary gesture
  // animates the player and face together without switching camera angles.
  const playing = () => currentAnim === 'auto' ? reactions.motion : currentAnim;
  const canReact = () => currentAnim === 'auto' && !!player && !contextLost && !document.hidden &&
    !reveal?.quad.visible && !neckView && !savedView;

  function clearHover() {
    hoverInside = hoverDirty = false;
    hoverZone = null;
    reactions?.point(null);
  }

  function interrupt() {
    clearHover();
    taps.cancel();
    pointers.clear();
    if (currentAnim === 'auto') reactions?.reset(player);
  }

  function drawScene() {
    if (expressionOverlay) expressionOverlay.withPose(() => renderer.render(scene, camera));
    else renderer.render(scene, camera);
  }

  function render(now = performance.now()) {
    frameId = null;
    if (!model || contextLost || document.hidden) return;
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (!width || !height) return;
    if (width !== renderWidth || height !== renderHeight) {
      reveal?.clear();
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.setSize(width, height, false);
      renderWidth = width;
      renderHeight = height;
    }

    const motionActive = currentAnim !== 'none' && Boolean(player);
    const exprActive = Boolean(expressionOverlay?.isAnimated());
    const dt = (motionActive || exprActive)
      ? (lastTick ? Math.min(motionActive ? .05 : 4, (now - lastTick) / 1000) : 1 / 60)
      : 0;
    if (motionActive) {
      if (dt > 0) {
        const automatic = currentAnim === 'auto';
        const sense = canReact() && !pointers.size && !reducedMotion?.matches;
        if (automatic) {
          if (hoverDirty && sense && reactions.motion === 'idle') {
            hoverZone = pickPetZone(model, camera, hoverNdcX, hoverNdcY);
            reactions.point(hoverZone);
          }
          hoverDirty = false;
          reactions.update(dt, player, currentExpr, sense);
          if (reactions.motion !== 'idle') clearHover();
        }
        player.update(dt, {
          model, camera, ndcX:hoverNdcX, ndcY:hoverNdcY, inside:hoverInside,
          managed: interactive || automatic, touching: !!hoverZone,
          enabled: automatic ? sense && reactions.motion === 'idle'
            : !interactive && currentAnim === 'idle' && pointers.size === 0,
        });
      }
      renderer.shadowMap.needsUpdate = true;
    }

    const progress = reveal?.advance(now) ?? 1;
    const [azimuth, tilt] = viewAngles();
    // Turn the incoming 3D view into its usual framing without changing
    // the player's pose, the saved zoom or the model's physical scale.
    const yaw = azimuth - .32 * (1 - progress);
    if (savedView) {
      framePet(camera, head, portrait.center, portrait.size, width / height, yaw, tilt, zoom, false, false);
    } else {
      framePet(camera, model, center, size, width / height, yaw, tilt, neckView ? 1 : zoom, false, trueScale, player?.framing);
    }
    contact.update();
    model.updateMatrixWorld(true);
    const actual = playing();
    // In automatic mode the gesture has already accounted for the pointer.
    // Don't flash a second face during the short hover before a gesture.
    expressionOverlay?.update(dt, actual, currentAnim === 'auto' ? {} : player?.expressionContext?.(), camera);
    const face = expressionOverlay?.getActiveExpression();
    const ready = canReact() && reactions.ready;
    if (actual !== lastMotion || face !== lastFace || ready !== lastReady) {
      lastMotion = actual;
      lastFace = face;
      lastReady = ready;
      onPlayback?.(actual, face, ready);
    }

    const faceActive = expressionOverlay?.isAnimated();
    lastTick = motionActive || faceActive ? now : 0;
    drawScene();
    onCamera(yaw, tilt);

    if (motionActive || progress < 1) {
      frameId = requestAnimationFrame(render);
    } else if (faceActive) {
      // A still model only needs another draw when the next pixel changes.
      expressionTimer = window.setTimeout(redraw, Math.ceil(expressionOverlay.nextFrameIn() * 1000));
    }
  }

  function redraw() {
    window.clearTimeout(expressionTimer);
    if (frameId === null) frameId = requestAnimationFrame(render);
  }

  function motionPreferenceChanged() {
    if (reducedMotion.matches) {
      reveal?.clear();
      interrupt();
    }
    expressionOverlay?.setReducedMotion(reducedMotion.matches);
    redraw();
  }
  reducedMotion?.addEventListener('change', motionPreferenceChanged);

  function viewAngles() {
    if (neckView) return [-.35, .065];
    if (!customView && currentAnim === 'scratch') return [.76,.155];
    if (!customView && model?.name === 'VoxelCat') {
      // Show the seated plume and the raised paw on the open side of the face.
      if (model.userData.face === 'ragdoll') {
        if (currentAnim === 'sit') return [.24,.12];
        if (currentAnim === 'bat') return [.18,.16];
      }
      if (currentAnim === 'groom') return [.49,.095];
      if (currentAnim === 'stalk') return [-1.04,.225];
      if (currentAnim === 'bat') return [.95,.14];
      if (currentAnim === 'stretch') return [-.96,.15];
      if (currentAnim === 'listen') return [-.28,.17];
      if (currentAnim === 'roll') return [-.78,.12];
    }
    return [azimuth,elevation];
  }

  // Portrait zoom and orbit are independent of the full-body camera.
  function setFaceView(enabled) {
    if (Boolean(savedView) === enabled) return;
    if (enabled) {
      savedView = { azimuth, elevation, zoom, customView, neckView };
      azimuth = 0;
      elevation = .055;
      zoom = 1;
      customView = true;
      setNeckView(false);
    } else {
      ({ azimuth, elevation, zoom, customView } = savedView);
      setNeckView(savedView.neckView && model?.userData.accessory !== 'none');
      savedView = null;
    }
    // Hide crossing tails and cropped torsos in a portrait without moving
    // or reparenting the rig. Switching back shows the full pose at once.
    camera.layers.set(enabled ? PORTRAIT : 0);
    renderer.shadowMap.needsUpdate = true;
    onFaceView?.(enabled);
    redraw();
  }

  function setNeckView(enabled) {
    neckView = enabled;
    onNeckView?.(enabled);
    onZoom(Math.round((enabled ? 1 : zoom)*100));
    redraw();
  }

  function takeControl() {
    clearHover();
    reactions?.defer();
    reveal?.clear();
    [azimuth,elevation] = viewAngles();
    customView = true;
    if (neckView) {
      zoom = 1;
      setNeckView(false);
    }
  }

  function zoomTo(next) {
    zoom = THREE.MathUtils.clamp(next, ZOOM_MIN, ZOOM_MAX);
    onZoom(Math.round(zoom * 100));
    redraw();
  }

  function rotate(dx, dy) {
    takeControl();
    azimuth -= dx;
    elevation = THREE.MathUtils.clamp(elevation + dy, -0.12, 1.24);
    player?.drag?.(dx, dy);
    redraw();
  }

  function reset() {
    setFaceView(false);
    setNeckView(false);
    customView = false;
    azimuth = INITIAL_AZIMUTH;
    elevation = INITIAL_ELEVATION;
    zoomTo(1);
  }

  function setBackdrop(theme) {
    backdrop = theme;
    expressionOverlay?.setBackdrop(theme);
    const style = STAGE_STYLES[theme] ?? STAGE_STYLES.teal;
    grid.material.uniforms.uColor.value.copy(style.gridColor);
    grid.material.uniforms.uAlpha.value = style.gridAlpha;
    shadow.material.color.setHex(style.shadowColor);
    shadow.material.opacity = style.shadowOpacity;
    contact.setOpacity(style.contactOpacity, style.pawOpacity);
    redraw();
  }

  function setAnimation(name) {
    clearHover();
    currentAnim = name;
    if (name === 'auto') reactions?.reset(player, currentExpr);
    else player?.play(name);
    renderer.shadowMap.needsUpdate = true;
    redraw();
  }

  function setExpression(id) {
    if (currentAnim === 'none') lastTick = 0;
    if (currentAnim === 'auto' && id !== currentExpr) {
      clearHover();
      reactions?.reset(player, id);
    }
    currentExpr = id;
    expressionOverlay?.setMode(id);
    renderer.shadowMap.needsUpdate = true;
    redraw();
  }

  function update(pet) {
    // React batches edits before this update. Only animate the requested
    // object, never an undo, a slider edit or a later species change.
    const randomized = pet === randomTarget;
    randomTarget = undefined;
    if (randomized && model && renderWidth && !reducedMotion?.matches && !contextLost && !document.hidden) {
      if (!reveal) {
        reveal = createShuffleReveal(renderer);
        scene.add(reveal.quad);
      }
      // WebGL discards the displayed buffer after compositing. Redraw just
      // before copying, including any partially completed previous reveal.
      drawScene();
      reveal.capture();
    } else {
      reveal?.clear();
    }
    if (randomized) {
      interrupt();
      reset();
    }
    clearHover();
    reactions?.defer();
    if (pet.accessory === 'none' && neckView) setNeckView(false);
    if (repaint(model,pet,build)) {
      expressionOverlay?.syncPalette(model, pet);
      redraw();
      return;
    }
    const previous = player?.snapshot();
    const next = build(pet);
    if (expressionOverlay) {
      scene.remove(expressionOverlay.group);
      expressionOverlay.dispose();
      expressionOverlay = null;
    }
    if (model) {
      player.dispose?.();
      scene.remove(model);
      dispose(model);
    }
    model = next;
    ({ size, center } = standingBounds(model));
    head = model.getObjectByName('HeadRig');
    portrait = standingBounds(head);
    head.traverse(node => node.layers.enable(PORTRAIT));
    contact.fit(model);
    scene.add(model);
    const kind = model.name === 'VoxelCat' ? 'cat' : 'dog';
    reactions ??= createReactions(kind);
    player = createPlayer(model,playing(),previous);
    if (!previous && currentAnim === 'auto' && currentExpr !== 'auto') reactions.reset(player, currentExpr);
    expressionOverlay = createExpressionOverlay(model, {
      petKind: kind,
      options: pet,
    });
    expressionOverlay.group.traverse(node => node.layers.enable(PORTRAIT));
    expressionOverlay.setReducedMotion(Boolean(reducedMotion?.matches));
    expressionOverlay.setBackdrop(backdrop);
    expressionOverlay.setMode(currentExpr);
    // A new face starts on its key pose, even midway through a long hold
    // on the previous pet. Keep the body clock intact while it is moving.
    if (currentAnim === 'none') lastTick = 0;
    scene.add(expressionOverlay.group);
    renderer.shadowMap.needsUpdate = true;
    redraw();
  }

  function thumbnails(pets) {
    const thumbScene = new THREE.Scene();
    lights(thumbScene, false);
    const thumbContact = createContactGroup(0.42, 0.36);
    thumbScene.add(thumbContact.group);
    const thumbCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 60);
    renderer.shadowMap.enabled = false;
    renderer.setPixelRatio(1);
    renderer.setSize(320, 200, false);
    const previews = pets.map((pet) => {
      const thumbnail = build(pet);
      const view = standingBounds(thumbnail);
      thumbContact.fit(thumbnail);
      thumbScene.add(thumbnail);
      framePet(thumbCamera, thumbnail, view.center, view.size, 320 / 200, INITIAL_AZIMUTH, INITIAL_ELEVATION, 1, true);
      thumbContact.update();
      renderer.render(thumbScene, thumbCamera);
      const url = canvas.toDataURL();
      thumbScene.remove(thumbnail);
      dispose(thumbnail);
      return url;
    });
    thumbContact.dispose();
    renderer.shadowMap.enabled = true;
    renderWidth = renderHeight = 0;
    redraw();
    return previews;
  }

  const controller = new AbortController();
  const { signal } = controller;

  canvas.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || pointers.size >= 2) return;
    clearHover();
    reactions?.defer();
    taps.down(event);
    canvas.setPointerCapture(event.pointerId);
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
  }, { signal });

  function pointAt(event) {
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return false;
    hoverNdcX = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    hoverNdcY = 1 - ((event.clientY - rect.top) / rect.height) * 2;
    return true;
  }

  canvas.addEventListener('pointermove', (event) => {
    const previous = pointers.get(event.pointerId);
    if (!previous) {
      if (event.pointerType !== 'touch' && !event.buttons && !pointers.size && pointAt(event)) {
        hoverInside = hoverDirty = true;
      }
      return;
    }
    if (taps.move(event)) return;
    const next = { x: event.clientX, y: event.clientY };
    const other = [...pointers.entries()].find(([id]) => id !== event.pointerId)?.[1];
    if (other) {
      const oldDistance = Math.hypot(previous.x - other.x, previous.y - other.y);
      const newDistance = Math.hypot(next.x - other.x, next.y - other.y);
      if (oldDistance > 5 && newDistance > 5) {
        takeControl();
        zoomTo((zoom * newDistance) / oldDistance);
      }
    } else {
      rotate((next.x - previous.x) * 0.009, (next.y - previous.y) * 0.008);
    }
    pointers.set(event.pointerId, next);
  }, { signal });

  canvas.addEventListener('pointerup', (event) => {
    pointers.delete(event.pointerId);
    if (taps.up(event) && !pointers.size && canReact() && reactions.ready && pointAt(event)) {
      reactions.touch(player, currentExpr, pickPetZone(model, camera, hoverNdcX, hoverNdcY));
    }
  }, { signal });
  for (const name of ['pointercancel', 'lostpointercapture']) {
    canvas.addEventListener(name, (event) => {
      if (pointers.delete(event.pointerId)) taps.cancel();
    }, { signal });
  }
  canvas.addEventListener('pointerleave', clearHover, { signal });

  canvas.addEventListener('wheel', (event) => {
    if (event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    taps.cancel();
    takeControl();
    const units = [1, 16, canvas.clientHeight][event.deltaMode] ?? 1;
    zoomTo(zoom * Math.exp(THREE.MathUtils.clamp(-event.deltaY * units * 0.0017, -0.4, 0.4)));
  }, { passive: false, signal });

  canvas.addEventListener('keydown', (event) => {
    if (['+', '=', '-'].includes(event.key)) takeControl();
    switch (event.key) {
      case 'ArrowLeft': rotate(-0.13, 0); break;
      case 'ArrowRight': rotate(0.13, 0); break;
      case 'ArrowUp': rotate(0, 0.13); break;
      case 'ArrowDown': rotate(0, -0.13); break;
      case '=':
      case '+': zoomTo(zoom + 0.15); break;
      case '-': zoomTo(zoom - 0.15); break;
      case 'Home': reset(); break;
      case 'Enter':
      case ' ':
        if (!canReact() || pointers.size) return;
        if (!event.repeat) reactions.touch(player, currentExpr, 'head');
        break;
      default: return;
    }
    event.preventDefault();
  }, { signal });

  canvas.addEventListener('webglcontextlost', (event) => {
    event.preventDefault();
    contextLost = true;
    interrupt();
    reveal?.clear();
    onError('3D 预览暂时中断，正在等待浏览器恢复。');
  }, { signal });
  canvas.addEventListener('webglcontextrestored', () => {
    contextLost = false;
    renderWidth = renderHeight = 0;
    renderer.shadowMap.needsUpdate = true;
    onError('');
    redraw();
  }, { signal });

  function onVisibility() {
    lastTick = 0;
    if (document.hidden) {
      reveal?.clear();
      interrupt();
    }
    if (!document.hidden) redraw();
  }
  document.addEventListener('visibilitychange', onVisibility);

  const observer = new ResizeObserver(redraw);
  observer.observe(canvas);
  window.addEventListener('resize', redraw);
  return {
    prepareRandomize(pet) { randomTarget = pet; },
    update,
    thumbnails,
    reset,
    setBackdrop,
    setAnimation,
    setExpression,
    toggleGrid(visible) { grid.visible = visible; redraw(); },
    toggleScale(enabled) { setFaceView(false); trueScale = enabled; redraw(); },
    toggleFace() { setFaceView(!savedView); },
    toggleNeck() {
      const next = !neckView;
      setFaceView(false);
      setNeckView(next);
    },
    zoomBy(step) { takeControl(); zoomTo(zoom + step); },
    dispose() {
      controller.abort();
      pointers.clear();
      if (frameId !== null) {
        cancelAnimationFrame(frameId);
        frameId = null;
      }
      window.clearTimeout(expressionTimer);
      reducedMotion?.removeEventListener('change', motionPreferenceChanged);
      observer.disconnect();
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('resize', redraw);
      reveal?.dispose();
      if (expressionOverlay) {
        scene.remove(expressionOverlay.group);
        expressionOverlay.dispose();
        expressionOverlay = null;
      }
      if (model) {
        player?.dispose?.();
        scene.remove(model);
        dispose(model);
        model = null;
      }
      contact.dispose();
      renderer.dispose();
    },
  };
}
