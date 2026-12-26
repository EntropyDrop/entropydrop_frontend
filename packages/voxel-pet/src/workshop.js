import * as THREE from 'three';
import { framePet, standingBounds, INITIAL_AZIMUTH, INITIAL_ELEVATION } from './framing.js';
import { STAGE_STYLES, lights, createGrid, shadowFloor, createContactGroup } from './studio.js';
import { repaint } from './voxel.js';
import { createExpressionOverlay } from './expressions.js';

const PORTRAIT = 1; // editor-only camera layer; the GLB rig is unchanged
const ZOOM_MIN = .5;
const ZOOM_MAX = 3.5;

export function createWorkshop(canvas, { onZoom, onCamera, onError, onNeckView, onFaceView, initialAnimation = 'idle' },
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
  let model;
  let player;
  let expressionOverlay = null;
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

  function render(now = performance.now()) {
    frameId = null;
    if (!model || contextLost || document.hidden) return;
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (!width || !height) return;
    if (width !== renderWidth || height !== renderHeight) {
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
        player.update(dt, {
          model, camera, ndcX:hoverNdcX, ndcY:hoverNdcY, inside:hoverInside,
          enabled: currentAnim === 'idle' && pointers.size === 0,
        });
      }
      renderer.shadowMap.needsUpdate = true;
    }

    const [yaw, tilt] = viewAngles();
    if (savedView) {
      framePet(camera, head, portrait.center, portrait.size, width / height, yaw, tilt, zoom, false, false);
    } else {
      framePet(camera, model, center, size, width / height, yaw, tilt, neckView ? 1 : zoom, false, trueScale, player?.framing);
    }
    contact.update();
    model.updateMatrixWorld(true);
    expressionOverlay?.update(dt, currentAnim, player?.expressionContext?.() ?? {}, camera);

    const faceActive = expressionOverlay?.isAnimated();
    lastTick = motionActive || faceActive ? now : 0;
    if (expressionOverlay) expressionOverlay.withPose(() => renderer.render(scene, camera));
    else renderer.render(scene, camera);
    onCamera(yaw, tilt);

    if (motionActive) {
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
    expressionOverlay?.setReducedMotion(reducedMotion.matches);
    redraw();
  }
  reducedMotion?.addEventListener('change', motionPreferenceChanged);

  function viewAngles() {
    if (neckView) return [-.35, .065];
    if (!customView && currentAnim === 'scratch') return [.76,.155];
    if (!customView && model?.name === 'VoxelCat') {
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
    currentAnim = name;
    player?.play(name);
    renderer.shadowMap.needsUpdate = true;
    redraw();
  }

  function setExpression(id) {
    if (currentAnim === 'none') lastTick = 0;
    currentExpr = id;
    expressionOverlay?.setMode(id);
    renderer.shadowMap.needsUpdate = true;
    redraw();
  }

  function update(pet) {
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
    player = createPlayer(model,currentAnim,previous);
    expressionOverlay = createExpressionOverlay(model, {
      petKind: model.name === 'VoxelCat' ? 'cat' : 'dog',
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
    canvas.setPointerCapture(event.pointerId);
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
  }, { signal });

  canvas.addEventListener('pointermove', (event) => {
    const rect = canvas.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      hoverNdcX = ((event.clientX - rect.left) / rect.width) * 2 - 1;
      hoverNdcY = -(((event.clientY - rect.top) / rect.height) * 2 - 1);
      hoverInside = true;
    }
    const previous = pointers.get(event.pointerId);
    if (!previous) return;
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

  for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    canvas.addEventListener(name, (event) => pointers.delete(event.pointerId), { signal });
  }
  canvas.addEventListener('pointerleave', () => {
    hoverInside = false;
  }, { signal });

  canvas.addEventListener('wheel', (event) => {
    if (event.ctrlKey || event.metaKey) return;
    event.preventDefault();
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
      default: return;
    }
    event.preventDefault();
  }, { signal });

  canvas.addEventListener('webglcontextlost', (event) => {
    event.preventDefault();
    contextLost = true;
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
    if (!document.hidden) redraw();
  }
  document.addEventListener('visibilitychange', onVisibility);

  const observer = new ResizeObserver(redraw);
  observer.observe(canvas);
  window.addEventListener('resize', redraw);
  return {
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
