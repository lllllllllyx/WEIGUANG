// The hand follows the point being held while the desktop window follows the pointer.
'use strict';
(() => {
  const { Spring, clamp } = K;
  const lift = new Spring(0, 4.0, 0.80);
  const stretch = new Spring(0, 2.8, 0.71);
  const tailLift = new Spring(0, 2.5, 0.9);
  const head = new Spring(0, 3.3, 0.42);
  const body = new Spring(0, 2.2, 0.59);
  const lowerBody = new Spring(0, 1.8, 0.63);
  const neck = K.V(0, 1.00, 0.30), at = K.V();
  const ART_W = 104, ART_H = 106, ART_SCALE = 0.88, GRIP_X = 52, GRIP_Y = 39;
  function layer(id) {
    const canvas = document.createElement('canvas');
    canvas.id = id;
    canvas.className = 'grab-hand';
    canvas.width = ART_W * 2;
    canvas.height = ART_H * 2;
    canvas.hidden = true;
    canvas.setAttribute('aria-hidden', 'true');
    document.body.appendChild(canvas);
    const art = canvas.getContext('2d');
    art.scale(2, 2);
    art.lineJoin = art.lineCap = 'round';
    return { canvas, art };
  }
  const back = layer('grab-hand-back'), front = layer('grab-hand');
  const layers = [back.canvas, front.canvas];
  const tailBack = layer('grab-tail-hand-back'), tailFront = layer('grab-tail-hand');
  const tailLayers = [tailBack.canvas, tailFront.canvas];
  const origin = K.V();
  let align = false, previousOffset = null;
  let lastFlick = -Infinity, direction = 0, shake = 0, dizzyUntil = -Infinity;
  const tailMotion = K.V(), tailHeading = K.V();
  let tailRun = 0, tailTurns = 0, firstTailTurn = -Infinity, lastTailTurn = -Infinity, lastTailMotion = -Infinity;

  function trackTailShake(dx, dy, t) {
    tailMotion.set(dx, dy, 0);
    const distance = tailMotion.length();
    if (distance < 0.6) return;
    if (t - lastTailMotion > 0.55) tailRun = 0;
    lastTailMotion = t;
    const along = tailMotion.dot(tailHeading);
    if (tailRun === 0 || along < -0.6) {
      if (tailRun >= 18) {
        if (t - lastTailTurn > 0.58) { firstTailTurn = t; tailTurns = 0; }
        lastTailTurn = t;
        tailTurns++;
      }
      tailHeading.copy(tailMotion).multiplyScalar(1 / distance);
      tailRun = distance;
    } else {
      tailRun += Math.max(0, along);
    }
  }
  function shape(art, path, fill, stroke = '#251813', width = 2.6) {
    const outline = new Path2D(path);
    if (fill) { art.fillStyle = fill; art.fill(outline); }
    art.lineWidth = width;
    art.strokeStyle = stroke;
    art.stroke(outline);
  }
  function edged(art, path, fill) {
    shape(art, path, null, '#fff8ed', 6.1);
    shape(art, path, fill);
  }
  // A front-facing grip. The far knuckles stay behind the cat, with the wrist below the curled fingers.
  edged(back.art, 'M16 14 C8 19 6 29 9 37 C4 44 3 54 7 60 C5 68 10 74 24 77 L80 77 C94 73 99 67 97 60 C101 52 99 44 95 37 C98 29 94 21 88 14 C70 8 36 8 16 14 Z', '#e6a683');
  const art = front.art;
  const skin = art.createRadialGradient(50, 42, 8, 52, 45, 58);
  skin.addColorStop(0, '#ffdabd');
  skin.addColorStop(0.70, '#fbd0ae');
  skin.addColorStop(1, '#eeaa85');
  const wrist = art.createLinearGradient(35, 77, 68, 101);
  wrist.addColorStop(0, '#eba580');
  wrist.addColorStop(0.45, '#ffd3b2');
  wrist.addColorStop(1, '#f9c29c');
  shape(art, 'M33 72 C41 68 62 68 71 72 L69 91 C69 99 62 102 52 102 C42 102 35 99 34 91 Z', wrist);
  edged(art, 'M17 13 C27 17 40 19 52 19 C65 19 77 17 87 13 C95 17 98 25 94 33 L91 39 C97 44 99 51 95 57 C98 64 95 71 88 74 C83 76 77 78 72 82 C67 76 61 73 52 73 C43 73 37 77 32 82 C25 78 20 76 15 74 C8 71 6 64 9 57 C5 51 7 44 13 39 L10 33 C6 25 9 17 17 13 Z', skin);
  shape(art, 'M13 39 L15 43 M91 39 L88 43 M32 82 L30 75 M72 82 L74 75', null, '#52362b', 1.8);

  const band = art.createLinearGradient(0, 72, 0, 85);
  band.addColorStop(0, '#ff6150');
  band.addColorStop(1, '#c42e24');
  shape(art, 'M30 81 C35 74 44 70 52 70 C61 70 69 74 74 81 L71 86 C65 79 59 77 52 77 C45 77 39 80 33 86 Z', band);

  const gold = art.createLinearGradient(46, 70, 59, 92);
  gold.addColorStop(0, '#ffe57b');
  gold.addColorStop(0.52, '#ffc53a');
  gold.addColorStop(1, '#ce8319');
  shape(art, 'M52 71 C58 71 62 75 62 81 C62 87 58 91 52 91 C46 91 42 87 42 81 C42 75 46 71 52 71 Z', gold);
  shape(art, 'M44 83 Q52 86 60 83 M49 87 H55 M52 87 V90', null, '#67400e', 1.35);
  shape(art, 'M46 77 Q47 75 49 75', null, '#fff7cd', 2.2);

  // A smaller pinch, with the tail running between the thumb and the fingers.
  shape(tailBack.art, 'M49 26 C40 25 34 31 36 38 C37 45 42 49 50 49 L61 44 L61 32 Z', '#eaa886');
  const pinch = tailFront.art.createLinearGradient(39, 38, 72, 26);
  pinch.addColorStop(0, '#ffdabd');
  pinch.addColorStop(1, '#f0b18d');
  edged(tailFront.art, 'M58 26 L73 13 Q77 11 80 15 L89 29 Q92 33 86 37 L70 43 Q64 53 53 54 Q46 54 45 49 Q40 50 38 46 Q37 44 39 41 Q34 39 36 35 Q40 30 52 31 Q52 27 58 26 Z', pinch);
  shape(tailFront.art, 'M39 41 Q45 38 52 39 M45 49 Q51 46 55 46 M52 31 Q58 31 60 35', null, '#8c5a48', 1.4);

  K.grab = {
    active: false,
    kind: 'neck',
    amount: 0,
    drape: 0,
    tailAmount: 0,
    tailLink: 2,
    headRoll: 0,
    bodyRoll: 0,
    lowerSway: 0,
    dizzy: false,
    drooling: false,
    eyeTurn: 0,
    set(active, x, y, kind = 'neck', tailLink = 0) {
      this.active = active;
      if (active) this.kind = kind;
      if (active && kind === 'tail') this.tailLink = tailLink;
      align = active && Number.isFinite(x) && Number.isFinite(y);
      if (align) origin.set(x, y, 0);
      if (active) { lastFlick = -Infinity; direction = 0; shake = 0; }
      tailRun = tailTurns = 0;
      firstTailTurn = lastTailTurn = lastTailMotion = -Infinity;
      this.drooling = false;
      previousOffset = null;
      for (const canvas of layers) canvas.hidden = !active || this.kind !== 'neck';
      for (const canvas of tailLayers) canvas.hidden = !active || this.kind !== 'tail';
      document.documentElement.classList.toggle('grabbing-neck', active && !window.weiguangNeckDrag);
    },
    move(dx, dy, t) {
      const travel = dx * K.CROP.w / window.innerWidth;
      if (this.active && this.kind === 'tail') trackTailShake(travel, dy * K.CROP.h / window.innerHeight, t);
      const impulse = clamp(travel * 0.155, -10, 10);
      head.kick(impulse);
      body.kick(-impulse * 0.45);
      lowerBody.kick(-impulse * 0.26);
      const distance = Math.abs(travel);
      if (distance < 10) return;
      const nextDirection = Math.sign(travel);
      if (direction && nextDirection !== direction && t - lastFlick <= 0.34) {
        shake += Math.min(0.98, 0.46 + distance / 82);
        if (shake >= 1.40) dizzyUntil = t + 1.65;
      }
      direction = nextDirection;
      lastFlick = t;
    },
    update(dt, t) {
      const neck = this.active && this.kind === 'neck', tail = this.active && this.kind === 'tail';
      this.amount = clamp(lift.step(neck ? 1 : 0, dt), 0, 1);
      this.drape = clamp(stretch.step(neck ? 1 : 0, dt), 0, 1.06);
      const tailBlend = clamp(tailLift.step(tail ? 1 : 0, dt), 0, 1);
      this.tailAmount = tailBlend < 0.001 ? 0 : tailBlend;
      this.headRoll = clamp(head.step(0, dt), -0.75, 0.75);
      this.bodyRoll = clamp(body.step(0, dt), -0.43, 0.43);
      this.lowerSway = clamp(lowerBody.step(0, dt), -0.42, 0.42);
      shake *= Math.exp(-3 * dt);
      this.drooling = tail && tailTurns >= 5 && lastTailTurn - firstTailTurn >= 1.6 && t - lastTailTurn < 0.48;
      this.dizzy = t < dizzyUntil || this.drooling;
      if (this.dizzy) this.eyeTurn += 5.8 * dt;
    },
    neckPoint(cat, out) {
      cat.attach(neck, at).project(K.camera);
      return out.set((at.x + 1) * window.innerWidth / 2, (1 - at.y) * window.innerHeight / 2, 0);
    },
    draw(cat) {
      if (!this.active) return;
      const byTail = this.kind === 'tail';
      if (byTail) {
        at.copy(cat.tailPoints[this.tailLink]).project(K.camera);
        at.set((at.x + 1) * window.innerWidth / 2, (1 - at.y) * window.innerHeight / 2, 0);
      } else this.neckPoint(cat, at);
      const scale = ART_SCALE * window.innerWidth / K.CROP.w;
      const transform = `translate(${at.x - GRIP_X * scale}px, ${at.y - GRIP_Y * scale}px)`;
      for (const canvas of byTail ? tailLayers : layers) {
        canvas.style.width = ART_W * scale + 'px';
        canvas.style.height = ART_H * scale + 'px';
        canvas.style.transform = transform;
      }
      if (align) {
        const offset = [Math.round(origin.x - at.x), Math.round(origin.y - at.y)];
        if (!previousOffset || offset[0] !== previousOffset[0] || offset[1] !== previousOffset[1]) {
          previousOffset = offset;
          return offset;
        }
      }
    },
    reset() {
      this.set(false);
      lift.set(0); stretch.set(0); tailLift.set(0); head.set(0); body.set(0); lowerBody.set(0);
      this.kind = 'neck';
      this.amount = this.drape = this.tailAmount = this.headRoll = this.bodyRoll = this.lowerSway = this.eyeTurn = 0;
      this.dizzy = false;
      lastFlick = dizzyUntil = -Infinity;
      direction = shake = 0;
    },
  };
})();
