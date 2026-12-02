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
