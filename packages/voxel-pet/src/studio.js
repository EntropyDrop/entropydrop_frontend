import * as THREE from 'three';

export const STAGE_STYLES = {
  teal: {
    gridColor: new THREE.Color(0x316667),
    gridAlpha: 0.13,
    shadowColor: 0x012425,
    shadowOpacity: 0.06,
    contactOpacity: 0.50,
    pawOpacity: 0.44,
  },
  light: {
    gridColor: new THREE.Color(0x526b6a),
    gridAlpha: 0.24,
    shadowColor: 0x162626,
    shadowOpacity: 0.09,
    contactOpacity: 0.34,
    pawOpacity: 0.28,
  },
  dark: {
    gridColor: new THREE.Color(0xc4e4e3),
    gridAlpha: 0.28,
    shadowColor: 0x041213,
    shadowOpacity: 0.14,
    contactOpacity: 0.62,
    pawOpacity: 0.54,
  },
};

export function lights(scene, castShadow = true, resolution = 2048) {
  scene.add(new THREE.HemisphereLight(0xfffcf7, 0xabbfc3, 1.63));

  const key = new THREE.DirectionalLight(0xfff8ef, 1.94);
  key.position.set(4.2, 8.8, 5.4);
  if (castShadow) {
    key.castShadow = true;
    key.shadow.intensity = .48;
    key.shadow.mapSize.set(resolution, resolution);
    key.shadow.camera.left = -3.4;
    key.shadow.camera.right = 3.4;
    key.shadow.camera.top = 3.8;
    key.shadow.camera.bottom = -3.2;
    key.shadow.camera.near = 1;
    key.shadow.camera.far = 20;
    key.shadow.bias = -0.00025;
    key.shadow.normalBias = 0.022;
    key.shadow.radius = 3.2;
  }
  scene.add(key);

  const fill = new THREE.DirectionalLight(0xdff5f7, 0.62);
  fill.position.set(-5.2, 2.2, -2.4);
  scene.add(fill);
  const front = new THREE.DirectionalLight(0xf5faff, .68);
  front.position.set(-2.6, 2.4, 6.0);
  scene.add(front);

  const rim = new THREE.DirectionalLight(0xeefafa, 0.25);
  rim.position.set(1.5, 2.5, -6.0);
  scene.add(rim);
}

export function createGrid() {
  const uniforms = {
    uColor: { value: STAGE_STYLES.teal.gridColor.clone() },
    uAlpha: { value: STAGE_STYLES.teal.gridAlpha },
  };
  const grid = new THREE.Mesh(
    new THREE.PlaneGeometry(34, 34),
    new THREE.ShaderMaterial({
      uniforms,
      transparent: true,
      depthWrite: false,
      vertexShader: `
        varying vec2 ground;
        void main() {
          vec4 world = modelMatrix * vec4(position, 1.0);
          ground = world.xz;
          gl_Position = projectionMatrix * viewMatrix * world;
        }
      `,
      fragmentShader: `
        uniform vec3 uColor;
        uniform float uAlpha;
        varying vec2 ground;
        float gridAt(float spacing) {
          vec2 uv = ground / spacing;
          vec2 edge = abs(fract(uv + 0.5) - 0.5);
          vec2 line = edge / max(fwidth(uv), vec2(0.0001));
          return 1.0 - smoothstep(0.2, 1.05, min(line.x, line.y));
        }
        void main() {
          float fade = 1.0 - smoothstep(1.8, 8.2, length(ground * vec2(1.0, 0.85)));
          float line = max(gridAt(0.5) * 0.55, gridAt(2.0) * 1.0);
          gl_FragColor = vec4(uColor, line * fade * uAlpha);
        }
      `,
    }),
  );
  grid.rotation.x = -Math.PI / 2;
  grid.position.y = -0.022;
  grid.visible = false;
  return grid;
}

// Replace whole screen-space tiles, including their alpha, so a smaller
// pet reveals the backdrop without leaving a silhouette of the previous one.
export function createShuffleReveal(renderer) {
  const uniforms = {
    previous: { value: null },
    tiles: { value: new THREE.Vector2() },
    progress: { value: 0 },
  };
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    blending: THREE.NoBlending,
    depthTest: false,
    depthWrite: false,
    vertexShader: `
      varying vec2 screenUV;
      void main() {
        screenUV = uv;
        gl_Position = vec4(position.xy, 0., 1.);
      }
    `,
    fragmentShader: `
      varying vec2 screenUV;
      uniform sampler2D previous;
      uniform vec2 tiles;
      uniform float progress;
      void main() {
        vec2 cell = floor(screenUV * tiles);
        float stagger = fract(sin(dot(cell, vec2(12.9898, 78.233))) * 43758.5453);
        float edge = dot((cell + .5) / tiles, vec2(.52, .34)) + .14 * stagger - progress;
        if (edge <= 0.) discard;
        vec4 pixel = texture2D(previous, screenUV);
        float shine = (1. - smoothstep(0., .055, edge)) * .42 * pixel.a;
        pixel.rgb = mix(pixel.rgb, vec3(.94, 1., .82) * pixel.a, shine);
        gl_FragColor = pixel;
      }
    `,
  }));
  quad.frustumCulled = false;
  quad.renderOrder = 100;
  quad.visible = false;
  let start;
  function clear() {
    quad.visible = false;
    uniforms.previous.value?.dispose();
    uniforms.previous.value = null;
  }
  return {
    quad,
    capture() {
      const { width, height } = renderer.domElement;
      const cell = Math.max(7 * renderer.getPixelRatio(), Math.min(width, height) / 40);
      uniforms.tiles.value.set(width / cell, height / cell).round();
      uniforms.previous.value ??= new THREE.FramebufferTexture(width, height);
      renderer.copyFramebufferToTexture(uniforms.previous.value);
      start = null;
      quad.visible = true;
    },
    advance(now) {
      if (!quad.visible) return 1;
      start ??= now;
      const t = THREE.MathUtils.smoothstep(now - start, 0, 480);
      uniforms.progress.value = t;
      if (t === 1) clear();
      return t;
    },
    clear,
    dispose() {
      clear();
      quad.removeFromParent();
      quad.geometry.dispose();
      quad.material.dispose();
    },
  };
}

export function shadowFloor() {
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(22, 22),
    new THREE.ShadowMaterial({
      color: STAGE_STYLES.teal.shadowColor,
      opacity: STAGE_STYLES.teal.shadowOpacity,
      depthWrite: false,
    }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -0.016;
  floor.receiveShadow = true;
  floor.renderOrder = 1;
  return floor;
}

function softDiscTexture(innerStop, midStop) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const ctx = canvas.getContext('2d');
  const gradient = ctx.createRadialGradient(128, 128, innerStop, 128, 128, 124);
  gradient.addColorStop(0, 'rgba(1, 30, 31, 0.88)');
  gradient.addColorStop(midStop, 'rgba(1, 30, 31, 0.44)');
  gradient.addColorStop(0.76, 'rgba(1, 30, 31, 0.12)');
  gradient.addColorStop(1, 'rgba(1, 30, 31, 0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 256, 256);

  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  return map;
}

export function createContactGroup(bodyOpacity, pawOpacity) {
  const group = new THREE.Group();
  const bodyMap = softDiscTexture(16, 0.42);
  const pawMap = softDiscTexture(20, 0.46);
  const quad = new THREE.PlaneGeometry(1, 1);

  const bodyMaterial = new THREE.MeshBasicMaterial({
    transparent: true,
    depthWrite: false,
    map: bodyMap,
    opacity: bodyOpacity,
  });
  const body = new THREE.Mesh(quad, bodyMaterial);
  body.rotation.x = -Math.PI / 2;
  body.position.y = -0.012;
  body.renderOrder = 2;
  group.add(body);

  const paws = ['Front leg R', 'Back leg R', 'Front leg L', 'Back leg L'].map((name) => {
    const mesh = new THREE.Mesh(quad, new THREE.MeshBasicMaterial({
      transparent: true, depthWrite: false, map: pawMap, opacity: pawOpacity,
    }));
    mesh.name = name;
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.y = -0.008;
    mesh.scale.set(0.68, 0.68, 1);
    mesh.renderOrder = 3;
    group.add(mesh);
    return mesh;
  });

  const torsoBox = new THREE.Box3();
  const partBox = new THREE.Box3();
  const sole = new THREE.Vector3();
  let torso, legs, restHeight;
  let scaleFactor = 1;
  let baseBodyOp = bodyOpacity;
  let basePawOp = pawOpacity;

  return {
    group,
    fit(model) {
      legs = paws.map((paw) => model.getObjectByName(paw.name));
      torso = [];
      model.traverse(part => {
        if (part.isMesh && /^(Torso|Rear torso|Shoulders|Fluffy mane|Chest|Chest ruff|Neck ruff)$/.test(part.name)) {
          torso.push(part);
        }
      });
      restHeight = model.userData.rigMeta.legHeight * model.scale.y;
      scaleFactor = (model.scale.y || (1 / 6)) * 6;
      const pawDiameter = 0.68 * scaleFactor;
      for (const paw of paws) paw.scale.set(pawDiameter, pawDiameter, 1);
    },
    setOpacity(bOp, pOp) {
      baseBodyOp = bOp;
      basePawOp = pOp;
    },
    // Framing has already computed world matrices and local mesh bounds.
    update() {
      torsoBox.makeEmpty();
      for (const part of torso) {
        torsoBox.union(partBox.copy(part.geometry.boundingBox).applyMatrix4(part.matrixWorld));
      }
      const { min, max } = torsoBox;
      body.position.set((min.x + max.x) / 2 - 0.03, -0.012, (min.z + max.z) / 2 - 0.03);
      const k = THREE.MathUtils.clamp(1 - (min.y - restHeight) * (0.84 / scaleFactor), 0.55, 1);
      body.scale.set((max.x - min.x) * 1.66 * k, (max.z - min.z) * 1.52 * k, 1);
      bodyMaterial.opacity = baseBodyOp * k;
      for (let i = 0; i < paws.length; i++) {
        const leg = legs[i];
        const shadow = paws[i];
        sole.set(0, leg.geometry.boundingBox.min.y, 0).applyMatrix4(leg.matrixWorld);
        shadow.position.set(sole.x - 0.03, -0.008, sole.z - 0.03);
        shadow.material.opacity = basePawOp * (1 - THREE.MathUtils.smoothstep(sole.y, 0, 0.34 * scaleFactor));
        shadow.visible = shadow.material.opacity > 0.005;
      }
    },
    dispose() {
      quad.dispose();
      bodyMap.dispose();
      pawMap.dispose();
      bodyMaterial.dispose();
      for (const paw of paws) paw.material.dispose();
    },
  };
}
