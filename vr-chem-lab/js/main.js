import * as THREE from '../vendor/three.module.min.js';
import { createVR } from './vr.js';
import { buildRoom } from './room.js';
import { button, place } from './ui.js';
import { createPath } from './path.js';
import { createWorld } from './world.js';
import { createExperiment } from './experiment.js';
import { hands } from './hands.js';

const $ = id => document.getElementById(id);
const vr = createVR();
const room = buildRoom(vr.scene);

let running = false, current = 'path', wakeLock = null;
const scenes = {};
function go(name) {
  current = name;
  for (const [k, s] of Object.entries(scenes)) s.group.visible = k === name;
  scenes[name].enter();
  NAV.forEach(([id, label], i) => navButtons[i].userData.setLabel(label, id === name ? '#ffd23f' : '#ffffff'));
  vr.gaze.grace = 0.8;   // never auto-fire on whatever appears under the reticle
}
scenes.path = createPath(n => go(n));
scenes.world = createWorld();
scenes.experiment = createExperiment(vr, message => endSession(message));
for (const s of Object.values(scenes)) vr.scene.add(s.group);

const NAV = [['path', '1 Path'], ['world', '2 Uses'], ['experiment', '3 Lab'], ['center', 'Center'], ['exit', 'Exit']];
const navButtons = NAV.map(([id, label], i) => {
  const b = button(`nav-${id}`, label, 0.28, 0.14,
    () => id === 'exit' ? endSession('Session ended.') : id === 'center' ? vr.recenter() : go(id), '#ffffff');
  place(b, (i - 2) * 0.3, 0.7, -1.1, vr.scene); return b;
});
go('path');

let session = null;       // { ar, headset }
async function begin(ar) {
  const headset = $('headset').checked;
  $('note').textContent = '';
  // iOS needs this permission request to come straight from a tap.
  try {
    if (typeof DeviceOrientationEvent !== 'undefined' && DeviceOrientationEvent.requestPermission &&
        await DeviceOrientationEvent.requestPermission() !== 'granted')
      $('note').textContent = 'Motion access denied: drag the screen to look around.';
  } catch (e) { console.warn(e); }
  if (headset) {
    try { await document.documentElement.requestFullscreen?.(); await screen.orientation?.lock?.('landscape'); } catch { /* iPhone Safari */ }
  }
  if (ar && !await hands.startCamera()) {
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    $('note').textContent = 'Camera blocked or missing. Allow camera access (needs an https or localhost address).';
    return;
  }
  hands.start();                          // keeps going while the tracker finishes loading
  session = { ar, headset };
  Object.assign(vr.state, { ar, stereo: headset, lensOn: true, gazeOn: headset });
  vr.setFeed(ar ? hands.video : null);
  room.visible = !ar; vr.scene.background = new THREE.Color(ar ? '#000000' : '#1a2440');
  navButtons.forEach(n => n.visible = !ar);
  try { wakeLock = await navigator.wakeLock?.request('screen'); } catch { /* optional */ }
  $('start').style.display = 'none'; $('exit').style.display = 'block';
  vr.recenter();
  if (ar) vr.setLook(0, -0.7);            // only used when there is no motion sensor
  scenes.experiment.setMode(ar ? 'ar' : 'vr', Number($('height').value) / 100);
  go(ar ? 'experiment' : 'path'); running = true;
}

function endSession(message) {
  running = false; scenes.experiment.leave(); hands.stop(); vr.setFeed(null);
  wakeLock?.release().catch(() => {}); wakeLock = null;
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  $('start').style.display = 'flex'; $('exit').style.display = 'none'; $('note').textContent = message;
}

$('startDesk').onclick = () => begin(true);
$('startVR').onclick = () => begin(false);
$('exit').onclick = () => endSession('Session ended.');
$('height').oninput = e => $('heightValue').textContent = e.target.value;
vr.onTapMiss = () => { if (running && current === 'experiment') scenes.experiment.confirmPlace(); };

// Fetch the hand tracker while the student reads the start screen.
hands.preload().then(() => $('tracker').textContent = 'Hand tracking ready ✓')
  .catch(() => $('tracker').textContent = 'Hand tracking could not load (check internet). Look/tap still works.');

let last = performance.now();
vr.renderer.setAnimationLoop(now => {
  if (now - last < 15) return;            // cap near 60 fps on 90/120 Hz phones
  const dt = Math.min(0.1, (now - last) / 1000); last = now;
  if (!running) return;                   // idle on the start screen: no GPU work
  vr.updateHead();
  hands.update(now);
  scenes[current].update(now / 1000, dt);
  vr.updateGaze(dt);
  vr.render();
});

// Test hook: only with ?test in the URL.
if (new URLSearchParams(location.search).has('test')) {
  window.__lab = {
    vr, hands, scenes, get current() { return current; }, get running() { return running; },
    lookAt(id) {
      const o = vr.selectables().find(o => o.userData.id === id);
      if (!o) return false;
      const d = o.getWorldPosition(new THREE.Vector3()).sub(vr.head.position);
      vr.setLook(Math.atan2(-d.x, -d.z), Math.atan2(d.y, Math.hypot(d.x, d.z))); return true;
    },
    lookAway() { vr.setLook(Math.PI, 0); },
    THREE
  };
}
