# Hollowdelve — Design

Snapshot of the owner's concept doc ("Hollowdelve: Game Concept", 2026-12-02), with the owner's
platform decisions applied (see `docs/PLAN.md`, Decisions). Where this file and the concept doc
disagree, the concept doc wins unless a decision below or in `docs/DECISIONS.md` says otherwise.

**Changed by owner decision:** the platform is an installable PWA for iPhone (Three.js, TypeScript),
not a native Godot / Unity app; models come from Blender; audio is CC0 files; the look is Sable-true
(flat colour, ink lines) in a muted Moebius dungeon palette.

## The pitch

**Kill it, take its trick, become something nobody else has built.**

Hollowdelve is a portrait, one-thumb 3D dungeon crawler where every monster you kill can become
part of your build. You take enemies' signature tricks as trophies, socket them into your gear, and
the way combat feels changes with every swap.

Archero proved this camera and control scheme work on a phone. Diablo and Minecraft Dungeons proved
loot keeps people coming back. Hollowdelve's twist is that loot never just adds numbers: each drop
changes what your attacks do, how you move, and how a hit lands under your thumb.

- **Platform:** iPhone (PWA), portrait, single player
- **Session:** 8 to 12 minute runs, playable one-handed
- **Camera:** angled top-down 3D, low-poly art

## Design pillars

Every feature is judged against these five rules. If it breaks one, it gets cut or reworked.

1. **Every drop is a verb, not a number.** No "+8% damage" items. If a piece of loot doesn't change
   behavior, it doesn't ship.
2. **Your build lives in your thumb.** Two loadouts should feel different within ten seconds of play,
   without looking at the UI. Combat feel is loot.
3. **The dungeon writes the loot table.** Every monster is a trophy waiting to be taken. New enemies
   mean new loot; deeper enemies mean stranger loot.
4. **One thumb, short runs.** Portrait, auto-attack, no skill buttons, and a run fits in a coffee break.
5. **Discovery over optimization.** Hidden combos, a codex to fill, and broken builds are celebrated
   rather than patched out. It's single player, so overpowered is a reward, not a problem.

## Core loop

Three loops nest inside each other: fights change your build, runs decide what you keep, and camp
turns your haul into the next build.

- **Every fight:** kill a monster → its trick drops → socket or stash → combat feels different → fight on.
- **Every run:** clear a floor → campfire (re-socket, heal) → fight the boss → surface or delve deeper?
- **Between runs:** bank the satchel → forge and codex → plan a new loadout → head back down.

The surface-or-delve choice is the hinge. Deeper floors mean mutated monsters and better trophies,
but the satchel is at risk until you surface.

## Controls and combat

One thumb does everything, and there are no skill buttons. Depth comes from positioning, dodge
timing and the loadout, not from inputs.

- **Move:** drag anywhere on the lower two-thirds of the screen; a floating stick appears under your thumb.
- **Attack:** automatic. Your weapon frame decides when you attack. The baseline rule is Archero's:
  you attack while standing still.
- **Dodge:** flick in any direction for a short dash with brief invulnerability (starting cooldown
  1.5 s). Boot trophies change what a dodge is.
- **Targeting:** nearest enemy by default. Some frames override it; the Warhammer aims at the densest cluster.
- **Camera:** angled top-down at about 55°. Rooms are taller than they are wide to suit portrait.

There's health but no mana or energy. Enemy attack telegraphs always draw above player effects in one
reserved color, so a chaotic build never hides danger.

## Weapon frames

The weapon frame is the biggest lever on combat feel. It sets the rule for when you attack, and that
rule sets the rhythm of every fight. Six frames at launch (v1 ships the first three).

| Frame | Attack rule | Rhythm | Feels like |
| --- | --- | --- | --- |
| Longbow | Fires while you stand still; long range | Stop, shoot, reposition | Precise kiting; the Archero baseline |
| Twin daggers | Strikes automatically while moving; short range | Never stop | Weaving through crowds |
| Warhammer | Charges while still, slams after 0.8 s | Plant, wait, boom | Heavy and deliberate, huge impacts |
| Beam staff | Continuous beam that ramps up the longer you hold still | Commit and hold | Tense; moving resets the ramp |
| Gauntlets | Punches at the end of every dodge; dodge cooldown halved | Dash in, dash out | Hit-and-run boxer |
| Bell | You never attack; stopping rings the bell and commands your summons | Position and command | Commander; your summons do the fighting |

On the Bell, weapon trophies apply to your summons' attacks instead of your own. Frames drop as loot
too, rarer than trophies, and can roll quirks like any trophy.

## Trophies: monsters are the loot

Every enemy type has one signature trick, and killing it can drop that trick as a trophy. **The same
trophy does something different in each slot**, so each monster is worth three items.

Four sockets: two on the weapon (changes your attacks), one on armor (changes what happens when
you're hit) and one on boots (changes your dodge and movement).

| Monster | Its trick | In weapon | In armor | In boots |
| --- | --- | --- | --- | --- |
| Gloop (slime) | Splits when hit | Shots split in two on hit | When hit, you shed a slime decoy that draws enemies | Dodge leaves a goo trail that slows enemies |
| Shellback (beetle) | Bounces off walls | Shots ricochet up to 3 times | Standing still reflects projectiles | Dodge becomes a roll that bounces off walls and enemies |
| Wisp (wraith) | Phases through matter | Attacks pierce walls and enemies | Below 30% health, you phase out for 2 s (60 s cooldown) | Dodge becomes a blink teleport |
| Boomtoad | Bursts | Hits explode in a small radius | Taking a hit sends out a shockwave | Movement becomes hops, each landing a shockwave |
| Stringer (spider) | Webs | Hits tether enemies; damage to one spreads along the web | Attackers get webbed and slowed | Dodge fires a web line that yanks you to a wall |
| Sparkeel | Chains lightning | Hits arc to 2 nearby enemies | Moving builds charge, released when you're hit | Dodge leaves an electrified line |
| Mimic (chest) | Copies | Copies your other weapon trophy at half strength | Copies the last enemy trick that hit you | Dodge leaves a clone that repeats your last attack |

Trophies also bend to the frame they're on. A Gloop split on the Longbow splits arrows; on Twin
daggers every strike flings slime droplets; on the Beam staff the beam forks.

## Loot variance

1. **Quality:** Cracked, Whole or Pristine. Scales the trick's strength: a Pristine Gloop splits into
   3 shards instead of 2, and a Pristine Shellback ricochets 5 times instead of 3.
2. **Quirks:** each trophy rolls 0 to 2 quirks from a shared pool of small behavior twists. Examples:
   split shots attract each other; goo trails ignite; each ricochet speeds the shot up; blinks leave a
   taunting afterimage. Every affix is a verb.
3. **Mutations:** deeper monsters carry two fused tricks, and so do their trophies. A Phasing Gloop's
   split shards pass through walls. A mutated trophy holds two tricks in one socket.
4. **Relics:** boss-only rule-breakers in their own relic slot. *Queen's Crown* applies every trophy in
   all slots at half strength. *Hollow Heart* makes your dodge your only attack, at triple damage.
   *Glass Idol* shatters every expiring projectile into shards, but you take double damage.

**Elements and reactions.** Each biome infuses its monsters with an element, and their trophies carry it.

| Reaction | Ingredients | Effect |
| --- | --- | --- |
| Steam | Frost + fire | Blinding cloud; enemies inside lose their target |
| Bloom | Spore + fire | Spore clouds detonate |
| Conduct | Shock + goo | Goo puddles become electrified |
| Shatter | Frost + a heavy hit | Frozen enemies burst into ice shards |

**Drops are events.** Each tier gets its own light beam (white, gold, violet for mutated, red for
relics) and audio sting, and relic drops trigger a half second of slow motion. Anything new to your
codex flashes NEW. Target pacing: a meaningful trophy decision every 60 to 90 seconds of play.

## Combat feel as loot

Feel is data. Every frame, trophy and quirk carries a small feel profile, and the game combines them.

| Feel parameter | What it controls | Example contributors |
| --- | --- | --- |
| Hit-stop | Freeze-frame on impact, 0 to 120 ms | Warhammer 90 ms; Twin daggers 15 ms |
| Screen shake | Camera kick per hit, capped | Boomtoad adds a lot; Wisp adds none |
| Knockback | How far enemies fly, or get pulled | Shellback roll launches; Stringer webs pull inward |
| Cadence | Rate and rhythm of hits | Daggers rapid; Beam continuous; Hammer slow pulses |
| Movement weight | Acceleration, top speed, turning | Warhammer slows you 15%; Boomtoad turns walking into hops |
| Impact sound | Sound family: thunk, squish, crackle, ping, chime | Shellback pings; Gloop squishes; Sparkeel crackles |
| Trails and impacts | What every shot and hit looks like | Element sets color; trophy sets shape |

**How profiles combine.** Hit-stop takes the highest value. Shake adds up but is capped. Cadence
multipliers stack. Up to three sound families layer, and visuals stack in a fixed order: frame shape,
then element color, then trophy behavior, then quirk accent.

**The feel rule.** Every trophy must change at least one non-visual feel parameter: cadence, weight,
knockback, hit-stop or sound. Shake and flash intensity get accessibility sliders.

## Example builds

- **Pinball Storm** · Longbow; weapon: Shellback + Gloop; boots: Wisp.
- **Juggernaut** · Warhammer; weapon: Boomtoad + Shellback; armor: Shellback; boots: Boomtoad.
- **Live Wire** · Twin daggers; weapon: Sparkeel + Gloop; armor: Sparkeel; boots: Gloop.
- **Patient Ray** · Beam staff; weapon: Wisp + Sparkeel; armor: Gloop; boots: Stringer.
- **Web Boss** · Bell; weapon: Stringer + Mimic; boots: Stringer.

## The dungeon

- **Floors:** 1 to 3 rooms each, built from hand-made room kits, about 60 to 90 seconds of combat per floor.
- **Strata:** 5 floors plus a boss make a stratum, about 8 to 12 minutes. Each stratum is a biome with
  its own element and roster: Fungal Hollows (spore), Frostvault (frost), Cinder Forge (fire),
  Drowned Archive (shock).
- **Campfires:** between floors. Re-socket trophies, fuse duplicates to raise quality, and heal.
- **Mutation by depth:** from stratum 2 on, some monsters carry a second trick from an earlier biome,
  and the share grows with depth. Mutated monsters drop mutated trophies.
- **Surface or delve:** after each boss, surface and bank your haul, or delve deeper. Socketed trophies
  always come home. The satchel (6 slots) is lost if you die before surfacing.
- **Daily Rift (post-launch):** a fixed-seed, pre-mutated dungeon each day.

## Camp and progression

Progression is collection and discovery, not stat grinding.

- **Trophy wall:** your stash, sortable by monster, slot and quirk.
- **Bestiary codex:** each monster's page fills in as you discover its effect in every slot, its quirks
  and its mutations. Hidden entries show as silhouettes. Rewards are new frames and cosmetics, never raw power.
- **Forge:** combine two copies to raise quality, move a quirk (the donor is consumed), or reroll a quirk.
- **Loadout presets:** save builds and share them as short codes.
- **Camp growth:** stations unlock with depth (Forge, then Codex, then Rift Gate).
- **Socket onboarding:** start with one weapon socket and boots; armor and the second weapon socket
  unlock during the first few strata.

## Art and audio direction

Keep the models simple and put the build into effects and sound (full contract: `docs/ART.md`).

- **Style:** low-poly, flat-shaded, strong silhouettes; each monster's trick reads from its shape.
  Rendered Sable-true: flat colour, ink contour and crease lines.
- **Builds on the body:** frames are distinct models; trophies add shader and decal layers, not meshes.
- **Attacks built from parts:** frame shape, element colour, trophy behaviour, quirk accent.
- **Palette:** muted Moebius dungeon so saturated build effects pop. Enemy telegraphs own one reserved
  red-orange that no player effect may use.
- **Readability caps:** a particle budget per build; player effects fade to 60% where they overlap telegraphs.
- **Audio:** each trophy owns an impact sound family; music shifts per biome and swells on relic drops.

## Technical approach

Trophies, quirks and feel are pure data on top of an event pipeline: new loot means data, not code.

- **Engine:** Three.js + TypeScript + Vite, PWA (owner decision).
- **Event pipeline:** OnAttack, OnProjectileSpawn, OnHit, OnKill, OnDodgeStart, OnDodgeEnd, OnHurt,
  OnStill, OnMove; trophy behaviors subscribe to the events for their slot.
- **Behavior components:** Split, Ricochet, Pierce, Explode, Chain, Tether, Trail, Decoy, Reflect,
  BlinkDodge, RollDodge, HopMovement. A trophy is data listing components per slot, parameters and a
  feel profile. Quirks are extra components; mutations merge two trophies' lists.
- **Feel resolver:** combines frame, trophy and quirk feel profiles into one runtime profile.
- **Recursion guards:** projectile generation counters; split depth and chain count are capped.
- **Performance:** pooling, instancing, 60 fps on the test phone, about 300 live projectiles cap.
- **Dungeon generation:** hand-made room kits stitched by a graph generator; spawns from a biome table
  plus a depth-based mutation rate.
- **Saves:** local save; builds export as short codes.

## Prototype plan

Vertical slice: 1 biome, 3 frames (Longbow, Twin daggers, Warhammer), 6 monsters plus a boss,
10 quirks, 2 relics, 5 floors. Four milestones, each with a playtest gate: feel lab (10-second test),
trophy pipeline (combos read), dungeon loop (a full run is fun), camp and variance (the chase works).

**The 10-second test:** swap a tester's loadout without telling them, then ask what changed. If they
can't describe a difference in feel within ten seconds, that frame or trophy needs more non-visual change.

## Risks

| Risk | Mitigation |
| --- | --- |
| Effects bury enemies and telegraphs on a phone screen | Reserved telegraph color, particle budgets, player effects fade near telegraphs |
| Auto-attack makes builds feel samey | Frames change the attack rule itself; the feel rule; the 10-second test as a gate |
| Combinatorial bugs and runaway loops | Generation counters, caps on split and chain, automated combo fuzzing |
| Performance with hundreds of projectiles | Pooling, instancing, a hard projectile cap that merges extras |
| 3D scope for a solo developer | Low-poly art, effects over meshes, one biome until the loop is proven |
