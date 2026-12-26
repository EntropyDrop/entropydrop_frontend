import * as THREE from 'three';

export const INITIAL_AZIMUTH = -.59;
export const INITIAL_ELEVATION = .277;
const projected = new THREE.Box3();
const viewPart = new THREE.Box3();
const motionView = new THREE.Box3();
const viewTransform = new THREE.Matrix4();
const restViews = new WeakMap();

function include(camera, localBounds, worldMatrix) {
  viewTransform.multiplyMatrices(camera.matrixWorldInverse, worldMatrix);
  projected.union(viewPart.copy(localBounds).applyMatrix4(viewTransform));
}

// Capture before animation. A breathing torso or a wagging tail must not
// continually rescale the pet. Re-project only on orbit, never on repaint.
export function standingBounds(model) {
  model.updateWorldMatrix(true, true);
  const box = new THREE.Box3();
  const parts = [];
  model.traverse(mesh => {
    if (!mesh.isMesh) return;
    if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
    const bounds = mesh.geometry.boundingBox;
    parts.push({ bounds, world:mesh.matrixWorld.clone() });
    box.union(viewPart.copy(bounds).applyMatrix4(mesh.matrixWorld));
  });
  restViews.set(model,{ parts, matrix:new THREE.Matrix4().makeScale(0,0,0), rect:new THREE.Box3() });
  return { size:box.getSize(new THREE.Vector3()), center:box.getCenter(new THREE.Vector3()) };
}

// Project the actual posed parts. Prefer a small pan to changing the scale.
// User zoom is applied last so an intentional close-up is still possible.
export function fitDogInView(camera, model, aspect, restHalfHeight, zoom = 1, thumbnail = false, cx = 0, cy = 0, framing = null) {
  camera.updateMatrixWorld();
  model.updateWorldMatrix(true, true);
  if (framing?.weight !== 1) {
    projected.makeEmpty();
    model.traverse(mesh => {
      if (!mesh.isMesh) return;
      if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
      include(camera,mesh.geometry.boundingBox,mesh.matrixWorld);
    });
  }
  // Keep a stationary paw fixed on screen even as the head and tail
  // change the silhouette. Blend the framing during lift and release.
  if (framing) {
    motionView.makeEmpty();
    for (const box of framing.boxes) motionView.union(viewPart.copy(box).applyMatrix4(camera.matrixWorldInverse));
    if (framing.weight === 1) projected.copy(motionView);
    else {
      projected.min.lerp(motionView.min, framing.weight);
      projected.max.lerp(motionView.max, framing.weight);
    }
  }
  const { min, max } = projected;
  const fit = Math.max((max.x - min.x) / aspect, max.y - min.y) / 2;
  const safe = Math.max(restHalfHeight * .91,fit);
  const x = thumbnail ? (min.x + max.x) / 2 : THREE.MathUtils.clamp(cx, max.x - safe * aspect, min.x + safe * aspect);
  const y = thumbnail ? (min.y + max.y) / 2 : THREE.MathUtils.clamp(cy, max.y - safe, min.y + safe);
  const halfHeight = (thumbnail ? fit / .846 : safe / .91) / zoom;
  camera.left = x - halfHeight * aspect;
  camera.right = x + halfHeight * aspect;
  camera.top = y + halfHeight;
  camera.bottom = y - halfHeight;
  camera.updateProjectionMatrix();
}

export function frameStudio(camera, model, aspect, zoom = 1, trueScale = false, framing = null) {
  camera.updateMatrixWorld();
  const rest = restViews.get(model);
  if (!rest.matrix.equals(camera.matrixWorldInverse)) {
    rest.matrix.copy(camera.matrixWorldInverse);
    projected.makeEmpty();
    for (const part of rest.parts) include(camera,part.bounds,part.world);
    rest.rect.copy(projected);
  }
  const { min,max } = rest.rect;
  const half = trueScale ? Math.max(4.55,4.55/aspect)/2 :
    Math.max((max.x-min.x)/(.80*aspect),(max.y-min.y)/.74)/2;
  fitDogInView(camera,model,aspect,half,zoom,false,(min.x+max.x)/2,(min.y+max.y)/2-.015*half,framing);
}

export function framePet(camera,model,center,size,aspect,azimuth,elevation,zoom,thumbnail=false,trueScale=true,framing=null) {
  camera.position.setFromSphericalCoords(12,Math.PI/2-elevation,azimuth).add(center);
  camera.lookAt(center);
  if (thumbnail) return fitDogInView(camera,model,aspect,0,zoom,true);
  if (!restViews.has(model)) standingBounds(model);
  frameStudio(camera,model,aspect,zoom,trueScale,framing);
}
