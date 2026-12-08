// Camera + single-hand gestures (MediaPipe HandLandmarker). Two gestures: PINCH = grab, OPEN = let go.
const VER = '0.10.14';
const CDN = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${VER}`;
const MODEL = 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';
const LONG_TAN = Math.tan(33 * Math.PI / 180);  // half field of view of a typical phone main camera (long side)

export const hands = {
  status: 'off',            // tracking: off | loading | on | unavailable
  present: false, pinch: false, x: 0.5, y: 0.5, points: null, aspect: 4 / 3,
  video: null, mirror: false,
  _stream: null, _model: null, _loading: null, _last: 0, _seen: 0, _flip: 0, _every: 66,

  // Half-width / half-height of the camera image, as tangents of the view angle.
  tanX() { return this.aspect >= 1 ? LONG_TAN : LONG_TAN * this.aspect; },
  tanY() { return this.tanX() / this.aspect; },

  // Download the tracker early, so entering the lab is quick. Safe to call repeatedly.
  preload() {
    return this._loading ??= (async () => {
      const { FilesetResolver, HandLandmarker } = await import(`${CDN}/vision_bundle.mjs`);
      const files = await FilesetResolver.forVisionTasks(`${CDN}/wasm`);
      const make = delegate => HandLandmarker.createFromOptions(files, {
        baseOptions: { modelAssetPath: MODEL, delegate }, runningMode: 'VIDEO', numHands: 1 });
      return this._model = await make('GPU').catch(() => make('CPU'));
    })().catch(e => { this._loading = null; throw e; });
  },

  async startCamera() {
    if (this.video) return true;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 960 } } });
      const v = document.createElement('video');
      v.playsInline = true; v.muted = true; v.srcObject = stream;
      await v.play();
      this._stream = stream; this.video = v;
      this.aspect = v.videoWidth / v.videoHeight || 4 / 3;
      // Laptop webcams face the user: mirror them so moving right moves right.
      const facing = stream.getVideoTracks()[0].getSettings?.().facingMode;
      this.mirror = facing === 'user' || (!facing && !matchMedia('(pointer: coarse)').matches);
      return true;
    } catch (e) { console.warn('Camera unavailable:', e); return false; }
  },

  async start() {
    if (this.status === 'on' || this.status === 'loading') return;
    this.status = 'loading';
    try {
      if (!await this.startCamera()) throw new Error('no camera');
      await this.preload();
      if (this.status === 'loading') this.status = 'on';
    } catch (e) {
      console.warn('Hand tracking unavailable:', e); this.status = 'unavailable';
    }
  },
  stop() {
    this._stream?.getTracks().forEach(t => t.stop()); this._stream = this.video = null;
    this.status = 'off'; this.present = this.pinch = false; this.points = null; this._flip = 0;
  },

  update(now) {
    const v = this.video;
    if (!v) return;
    if (v.videoWidth) this.aspect = v.videoWidth / v.videoHeight;   // changes when the phone rotates
    if (this.status !== 'on' || now - this._last < this._every || v.readyState < 2) return;
    this._last = now;
    const t0 = performance.now();
    let hand = this._model.detectForVideo(v, now).landmarks?.[0] || null;
    // Slow phones run the tracker less often, so rendering stays smooth and the phone cooler.
    this._every = Math.min(160, Math.max(50, this._every * 0.9 + (performance.now() - t0) * 3 * 0.1));
    if (hand && this.mirror) hand = hand.map(p => ({ x: 1 - p.x, y: p.y, z: p.z }));
    this.consume(hand, this.aspect, now);
  },

  consume(lm, aspect, now) {
    if (!lm) {                       // tolerate brief dropouts so a held beaker is not lost
      if (now - this._seen > 400) { this.present = this.pinch = false; this.points = null; this._flip = 0; }
      return;
    }
    const d = (a, b) => Math.hypot((lm[a].x - lm[b].x) * aspect, lm[a].y - lm[b].y);
    const ratio = d(4, 8) / (d(0, 9) || 1);                      // thumb-index gap / palm length
    const want = this.pinch ? ratio < 0.55 : ratio < 0.38;       // hysteresis between grab and let go
    if (want === this.pinch) this._flip = 0;
    else if (++this._flip >= 2) { this.pinch = want; this._flip = 0; }  // two frames in a row
    const x = (lm[4].x + lm[8].x) / 2, y = (lm[4].y + lm[8].y) / 2;
    const k = this.present ? 0.5 : 1;                            // smoothing
    this.x += (x - this.x) * k; this.y += (y - this.y) * k;
    this.points = lm; this.aspect = aspect; this.present = true; this._seen = now;
  }
};
