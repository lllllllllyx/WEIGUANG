// Fur: flat sticker colour plus the markings that make a coat read as a real cat — a pale muzzle
// and bib, pink inner ears, tabby stripes, calico patches, Siamese-style points — and
// a soft top-left shade for volume.
// Markings are placed in each part's rest shape, so they stay put when the spine bends.
'use strict';
(() => {
  const C = c => new THREE.Color(c);
  const defaults = {
    uFur: { value: C('#151515') },
    uShadow: { value: C('#151515') },   // darker brow, ears and tail on a softly shaded coat
    uLight: { value: C('#f7f4ea') },     // muzzle, bib, tuxedo white
    uDark: { value: C('#151515') },      // tabby stripes
    uPatchA: { value: C('#151515') },    // calico patches
    uPatchB: { value: C('#151515') },
    uPoint: { value: C('#151515') },     // colourpoint mask, ears, legs and tail
    uInner: { value: C('#151515') },     // inner ear
    uStripes: { value: 0 },
    uMuzzle: { value: 0 },
    uBib: { value: 0 },
    uSoftMarkings: { value: 0 },
    uCalico: { value: 0 },
    uTuxedo: { value: 0 },
    uPoints: { value: 0 },
    uSoftPoints: { value: 0 },  // 1: the colourpoints fade in gradually, as in 1.0.4
    uInnerAmt: { value: 0 },
    uShade: { value: 0 },
    uHair: { value: 0 },
  };

  const vertex = `
    attribute vec3 rest;
    attribute float along;
    varying vec3 vRest;
    varying vec3 vNormal;
    varying float vAlong;
    #if defined(ARM) || defined(TAIL)
      attribute vec2 around;
      varying vec2 vAround;
    #endif
    #ifdef PILE
      uniform float uPileLength;
      varying float vPileDepth;
    #endif
    void main() {
      #if defined(BODY) || defined(EAR)
        vRest = rest;
      #else
        vRest = position;
      #endif
      vAlong = along;
      #if defined(ARM) || defined(TAIL)
        vAround = around;
      #endif
      vNormal = normalize(normalMatrix * normal);
      vec3 vertex = position;
      #ifdef PILE
        vec3 p = vRest;
        vPileDepth = instanceMatrix[0][0];
        float tuft = sin(p.x * 43.0 + p.y * 21.0) * sin(p.y * 36.0 - p.z * 15.0);
        float lengthScale = 0.8 + 0.20 * tuft;
        #ifdef HEAD
          lengthScale *= mix(0.68, 1.4, smoothstep(0.3, 0.88, abs(p.x)) * (1.0 - smoothstep(0.15, 0.63, p.y)));
        #endif
        vertex += normal * uPileLength * vPileDepth * lengthScale;
      #endif
      vec4 mv = modelViewMatrix * vec4(vertex, 1.0);
      #ifdef ARM
        ${K.ARM_ROOT_PUSH}
      #endif
      gl_Position = projectionMatrix * mv;
    }`;

  const fragment = `
    uniform vec3 uFur, uShadow, uLight, uDark, uPatchA, uPatchB, uPoint, uInner;
    uniform float uStripes, uMuzzle, uBib, uSoftMarkings, uCalico, uTuxedo, uPoints, uSoftPoints, uInnerAmt, uShade;
    uniform float uHair;
    varying vec3 vRest;
    varying vec3 vNormal;
    varying float vAlong;
    #if defined(ARM) || defined(TAIL)
      varying vec2 vAround;
    #endif
    #ifdef PILE
      varying float vPileDepth;
    #endif
    // Soft-edged ellipse: 1 inside, 0 outside, with a thin anti-aliased edge.
    // Edges are only a pixel or two wide: flat colour shapes, as in a 2D illustration.
    float blob(vec2 p, vec2 c, vec2 r) { return 1.0 - smoothstep(0.96, 1.0, length((p - c) / r)); }
    float blob3(vec3 p, vec3 c, float r) { return 1.0 - smoothstep(r * 0.97, r, length(p - c)); }
    // A tapering line from a to b, half-width w at a, w * taper at b.
    float stroke(vec2 p, vec2 a, vec2 b, float w, float taper) {
      vec2 ab = b - a;
      float h = clamp(dot(p - a, ab) / dot(ab, ab), 0.0, 1.0);
      float r = w * mix(1.0, taper, h);
      return 1.0 - smoothstep(r * 0.88, r, length(p - a - ab * h));
    }
    // Rings across a 0..1 coordinate: n bands, each \`fill\` of a period wide.
    float rings(float x, float n, float fill) {
      float f = fract(x * n);
      float d = abs(f - 0.5);
      return 1.0 - smoothstep(fill * 0.5 - 0.025, fill * 0.5, d);
    }
    float hashHair(vec2 p) {
      vec3 h = fract(vec3(p.x, p.y, p.x) * 0.1031);
      h += dot(h, h.yzx + 33.33);
      return fract((h.x + h.y) * h.z);
    }
    float hairNoise(vec2 p) {
      vec2 i = floor(p), f = fract(p);
      f = f * f * (3.0 - 2.0 * f);
      return mix(mix(hashHair(i), hashHair(i + vec2(1.0, 0.0)), f.x),
                 mix(hashHair(i + vec2(0.0, 1.0)), hashHair(i + 1.0), f.x), f.y);
    }
    vec2 groom(vec3 p) {
      #ifdef HEAD
        // Forehead fur flows outward along the cheeks and turns down around the muzzle.
        return vec2(p.x * (0.84 + 0.36 * p.y + 0.14 * sin(4.0 * p.y)), p.y + 0.29 * p.x * p.x);
      #endif
      #ifdef BODY
        float side = atan(p.x, p.z);
        return vec2(0.43 * side * (0.76 + 0.35 * p.y), p.y + 0.12 * (1.0 - cos(side)));
      #endif
      #ifdef EAR
        return vec2(p.x / (0.72 - 0.9 * p.y), p.y * 1.1);
      #endif
      #if defined(ARM) || defined(TAIL)
        return vec2(0.16 * atan(vAround.y, vAround.x), vAlong);
      #endif
    }
    void main() {
      vec3 col = uFur;
      vec3 p = vRest;
      // \`point\`: how far into the colourpoint this spot is.
      float light = 0.0, dark = 0.0, inner = 0.0, point = 0.0;
      #ifdef HEAD
        col = mix(col, uShadow, 0.62 * smoothstep(0.1, 0.9, p.y));
        // Head geometry is a unit sphere scaled (0.56, 0.47, 0.47) by the mesh.
        if (p.z > 0.0) {
          vec2 q = p.xy;
          // Colourpoint mask: a crisp-edged oval over the nose and muzzle that reaches up under the eyes, like a cut-paper shape.
          // Soft points: a wider oval over eyes, nose and muzzle that fades out towards the brow.
          point = mix(blob(q, vec2(0.0, -0.3), vec2(0.64, 0.54)),
                      1.0 - smoothstep(0.62, 1.0, length((q - vec2(0.0, -0.2)) / vec2(0.74, 0.74))), uSoftPoints);
          // Two lobes under the nose and a little chin: the classic pale cat muzzle.
          float m = max(max(blob(q, vec2(-0.2, -0.47), vec2(0.27, 0.22)), blob(q, vec2(0.2, -0.47), vec2(0.27, 0.22))),
                        blob(q, vec2(0.0, -0.66), vec2(0.26, 0.18)));
          float chin = 1.0 - smoothstep(0.23, 1.0, length((q - vec2(0.0, -0.64)) / vec2(0.71, 0.46)));
          light = max(light, mix(m, chin * smoothstep(0.0, 0.48, p.z), uSoftMarkings) * uMuzzle);
          // Tuxedo blaze: the muzzle widens and runs up between the eyes.
          float blaze = max(m, blob(q, vec2(0.0, -0.1), vec2(0.12, 0.42)) * step(q.y, 0.35));
          light = max(light, blaze * uTuxedo);
          // Tabby: three short strokes on the forehead and two on each cheek, like brush marks.
          float mk = stroke(q, vec2(0.0, 0.48), vec2(0.0, 0.82), 0.055, 0.5);
          mk = max(mk, stroke(vec2(abs(q.x), q.y), vec2(0.17, 0.46), vec2(0.25, 0.78), 0.045, 0.45));
          mk = max(mk, stroke(vec2(abs(q.x), q.y), vec2(0.74, 0.02), vec2(0.98, 0.1), 0.045, 0.35));
          mk = max(mk, stroke(vec2(abs(q.x), q.y), vec2(0.76, -0.17), vec2(0.99, -0.15), 0.04, 0.35));
          dark = max(dark, mk * uStripes);
        }
        // Calico: an orange patch over the left brow and ear, a black one over the right.
        float pa = blob3(p, vec3(-0.6, 0.7, 0.35), 0.62);
        float pb = blob3(p, vec3(0.72, 0.55, 0.1), 0.55);
      #endif
      #ifdef BODY
        // Lathe body: y is height, angle from the front is atan(x, z).
        float a = abs(atan(p.x, p.z));
        float bibW = mix(0.55, 0.85, smoothstep(0.75, 1.2, p.y));
        float bib = 1.0 - smoothstep(bibW * 0.96, bibW, a);
        float chest = (1.0 - smoothstep(0.16, 1.02, a)) * smoothstep(0.45, 1.08, p.y);
        light = max(light, mix(bib, chest, uSoftMarkings) * max(uBib, uTuxedo));
        // Tabby: four bold strokes on each flank that come in from the back and taper to a point
        // before the chest, as a brush would lay them, rather than rings round the body.
        float wave = p.y + 0.04 * sin(a * 3.0);
        float reach = smoothstep(0.95, 1.6, a);
        float band = 0.0;
        for (int i = 0; i < 4; i++) {
          float d = abs(wave - (0.4 + 0.21 * float(i)) + 0.05 * (a - 1.6));
          float w = 0.055 * reach;
          band = max(band, 1.0 - smoothstep(w * 0.85, w, d));
        }
        dark = max(dark, band * uStripes);
        float pa = blob3(p, vec3(-0.5, 0.95, -0.3), 0.55);
        float pb = blob3(p, vec3(0.55, 0.55, -0.15), 0.5) * (1.0 - bib);
      #endif
      #ifdef EAR
        col = mix(col, uShadow, 0.7 * smoothstep(0.03, 0.34, p.y));
        // Ear lathe: radius shrinks from 0.28 at the base to 0 at the tip (y 0.37).
        // Every point lies on the lathe radius, so the inner ear is a band across the front face.
        // The point colour starts a little above the base with a crisp edge, like the mask; soft
        // points come in gradually, so the ear grows out of the head's colour.
        point = mix(smoothstep(0.09, 0.1, p.y), smoothstep(0.06, 0.2, p.y), uSoftPoints);
        float rMax = mix(0.28, 0.0, clamp((p.y + 0.06) / 0.43, 0.0, 1.0));
        inner = (1.0 - smoothstep(0.52, 0.58, abs(p.x) / max(rMax, 0.001))) * smoothstep(0.13, 0.14, p.y) * (1.0 - smoothstep(0.3, 0.31, p.y)) * step(0.0, p.z);
        #ifdef LEFT
          float pa = 1.0, pb = 0.0;
        #else
          float pa = 0.0, pb = 1.0;
        #endif
      #endif
      #ifdef TAIL
        col = mix(col, uShadow, smoothstep(0.24, 0.97, vAlong));
        // Three wide bands down the tail and a dark tip. Calico tails: white, a black band, an
        // orange end. Points: dark from a third of the way along.
        dark = max(dark, rings(vAlong + 0.08, 3.5, 0.42) * step(0.3, vAlong) * uStripes);
        dark = max(dark, smoothstep(0.88, 0.89, vAlong) * uStripes);
        float pa = smoothstep(0.62, 0.63, vAlong), pb = smoothstep(0.32, 0.33, vAlong) * (1.0 - pa);
        point = mix(smoothstep(0.3, 0.31, vAlong), smoothstep(0.0, 0.3, vAlong), uSoftPoints);
      #endif
      #ifdef ARM
        // No stripes on the legs: at this size they read as rings round a tube.
        // Calico forelegs are white, as on most real calicos.
        float pa = 0.0, pb = 0.0;
        // Points: dark boots from halfway down the leg, crisp at the top; soft points darken the
        // leg gradually from the elbow down.
        point = mix(smoothstep(0.55, 0.56, vAlong), smoothstep(0.3, 0.8, vAlong), uSoftPoints);
      #endif
      col = mix(col, uPatchA, pa * uCalico);
      col = mix(col, uPatchB, pb * uCalico);
      col = mix(col, uPoint, point * uPoints);
      col = mix(col, uDark, dark);
      col = mix(col, uLight, light);
      col = mix(col, uInner, inner * uInnerAmt);
      // Soft volume: lit from the top left, a touch darker towards the silhouette and underneath.
      vec3 n = normalize(vNormal);
      // Only the sides darken: a dark top edge would draw a seam where the ears meet the head.
      float lit = dot(n, normalize(vec3(-0.35, 0.75, 0.55)));
      float edge = (1.0 - clamp(n.z, 0.0, 1.0)) * abs(n.x);
      // Where the ears grow out of the head, the ear's front face sits over the head's turning
      // edge; shading them differently outlines the skull through the ear. So the top of the head
      // and the ears share one even shade, matching the light the brow already gets.
      #ifdef HEAD
        float calm = smoothstep(0.05, 0.45, p.y);
        lit = mix(lit, 0.8, calm);
        edge *= 1.0 - calm;
      #endif
      #ifdef EAR
        lit = 0.8;
        edge = 0.0;
      #endif
      col *= 1.0 + uShade * (0.18 * lit - 0.4 * edge * edge - 0.05);
      float alpha = 1.0;
      if (uHair > 0.0) {
        vec2 q = groom(p);
        float lock = hairNoise(q * vec2(23.0, 8.5));
        q.x += 0.022 * lock;
        float strands = hairNoise(q * vec2(112.0, 27.0));
        col *= 1.0 + (0.26 * (strands - 0.5) + 0.23 * (lock - 0.5)) * uHair;
        #ifdef PILE
          // Progressively fewer hairs reach the outer layers. Fade the rim at grazing angles
          // to keep individual tufts from forming a continuous stroke around the cat.
          float view = abs(n.z);
          float facing = smoothstep(0.0, 0.25, view) * (1.0 - smoothstep(0.28, 0.63, view));
          float strandLength = strands * 0.68 + lock * 0.32;
          alpha = facing * smoothstep(0.16 + 0.39 * vPileDepth, 0.68 + 0.12 * vPileDepth, strandLength)
            * (0.95 - 0.22 * vPileDepth);
          if (alpha < 0.035) discard;
          col = mix(col, uLight, 0.13);
        #endif
      }
      gl_FragColor = vec4(col, alpha);
    }`;

  K.createFur = () => {
    // The parts share a coat within a rig. Two cats can wear different skins in the same scene.
    const U = THREE.UniformsUtils.clone(defaults);
    const piles = [];
    return {
      material(part, side = 0) {
        const defines = { [part]: 1 };
        if (side < 0) defines.LEFT = 1;
        return new THREE.ShaderMaterial({ uniforms: U, vertexShader: vertex, fragmentShader: fragment, defines });
      },
      // The wisp layer moves and deforms with its parent, sharing the same vertex buffers.
      addPile(mesh, length) {
        const material = new THREE.ShaderMaterial({
          uniforms: { ...U, uPileLength: { value: length } }, vertexShader: vertex, fragmentShader: fragment,
          defines: { ...mesh.material.defines, PILE: 1 }, transparent: true, depthWrite: false,
        });
        const pile = new THREE.InstancedMesh(mesh.geometry, material, 3);
        const instance = new THREE.Matrix4();
        [0.25, 0.57, 1].forEach((depth, i) => pile.setMatrixAt(i, instance.makeScale(depth, 1, 1)));
        pile.visible = false;
        pile.frustumCulled = false;
        mesh.add(pile);
        piles.push({ mesh, pile });
      },
      set(f) {
        for (const k of ['fur', 'shadow', 'light', 'dark', 'patchA', 'patchB', 'point', 'inner']) U['u' + k[0].toUpperCase() + k.slice(1)].value.set(f[k] || f.fur);
        for (const k of ['stripes', 'muzzle', 'bib', 'softMarkings', 'calico', 'tuxedo', 'points', 'softPoints', 'innerAmt', 'shade', 'hair']) U['u' + k[0].toUpperCase() + k.slice(1)].value = f[k] || 0;
        for (const { mesh, pile } of piles) {
          pile.geometry = mesh.geometry;
          pile.visible = !!f.hair;
        }
      },
    };
  };
})();
