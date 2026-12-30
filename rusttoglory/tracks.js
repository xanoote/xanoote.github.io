/*
 * RUST TO GLORY - tracks.js
 * The 38 circuits: layouts, road geometry, hazards, cash and scenery. Runs in the browser and in Node, no DOM.
 *
 * ROAD GEOMETRY (surfaceAt, roadDistance and the drawn road tiles all follow this)
 *   T = 96 (tile), H = 48 (half tile), R = track.roadHalf. Local coordinates are measured from the tile centre, y down.
 *   The road in a tile is the UNION of one shape for every pair of connected sides in grid[i].dirs (N1 E2 S4 W8):
 *     opposite sides (N+S or E+W): a straight strip through the whole tile, |x| <= R (N+S) or |y| <= R (E+W).
 *     adjacent sides (such as N+E): a quarter ring about the tile corner between those two sides (N+E: x=+48, y=-48),
 *       H - R <= distance to that corner <= H + R, inside the tile. The centre line has radius 48.
 *   So a plain tile has one shape. A junction has three sides and therefore three shapes: one strip and two quarter rings.
 *   That is a T-junction whose two inner corners are rounded with radius H - R; there is no other difference.
 *   No road crosses into another tile except through connected sides. Two neighbour tiles that are not connected
 *   (parallel roads) have 2 * (H - R) px of rough ground between them. The road edge itself counts as road.
 *   A tile has one surface all over; surfaces change exactly on the tile border.
 *
 * BRIDGES AND TUNNELS
 *   Every tile (in path, joker.path and grid) has level: 0 ground, 1 raised. Optional: ramp 1 (up) or -1 (down) in driving direction,
 *   rise (the side N1 E2 S4 W8 where a ramp is high), tunnel: true, rail: true (both road edges are solid: ramps, raised road, tunnels).
 *   All these tiles are straight. A bridge is always: ramp up, one or more tiles on level 1, ramp down. Ramps have level 0 but climb:
 *   their height goes evenly from 0 at the low border to 1 at the high border.
 *   CROSSING: one grid cell used twice, at right angles. grid[i] is the lower tile (level 0), grid[i].over is the bridge tile (level 1).
 *   track.crossings lists them: { c, r, under: { joker, index }, over: { joker, index } }; index is into path, or into joker.path if joker.
 *   Ramps and raised tiles that are not above another road use the grid cell alone, so only crossing cells are ambiguous.
 *   surfaceAt and roadDistance take an optional last argument, level (0 or 1). With it they see only road of that level (ramps belong
 *   to both); without it they see all road, and in a crossing cell the ground road comes first.
 *   RTG.track.levelAt(track, x, y, level) gives a car its new level from its place and the level it had one step before. That is
 *   enough to follow any route: only a ramp can change it. After a reset use RTG.track.nodeLevel(track, index, onJoker).
 *   Two things can touch when RTG.track.meets(heightAt(first), heightAt(second)); comparing plain levels would let two cars
 *   on the same ramp pass through each other. hazards and cash carry level too.
 *
 * CONVENTIONS
 *   path[0] is always the finish tile (start.index = 0). The line crosses the CENTRE of that tile, at right angles to start.angle.
 *   The joker never spans the finish line: 0 < from < to. Its first tile touches path[from], its last tile touches path[to].
 *   Around every circuit there is one tile of free land, so the camera and lost cars have somewhere to go.
 *
 *   careful (path indexes): beside these tiles trees keep 48 px from the road, because drivers often run wide there.
 *
 *   extras ('type x,y ...', world px): solid scenery placed by hand.
 *
 *   train: { c, speed, length }: a railway line runs north to south through the whole column c of the layout. It must cross the road
 *   at right angles on a straight tile, or pass below a bridge tile. track.train = { x, hw (half width of the train), gauge, speed,
 *   length, top, bottom, crossings: [{ node (path index), x, y, dx (driving direction, 1 east, -1 west) }] }. No prop stands on the line.
 *   When the train comes is decided by the seed of the race, see "the freight train" in physics.js.
 *
 *   arena: 150 = the road may cross itself once ON THE LEVEL, at right angles on two straight tiles (a figure of eight), and round that
 *   place lies an open yard of this radius. The cell has dirs 15 and role 'cross' and belongs to two path indexes;
 *   track.arena = { x, y, r, surface, dirs: 0, level: 0, nodes: [first, second path index] }. roadDistance and surfaceAt know it.
 *
 * LONG BENDS (layouts with `wide`, race circuits only)
 *   tight: { 2: 1 } = the second bend from the start line has k 1 at most (a braking corner); without it the longest that fits.
 *   A bend may sweep over several tiles: a ring of radius (k - 0.5) * 96 about the tile corner (k - 1) tiles further in, k = 2 or 3.
 *   All its tiles, and the free cells inside the bend that the ring passes over (fill: true), carry the same cell.arc:
 *   { x, y, rad, ix, iy, ox, oy, m, right, s0 } = centre, radius, driving direction in and out, number of path tiles, turns right.
 *   path[i].arc is the same object, path[i].part its place in the bend (0 .. m - 1).
 *
 * LAYOUT STRINGS, driven from the finish line and back to it:
 *   E5       drive five tiles east (N, E, S, W)
 *   g        a lone small letter: the surface from here on (see SURFACE_CODES)
 *   <        the joker lane leaves the main route from the tile we are on; it ends where its own string reaches the main route
 *   E5[2J,3O-,5$!]   things on the 2nd, 3rd and 5th tile of this run. J jump, O oil, P puddle, R rut, $ cash.
 *   W8[3U,4B,5D] and N8[2-5T]   road work, also as a range of tiles: U ramp up, B bridge (raised), D ramp down, T tunnel.
 *            F fly: a crossing without its bridge, one tile between U and D. Cars jump over the road below; gap: 1 on the tile.
 *            Place: nothing = middle, + right half, ++ right edge, - left half, -- left edge, ! outer edge of a corner.
 */
(function (root) {
    'use strict';
    const RTG = root.RTG = root.RTG || {};

    const T = 96;
    const H = T / 2;
    const N = 1, E = 2, S = 4, W = 8;
    const STEP = { N: [0, -1, N, S], E: [1, 0, E, W], S: [0, 1, S, N], W: [-1, 0, W, E] };
    const SURFACE_CODES = {
        a: 'asphalt', g: 'gravel', d: 'dirt', m: 'mud', s: 'sand', n: 'snow', i: 'ice', r: 'rock'
    };
    const HAZARDS = { J: ['jump', 24], O: ['oil', 12], P: ['puddle', 17], R: ['rut', 13], Z: ['boost', 21] };

    // ------------------------------------------------------------------ the 10 themes, one per class

    // rough: surface beside the road. corner: what stands outside the bends. big: landmarks [type, how many].
    // scatter: [type, weight]. density: scattered props per free tile. clump: share of them in clumps, spread: size of a clump.
    // woods: clumps come up to the verge. slip: px extra for trees near bends on snow. crowd: spectators along the start straight.
    const THEMES = [
        { theme: 'forest', rough: 'grass', roadHalf: 45, corner: 'bale', crowd: 6, woods: true, density: 9, clump: 0.88, spread: 85,
            big: [['house', 1], ['wreck', 2], ['tent', 1]], scatter: [['pine', 7], ['tree', 3], ['bush', 2], ['rock', 1]] },
        { theme: 'farm', rough: 'grass', roadHalf: 45, corner: 'bale', crowd: 8, density: 1.1, clump: 0.6, spread: 110,
            big: [['barn', 2], ['house', 1], ['truck', 1], ['wreck', 1]], fences: 4,
            scatter: [['bale', 4], ['tree', 3], ['bush', 4], ['barrel', 1]] },
        { theme: 'field', rough: 'grass', roadHalf: 45, corner: 'tyres', crowd: 10, density: 0.6, clump: 0.3, spread: 110, apexCones: true,
            big: [['tent', 3], ['truck', 2], ['billboard', 1]], scatter: [['bush', 5], ['cone', 3], ['tyres', 2], ['tree', 1]] },
        { theme: 'club', rough: 'grass', roadHalf: 45, corner: 'tyres', crowd: 14, density: 0.9, clump: 0.5, spread: 110,
            big: [['tent', 3], ['truck', 3], ['billboard', 3], ['house', 1]], fences: 2,
            scatter: [['tree', 5], ['bush', 4], ['tyres', 1], ['flag', 1]] },
        { theme: 'quarry', rough: 'sand', roadHalf: 45, corner: 'barrel', crowd: 14, density: 1.7, clump: 0.7, spread: 110,
            big: [['truck', 3], ['wreck', 2], ['tent', 1], ['billboard', 1]], scatter: [['rock', 9], ['bush', 2], ['barrel', 1]] },
        { theme: 'stadium', rough: 'grass', roadHalf: 45, corner: 'tyres', crowd: 16, density: 0.5, clump: 0.2, spread: 110, ring: true, lamps: 3,
            big: [['billboard', 5], ['truck', 2], ['tent', 2]], scatter: [['flag', 3], ['tyres', 2], ['bush', 2]] },
        { theme: 'mountain', rough: 'grass', roadHalf: 45, corner: 'rock', crowd: 16, woods: true, density: 2.8, clump: 0.8, spread: 85,
            big: [['house', 2], ['billboard', 1], ['tent', 1]], scatter: [['pine', 5], ['rock', 5], ['bush', 2], ['tree', 1]] },
        { theme: 'winter', rough: 'snow', roadHalf: 45, corner: 'bale', crowd: 18, woods: true, slip: 10, density: 3.5, clump: 0.85, spread: 85,
            big: [['house', 2], ['tent', 1], ['truck', 1]], scatter: [['snowpine', 9], ['rock', 1], ['bush', 1]] },
        { theme: 'alpine', rough: 'snow', roadHalf: 45, corner: 'tyres', crowd: 20, slip: 10, density: 1.5, clump: 0.6, spread: 110, lamps: 4,
            big: [['house', 5], ['tent', 1], ['truck', 1], ['billboard', 1]], scatter: [['snowpine', 6], ['rock', 3]] },
        { theme: 'desert', rough: 'sand', roadHalf: 45, corner: 'barrel', crowd: 24, density: 1.0, clump: 0.75, spread: 110, oases: 6,
            big: [['tent', 4], ['truck', 2], ['wreck', 3]], scatter: [['cactus', 5], ['rock', 6], ['bush', 2]] }
    ];

    // Race circuits: a layout may name its own place instead of that of its class.
    const PLACES = {
        circuit: { theme: 'circuit', rough: 'grass', roadHalf: 45, corner: 'tyres', scene: 'park', density: 9, row: ['heap', 'house', 'heap', 'barn', 'heap'], circuit: true, scatter: [['pine', 6], ['tree', 3], ['bush', 4]] },
        mill: { theme: 'circuit', rough: 'grass', roadHalf: 45, corner: 'tyres', scene: 'mill', density: 3, row: ['house', 'millstone', 'mill', 'millstone', 'barn', 'stack'], circuit: true, scatter: [['tree', 5], ['bush', 6], ['millstone', 1]] },
        boiler: { theme: 'circuit', rough: 'dirt', roadHalf: 45, corner: 'tyres', scene: 'boiler', density: 2, row: ['tank', 'steam', 'power', 'stack', 'steam', 'heap'], circuit: true, scatter: [['barrel', 5], ['wreck', 1], ['bush', 2], ['heap', 1]] },
        // British Touring: an old airfield with hangars, farmland behind hedges, and a mill town where it always rains.
        runway: { theme: 'circuit', rough: 'grass', roadHalf: 45, corner: 'tyres', scene: 'runway', density: 1.6, row: ['barn', 'truck', 'tank', 'barn', 'tent', 'barn'], circuit: true, scatter: [['bush', 6], ['barrel', 2], ['tree', 1], ['wreck', 1]] },
        hedge: { theme: 'circuit', rough: 'grass', roadHalf: 45, corner: 'tyres', scene: 'hedge', density: 7, row: ['house', 'barn', 'house', 'truck', 'barn'], circuit: true, scatter: [['bush', 9], ['tree', 6], ['pine', 1]] },
        drizzle: { theme: 'circuit', rough: 'grass', roadHalf: 45, corner: 'tyres', scene: 'drizzle', density: 4, row: ['house', 'mill', 'house', 'stack', 'house', 'barn'], circuit: true, scatter: [['tree', 6], ['bush', 5], ['barrel', 1]] },
        // Formula B: a park with a big house, white sheds by the sea, wet meadows round a lake
        royal: { theme: 'circuit', rough: 'grass', roadHalf: 45, corner: 'tyres', scene: 'royal', density: 8, row: ['house', 'tent', 'house', 'tent', 'truck'], circuit: true, scatter: [['tree', 9], ['bush', 5], ['pine', 3]] },
        seaside: { theme: 'circuit', rough: 'grass', roadHalf: 45, corner: 'tyres', scene: 'seaside', density: 2.4, row: ['barn', 'tent', 'house', 'truck', 'tent', 'tank'], circuit: true, scatter: [['bush', 7], ['rock', 4], ['pine', 1]] },
        lake: { theme: 'circuit', rough: 'grass', roadHalf: 45, corner: 'tyres', scene: 'lake', density: 7, row: ['house', 'tent', 'barn', 'tent', 'truck'], circuit: true, scatter: [['pine', 8], ['bush', 5], ['tree', 3]] },
        // Formula A: a city park by the water, a wet green park full of umbrellas, and the avenue of neon
        grand: { theme: 'circuit', rough: 'grass', roadHalf: 45, corner: 'tyres', scene: 'royal', density: 5, row: ['house', 'tent', 'stand', 'house', 'tent', 'truck'], circuit: true, scatter: [['tree', 8], ['bush', 6]] },
        umbrella: { theme: 'circuit', rough: 'grass', roadHalf: 45, corner: 'tyres', scene: 'lake', density: 9, row: ['tent', 'stand', 'house', 'tent', 'barn'], circuit: true, scatter: [['tree', 6], ['pine', 7], ['bush', 5]] },
        strip: { theme: 'circuit', rough: 'gravel', roadHalf: 45, corner: 'tyres', scene: 'strip', density: 2, row: [], circuit: true, scatter: [['bush', 4]] },
        // Rally: people who walked far into the woods to see it
        pines: { theme: 'forest', scene: 'pines', rough: 'grass', roadHalf: 45, corner: 'bale', crowd: 14, woods: true, density: 8, clump: 0.85, spread: 90,
            big: [['house', 2], ['tent', 4], ['truck', 3]], scatter: [['pine', 9], ['tree', 2], ['bush', 2], ['rock', 2]] },
        valley: { theme: 'farm', scene: 'valley', rough: 'grass', roadHalf: 45, corner: 'bale', crowd: 14, density: 2.2, clump: 0.7, spread: 110, fences: 6,
            big: [['barn', 2], ['house', 2], ['tent', 3], ['truck', 3]], scatter: [['bush', 6], ['tree', 6], ['rock', 3]] },
        pass: { theme: 'winter', scene: 'pass', rough: 'snow', roadHalf: 45, corner: 'bale', crowd: 14, woods: true, slip: 10, density: 3, clump: 0.8, spread: 90,
            big: [['house', 4], ['tent', 3], ['truck', 3]], scatter: [['snowpine', 8], ['rock', 5], ['bush', 1]] },
        // Go-kart tracks, made at home where there was room. theme: the older place that lends its colours and its air.
        kartfarm: { theme: 'farm', scene: 'kartfarm', rough: 'grass', roadHalf: 45, corner: 'bale', crowd: 3, density: 0.9, clump: 0.6, spread: 110, fences: 3,
            big: [['barn', 2], ['house', 1], ['truck', 1]], scatter: [['bale', 5], ['tree', 3], ['bush', 4]] },
        kartscrap: { theme: 'farm', scene: 'kartscrap', rough: 'dirt', roadHalf: 45, corner: 'tyres', crowd: 3, density: 1.5, clump: 0.7, spread: 100,
            big: [['wreck', 9], ['tent', 2], ['truck', 2], ['house', 1]], scatter: [['wreck', 4], ['tyres', 3], ['barrel', 4], ['bush', 2]] },
        kartfactory: { theme: 'field', scene: 'kartfactory', rough: 'gravel', roadHalf: 45, corner: 'tyres', crowd: 3, density: 1.0, clump: 0.6, spread: 100,
            big: [['barn', 3], ['tent', 3], ['truck', 2], ['stack', 2]], scatter: [['barrel', 5], ['bush', 4], ['tyres', 2]] },
        kartpit: { theme: 'quarry', scene: 'kartpit', rough: 'gravel', roadHalf: 45, corner: 'tyres', crowd: 3, density: 1.2, clump: 0.7, spread: 110,
            big: [['truck', 4], ['tent', 2]], scatter: [['rock', 7], ['bush', 3], ['barrel', 1]] },
        kartair: { theme: 'field', scene: 'kartair', rough: 'grass', roadHalf: 45, corner: 'bale', crowd: 4, density: 0.5, clump: 0.4, spread: 110,
            big: [['barn', 2], ['truck', 3], ['tent', 2]], scatter: [['bush', 5], ['tyres', 2], ['cone', 2]] }
    };

    // ------------------------------------------------------------------ the circuits: three per class, then the go-karts, see RTG.raceCount in data.js

    const LAYOUTS = [
        // 0 Folkrace: wide roads that cross each other over bridges, room to bump
        { name: 'Widowmaker Woods', laps: 5, wide: 2,       // the friendly one: an eight with one bridge
            main: 'g N5[1Z] W4[2$] S3 E8[3U,4B,5D] d S5[2J,3$++] m W4[2P+] g N3' },
        { name: 'Pit Of Nails', laps: 4, wide: 2, train: { c: 2, speed: 200, length: 560 },       // under and over the freight line
            main: 'g N5 d W5[2J,3$--] S3 g E10[2R+,4U,5-7B,8D] d S5[2J,3$++] m W5[2P+] g N3' },
        { name: 'Rusty Creek', laps: 4, wide: 2,       // twice over its own muddy bed
            main: 'm E8[2J,4P+,6P-] d N3 g W3 S6[2U,3B,4D] W4[2Z,3$--] N6[1Z,2U,3F,4D] d W4[2R+] S3 m E3' },

        // 1 Demolition derby: figures of eight on the level, with an open yard where everybody meets
        { name: 'Bareknuckle Mile', laps: 6, wide: 2, arena: 150,
            main: 'd E5[1Z,2$] S3 m W3 d N6[2$++] W5[2J,3R+] S3 E3' },
        { name: 'Broken Axle Bend', laps: 6, wide: 2, weather: 'rain', arena: 155,
            main: 'm S5[1$--,2P+] d E3 N3 m W7[3$,5P-] d N3 E1 N2 g E3[1Z] S3' },
        { name: 'Diesel Steps', laps: 5, wide: 2, arena: 150, train: { c: 4, speed: 200, length: 560 },       // under and over the freight line
            main: 'g E7[2$] S3 d W6[2U,3B,4D] g N6[2Z] d W4[2J] m S3 g E3' },

        // 2 Dirt Autocross: many turns, little rest
        { name: 'No Mercy Zone', laps: 4, wide: 2,
            main: 'd E4 S3 E3[2R-] S5[2$--,3J] g W3[2P-] N3 m W3 g S3 d W4[2O+,3$--] N8[4R-,2Z-] E3' },
        { name: 'Crossbone Field', laps: 3, wide: 2,
            train: { c: 8, speed: 200, length: 560 },
            main: 'd E3 S12[2$++,5J,3Z] g E7[3R-] N3 E3 N3 d W14[4U,5B,6D,7P+,8Z,9U,10F,11D,12$++,2Z] N3 W3 N3[1P-] E4' },
        { name: 'Slalom Of Shame', laps: 4, wide: 2,
            main: 'd S6[3R-] E9[3$++,6O-,2Z] N3[2R-] W4[3$--,2Z+] g N3[2P-] E4 d N5[1$++,3J] m W3 d S3[2R-] W3 N3 W3[1P+] S5' },

        // 3 Club Rallycross: asphalt and gravel, first joker lanes
        { name: 'Smuggler Quay', laps: 5, wide: 2,
            extras: 'tent 1008,40 tent 40,260 truck 336,376',
            main: 'a E6[3$--,5O-,3J] < S3[1P-] g W3[2P+] S4[2Z+] W3 N3[2P-] W3 S3[2R+] W3[3$!] a N7[3-5T,6$++] E6',
            joker: 'g E2 S2[1$--] W2' },
        { name: 'Back Alley Park', laps: 4, wide: 2, weather: 'rain',
            extras: 'tent 336,240 tyres 1200,592 tyres 48,472',
            main: 'a W4 S3[2$++] < g E3[2R-] S3[2R-] E3[2P+] N4[2Z-] E3[2$--,2P+] S4[2Z] a E3 N6[3O+,4$++,4J] W8',
            joker: 'd S4 E3[2$++] N1' },
        { name: 'Sawblade Ring', laps: 4, wide: 2,
            extras: 'tent 768,1304 tyres 984,1304',
            main: 'a E5[2$--] S3 W3 g S3[2P+] E4[3R-,2P-] S3[2R-] < W8[2$--,4P+,3J,6Z] N4[2Z] W3 a N5[2O-] E5',
            joker: 'g S2 W6[2J,4$++] N6[1U,2B,3D,5$--] W2' },

        // 4 Touring Car: real race circuits
        { name: 'Cinder Park', laps: 4, place: 'circuit', wide: 3, margin: 2, time: 'day', tight: { 1: 1, 3: 1, 4: 1, 10: 2, 11: 2 },
            main: 'a E7[4$++] S3 W3 S2 E3 S4 W5[2$--] N4 W4 S4 W7[4$++] N4 E3 N5[3$--] E6' },
        { name: 'Millstone Bend', laps: 4, place: 'mill', wide: 3, margin: 2, time: 'day', tight: { 1: 1, 2: 1, 7: 2, 8: 2 },
            main: 'a N7[4$++] E2 S3 E5[2$--] N4 E5[2$++] S6 W3[2$--] S8 W9[4$++] N6' },
        { name: 'Boiler Hill', laps: 4, place: 'boiler', wide: 3, margin: 2, time: 'day', tight: { 2: 2, 3: 2, 5: 1, 6: 1, 9: 1, 10: 1 },
            main: 'a W5[3$--] N3 E3 N5 E6[3$--] S2 W13[5U,6B,7D,10$++] S9[5$--] E13[6$++] N3 W4' },

        // 5 British Touring: longer and faster circuits, no jumps, no joker road
        { name: 'Runway Nine', laps: 3, place: 'runway', wide: 3, margin: 2, time: 'day', tight: { 2: 2, 3: 1, 4: 2, 7: 1, 8: 1, 9: 1 },
            main: 'a E9[5$++] S5 W6[3$--] S4 E10[5$++] S5 W8[4$--] N2 W5 S4 W6[3$++] N16[6$--,11$++] E6' },
        { name: 'Hedgerow Hill', laps: 3, place: 'hedge', wide: 3, margin: 2, time: 'day', tight: { 1: 2, 2: 1, 3: 2, 9: 1, 10: 1 },
            main: 'a W6 N5[3$++] E5 N4 W11[5$--,8$++] S6 W4 S9[4$++] E9[4$--] N2 E13[6$++] N4 W6' },
        { name: 'Drizzlewick Park', laps: 3, place: 'drizzle', wide: 3, margin: 2, weather: 'rain', tight: { 2: 1, 5: 1, 6: 2, 7: 2, 10: 1, 13: 2 },
            main: 'a E6 S3 E5 S8[4$++] W5 N4 W4 S6[3$--] W8[4$++] N5 E4 N4 W6[3$--] N4 E8' },

        // 6 Rally: long and rough. Forest gravel with crests, a wet valley, a mountain pass in the snow
        { name: 'Thousand Pines', laps: 3, wide: 2, place: 'pines',
            main: 'g E8[2Z,5J] S5[3R+] W4[2P-] S10[2R-,7J] d E9[3J,6Z] N6[2R-,4$++] m W17[2P+,4R-,6Z,8U,9F,10D,14J,15$--] g N9[3Z,6R+] E4' },
        { name: 'Soggy Hollow', laps: 3, wide: 2, place: 'valley', weather: 'rain',
            main: 'm W5[2R+] S4[2P-] W6[2J,4$--] g N8[3Z,6R+] E4[2P+] N4 m E10[3J,6P-,8R+] S3 g E4[2$++] S8[3Z,5J] m W3 N3[1P-] W4' },
        { name: 'Cold Coffee Pass', laps: 3, wide: 2, place: 'pass', weather: 'snow',
            main: 'a E7[3Z] n N5[2R+] W4 N4[2J] a E9[3-6T,8$--] n S6[3R-] E4 S8[3J,5R-] a W10[3U,4-6B,7D] n N2 W9[3Z,6J] i N3 a E3' },

        // 7 Formula B: long, clean and very fast. A royal park, the seaside and a lake where the thunder lives
        { name: 'Polished Shoes Park', laps: 4, place: 'royal', wide: 3, margin: 2, time: 'day', tight: { 2: 2, 3: 2, 7: 1, 8: 1, 9: 1, 10: 1 },
            main: 'a E10[6$++] S5 W7[4$--] S5 E12[6$++] S6 W9[4$--] N3 W8[4$++] S3 W6 N16[6$--,11$++] E8' },
        { name: 'Sugar Harbour', laps: 4, place: 'seaside', wide: 3, margin: 2, time: 'day', tight: { 2: 2, 5: 1, 6: 1, 8: 1, 9: 1 },
            main: 'a W8[5$++] S6 W5 S7[4$--] E9[5$++] S4 E11[6$--] N5 W4 N5 E9[5$++] N7[4$--] W12' },
        { name: 'Thunder Lake', laps: 4, place: 'lake', wide: 3, margin: 2, weather: 'rain', tight: { 1: 1, 2: 1, 5: 1, 6: 1, 7: 2, 10: 1, 11: 1 },
            main: 'a E12[7$++] S4 E6 S8[4$--] W8[4$++] N4 W6 S6 W13[4$--,9$++] N8[4$--] E4 N6 E5' },

        // 8 Alpine Rally Tour: alpine villages at night
        { name: 'High Noon Col', laps: 5, wide: 2,
            main: 'a W3 N3 n W3[2$++] S11[5-9T,3$++,2Z] i E6[2$--,4P+,3J] N3 n E3[1$++] S3 E4[2Z+] a N5[2O+,4$++,3J] W3 N3 W4' },
        { name: 'Avalanche Alley', laps: 4, wide: 2, weather: 'snow',
            main: 'n E9[3J,6$--,5Z] S3 i W3 n S8[1$++,5P-,2Z+] E7[3$--,2Z-] N3 W3 N3 a W13[2U,3-4B,5D,7-10T,11$++] n N5[2J,3$--] E3' },
        { name: 'Lantern Peak', laps: 5, wide: 2,
            main: 'a E3 S6[1$++,4P+,2Z-] n E4[2$--,2Z] N6[1$--,2O-,4J] i E4[2$++,2Z] S3 a W14[3U,4-8B,9D,6$++,11R+] n N3 E3' },

        // 9 Formula A: the three grandest. Room for eleven cars before the line. It rains on the second one in about one championship of three (dry: the chance that it does not), and the last one is the night in Vegas
        { name: 'Millionaire Mile', laps: 4, place: 'grand', wide: 3, margin: 2, time: 'day', tight: { 2: 2, 3: 2, 7: 1, 8: 1, 10: 1, 11: 1 },
            main: 'a E12[8$++] S5 W6[3$--] S6 E12[7$++] S5 W12[6$--] S4 W10[5$++] N8 E5 N5 W9[4$--] N7 E8' },
        { name: 'Thousand Umbrellas', laps: 4, place: 'umbrella', wide: 3, margin: 2, weather: 'rain', dry: 0.66, tight: { 2: 1, 3: 1, 5: 1, 6: 1, 8: 1, 9: 1 },
            main: 'a W12[8$++] S6 W6 S8[4$--] E10[5$++] S5 E16[9$++] N7 W6 N5 E8[4$--] N7 W10' },
        { name: 'Road to Glory', laps: 4, place: 'strip', wide: 3, margin: 2, night: true, tight: { 2: 1, 3: 1, 7: 1, 8: 1, 9: 1, 10: 1 },
            main: 'a E14[9$++] S5 W5 S5 E9[5$--] S6 W26[8$--,17$++] N5 E5 N5 W7 N6 E10' },

        // 10 Not in the career any more. The layouts stay, so that the numbers of the races below do not move.
        { name: 'Harvest Ring', laps: 2, place: 'kartfarm', wide: 3,
            main: 'a E8 S6 E5 S5 W9 N3 W4 S3 W5 N11 E5' },
        { name: 'Scrapheap Bends', laps: 2, place: 'kartscrap', wide: 2, lesson: 'line',
            main: 'a W4 S4 W4 S5 E5 N3 E5 S4 E4 N5 W2 N5 W4' },
        { name: 'Crane Yard', laps: 2, place: 'kartscrap', wide: 3,
            main: 'a N8 E5 S4 E5 N4 E5 S8 W5 S4 W10 N4' },
        { name: 'Gravel Pit Park', laps: 2, place: 'kartpit', wide: 3, lesson: 'pass',
            main: 'a N6 E5 S3 E4 N3 E4 S10 W13 N4' },
        { name: 'Old Airfield', laps: 2, place: 'kartair', wide: 3, lesson: 'all',
            main: 'a E7 S4 W4 S2 E7 S4 W10 N3 W4 N7 E4' },

        // 11 The karts, a driving school in two races: steer gently along the line, then lift before the tight bends and overtake.
        // The third layout is not used any more.
        { name: 'Haystack Loop', laps: 2, place: 'kartfarm', wide: 3, lesson: 'steer',
            main: 'a E6 S5 E5 S5 W8 N4 W8 N6 E5' },
        { name: 'Closed Factory', laps: 2, place: 'kartfactory', wide: 3, lesson: 'lift', tight: { 3: 1, 4: 1, 5: 1, 6: 1, 7: 1, 8: 1 },
            main: 'a E5 S4 W5 S2 E7 S2 W6 S2 W5 N10 E4' },
        { name: 'Windsock', laps: 2, place: 'kartair', wide: 3, tight: { 3: 1, 4: 1 },
            main: 'a W7 S5 E6 S2 W6 S5 E12 N5 E3 N7 W8' }
    ];

    // ------------------------------------------------------------------ layout strings to tiles

    // Follow a layout string from (c, r). Returns every tile it steps on (the start tile not included),
    // with the surface of each, the things placed on it and the step where the joker mark stood.
    function walk(text, c, r, surface) {
        const tiles = [];
        const items = [];
        let mark = -1;
        for (const token of text.trim().split(/\s+/)) {
            if (token === '<') {
                mark = tiles.length;
                continue;
            }
            if (SURFACE_CODES[token]) {
                surface = SURFACE_CODES[token];
                continue;
            }
            const m = /^([NESW])(\d+)(?:\[(.+)\])?$/.exec(token);
            if (!m) throw new Error('Bad layout token: ' + token);
            const step = STEP[m[1]];
            const before = tiles.length;
            for (let i = 0; i < +m[2]; i++) {
                c += step[0];
                r += step[1];
                tiles.push({ c, r, surface, level: 0 });
            }
            for (const item of m[3] ? m[3].split(',') : []) {
                const work = /^(\d+)(?:-(\d+))?([UBDTF])$/.exec(item);
                if (work) {
                    const last = +(work[2] || work[1]);
                    // The last tile of a run is a corner, and a corner cannot be raised or covered.
                    if (+work[1] < 1 || last >= +m[2]) throw new Error('Bad layout item: ' + item);
                    for (let i = +work[1]; i <= last; i++) {
                        const tile = tiles[before + i - 1];
                        tile.rail = true;
                        if (work[3] === 'T') tile.tunnel = true;
                        else if (work[3] === 'B') tile.level = 1;
                        else if (work[3] === 'F') tile.level = tile.gap = 1;
                        else {
                            tile.ramp = work[3] === 'U' ? 1 : -1;
                            tile.rise = work[3] === 'U' ? step[2] : step[3];
                        }
                    }
                    continue;
                }
                const p = /^(\d+)([JOPRZ$])(\+\+?|--?|!)?$/.exec(item);
                if (!p || +p[1] < 1 || +p[1] > +m[2]) throw new Error('Bad layout item: ' + item);
                items.push({ at: before + (+p[1]) - 1, kind: p[2], place: p[3] || '' });
            }
        }
        return { tiles, items, mark };
    }

    function sideBetween(a, b) {
        if (b.r < a.r) return N;
        if (b.c > a.c) return E;
        if (b.r > a.r) return S;
        return W;
    }

    function opposite(side) {
        return side === N ? S : side === S ? N : side === E ? W : E;
    }

    // Point in the middle of a driven tile, moved `lateral` px to the right of the driving direction, and the driving angle there.
    function lanePoint(prev, tile, next, lateral) {
        const inX = tile.c - prev.c, inY = tile.r - prev.r;
        const outX = next.c - tile.c, outY = next.r - tile.r;
        const x = (tile.c + 0.5) * T, y = (tile.r + 0.5) * T;
        const turn = inX * outY - inY * outX; // 1 right, -1 left, 0 straight on
        const dx = inX + outX, dy = inY + outY;
        const a = Math.atan2(dy, dx);
        if (!turn) return { x: x - inY * lateral, y: y + inX * lateral, a };
        const cornerX = x + (outX - inX) * H, cornerY = y + (outY - inY) * H;
        const radius = H - turn * lateral;
        return { x: cornerX - (outX - inX) * Math.SQRT1_2 * radius, y: cornerY - (outY - inY) * Math.SQRT1_2 * radius, a };
    }

    // ------------------------------------------------------------------ road geometry queries

    // Signed distance to a long bend; exact everywhere, also beside its ends.
    function toArc(arc, x, y, R) {
        const qx = x - arc.x, qy = y - arc.y, u = qx * arc.ix + qy * arc.iy, v = -(qx * arc.ox + qy * arc.oy);
        if (u >= 0 && v >= 0) return Math.abs(Math.hypot(u, v) - arc.rad) - R;
        return Math.min(Math.hypot(Math.max(0, Math.abs(u - arc.rad) - R), v), Math.hypot(u, Math.max(0, Math.abs(v - arc.rad) - R)));
    }

    // A point of a long bend, t = 0 at its start to 1 at its end, `lateral` px to the right, and the driving angle there.
    function arcPoint(arc, t, lateral) {
        const g = t * Math.PI / 2, c = Math.cos(g), s = Math.sin(g), r = arc.rad - (arc.right ? 1 : -1) * (lateral || 0);
        return { x: arc.x + (arc.ix * s - arc.ox * c) * r, y: arc.y + (arc.iy * s - arc.oy * c) * r, a: Math.atan2(arc.oy * s + arc.iy * c, arc.ox * s + arc.ix * c) };
    }

    // Signed distance to the road inside one tile; x, y are relative to its centre.
    function insideTile(dirs, R, x, y) {
        if (dirs === 10) return (y < 0 ? -y : y) - R;
        if (dirs === 5) return (x < 0 ? -x : x) - R;
        let best = 1e9;
        if ((dirs & 10) === 10) best = (y < 0 ? -y : y) - R;
        if ((dirs & 5) === 5) best = Math.min(best, (x < 0 ? -x : x) - R);
        for (let sy = -1; sy < 2; sy += 2) {
            if (!(dirs & (sy < 0 ? N : S))) continue;
            for (let sx = -1; sx < 2; sx += 2) {
                if (!(dirs & (sx < 0 ? W : E))) continue;
                const u = H - sx * x, v = H - sy * y;
                const off = Math.sqrt(u * u + v * v) - H;
                const d = (off < 0 ? -off : off) - R;
                if (d < best) best = d;
            }
        }
        return best;
    }

    // Distance from a point outside a tile to the road in that tile. The road touches the border only at its open ends,
    // but a bend or strip may still be nearest at its flank, so each shape is measured in full.
    function outsideTile(dirs, R, x, y) {
        let best = 1e9;
        const ax = x < 0 ? -x : x, ay = y < 0 ? -y : y;
        if ((dirs & 10) === 10) best = Math.hypot(Math.max(0, ax - H), Math.max(0, ay - R));
        if ((dirs & 5) === 5) best = Math.min(best, Math.hypot(Math.max(0, ax - R), Math.max(0, ay - H)));
        const near = H - R, far = H + R;
        for (let sy = -1; sy < 2; sy += 2) {
            if (!(dirs & (sy < 0 ? N : S))) continue;
            for (let sx = -1; sx < 2; sx += 2) {
                if (!(dirs & (sx < 0 ? W : E))) continue;
                const u = H - sx * x, v = H - sy * y; // measured into the tile from the bend's corner
                let d;
                if (u >= 0 && v >= 0) d = Math.abs(Math.hypot(u, v) - H) - R;
                else {
                    // Beyond an open end: the nearest point lies on one of the two end lines.
                    const endU = Math.hypot(Math.max(near - u, 0, u - far), v);
                    const endV = Math.hypot(u, Math.max(near - v, 0, v - far));
                    d = Math.min(endU, endV);
                }
                if (d < best) best = d;
            }
        }
        return best;
    }

    // The tile of a grid cell that counts on a level: the bridge or the ground road of a crossing, a ramp on both levels.
    function tileOn(cell, level) {
        if (!cell || level === undefined) return cell;
        if (level === 1) return cell.over || (cell.level === 1 || cell.ramp ? cell : null);
        return cell.level === 1 ? null : cell;
    }

    // Px outside the road edge, <= 0 on the road (the most negative value is -roadHalf, on the centre line).
    // Exact everywhere: the search widens only while a nearer road could still exist.
    function roadDistance(track, x, y, level) {
        const yard = track.arena;
        if (!yard || level === 1) return tileDistance(track, x, y, level);
        const d = Math.hypot(x - yard.x, y - yard.y) - yard.r;
        return d < -track.roadHalf ? -track.roadHalf : Math.min(d, tileDistance(track, x, y, level));
    }

    function tileDistance(track, x, y, level) {
        const w = track.w, h = track.h, grid = track.grid, R = track.roadHalf;
        const c = Math.floor(x / T), r = Math.floor(y / T);
        const lx = x - (c + 0.5) * T, ly = y - (r + 0.5) * T;
        let best = 1e9;
        if (c >= 0 && r >= 0 && c < w && r < h) {
            const cell = tileOn(grid[r * w + c], level);
            if (cell) {
                best = cell.arc ? toArc(cell.arc, x, y, R) : insideTile(cell.dirs, R, lx, ly);
                if (cell.over && level === undefined) best = Math.min(best, insideTile(cell.over.dirs, R, lx, ly));
                if (best <= 0) return best;
            }
        }
        const margin = H - Math.max(lx < 0 ? -lx : lx, ly < 0 ? -ly : ly);
        const last = Math.max(c, r, w - 1 - c, h - 1 - r, 1) + 1;
        for (let ring = 1; ring <= last && best > margin + (ring - 1) * T; ring++) {
            for (let dr = -ring; dr <= ring; dr++) {
                const rr = r + dr;
                if (rr < 0 || rr >= h) continue;
                const stride = dr === -ring || dr === ring ? 1 : 2 * ring;
                for (let dc = -ring; dc <= ring; dc += stride) {
                    const cc = c + dc;
                    if (cc < 0 || cc >= w) continue;
                    const cell = tileOn(grid[rr * w + cc], level);
                    if (!cell) continue;
                    let d = cell.arc ? Math.max(0, toArc(cell.arc, x, y, R)) : outsideTile(cell.dirs, R, lx - dc * T, ly - dr * T);
                    if (cell.over && level === undefined) d = Math.min(d, outsideTile(cell.over.dirs, R, lx - dc * T, ly - dr * T));
                    if (d < best) best = d;
                }
            }
        }
        return best;
    }

    // The road tile under a point, or null beside the road. In a crossing cell without a level the ground road comes first.
    function tileAt(track, x, y, level) {
        const yard = track.arena;
        return roadTileAt(track, x, y, level) || (yard && level !== 1 && Math.hypot(x - yard.x, y - yard.y) <= yard.r ? yard : null);
    }

    function roadTileAt(track, x, y, level) {
        const c = Math.floor(x / T), r = Math.floor(y / T);
        if (c < 0 || r < 0 || c >= track.w || r >= track.h) return null;
        const cell = tileOn(track.grid[r * track.w + c], level);
        if (!cell) return null;
        const lx = x - (c + 0.5) * T, ly = y - (r + 0.5) * T;
        if ((cell.arc ? toArc(cell.arc, x, y, track.roadHalf) : insideTile(cell.dirs, track.roadHalf, lx, ly)) <= 0) return cell;
        if (cell.over && level === undefined && insideTile(cell.over.dirs, track.roadHalf, lx, ly) <= 0) return cell.over;
        return null;
    }

    function surfaceAt(track, x, y, level) {
        const tile = tileAt(track, x, y, level);
        return tile ? tile.surface : track.rough;
    }

    // Height of the road under a point, 0 (ground) to 1 (bridge). level: the level the car or object is on; it only
    // matters in crossing cells. Beside the road the height is 0.
    function heightAt(track, x, y, level) {
        const tile = tileAt(track, x, y, level);
        if (!tile) return 0;
        if (!tile.ramp) return tile.level;
        const lx = x / T - Math.floor(x / T), ly = y / T - Math.floor(y / T);
        return tile.rise === N ? 1 - ly : tile.rise === S ? ly : tile.rise === W ? 1 - lx : lx;
    }

    function levelAt(track, x, y, level) {
        return heightAt(track, x, y, level || 0) >= 0.5 ? 1 : 0;
    }

    // The level in the middle of a path tile, or of a joker tile if onJoker. Ramps count as ground there.
    function nodeLevel(track, index, onJoker) {
        return (onJoker ? track.joker.path : track.path)[index].level;
    }

    function meets(heightA, heightB) {
        return Math.abs(heightA - heightB) < 0.5;
    }

    // ------------------------------------------------------------------ scenery

    // r: collision radius (0 = drive through). size: room it needs among other props. gap: px kept between road edge and prop.
    // wide: the gap instead where cars run off by mistake: bends, round jumps and beside the grid.
    const PROPS = {
        tree: { r: 9, size: 18, gap: 14, wide: 24 }, pine: { r: 8, size: 15, gap: 14, wide: 22 }, snowpine: { r: 8, size: 15, gap: 14, wide: 22 },
        palm: { r: 6, size: 16, gap: 14, wide: 24 }, cactus: { r: 6, size: 12, gap: 14, wide: 20 }, rock: { r: 9, size: 13, gap: 20 },
        tyres: { r: 7, size: 8, gap: 18 }, cone: { r: 0, size: 5, gap: 5 }, bale: { r: 8, size: 10, gap: 18 },
        barrel: { r: 6, size: 8, gap: 18 }, fence: { r: 7, size: 11, gap: 18 }, barn: { r: 26, size: 40, gap: 30 },
        house: { r: 22, size: 34, gap: 30 }, crowd: { r: 10, size: 13, gap: 20 }, tent: { r: 14, size: 24, gap: 24 },
        flag: { r: 0, size: 7, gap: 6 }, sign: { r: 0, size: 9, gap: 8 }, lamp: { r: 3, size: 8, gap: 18 },
        truck: { r: 16, size: 26, gap: 24 }, wreck: { r: 12, size: 18, gap: 22 }, bush: { r: 0, size: 10, gap: 12 },
        billboard: { r: 12, size: 26, gap: 24 },
        // race circuits: guard rail and tyre wall stand in rows, so that their circles close the gap for a car
        armco: { r: 5, size: 5, gap: 20 }, tyrewall: { r: 6, size: 6, gap: 20 }, pitwall: { r: 5, size: 5, gap: 8 },
        pits: { r: 20, size: 36, gap: 30 }, stand: { r: 20, size: 36, gap: 28 }, post: { r: 9, size: 14, gap: 24 },
        mill: { r: 34, size: 56, gap: 46 }, power: { r: 34, size: 56, gap: 46 }, tank: { r: 24, size: 27, gap: 40 }, steam: { r: 12, size: 30, gap: 34 },
        stack: { r: 10, size: 13, gap: 34 }, heap: { r: 10, size: 18, gap: 30 }, millstone: { r: 9, size: 11, gap: 34 }, gantry: { r: 0, size: 0, gap: 0 }
    };
    // How far the drawn picture stands up from its foot. Buildings and signs are kept from hiding road that lies behind them.
    // Trees are left out: the race view looks straight down and they lean outwards, away from the camera.
    const TALL = { barn: 48, house: 42, tent: 26, truck: 22, billboard: 36, crowd: 16 };

    // Small seeded generator (mulberry32): the same track looks the same every time.
    function seeded(seed) {
        let s = seed >>> 0;
        return function () {
            s = (s + 0x6D2B79F5) >>> 0;
            let t = s;
            t = Math.imul(t ^ (t >>> 15), t | 1);
            t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
            return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        };
    }

    function decorate(track, look, extras) {
        const rnd = seeded(7919 * (track.index + 1));
        const width = track.w * T, height = track.h * T;
        const props = track.props;
        const R = track.roadHalf;
        const n = track.path.length;

        // Room for the train, for what it throws aside, and for the warning posts beside the road.
        const line0 = track.train;
        function onRails(kind, x, y) {
            if (!line0) return false;
            const d = Math.abs(x - line0.x);
            return d < Math.max(kind.r, kind.size * 0.7) + 24 || d < 150 && kind.r > 0 && line0.crossings.some(function (c) { return Math.abs(y - c.y) < 150; });
        }

        function built(x, y) {
            const cell = track.grid[Math.floor(y / T) * track.w + Math.floor(x / T)];
            return !!cell && (!!cell.rail || !!cell.over);
        }

        // Discs [x, y, radius, gap] over the places where a small mistake takes a car off the road.
        const risky = [];
        function watchBends(route, closed) {
            const count = route.length;
            for (let i = closed ? 0 : 1; i < (closed ? count : count - 1); i++) {
                const prev = route[(i + count - 1) % count], tile = route[i], next = route[(i + 1) % count];
                const inX = tile.c - prev.c, inY = tile.r - prev.r, outX = next.c - tile.c, outY = next.r - tile.r;
                if (inX === outX && inY === outY) continue;
                const mid = RTG.tileCenter(tile.c, tile.r);
                if (tile.arc) { // a wide bend: along its outside, most of all where it ends
                    for (const u of [0.35, 0.6, 0.85, 1.1]) {
                        const p = arcPoint(tile.arc, Math.min(1, u), (tile.arc.right ? -1 : 1) * (R + 30)), more = Math.max(0, u - 1) * 6 * H;
                        risky.push([p.x + outX * more, p.y + outY * more, 85]);
                    }
                    const p = arcPoint(tile.arc, 0.5, (tile.arc.right ? 1 : -1) * (R + 20));
                    risky.push([p.x, p.y, 60]);
                    continue;
                }
                risky.push([mid.x + (inX - outX) * H, mid.y + (inY - outY) * H, 100]); // the outer corner
                risky.push([mid.x - (inX - outX) * H, mid.y - (inY - outY) * H, 95]); // the inner corner, cut too early
                risky.push([mid.x + inX * 90, mid.y + inY * 90, 80]);                  // straight on, braked too late
                risky.push([mid.x + outX * T + inX * 90, mid.y + outY * T + inY * 90, 75]); // wide on the way out
            }
        }
        watchBends(track.path, true);
        if (track.joker) {
            watchBends([track.path[track.joker.from]].concat(track.joker.path, [track.path[track.joker.to]]), false);
        }
        for (const jump of track.hazards) {
            if (jump.type !== 'jump') continue;
            for (const ahead of [0, T, 2 * T]) risky.push([jump.x + Math.cos(jump.a) * ahead, jump.y + Math.sin(jump.a) * ahead, 100]);
        }
        for (const slot of track.slots) risky.push([slot.x, slot.y, 90]);

        // Straights where test drivers kept hitting the same trunks: path indexes in the layout's `careful`.
        for (const at of track.careful) {
            const mid = RTG.tileCenter(track.path[at].c, track.path[at].r);
            risky.push([mid.x, mid.y, 105, 48]);
        }

        // Road edge to trunk at this place.
        function trunkGap(kind, x, y) {
            let gap = kind.gap;
            for (const d of risky) {
                if ((x - d[0]) * (x - d[0]) + (y - d[1]) * (y - d[1]) < d[2] * d[2]) {
                    gap = Math.max(gap, d[3] || kind.wide + (look.slip || 0));
                }
            }
            return gap;
        }

        // Place one prop if there is room for it. Returns whether it was placed.
        function put(type, x, y, a) {
            const kind = PROPS[type];
            const edge = Math.max(kind.r, 8);
            x = Math.round(x);
            y = Math.round(y);
            if (x < edge || y < edge || x > width - edge || y > height - edge) return false;
            if (onRails(kind, x, y)) return false;
            const off = roadDistance(track, x, y);
            if (off < kind.r + kind.gap || (kind.wide && off < kind.r + trunkGap(kind, x, y))) return false;
            // Embankments and tunnel roofs fill their whole tile, so nothing stands there.
            for (const side of [-1, 1]) {
                if (built(x + side * kind.r, y) || built(x, y + side * kind.r)) return false;
            }
            const tall = TALL[type] || 0;
            if (tall && (roadDistance(track, x, y - tall) < 0 || roadDistance(track, x, y - tall / 2) < 0)) return false;
            for (const p of props) {
                const other = PROPS[p.type];
                // Crowns may grow into each other (the trunks stay apart), so that woods close up.
                const room = (kind.size + other.size) * (kind.wide && other.wide ? 0.68 : 1);
                const dx = p.x - x, dy = p.y - y;
                if (dx * dx + dy * dy < room * room) return false;
            }
            props.push({ type, x, y, r: kind.r, a: a || 0 });
            return true;
        }

        function anywhere(type, count, tries) {
            for (let i = 0; i < tries && count > 0; i++) {
                if (put(type, rnd() * width, rnd() * height, 0)) count--;
            }
        }

        // Start straight: flags at the line, spectators behind the grid on both sides.
        const start = track.start, kart = RTG.isKart(track.classId);
        const line = RTG.tileCenter(track.path[0].c, track.path[0].r);
        const fx = Math.cos(start.angle), fy = Math.sin(start.angle);
        const beside = function (type, along, out, side) {
            return put(type, line.x + fx * along - fy * out * side, line.y + fy * along + fx * out * side, start.angle);
        };
        for (const side of [-1, 1]) {
            beside('flag', 0, R + 9, side);
            if (!beside('billboard', 40, R + 42, side)) beside('billboard', 40, R + 62, side);
            for (let i = 0; i < look.crowd; i++) {
                const row = Math.floor(i / 8);
                beside('crowd', -28 - (i % 8) * 28 - row * 12, R + 33 + row * 28, side);
            }
        }

        // Corners: soft barriers round the outside, a sign in front of the bends that end a long straight.
        let straight = 0;
        const bends = [];
        for (let i = 0; i < n; i++) {
            const prev = track.path[(i + n - 1) % n], tile = track.path[i], next = track.path[(i + 1) % n];
            const inX = tile.c - prev.c, inY = tile.r - prev.r, outX = next.c - tile.c, outY = next.r - tile.r;
            if (inX === outX && inY === outY) {
                straight++;
                continue;
            }
            const mid = RTG.tileCenter(tile.c, tile.r);
            const arc = tile.arc, inner = arc ? { x: arc.x, y: arc.y } : { x: mid.x + (outX - inX) * H, y: mid.y + (outY - inY) * H };
            const reach = R + (arc ? arc.rad : H) + PROPS[look.corner].r + PROPS[look.corner].gap + 1;
            const bisector = Math.atan2(inY - outY, inX - outX);
            for (const spread of kart ? [0, 1, -1, 2, -2, 3, -3, 4, -4, 5, -5].map(k => k * 19 / reach) : arc ? [0, -0.1, 0.1, -0.2, 0.2, 0.3, -0.3] : [0, -0.18, 0.18, -0.36, 0.36]) {
                put(look.corner, inner.x + Math.cos(bisector + spread) * reach, inner.y + Math.sin(bisector + spread) * reach, bisector);
            }
            if (look.apexCones) {
                const near = arc ? arc.rad - R - 8 : 0;
                put('cone', inner.x + Math.cos(bisector) * near, inner.y + Math.sin(bisector) * near, 0);
            }
            bends.push({ x: inner.x, y: inner.y, out: reach, bisector, straight, corner: i });
            if (straight >= 3) {
                const turn = inX * outY - inY * outX;
                const back = arc ? 2 * T : T;
                put('sign', mid.x - inX * back + inY * turn * (R + 18), mid.y - inY * back - inX * turn * (R + 18), Math.atan2(outY, outX));
            }
            straight = 0;
        }

        // Spectators behind the barriers of the bends that end the longest straights. More people come to the bigger classes.
        bends.sort(function (a, b) { return b.straight - a.straight; });
        for (const bend of bends.slice(0, kart || track.classId < 2 ? 2 : track.classId < 5 ? 3 : 4)) {
            for (let row = 0; row < (kart || track.classId < 3 ? 1 : track.classId < 7 ? 2 : 3); row++) {
                const far = bend.out + 34 + row * 27, step = 27 / far, half = kart ? 1 : track.classId < 2 ? 2 : 3;
                for (let k = -half; k <= half; k++) {
                    const a = bend.bisector + (k + row % 2 * 0.5) * step;
                    put('crowd', bend.x + Math.cos(a) * far, bend.y + Math.sin(a) * far, a + Math.PI);
                }
            }
        }

        // Flags on both sides of the joker entrance, so that it can be seen from afar.
        if (track.joker) {
            const from = track.path[track.joker.from], first = track.joker.path[0];
            const dx = first.c - from.c, dy = first.r - from.r;
            const mouth = RTG.tileCenter(first.c, first.r);
            for (const s of [-1, 1]) put('flag', mouth.x - dy * s * (R + 8), mouth.y + dx * s * (R + 8), 0);
        }

        // Stadium: a ring of stands along the outer edge, broken by billboards and gangways.
        if (look.ring) {
            for (let row = 0; row < 2; row++) {
                const d = 16 + row * 27;
                for (let s = d, k = 0; s < width - d; s += 27, k++) {
                    if (k % 9 === 8) continue;
                    put('crowd', s, d, Math.PI / 2);
                    put('crowd', s, height - d, -Math.PI / 2);
                }
                for (let s = d + 27, k = 0; s < height - d; s += 27, k++) {
                    if (k % 9 === 8) continue;
                    put('crowd', d, s, 0);
                    put('crowd', width - d, s, Math.PI);
                }
            }
        }

        // Floodlights round the yard of a derby track, wherever no road leads out of it.
        if (track.arena) {
            for (let k = 0; k < 8; k++) {
                const a = Math.PI / 8 + k * Math.PI / 4;
                put('lamp', track.arena.x + Math.cos(a) * (track.arena.r + 24), track.arena.y + Math.sin(a) * (track.arena.r + 24), a + Math.PI);
            }
        }

        // Lamps follow the road, alternating sides.
        if (look.lamps) {
            for (let i = 1; i < n; i += look.lamps) {
                const prev = track.path[i - 1], tile = track.path[i], next = track.path[(i + 1) % n];
                const side = (i / look.lamps) & 1 ? 1 : -1;
                for (const s of [side, -side]) {
                    const p = lanePoint(prev, tile, next, s * (R + 22));
                    if (put('lamp', p.x, p.y, p.a)) break;
                }
            }
        }

        for (const entry of look.big) anywhere(entry[0], entry[1], 160);

        // Fences are drawn facing the camera, so they run in east-west rows.
        for (let f = 0, tries = 0; f < (look.fences || 0) && tries < 60; tries++) {
            const x = rnd() * (width - 200) + 20, y = rnd() * (height - 40) + 20;
            let placed = 0;
            for (let i = 0; i < 7; i++) if (put('fence', x + i * 22, y, 0)) placed++;
            if (placed > 3) f++;
        }

        // Oases: a few palms close together with bushes between them.
        for (let o = 0, tries = 0; o < (look.oases || 0) && tries < 80; tries++) {
            const x = rnd() * width, y = rnd() * height;
            if (roadDistance(track, x, y) < 45) continue;
            for (let i = 0; i < 7; i++) {
                const a = i * 2.4, d = 12 + i * 8;
                put(i % 3 === 2 ? 'bush' : 'palm', x + Math.cos(a) * d, y + Math.sin(a) * d, 0);
            }
            o++;
        }

        // The rest is scattered, partly in clumps so that woods and rock fields appear.
        let total = 0;
        for (const s of look.scatter) total += s[1];
        const free = track.grid.filter(function (g) { return !g; }).length;
        const clumps = [];
        // In the woods, every other clump comes up to the verge, so that the road runs along dark walls of trees.
        const wanted = free / (look.woods ? 3.5 : 6);
        for (let tries = 0; clumps.length < wanted && tries < 4000; tries++) {
            const x = rnd() * width, y = rnd() * height, off = roadDistance(track, x, y);
            if (off > 24 && !(look.woods && clumps.length % 2 && off > 55)) clumps.push([x, y]);
        }
        for (let i = 0; i < free * look.density * 2; i++) {
            let pick = rnd() * total, k = 0;
            while (pick >= look.scatter[k][1]) pick -= look.scatter[k++][1];
            let x = rnd() * width, y = rnd() * height;
            if (rnd() < look.clump) {
                const centre = clumps[Math.floor(rnd() * clumps.length)];
                const a = rnd() * 2 * Math.PI, d = rnd() * look.spread;
                x = centre[0] + Math.cos(a) * d;
                y = centre[1] + Math.sin(a) * d;
            }
            put(look.scatter[k][0], x, y, 0);
        }

        // Hand-placed things beside empty stretches, last so that the scattered scenery stays as it is. Tyres come as a pile of three.
        for (const [, type, x, y] of (extras || '').matchAll(/([a-z]+) (\d+),(\d+)/g)) {
            for (const [dx, dy] of type === 'tyres' ? [[0, 0], [17, 0], [8, 15]] : [[0, 0]]) {
                // A bush in the way makes room.
                for (let i = props.length - 1; i >= 0; i--) {
                    const reach = PROPS.bush.size + PROPS[type].size;
                    if (props[i].type === 'bush' && Math.hypot(props[i].x - x - dx, props[i].y - y - dy) < reach) props.splice(i, 1);
                }
                if (!put(type, +x + dx, +y + dy, 0)) throw new Error(track.name + ': no room for ' + type + ' at ' + x + ',' + y);
            }
        }

        // Far to near, so that the renderer can draw them in this order.
        props.sort(function (p, q) { return p.y - q.y || p.x - q.x; });
    }

    const DEEP = { mill: 33, power: 33, tank: 26, steam: 10, barn: 23, house: 17, heap: 10, stack: 12 }; // half depth of the picture

    // Race circuit: guard rails along the straights, tyre walls behind gravel in the bends, pits and stands at the start.
    function decorateCircuit(track, look, extras) {
        const rnd = seeded(7919 * (track.index + 1)), props = track.props, R = track.roadHalf, n = track.path.length, width = track.w * T, height = track.h * T;
        const put = function (type, x, y, a, room, road) {
            const kind = PROPS[type], off = roadDistance(track, x, y);
            if (x < 14 || y < 14 || x > width - 14 || y > height - 14 || off < (road === undefined ? kind.r + kind.gap : road)) return false;
            for (const p of props) if (Math.hypot(p.x - x, p.y - y) < (room === undefined ? kind.size + PROPS[p.type].size : room)) return false;
            props.push({ type, x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10, r: kind.r, a: a || 0 });
            return true;
        };
        // The middle line in steps of 4 px, with the bend that each step belongs to: +1 right, -1 left, 0 straight.
        const line = [];
        for (let i = 0; i < n; i++) {
            const prev = track.path[(i + n - 1) % n], tile = track.path[i], next = track.path[(i + 1) % n], mid = RTG.tileCenter(tile.c, tile.r);
            const ix = tile.c - prev.c, iy = tile.r - prev.r, ox = next.c - tile.c, oy = next.r - tile.r, bent = ix !== ox || iy !== oy;
            const arc = tile.arc || (bent ? { x: mid.x + (ox - ix) * H, y: mid.y + (oy - iy) * H, rad: H, ix, iy, ox, oy, m: 1, right: ix * oy - iy * ox > 0 } : null);
            const part = tile.arc ? tile.part : 0, count = Math.round((arc ? arc.rad * Math.PI / 2 / arc.m : T) / 4);
            for (let k = 0; k < count; k++) {
                const u = (k + 0.5) / count, p = arc ? arcPoint(arc, (part + u) / arc.m, 0) : { x: mid.x + ix * (u - 0.5) * T, y: mid.y + iy * (u - 0.5) * T, a: Math.atan2(iy, ix) };
                line.push({ x: p.x, y: p.y, a: p.a, turn: arc ? arc.right ? 1 : -1 : 0, long: arc ? arc.m > 1 : false });
            }
        }
        const m = line.length, at = track.start.angle, fx = Math.cos(at), fy = Math.sin(at), home = RTG.tileCenter(track.path[0].c, track.path[0].r);
        const beside = function (along, out) { return [home.x + fx * along - fy * out, home.y + fy * along + fx * out]; }; // out: to the right
        // Pits on the left of the start straight, stands on the right.
        track.pit = { x: home.x, y: home.y, a: at, from: -230, to: 190, near: R + 13, far: R + 46 };
        for (let s = -222; s <= 184; s += 12.4) { const p = beside(s, -(R + 12)); put('pitwall', p[0], p[1], at, 9, 8); }
        for (let i = 0; i < 5; i++) { const p = beside(-186 + i * 73, -(R + 68)); if (put('pits', p[0], p[1], at + Math.PI, 54)) props[props.length - 1].v = i; }
        for (let i = 0; i < 5; i++) { const p = beside(-186 + i * 73, R + 62); put('stand', p[0], p[1], at, 60); }
        for (const s of [-150, -95, -20, 40, 130]) { const p = beside(s, -(R + 118)); put(s % 3 ? 'truck' : 'tent', p[0], p[1], 0, 44); }
        props.push({ type: 'gantry', x: home.x + fx * 16, y: home.y + fy * 16, r: 0, a: at + Math.PI / 2 });
        // Barriers. How far out: close along the straights, far behind the gravel in the bends, with an even change between.
        const wide = {}, close = function (from, to) {
            const far = Math.hypot(to.x - from.x, to.y - from.y), c = Math.ceil(far / 13);
            if (far > 19 && far < 110) for (let k = 1; k < c; k++) put(to.type, from.x + (to.x - from.x) * k / c, from.y + (to.y - from.y) * k / c, to.a, 5, 14);
        };
        for (const side of [-1, 1]) {
            const want = line.map(function (q) { return q.turn * side < 0 ? q.long ? 72 : 50 : 26; }), gap = want.map(function (_, i) {
                let sum = 0;
                for (let k = -14; k <= 14; k++) sum += want[(i + k + m) % m];
                return sum / 29;
            });
            wide[side] = gap;
            let last = null, left = 0, piece = null, first = null;
            for (let i = 0; i < m; i++) {
                const q = line[i], out = side * (R + gap[i]), p = { x: q.x - Math.sin(q.a) * out, y: q.y + Math.cos(q.a) * out }, inner = q.turn * side > 0;
                if (last) left -= Math.hypot(p.x - last.x, p.y - last.y);
                if (!last || left <= 0) {
                    const soft = q.turn * side < 0 || gap[i] > 40, a = last ? Math.atan2(p.y - last.y, p.x - last.x) : q.a;
                    const along = (p.x - home.x) * fx + (p.y - home.y) * fy, pits = side < 0 && along > -236 && along < 196 && Math.abs((p.y - home.y) * fx - (p.x - home.x) * fy) < 100;
                    if ((!inner || q.long) && !pits && put(soft ? 'tyrewall' : 'armco', p.x, p.y, soft ? a + (side < 0 ? Math.PI : 0) : a, 10.5, gap[i] - 3)) {
                        // A piece that found no room leaves a hole: one more in the middle, or a car slips out and cannot get back.
                        const now = props[props.length - 1];
                        if (piece) close(piece, now); else first = now;
                        piece = now;
                    }
                    left = 12.4;
                }
                last = p;
            }
            close(piece, first);
        }
        // The ends of the pit wall are closed off towards the nearest rail, which stands further out.
        for (const s of [-222, 184]) {
            const p = beside(s, -(R + 12)), rail = props.filter(function (o) { return (o.type === 'armco' || o.type === 'tyrewall') && (o.x - p[0]) * fx * s + (o.y - p[1]) * fy * s > 0; })
                .sort(function (a, b) { return Math.hypot(a.x - p[0], a.y - p[1]) - Math.hypot(b.x - p[0], b.y - p[1]); })[0];
            const dx = rail.x - p[0], dy = rail.y - p[1], c = Math.ceil(Math.hypot(dx, dy) / 12);
            for (let k = 1; k < c; k++) put('armco', p[0] + dx * k / c, p[1] + dy * k / c, Math.atan2(dy, dx), 5, 8);
        }
        // Spectators behind the tyre wall outside the three bends that end the longest straights: that is where cars brake and pass.
        const bends = [];
        for (let i = 0, straight = 0; i < m * 2; i++) {
            const q = line[i % m];
            if (!q.turn) straight++;
            else {
                if (i >= m && straight) bends.push([straight, i % m]);
                straight = 0;
            }
        }
        bends.sort(function (a, b) { return b[0] - a[0]; });
        for (const [, first] of bends.slice(0, 3)) {
            const s = -line[first].turn;
            for (let row = 0; row < 3; row++) {
                let last = null, groups = 0;
                for (let i = first - 6; i < first + 70 && groups < 9 - row * 2; i++) {
                    const q = line[(i + m) % m], out = s * (R + wide[s][(i + m) % m] + 19 + row * 17), x = q.x - Math.sin(q.a) * out, y = q.y + Math.cos(q.a) * out;
                    if (i > first && q.turn && q.turn !== -s) break;
                    if (last && Math.hypot(x - last.x, y - last.y) < 25) continue;
                    last = { x, y };
                    if ((i * 7 + row * 3) % 11 && put('crowd', x, y, Math.atan2(-s * Math.cos(q.a), s * Math.sin(q.a)), 14, wide[s][(i + m) % m] + 8)) groups++;
                }
            }
        }
        // Buildings and other things placed by hand
        const places = (extras || '').split(' ').filter(Boolean);
        for (let i = 0; i + 1 < places.length; i += 2) {
            const type = places[i], [x, y, turn] = places[i + 1].split(',').map(Number);
            if (!put(type, x, y, (turn || 0) * Math.PI / 2)) throw new Error(track.name + ': no room for ' + type + ' at ' + x + ',' + y);
        }
        // Marshals and boards outside the bends, more boards along the straights.
        for (let i = 0; i < m; i++) {
            const q = line[i], before = line[(i + m - 1) % m], side = -q.turn;
            if (q.turn && !before.turn) {
                const j = line[(i + (q.long ? 34 : 6)) % m], o = side * (R + 92);
                put('post', j.x - Math.sin(j.a) * o, j.y + Math.cos(j.a) * o, Math.atan2(-side * Math.cos(j.a), side * Math.sin(j.a)) - Math.PI / 2, 17);
                const b = line[(i + m - 6) % m], bo = side * (R + 62);
                put('billboard', b.x - Math.sin(b.a) * bo, b.y + Math.cos(b.a) * bo, 0);
            }
            if (i % 46 === 20) for (const s of [-1, 1]) put('billboard', q.x - Math.sin(q.a) * s * (R + 56), q.y + Math.cos(q.a) * s * (R + 56), 0);
        }
        // What the place is known for stands close behind the rail along the straights, where drivers can see it.
        let next = 0;
        for (let i = 0; i < m; i++) {
            const q = line[i], a = line[(i + m - 11) % m], b = line[(i + 11) % m];
            if (q.turn || a.turn || b.turn || i % 4) continue;
            for (const s of [-1, 1]) {
                if (!look.row.length) break;    // the neon avenue: topclass.js puts its hotels here
                const type = look.row[next % look.row.length], kind = PROPS[type], out = s * (R + 38 + (DEEP[type] || kind.r)), x = q.x - Math.sin(q.a) * out, y = q.y + Math.cos(q.a) * out;
                if (RTG.roadDistance(track, x, y) < Math.abs(out) - R - 3 || props.some(function (p) { return Math.hypot(p.x - x, p.y - y) < (PROPS[p.type].r > 6 ? kind.size + PROPS[p.type].size : kind.r + 8); })) continue;
                if (put(type, x, y, s > 0 ? q.a + Math.PI : q.a, 0, 20)) next++;
            }
        }
        // Nothing grows on the road's side of the barriers.
        const beyond = function (x, y) {
            let best = 1e9, at = 0;
            for (let i = 0; i < m; i++) { const d = Math.hypot(line[i].x - x, line[i].y - y); if (d < best) { best = d; at = i; } }
            const q = line[at], side = (x - q.x) * -Math.sin(q.a) + (y - q.y) * Math.cos(q.a) > 0 ? 1 : -1;
            return best - R - (q.turn * side > 0 ? 44 : wide[side][at] + 12);
        };
        let total = 0;
        for (const s of look.scatter) total += s[1];
        for (let i = 0; i < track.w * track.h * look.density; i++) {
            let pick = rnd() * total, k = 0;
            while (pick >= look.scatter[k][1]) pick -= look.scatter[k++][1];
            const x = rnd() * width, y = rnd() * height, type = look.scatter[k][0];
            if (beyond(x, y) > PROPS[type].r) put(type, x, y, 0);
        }
        props.sort(function (p, q) { return p.y - q.y || p.x - q.x; });
    }

    // ------------------------------------------------------------------ building a track

    function build(index) {
        const layout = LAYOUTS[index];
        const classId = RTG.classOf(index);
        const look = PLACES[layout.place] || THEMES[classId];
        const R = look.roadHalf;

        const main = walk(layout.main, 0, 0, '');
        // The last step closes the loop on the finish tile; turn it round so that this tile comes first.
        const finish = main.tiles.pop();
        if (finish.c !== 0 || finish.r !== 0) throw new Error(layout.name + ' does not close: ' + finish.c + ',' + finish.r);
        const route = [finish].concat(main.tiles);

        let side = null, from = -1, to = -1;
        if (layout.joker) {
            from = main.mark;
            side = walk(layout.joker, route[from].c, route[from].r, '');
            const end = side.tiles.pop();
            to = route.findIndex(function (t) { return t.c === end.c && t.r === end.r; });
            if (to <= from) throw new Error(layout.name + ': the joker does not rejoin');
        }

        // Shift everything so that one free tile (or `margin`) surrounds the circuit.
        const all = side ? route.concat(side.tiles) : route;
        const left = Math.min.apply(null, all.map(function (t) { return t.c; })) - (layout.margin || 1);
        const top = Math.min.apply(null, all.map(function (t) { return t.r; })) - (layout.margin || 1);
        for (const t of all) {
            t.c -= left;
            t.r -= top;
        }
        const w = Math.max.apply(null, all.map(function (t) { return t.c; })) + 1 + (layout.margin || 1);
        const h = Math.max.apply(null, all.map(function (t) { return t.r; })) + 1 + (layout.margin || 1);

        const grid = new Array(w * h).fill(null);
        const crossings = [];
        let arena = null;
        // A tile's facts are written into its own cell, because a crossing holds two tiles in one place.
        const lay = function (tiles, role) {
            tiles.forEach(function (t, index) {
                const at = t.r * w + t.c, other = grid[at];
                t.cell = { surface: t.surface, dirs: 0, role, level: t.level };
                for (const key of ['ramp', 'rise', 'rail', 'tunnel', 'gap']) if (t[key]) t.cell[key] = t[key];
                t.where = { joker: role === 'joker', index };
                if (!other) {
                    grid[at] = t.cell;
                    t.cell.first = t;
                    return;
                }
                if (layout.arena && !arena && !other.level && !t.level && !other.rail && !t.rail && role === 'main') {
                    t.cell = other;
                    other.role = 'cross';
                    arena = { x: (t.c + 0.5) * T, y: (t.r + 0.5) * T, r: layout.arena, surface: other.surface, dirs: 0, level: 0, role: 'arena', nodes: [other.first.where.index, index] };
                    return;
                }
                if (other.over || other.level === t.level || other.ramp || t.ramp) {
                    throw new Error(layout.name + ' crosses itself at ' + t.c + ',' + t.r);
                }
                const low = t.level ? other.first : t, high = t.level ? t : other.first;
                low.cell.over = high.cell;
                grid[at] = low.cell;
                crossings.push({ c: t.c, r: t.r, under: low.where, over: high.where });
            });
        };
        const connect = function (a, b) {
            const d = sideBetween(a, b);
            a.cell.dirs |= d;
            b.cell.dirs |= opposite(d);
        };
        const n = route.length;
        lay(route, 'main');
        for (let i = 0; i < n; i++) connect(route[i], route[(i + 1) % n]);
        if (arena && arena.nodes.some(function (i) { const a = route[i - 1], b = route[(i + 1) % n]; return a.c !== b.c && a.r !== b.r; })) throw new Error(layout.name + ' crosses itself in a bend');
        let jokerRoute = null;
        if (side) {
            lay(side.tiles, 'joker');
            jokerRoute = [route[from]].concat(side.tiles, [route[to]]);
            for (let i = 1; i < jokerRoute.length; i++) connect(jokerRoute[i - 1], jokerRoute[i]);
            route[from].cell.role = 'junction';
            route[to].cell.role = 'junction';
        }
        for (const t of all) delete t.cell.first;

        // Long bends: the longest that fits, with straight ordinary road on both sides. The grid stays on the straight.
        if (layout.wide) {
            const plainRoad = function (t) { return !t.arc && !t.ramp && !t.level && !t.rail && !t.cell.over && t.cell.role === 'main'; };
            const step = function (i) { const a = route[(i + n) % n], b = route[(i + n - 1) % n]; return [a.c - b.c, a.r - b.r]; };
            for (let k = layout.wide; k > 1; k--) {
                let corner = 0;
                for (let i = 0; i < n; i++) {
                    const [ix, iy] = step(i), [ox, oy] = step(i + 1);
                    if (ix === ox && iy === oy) continue;
                    if (k > ((layout.tight || {})[++corner] || 9) || route[i].arc) continue;
                    let fits = i - k + 1 > 0 && i + k - 1 < n - 2;
                    for (let j = 1 - k; j < k && fits; j++) {
                        const t = route[i + j], a = step(i + j), b = step(i + j + 1);
                        fits = plainRoad(t) && (!j || (a[0] === b[0] && a[1] === b[1]));
                    }
                    if (!fits) continue;
                    const arc = { x: (route[i].c + 0.5 + (ox - ix) * (k - 0.5)) * T, y: (route[i].r + 0.5 + (oy - iy) * (k - 0.5)) * T, rad: (k - 0.5) * T,
                        ix, iy, ox, oy, m: 2 * k - 1, first: i + 1 - k, right: ix * oy - iy * ox > 0 };
                    const fill = [];
                    for (let a = 0; a < k; a++) for (let b = 0; b < k; b++) { // a tiles back along the way in, b tiles on along the way out
                        if (!a || !b) continue;
                        const near = Math.hypot(k - 1 - a, k - 1 - b) * T, far = Math.hypot(k - a, k - b) * T;
                        if (near < arc.rad + R && far > arc.rad - R) fill.push((route[i].r - iy * a + oy * b) * w + route[i].c - ix * a + ox * b);
                    }
                    if (fill.some(function (at) { return grid[at]; })) continue;
                    for (let j = 1 - k; j < k; j++) Object.assign(route[i + j], { arc, part: j + k - 1 }).cell.arc = arc;
                    for (const at of fill) grid[at] = { surface: route[i].surface, dirs: 0, role: 'main', level: 0, arc, fill: true };
                }
            }
        }

        // Things on the road.
        const hazards = [], cash = [];
        const place = function (item, prev, tile, next) {
            const turn = (tile.c - prev.c) * (next.r - tile.r) - (tile.r - prev.r) * (next.c - tile.c);
            const edge = R - 11;
            const lateral = { '': 0, '+': R * 0.42, '++': edge, '-': -R * 0.42, '--': -edge, '!': -turn * edge }[item.place];
            const p = tile.arc ? arcPoint(tile.arc, (tile.part + 0.5) / tile.arc.m, lateral) : lanePoint(prev, tile, next, lateral);
            if (item.kind === '$') cash.push({ x: Math.round(p.x), y: Math.round(p.y), level: tile.level });
            else hazards.push({ type: HAZARDS[item.kind][0], x: Math.round(p.x), y: Math.round(p.y), r: HAZARDS[item.kind][1], a: p.a, level: tile.level });
        };
        for (const item of main.items) {
            const i = (item.at + 1) % n;
            place(item, route[(i + n - 1) % n], route[i], route[(i + 1) % n]);
        }
        for (const item of side ? side.items : []) {
            place(item, jokerRoute[item.at], jokerRoute[item.at + 1], jokerRoute[item.at + 2]);
        }

        // Grid: two staggered columns, 24 px between rows, so 48 px between cars in the same column.
        const fx = route[1].c - route[0].c, fy = route[1].r - route[0].r;
        const angle = Math.atan2(fy, fx);
        const slots = [];
        for (let i = 0; i < RTG.fieldSize(classId); i++) {
            const back = 28 + i * 24;
            const across = (i % 2 ? 1 : -1) * R * 0.45;
            slots.push({
                x: (route[0].c + 0.5) * T - fx * back - fy * across,
                y: (route[0].r + 0.5) * T - fy * back + fx * across,
                a: angle
            });
        }

        const plain = function (t) {
            const tile = { c: t.c, r: t.r, level: t.level };
            for (const key of ['ramp', 'rise', 'rail', 'tunnel', 'gap', 'arc', 'part']) if (t[key]) tile[key] = t[key];
            if (t.arc) tile.part = t.part;
            return tile;
        };
        const track = {
            index, name: layout.name, classId, theme: look.theme, scene: look.scene || null, w, h, laps: layout.laps,
            path: route.map(plain),
            joker: side ? { from, to, path: side.tiles.map(plain) } : null,
            grid, crossings, arena, roadHalf: R, rough: look.rough, time: layout.time || null,
            start: { index: 0, angle },
            slots, props: [], hazards, cash,
            night: !!layout.night, time: null, // filled in by RTG.getTrack(raceIndex, seed); time: a daylight of TIMES in racelight.js
            darkNight: !!layout.night || look.theme === 'alpine', // which night it is when it is night: the darkest one, or dusk and moon
            weather: layout.weather || null,
            careful: layout.careful || [],
            lesson: layout.lesson || null, // go-karts: what this track teaches, see racegl.js and screens.js
            train: layout.train ? railway(layout, route, grid, w, h, left) : null
        };
        (look.circuit ? decorateCircuit : decorate)(track, look, layout.extras);
        return track;
    }

    // The railway line of a layout: where it crosses the road, checked against the rules at the top of this file.
    function railway(layout, route, grid, w, h, left) {
        const c = layout.train.c - left, crossings = [];
        route.forEach(function (t, i) {
            if (t.c !== c || t.level) return;
            const cell = t.cell;
            if (t.arc || t.ramp || t.rail || cell.over || cell.dirs !== (E | W)) throw new Error(layout.name + ': the railway needs a straight road at ' + t.c + ',' + t.r);
            const mid = RTG.tileCenter(t.c, t.r);
            crossings.push({ node: i, x: mid.x, y: mid.y, dx: t.c - route[i - 1].c });
        });
        for (let r = 0; r < h; r++) {
            const cell = grid[r * w + c];
            if (cell && !cell.level && !crossings.some(function (q) { return Math.floor(q.y / T) === r; })) throw new Error(layout.name + ': something stands on the railway');
        }
        return { x: (c + 0.5) * T, hw: 15, gauge: 16, speed: layout.train.speed, length: layout.train.length, top: 0, bottom: h * T, crossings };
    }

    // ------------------------------------------------------------------ day or night

    // Only the look, never the rules. The same seed always gives the same answer. Classes 0-3: one or two nights in
    // each championship, and the very first race by day. Classes 4-6: one night. From F3 (class 7) every race is by
    // day, except the last one of all, which is always at night. `night: true` in a layout means always.
    const EARLY = 4, FORMULA = 7, SUNNY = ['day', 'longday', 'gold'], CLOUDY = 0.2, WET = { rain: 'rainday', snow: 'snowday', dust: 'dustday' };
    RTG.dayPlan = function (raceIndex, seed) {
        const classId = RTG.classOf(raceIndex), first = RTG.firstRace(classId);
        if (RTG.isKart(classId)) return { night: false, time: 'highsun' }; // always the brightest hour of the day
        const rnd = seeded(((seed | 0) * 7919 + classId * 104729 + 17) >>> 0);
        for (let i = 0; i < 5; i++) rnd(); // neighbouring seeds start alike
        const shuffled = function (list) {
            list = list.slice();
            for (let i = list.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [list[i], list[j]] = [list[j], list[i]]; }
            return list;
        };
        const always = i => !!LAYOUTS[i].night, nights = [0, 1, 2].filter(i => always(first + i)), storm = rnd() < 0.4,
            free = [0, 1, 2].filter(i => !always(first + i) && first + i > 0 && (storm || LAYOUTS[first + i].weather !== 'rain')); // night and rain together are something special
        let wanted = Math.min(rnd() < 0.5 ? 1 : 2, Math.max(1, free.length - 1)); // at least one of the races it could be stays in daylight
        if (classId >= EARLY) wanted = classId < FORMULA ? 1 : 0;
        nights.push(...shuffled(free).slice(0, Math.max(0, wanted - nights.length)));
        const sky = shuffled(SUNNY); // mostly sun; with the rain, snow and dust of the layouts about a third of the days is grey
        if (rnd() < CLOUDY) sky[Math.floor(rnd() * 3)] = 'overcast';
        const light = sky[raceIndex - first], night = nights.includes(raceIndex - first);
        const layout = LAYOUTS[raceIndex], weather = layout.dry && rnd() < layout.dry ? null : layout.weather || null;
        return { night, time: night ? null : WET[weather] || light, weather };
    };

    const cache = [], lit = {};

    RTG.TRACK_COUNT = LAYOUTS.length;
    RTG.tileCenter = function (c, r) { return { x: (c + 0.5) * T, y: (r + 0.5) * T }; };
    // With a seed: the track in the light of RTG.dayPlan. Every light has an object of its own, so nothing leaks into another race.
    RTG.getTrack = function (raceIndex, seed) {
        const track = cache[raceIndex] || (cache[raceIndex] = build(raceIndex));
        if (seed === undefined) return track;
        const plan = RTG.dayPlan(raceIndex, seed), key = raceIndex + (plan.time || 'night') + (plan.weather || '');
        return lit[key] || (lit[key] = Object.assign({}, track, plan));
    };
    RTG.surfaceAt = surfaceAt;
    RTG.roadDistance = roadDistance;
    RTG.track = { arcPoint, arcDistance: toArc, tileAt, heightAt, levelAt, nodeLevel, meets };
})(typeof window !== 'undefined' ? window : globalThis);
