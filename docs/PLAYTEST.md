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
   "turn your phone upright" card? Opened from the home screen: the game reaches the bottom edge (no
   solid band) and the hearts and pause chip sit below the status bar (DECISIONS 47)?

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

## M2 — Trophy pipeline

The feel lab now sends the whole Fungal Hollows roster. Tap **BUILD** to open the loadout sandbox: a
frame, the four sockets (two weapon, armor, boots), a quality, up to two quirks on Weapon I, or one of
five named builds. **FIGHT WITH THIS** applies it. `?build=pinball` (or `juggernaut`, `livewire`,
`cocoon`, `toadrain`) starts with a build; `?roster=gloop,shellback` picks the monsters.

1. **Combos read (the gate).** Play each named build for a minute. Does it feel like its pitch (shown
   under the build tiles)? Then change one socket and play again: does the fight *play* differently,
   not just look different? Note any trophy that only changes the look: it fails pillar 2, and its
   feel entry in `src/content/trophies.ts` needs more non-visual change.
2. **Each trophy in each slot** (18). Watch for ones that are too weak to notice or so strong they
   erase the fight. Numbers are in `src/content/trophies.ts` per quality (`[cracked, whole, pristine]`).
3. **Telegraphs stay readable with a busy build.** Pinball Storm or Toad Rain in a full wave: can you
   still see every red-orange line and circle coming?
4. **The monsters' tricks.** Each should read from what it does: Gloops splitting, a Shellback's path
   bouncing off the walls, a Wisp you cannot hit while it drifts, a Boomtoad you should not kill at
   point blank, Stringer webs slowing you, two Sparkeels fencing you in. Too hard or too easy? Timings
   in `src/content/monsters.ts`.
5. **Conduct.** Live Wire: dodge to lay goo, then fight on it. Does the floor crackle and hurt?
6. **Boots that change the dodge.** Roll (Shellback), blink (Wisp), web-yank (Stringer), hops
   (Boomtoad): does each feel like a different move, and is the blink or yank ever confusing?
7. **Sound.** Each trophy has its own impact family (Gloop squish, Shellback ping, Wisp chime, Boomtoad
   thunk, Sparkeel crackle). Can you hear your build? Anything too loud or harsh (`TRIM` in
   `src/audio/engine.ts`)? Does the combat drum layer come in and out well with the waves?

## M3 — Dungeon loop

Open the game normally (no parameters): pick a weapon on the title screen and DELVE. A run is five
floors of one to three rooms, a campfire before floors 3 and 6, and the Spore Queen on floor 6. Walk
in and the doors seal; clear the waves and the far door opens. Walk onto a trophy to choose: socket it,
stash it (six slots), or leave it. After the Queen, surface (everything comes home) or delve deeper
(harder; die down there and the satchel is lost). `?run` skips the title.

1. **A full run is fun (the gate).** Play a run start to finish without instructions. Did you want to
   go again straight away? Where did it drag, where was it too much? A run should take 8 to 12 minutes.
2. **Drops.** About one trophy every 30 seconds now, more on deeper floors. Too many, too few? Does each
   one feel like a real decision? (`DROP_CHANCE`, `PITY_KILLS` in `src/sim/run.ts`.)
3. **The drop card.** Is it clear what the trophy does in each socket and what you would replace? Is
   the world pausing while it is open fine, or jarring?
4. **Difficulty.** Six hearts, healing only at the two campfires. A simple bot reaches floors 2–6 and
   sometimes beats the Queen. Too hard, too easy, unfair anywhere? Which monster killed you most?
5. **The Spore Queen.** Can you read her four attacks (volley circles, sac shots, cap slam, summoned
   Glooplings)? Is the slam too punishing? Does the second half (faster, bigger volleys) feel like a
   step up? Numbers in `src/sim/combat/ai.ts` (stepBoss) and `src/content/monsters.ts`.
6. **Campfire.** Do REST, fuse and swap make sense without explanation?
7. **The first-run hints.** Helpful or in the way? (They show once; clear site data to see them again.)

## M4 — Camp and variance

The title screen is now the camp. Everything you bring home hangs on the trophy wall; the camp
loadout is what you start the next run with. Sockets open with depth (armor at floor 3, the second
weapon after the Queen). The forge opens at floor 3, the codex after your first run. Delve past the
Queen and monsters start carrying a second trick (tinted violet); they drop violet two-trick trophies.
The Queen drops a relic you do not own yet.

1. **The chase works (the gate).** After a few runs: is there a trophy or quirk you want, and do you
   go back down for it? Does the codex make you curious about what you have not found?
2. **Socket onboarding.** Does starting with only Weapon I and Boots feel like a good first run, and do
   the unlocks arrive at satisfying moments?
3. **The camp screen.** Can you socket from the wall without help (tap a socket, then a trophy)? Is the
   forge understandable (fuse, move a quirk, reroll)? Anything you looked for and could not find?
4. **Mutations.** Past the first Queen: can you tell a mutated monster, and what its second trick does?
   Do violet trophies feel worth delving for?
5. **Relics.** Queen's Crown (everything in every slot, at Cracked strength) and Glass Idol (spent shots
   shatter; you take double damage): do they break the game in a fun way?
6. **Saves.** Close the app fully and reopen: is everything still there? BACK UP SAVE copies a code;
   RESTORE SAVE takes it back.

## M5 — Polish

Settings live behind the pause button (II, top right; top left for a left thumb) and in the camp.

1. **Comfort.** Do the shake and flash sliders do what they say at every setting? Is 0 calm enough?
2. **Playing thumb.** With LEFT: is the pause button easy to reach? Anything else on the wrong side?
3. **Pause.** Does the game pause itself when you switch apps or lock the phone, and resume cleanly?
4. **Sharpness and heat.** After 15 minutes on SHARP with automatic quality on: is the phone hot? Did it
   step down by itself (Settings shows the current choice)? Is BALANCED noticeably softer?
5. **Install.** Fresh install from Safari (Share → Add to Home Screen): dark launch screen with the
   mask, no white flash? Offline: airplane mode, open from the home screen, play a run.
6. **Balance (DECISIONS 39).** Does a stratum feel beatable within a few runs with each frame? Does the
   heart mended on the stairs feel right, or too generous? Is the Shellback fair now that its path stays
   marked during the charge? Can you walk out of a Boomtoad's death burst? Does the warhammer keep up?
7. **The death summary.** Does "Felled by ..." match what you think killed you?
8. **The camp (DECISIONS 44).** Does the camp feel like a place you come home to? Is it clear the
   stations appear as they open? Do you look at the trophy wall after a run?
9. **The mix (DECISIONS 43).** With headphones, then the phone speaker: does any sound stick out or
   vanish? Are the daggers' swishes tiring over a whole floor? Can you hear a telegraph in a busy fight?
