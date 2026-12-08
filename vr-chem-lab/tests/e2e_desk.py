# Real-desk (camera see-through) mode with a fake camera and simulated hand landmarks.
import functools, http.server, os, sys, threading
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SHOTS = sys.argv[1] if len(sys.argv) > 1 else None
class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Quiet, directory=ROOT))
threading.Thread(target=srv.serve_forever, daemon=True).start()

FEED = '''() => {
  const L = __lab, E = L.scenes.experiment, T = L.THREE;
  L.hands.update = () => {};  L.hands.status = 'on';
  // aim the simulated fingertips at a point given in table space
  window.hand = (lx, ly, lz, pinch) => {
    E.table.updateMatrixWorld();
    const v = E.table.localToWorld(new T.Vector3(lx, ly, lz)).sub(new T.Vector3(0, 1.6, 0))
      .applyQuaternion(L.vr.head.quaternion.clone().invert());
    const x = .5 + (v.x / -v.z) / (2 * L.hands.tanX()), y = .5 - (v.y / -v.z) / (2 * L.hands.tanY());
    const lm = Array.from({length: 21}, () => ({x, y}));
    lm[0] = {x, y: y + .2}; lm[9] = {x, y: y + .05};
    lm[4] = {x: x - (pinch ? .004 : .06), y}; lm[8] = {x: x + (pinch ? .004 : .06), y};
    clearInterval(window.iv);
    const feed = () => L.hands.consume(lm, L.hands.aspect, performance.now()); feed(); window.iv = setInterval(feed, 60);
  };
}'''

with sync_playwright() as p:
    b = p.chromium.launch(args=['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist',
                                '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'])
    for headset in (False, True):
        ctx = b.new_context(viewport={'width': 960, 'height': 440}, permissions=['camera'])
        page = ctx.new_page(); errors = []
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.route('https://**', lambda r: r.abort())
        page.goto(f'http://127.0.0.1:{srv.server_port}/index.html?test'); page.wait_for_function('window.__lab')
        if not headset: page.uncheck('#headset')
        page.click('#startDesk'); page.wait_for_function('__lab.running'); wait = page.wait_for_timeout
        S = '__lab.scenes.experiment.state'; P = '__lab.scenes.experiment.placing'
        def shot(n):
            if SHOTS: page.screenshot(path=f'{SHOTS}/{n}-{"vr" if headset else "flat"}.png')
        def phase(n): page.wait_for_function(f'{S}.phase === "{n}" && !{S}.pouring', timeout=60000)
        def pos(i): return page.evaluate(f'__lab.scenes.experiment.items[{i}].position.toArray()')
        def tap(i):
            xy = page.evaluate(f'''() => {{ const o = __lab.vr.selectables().find(o => o.userData.id === "{i}");
              if (!o) return null; __lab.vr.head.updateMatrixWorld();
              const v = o.getWorldPosition(new __lab.THREE.Vector3()).project(__lab.vr.head);
              return [(v.x + 1) / 2 * innerWidth, (1 - v.y) / 2 * innerHeight]; }}''')
            assert xy, f'{i} not selectable'; page.mouse.click(*xy); wait(500)

        wait(600); shot('10-placing')
        if headset: page.wait_for_function(f'!{P}.on', timeout=30000)       # hold still to place
        else: page.mouse.click(480, 300); page.wait_for_function(f'!{P}.on') # tap to place
        table = page.evaluate('__lab.scenes.experiment.table.position.toArray()')
        assert abs(table[1] - 1.15) < 1e-6, table
        wait(600); shot('11-placed')
        page.evaluate(FEED)
        def hand(x, y, z, pinch): page.evaluate(f'hand({x},{y},{z},{str(pinch).lower()})'); wait(700)

        # press Start by pinching the button
        m = page.evaluate('__lab.vr.selectables().find(o=>o.userData.id==="main").position.toArray()')
        hand(*m, False); hand(*m, True); phase('pickAcid'); hand(*m, False)
        hand(-.43, .11, 0, False); hand(-.43, .11, 0, True); phase('pourAcid')
        hand(-.3, .45, 0, True); shot('12-holding')
        hand(0, .45, 0, True); phase('pickBase'); hand(-.6, .45, .3, True); hand(-.6, .45, .3, False); wait(1500)
        a = pos(1); assert abs(a[0] + .6) < .08 and abs(a[2] - .3) < .08 and abs(a[1] - .11) < 1e-6, a
        hand(.43, .11, 0, False); hand(.43, .11, 0, True); phase('pourBase')
        for dose in range(4):
            hand(.55, .45, 0, True); hand(0, .45, 0, True)
            page.wait_for_function(f'{S}.dose === {dose+1} && !{S}.pouring', timeout=60000)
        phase('neutral'); shot('13-neutral')
        hist = page.evaluate(f'{S}.history.map(h => +h[1].toFixed(2))'); assert hist == [1, 1.48, 2.28, 3, 7], hist
        hand(.5, .45, .3, True); hand(.5, .45, .3, False)
        page.evaluate('clearInterval(window.iv); __lab.hands.present = false; __lab.hands.status = "off"'); wait(900)
        if headset:
            def gaze(i):
                page.evaluate('__lab.vr.setLook(Math.PI, 0)'); wait(300)
                assert page.evaluate(f'__lab.lookAt("{i}")'), i
                page.wait_for_function('__lab.vr.gaze.locked && __lab.vr.gaze.time === 0', timeout=30000); wait(200)
            gaze('main'); phase('takeaway'); gaze('second')
        else:
            tap('main'); phase('takeaway'); tap('second')
        page.wait_for_function('!__lab.running'); assert page.is_visible('#start')
        # switching to the virtual lab afterwards restores the bench layout
        page.click('#startVR'); page.wait_for_function('__lab.running'); wait(500)
        assert page.evaluate('__lab.current') == 'path'
        assert page.evaluate('__lab.scenes.experiment.table.position.z') == -1.5
        assert not errors, errors
        print('PASS desk mode,', 'headset' if headset else 'no headset'); ctx.close()
    b.close()
srv.shutdown()
