import * as THREE from 'three';

export const CONNECTOR_ANGLE = THREE.MathUtils.degToRad(145);

/** Ball centres in model units, before the one-sided bed trim shifts the bounding box. */
export function connectorFrame(short: boolean) {
  const height = short ? 1.95 : 2.5;
  const right = new THREE.Vector3(0.625, -height, 0);
  const left = new THREE.Vector3(-right.x, -height, 0).applyAxisAngle(new THREE.Vector3(0, 0, 1), CONNECTOR_ANGLE);
  const origin = left.clone().lerp(right, 0.5);
  const axis = right.clone().sub(left);
  const halfSpan = axis.length() / 2;
  return { left, right, origin, axis: axis.normalize(), halfSpan };
}
