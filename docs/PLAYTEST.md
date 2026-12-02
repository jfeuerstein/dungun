# Playtest list

What only a human thumb (or eye, or ear) can judge, and what controls it. Constants in capitals are
entries in `src/sim/constants.ts`; open the game with `?debug` to tune them live, then COPY the changed
values. Automated tests prove the mechanics work; they cannot say whether they feel good.

## How to test a build

1. Open https://jfeuerstein.github.io/dungun/ in Safari on the phone, Share → Add to Home Screen, and
   launch it from the home screen (that is the real app: full screen, offline, no browser bars).
2. For tuning, open `https://jfeuerstein.github.io/dungun/?debug` in Safari instead.
3. Send notes in any form: "dodge feels late", "camera too far", a screenshot.

## M0 — Foundations

1. **Install and offline.** Add to Home Screen, launch, then turn on Airplane Mode, close and reopen:
   it should still start. Does the icon look right on the home screen?
2. **Frame rate and heat.** Walk around the room for a few minutes. Smooth? Phone warm? If not, try
   `?noink` and say whether that fixes it (then the ink pass is the cost).
3. **The look.** Do the ink lines and flat colours read like the art you had in mind (Sable / Moebius,
   dusky)? Too dark, too busy, lines too thick or thin? (`src/render/look.ts`: `LOOK.shadowTint`,
   `terminator`; line thresholds in the ink pass.)
4. **The stick.** Does movement start where your thumb lands and feel immediate? Too twitchy or too
   floaty → `MOVE_ACCEL_TIME`, `MOVE_DECEL_TIME`, `MOVE_SPEED`, `STICK_RADIUS_PX`, `STICK_DEADZONE`.
5. **The flick.** Do quick swipes always dodge, and does dragging never dodge by accident? →
   `FLICK_MAX_TIME`, `FLICK_MIN_PX`, `FLICK_DRAG_SPEED`, `FLICK_WINDOW`. Dash length and snap →
   `DODGE_DISTANCE`, `DODGE_TIME`; how often → `DODGE_COOLDOWN`.
6. **The camera.** Is the whole room width always visible, and is the player big enough to read? →
   `CAM_VIEW_WIDTH`, `CAM_FOV_DEG`, `CAM_PITCH_DEG`, `CAM_LEAD`, `CAM_FOLLOW_RATE`.
7. **Safe areas.** Nothing hidden under the notch / Dynamic Island or the home bar? Landscape shows the
   "turn your phone upright" card?

## M1 — Feel lab

The room sends endless waves of Gloops (lunge after a red-orange line flashes) and Stringers (spit
after a thin line). Three training dummies stand at the top. You get back up 1.5 s after being
knocked out. Tap the chip at the top to switch weapon frames.

1. **The 10-second test (the gate).** Hand the phone to someone with
   `https://jfeuerstein.github.io/dungun/?blind`: the chip says SWAP and hides the name. Every so
   often, tap SWAP without telling them (it jumps to a random other frame). Ask "what changed?". Pass:
   they can describe the difference within ten seconds, every time, for all three frames.
2. **Longbow.** Stop, shoot, reposition. Does the first arrow come quickly enough after you stop
   (`FRAMES.longbow.firstDelay` in `src/content/frames.ts`)? Rate (`interval`), arrow speed, hit weight
   (`feel.hitStopMs`, `knockback`).
3. **Twin daggers.** Never stop. Do strikes come fast enough to feel like weaving through a crowd? Do
   you get hit too much having to stay close (`melee.reach`, `interval`, `damage`)?
4. **Warhammer.** Plant, wait, boom. Is 0.8 s too long to stand still (`slam.charge`)? Does the slam
   land where you expect (gold ring shows it)? Is the freeze (90 ms) and shake satisfying or nauseating
   (`feel.hitStopMs`, `feel.shake`, `SHAKE_CAP`, `SHAKE_TIME`)? Being 15% slower: noticeable?
5. **Telegraphs.** Can you always see an attack coming, even with effects flying? Can you dodge through
   a Gloop lunge on reaction (`MONSTERS.gloop.windup` in `src/content/monsters.ts`, `DODGE_IFRAMES`)?
6. **Getting hit.** Is it clear when you are hit (freeze, shake, blink)? Too punishing or too soft
   (`HURT_IFRAMES`, `HURT_KNOCKBACK`, `HURT_HITSTOP_MS`)?
7. **Haptics (spike).** On iOS 18 or later, do you feel a tick on dodges and kills and a double tick
   on slams and hits? If you feel nothing, say which iOS version; if it is annoying, `?nohaptics`.
8. **Busy screens.** `?perf` fills the room with 18 enemies and a machine-gun bow. Still smooth?
