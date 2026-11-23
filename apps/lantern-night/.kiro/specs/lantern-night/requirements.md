# Requirements: Lantern Night

A Halloween browser game for Moonlit Sweets. A ghost with a lantern catches falling sweets, dodges bats and collects golden pumpkins.

## Glossary

- **Engine**: the pure module `src/engine.ts`. It has no DOM, no clock and no `Math.random`.
- **World**: 360 wide by 640 high logical units. Y grows downward. The ground is at y = 640.
- **Ghost**: the player, a box 48 wide by 48 high with its bottom at y = 600. Its x is the box centre and stays within 24..331 (amended by Requirement 13; it was 24..336).
- **Lantern**: the Ghost's lantern body, a box 14 wide centred 22 units right of the Ghost x. Its right edge is at Ghost x + 29. The glow around it is decoration and is not part of the Lantern.
- **Ghost extent**: the smallest box that holds the Ghost box and the Lantern, from Ghost x − 24 to Ghost x + 29.
- **Item**: a falling object: `sweet`, `bat` or `pumpkin`. Each is a box 32 by 32, positioned by its centre.
- **Touching**: the Ghost box and an Item box overlap by more than zero area.
- **Reaching the ground**: the Item's bottom edge is at or below y = 640.
- **Level**: `1 + floor(score / 100)`.
- **Streak**: the count of sweets caught in a row since the last sweet reached the ground (or since the game began).

## Requirements

### Requirement 1: Ghost movement

**User story:** As a player, I want to float left and right along the bottom of the garden.

1.1 WHEN the input direction is -1, THE Engine SHALL decrease the Ghost x by 240 × dt units.
1.2 WHEN the input direction is +1, THE Engine SHALL increase the Ghost x by 240 × dt units.
1.3 WHEN the input direction is 0, THE Engine SHALL keep the Ghost x unchanged.
1.4 THE Engine SHALL keep the Ghost x between 24 and 331 inclusive, clamping any move that would leave that range. *(Amended by 13.1: the upper bound was 336, which let the Lantern leave the World.)*
1.5 THE Engine SHALL keep the Ghost y fixed so its bottom stays at 600.
1.6 WHEN a new game starts, THE Engine SHALL place the Ghost at x = 180.

### Requirement 2: Falling items

**User story:** As a player, I want sweets, bats and pumpkins to fall from the sky.

2.1 WHILE the game is playing, THE Engine SHALL move every Item down by its fall speed × dt units.
2.2 THE Engine SHALL set the fall speed to `120 + 30 × (level − 1)` units per second.
2.3 WHILE the game is playing, THE Engine SHALL spawn one Item each time the spawn timer reaches 0, then reset the timer to the spawn interval.
2.4 THE Engine SHALL set the spawn interval to `max(0.4, 1.0 − 0.08 × (level − 1))` seconds.
2.5 WHEN an Item spawns, THE Engine SHALL place it at y = −16 with an x between 16 and 344 drawn from the seeded generator.
2.6 WHEN an Item spawns, THE Engine SHALL choose its kind from one generator draw `r` in [0, 1): `sweet` if r < 0.70, `bat` if r < 0.95, otherwise `pumpkin`.
2.7 WHEN an Item is touched by the Ghost or reaches the ground, THE Engine SHALL remove it from the state.
2.8 WHEN a new game starts, THE Engine SHALL set the spawn timer to the spawn interval of level 1.

### Requirement 3: Catching sweets

**User story:** As a player, I want to score points by catching sweets.

3.1 WHEN the Ghost touches a sweet, THE Engine SHALL increase the streak by 1.
3.2 WHEN the Ghost touches a sweet, THE Engine SHALL add `10 × multiplier` to the score, where the multiplier is `min(5, 1 + floor(streak / 5))` and streak is the value after the increase.
3.3 WHEN the Ghost touches a sweet, THE Engine SHALL remove the sweet and leave the number of lives unchanged.

### Requirement 4: Bats

**User story:** As a player, I want bats to be a danger I must avoid.

4.1 WHEN the Ghost touches a bat, THE Engine SHALL decrease the lives by 1 and remove the bat.
4.2 WHEN the Ghost touches a bat, THE Engine SHALL leave the score and the streak unchanged.
4.3 WHEN a bat reaches the ground, THE Engine SHALL remove it and leave the lives, score and streak unchanged.
4.4 WHEN a new game starts, THE Engine SHALL set the lives to 3.

### Requirement 5: Golden pumpkins

**User story:** As a player, I want a rare pumpkin to give me a life back.

5.1 WHEN the Ghost touches a pumpkin, THE Engine SHALL set the lives to `min(5, lives + 1)`.
5.2 WHEN the Ghost touches a pumpkin, THE Engine SHALL remove it and leave the score and the streak unchanged.
5.3 WHEN a pumpkin reaches the ground, THE Engine SHALL remove it and leave the lives, score and streak unchanged.

### Requirement 6: Streaks

**User story:** As a player, I want to be rewarded for catching sweets without a miss.

6.1 WHEN a sweet reaches the ground, THE Engine SHALL set the streak to 0.
6.2 WHEN a new game starts, THE Engine SHALL set the streak to 0.
6.3 WHEN the streak is 1 to 4, 5 to 9, 10 to 14, 15 to 19 or 20 and above, THE Engine SHALL score a sweet at 10, 20, 30, 40 or 50 points respectively.
6.4 WHEN a sweet reaches the ground, THE Engine SHALL leave the score and the lives unchanged.

### Requirement 7: Levels

**User story:** As a player, I want the night to get faster as I score.

7.1 THE Engine SHALL report the Level as `1 + floor(score / 100)`.
7.2 WHEN the score first reaches a multiple of 100, THE Engine SHALL raise the Level by 1 for every 100 points crossed (a single catch can cross one boundary at most, since a catch scores at most 50).
7.3 WHEN the Level rises, THE Engine SHALL apply the new fall speed (2.2) and spawn interval (2.4) from the next step on.
7.4 THE Engine SHALL never lower the Level during a game.

### Requirement 8: Pause

**User story:** As a player, I want to pause the game.

8.1 WHEN the game is playing and the input requests a pause toggle, THE Engine SHALL set the status to `paused`.
8.2 WHEN the game is paused and the input requests a pause toggle, THE Engine SHALL set the status to `playing`.
8.3 WHILE the game is paused, THE Engine SHALL leave every part of the state unchanged except the status, whatever dt and direction are given.
8.4 WHEN the game is over, THE Engine SHALL ignore a pause toggle.
8.5 WHEN the page loses visibility, THE page SHALL send a pause toggle if the game is playing.

### Requirement 9: Game over and best score

**User story:** As a player, I want to see my score and the best score when I lose.

9.1 WHEN the lives reach 0, THE Engine SHALL set the status to `over`.
9.2 WHILE the status is `over`, THE Engine SHALL leave the state unchanged except for a restart request.
9.3 WHEN the game ends, THE Engine SHALL set the best score to `max(best, score)`.
9.4 WHEN the game is over, THE page SHALL display the final score and the best score.
9.5 WHEN the game is over and the input requests a restart, THE Engine SHALL start a new game with score 0, lives 3, streak 0, no items and the best score kept.
9.6 THE page SHALL store the best score in `localStorage` and pass it to the Engine when a game is created.
9.7 IF `localStorage` is unavailable or holds a value that is not a non-negative integer, THEN THE page SHALL use a best score of 0 and keep running.

### Requirement 10: Touch and keyboard input

**User story:** As a phone player, I want to tap the left or right half of the screen to move.

10.1 WHEN a pointer is pressed on the left half of the canvas, THE page SHALL send direction -1 until the pointer is released.
10.2 WHEN a pointer is pressed on the right half of the canvas, THE page SHALL send direction +1 until the pointer is released.
10.3 WHEN the pointer is released or cancelled, THE page SHALL send direction 0.
10.4 WHEN the Left or Right arrow key (or A or D) is held, THE page SHALL send direction -1 or +1; when both are held or none, 0.
10.5 THE page SHALL set `touch-action: none` on the canvas so a tap does not scroll or zoom the page.
10.6 THE page SHALL scale the canvas to fit the window while keeping the 360 by 640 ratio.

### Requirement 11: Determinism and purity

**User story:** As the shop's developer, I want the game to be reproducible so it can be tested.

11.1 THE Engine SHALL produce its random numbers with a seeded generator whose state lives in the game state.
11.2 WHEN two games are created with the same seed and receive the same inputs and dt values, THE Engine SHALL produce identical states at every step.
11.3 THE `step` function SHALL return a new state and never modify the state it receives.
11.4 THE Engine SHALL not import any browser API, and SHALL not call `Math.random` or `Date`.
11.5 WHEN dt is larger than 0.05, THE Engine SHALL treat it as 0.05; WHEN dt is negative or not finite, THE Engine SHALL treat it as 0.
11.6 WHEN the seeded generator is given a state, THE generator SHALL return a number in [0, 1) and the next state, with the same sequence for the same seed.

### Requirement 12: Halloween look

**User story:** As the shop owner, I want the game to look like our Halloween window.

12.1 THE page SHALL draw a deep purple night sky and a large moon.
12.2 THE page SHALL use warm orange for the lantern, the score text and the buttons.
12.3 THE page SHALL draw sweets, bats and golden pumpkins so each is told apart by shape and colour.
12.4 THE page SHALL show the score, the lives (up to 5), the streak and the Level during play.
12.5 WHILE the game is paused, THE page SHALL show a "Paused" message.
12.6 THE page SHALL contain only drawing and input code; all rules stay in the Engine (main.ts calls `step` and reads the state).

### Requirement 13: Ghost and lantern stay on screen

**User story:** As a player, I want the ghost and its lantern fully visible at both edges of the screen.

13.1 THE Engine SHALL keep the Ghost x between 24 and 331 inclusive, so the Ghost extent stays within x = 0 to x = 360.
13.2 WHEN the Ghost x is 331, THE page SHALL draw the Lantern with its right edge at x = 360 or less.
13.3 WHEN the Ghost x is 24, THE page SHALL draw the Ghost box with its left edge at x = 0 or more.
13.4 WHEN the input direction would move the Ghost beyond 24 or 331, THE Engine SHALL clamp the Ghost x to that bound and keep the movement speed of 240 × dt units for every move that stays inside the range.
13.5 WHEN a new game starts, THE Engine SHALL place the Ghost at x = 180 (unchanged from 1.6).

### Requirement 14: Sharp drawing at the screen's real resolution

**User story:** As a player on a big or high-resolution (Retina) screen, I want the game drawn sharp at the screen's real pixel resolution, at every window size, without any change to how the game plays.

**Glossary additions:** *CSS size* is the width and height in CSS pixels at which the canvas is shown (kept at the 360 by 640 ratio by 10.6). *Device pixel ratio* is the number of device pixels per CSS pixel reported by the browser (`window.devicePixelRatio`). *Backing size* is the width and height in pixels of the canvas drawing surface (`canvas.width` and `canvas.height`).

14.1 THE page SHALL set the Backing size to the CSS size × the device pixel ratio, each side rounded to the nearest whole pixel and at least 1.
14.2 WHEN the page starts, THE page SHALL set the Backing size before the first frame is drawn.
14.3 WHEN the window is resized or the canvas CSS size changes, THE page SHALL recompute the Backing size and redraw the current state.
14.4 WHEN the device pixel ratio changes (for example the window moves to another screen or the page zoom changes), THE page SHALL recompute the Backing size and redraw the current state.
14.5 IF the device pixel ratio is missing, not finite or not greater than 0, THEN THE page SHALL use a device pixel ratio of 1 and keep running.
14.6 THE page SHALL draw in World units (360 by 640), scaling them to the Backing size so the World fills the whole canvas, with the same layout, sizes, colours and positions as at the Backing size 360 by 640.
14.7 WHILE the game is paused or over, THE page SHALL keep drawing the frozen state sharp at the current Backing size, including the overlay texts.
14.8 THE page SHALL leave the Engine, its state, `step`, and every value in Requirements 1 to 9, 11 and 13 unchanged; the Engine SHALL receive the same `dt` and inputs whatever the Backing size.
14.9 THE page SHALL keep the CSS size rule of 10.6, and SHALL keep pointer positions mapped to left half or right half (10.1, 10.2) from the CSS size of the canvas, so input behaves the same at every device pixel ratio.
14.10 THE page SHALL keep the decision of the Backing size (14.1, 14.5) in `web/ui.ts` as a pure function, and `web/draw.ts` and `web/main.ts` SHALL only apply it (12.6).

*Contradiction note:* no existing criterion is contradicted or weakened. 10.6 and 12.1 to 12.5 stay as written. Only the design detail "one `<canvas width="360" height="640">`" changes: those attributes become the starting Backing size and the page overrides them (see design.md).
