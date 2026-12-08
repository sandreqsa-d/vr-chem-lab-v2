# Acid-Base VR Lab

HCl + NaOH neutralization on your real desk (camera see-through) or in a virtual lab.

## Run it
**Phone (needs internet):** drag this folder onto https://app.netlify.com/drop, open the https link on the phone.
Sign in to Netlify to keep the site. Firebase also works: `npx firebase-tools deploy --only hosting --project YOUR_PROJECT_ID`.

**Computer (needs Node.js):** double-click `start-windows.bat` or `start-mac.command` (or run `node serve.js`).
If macOS blocks the file: System Settings > Privacy & Security > Open Anyway.

## Desk mode
1. Allow camera and motion. Set "Eyes above desk" to roughly your real height.
2. Look down at a clear spot: hold still (headset) or tap (no headset) to place. A pinch also places.
3. **Pinch** = grab the beaker or a bottle. **Open your hand** = let go; it settles on the desk there.
4. Hold the bottle above the beaker to pour. Move away and back for the next dose.

Without a headset, put the phone on a stand looking down at the desk so both hands are free.

## Limits
- Turning your head is tracked, moving it is not. Stay seated and still, or use "Move table".
- The desk is not detected. Its position comes from the height setting.
- One camera: no depth sensing. Held objects float at a fixed height above the desk.
- The headset must leave the rear camera uncovered.
- The hand tracker downloads from jsDelivr and Google on first load.

## Tuning
Object size `AR_SCALE`, carry height `CARRY` (js/experiment.js). Pinch thresholds (js/hands.js).
Dwell time `DWELL` (js/vr.js). Doses (js/chem.js).

## Tests
`python3 tests/e2e.py` (virtual lab), `python3 tests/e2e_desk.py` (desk mode, fake camera, simulated hand).
