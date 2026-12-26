# Orbit Sim: 13,376 satellites and pieces of debris, and how to dodge them

A 3D view of real tracked objects around Earth: every Starlink, the space stations, and the wreckage of a 2007 anti-satellite missile test and a 2009 satellite collision. Pick any of them, find what it will pass close to, and ask for the smallest engine burn that keeps it clear.

**[Open it in your browser](https://emmett-smith.github.io/orbit-sim/)**. Nothing to install.

![The space station after a computed 50 cm/s burn](screenshots/main.png)

## What is computed and what is just shown

| Computed in the page | Taken from public data |
| --- | --- |
| Every position on screen, with the standard SGP4 orbit model | The orbits themselves: [CelesTrak](https://celestrak.org) elements for six groups, saved Dec 25, 2026 |
| Close passes: when, how near, and how fast | Object names and catalog numbers |
| The avoidance burn, and the re-check of the new path against everything loaded | Land outlines: Natural Earth |
| What any burn you type in does to the orbit | |

The page opens on the saved orbits, with the clock set to when they were saved, because orbit data goes stale within days. **Get today's orbits** downloads fresh ones straight from CelesTrak and jumps to now.

SGP4 itself comes from the open source [satellite.js](https://github.com/shashwatak/satellite-js). The screening, the burn model and the avoidance search are this project's own, in [orbit-core.js](orbit-core.js).

## Checked results

- **Orbit model:** 666 positions across 31 satellites match the published SGP4 test set to within 0.12 mm. One further test point returns an error where the reference has a value; it is left out.
- **Close passes:** for the space station over 6 hours, the search finds all 339 passes under 92 km that a second-by-second brute-force check finds.
- **Burns:** 1 m/s forward moves the station 259 km after a day, within 2% of standard linear theory.
- **Avoidance:** over 12 hours from the saved start, the station's closest pass is 11.6 km from a Starlink. A 50 cm/s backward burn raises that to 15.2 km, with nothing else closer. The smaller burns that were spot-checked (every 10 cm/s) all fail.

## How the avoidance search works

1. List everything that will pass within 300 km.
2. A small burn shifts the path in proportion to its size, so one simulated 1 m/s burn predicts the new miss distance for every size at once.
3. Take the smallest forward or backward burn, in 2 cm/s steps up to 2 m/s, that keeps all of them far enough away.
4. Screen that new path against the full catalog again. If it meets something new, add it to the list and go back to step 3.

Sometimes nothing works, usually because a pass is too soon for a burn to matter. The page then says so and shows the best burn available.

## What went wrong along the way

- The first screening missed passes in the last minute of the window. The brute-force check caught it.
- The first avoidance search said no burn could ever work. It was counting the modules docked to the station as things to avoid once the station moved.

## Limits

- Public orbit data is good to about 1 km when fresh and worse with age, and says nothing about its own uncertainty. This finds passes worth a closer look. It does not give a collision probability, and real operators use better data.
- Six groups are loaded, not the full catalog of tracked objects.
- Burns are instant, and only forward or backward burns are searched.

## Run it yourself

```bash
python3 -m http.server 8000        # then open http://localhost:8000
node --test tests/test.js          # about a minute
node validation/validate.js        # the published SGP4 test set
```

The libraries are included: [three.js](https://threejs.org) and satellite.js, both MIT licensed. The SGP4 test set is from Vallado and others (2006), published by CelesTrak. Built with AI assistance.
