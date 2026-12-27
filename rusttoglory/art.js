// RUST TO GLORY - art.js: every picture in the game. People and painted rooms come from pics.js; the rest is generated here.
//
// How it works: generated art uses no canvas paths, because their smoothed edges would break the pixel look.
// All art is written into small pixel buffers (class Buf) and only then copied to canvases.
//   * Relief: a height map plus a material map, lit from the top left. Cars, props, trophies and the logo use it.
//   * Ramps: every material is a short list of 12-bit colours (#rgb) from dark to light. Shading picks an
//     entry, with an ordered 4x4 dither between neighbours where a surface is big enough to need it.
// Everything is made on first use and cached, so init() costs nothing noticeable.
(function (root) {
    'use strict';
    const RTG = root.RTG = root.RTG || {};
    const art = RTG.art = RTG.art || {};

    // ------------------------------------------------------------------ colour

    /** '#rgb' or '#rrggbb' -> 0xRRGGBB, snapped to the Amiga's 4096 colours. */
    function hex(text) {
        if (typeof text === 'number') return text;
        let s = String(text || '#fff').replace('#', '');
        if (s.length < 6) s = s[0] + s[0] + s[1] + s[1] + s[2] + s[2];
        const n = parseInt(s.slice(0, 6), 16);
        return Number.isNaN(n) ? 0xffffff : snap(n);
    }

    function snap(n) {
        const f = (v) => Math.round((v & 255) / 17) * 17;
        return f(n >> 16) << 16 | f(n >> 8) << 8 | f(n);
    }

    function rgb(r, g, b) {
        const f = (v) => Math.max(0, Math.min(15, Math.round(v / 17))) * 17;
        return f(r) << 16 | f(g) << 8 | f(b);
    }

    function mix(a, b, t) {
        const m = (s) => (a >> s & 255) + ((b >> s & 255) - (a >> s & 255)) * t;
        return rgb(m(16), m(8), m(0));
    }

    /** 'a b c' (short hex words, dark to light) -> array of colours. */
    const ramps = new Map();
    /** '#123 #456' -> colours, dark to light. Remembered, because drawing code asks for the same ramp at every pixel. */
    const ramp = (words) => {
        let r = ramps.get(words);
        if (!r) ramps.set(words, r = words.split(' ').map(hex));
        return r;
    };

    /** Seven-step paint ramp from one colour: shadows drift to blue, highlights to warm white. */
    function paintRamp(main, dark, light) {
        const m = hex(main);
        const d = dark ? hex(dark) : mix(m, 0x111133, 0.5);
        const l = light ? hex(light) : mix(m, 0xffffee, 0.45);
        return [mix(d, 0x110022, 0.6), mix(d, 0x110022, 0.2), mix(d, m, 0.45), m, mix(m, l, 0.55), mix(l, 0xffffff, 0.25), mix(l, 0xffffff, 0.75)];
    }

    const R = {
        steel: ramp('#112 #223 #445 #667 #889 #aab #cdd #fff'),
        gun: ramp('#112 #223 #334 #445 #556 #778 #99a'),
        rubber: ramp('#111 #111 #222 #333 #445 #667'),
        glass: ramp('#012 #123 #245 #368 #59b #9df #fff'),
        rust: ramp('#200 #410 #620 #842 #a63 #c84 #ea6'),
        gold: ramp('#310 #630 #950 #c80 #fb2 #fe6 #ffd'),
        silver: ramp('#223 #445 #778 #99a #bbc #def #fff'),
        bronze: ramp('#200 #420 #731 #a52 #c74 #ea7 #fdb'),
        wood: ramp('#210 #421 #632 #853 #a74 #c96 #eb8'),
        white: ramp('#446 #668 #99a #ccd #eee #fff #fff'),
        red: ramp('#300 #500 #800 #c11 #e32 #f76 #fcb'),
        yellow: ramp('#420 #740 #b70 #fb0 #fd3 #fe8 #ffd'),
        blue: ramp('#003 #015 #028 #14c #37e #7af #cef'),
        orange: ramp('#310 #610 #a30 #e60 #f92 #fc6 #fea'),
        leaf: ramp('#021 #031 #142 #253 #373 #594 #8b5'),
        pine: ramp('#011 #022 #032 #143 #254 #475 #7a7'),
        snow: ramp('#346 #568 #79b #9bd #bde #def #fff'),
        skin: ramp('#421 #742 #a64 #d96 #fb8 #fdb #fed')
    };

    const INK = 0x111122; // outlines

    // Ordered dither thresholds, centred on zero.
    const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16 - 0.5);

    /** Colour for brightness v (0..1) on a ramp; amount = dither strength (0 none, 1 full). */
    function pick(rmp, v, x, y, amount) {
        const n = rmp.length - 1;
        const i = Math.round(v * n + BAYER[(y & 3) << 2 | x & 3] * amount);
        return rmp[i < 0 ? 0 : i > n ? n : i];
    }

    // ------------------------------------------------------------------ repeatable randomness

    /** Small seeded generator (mulberry32). */
    function rng(seed) {
        let s = seed >>> 0;
        return () => {
            s = s + 0x6D2B79F5 >>> 0;
            let t = Math.imul(s ^ s >>> 15, 1 | s);
            t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
            return ((t ^ t >>> 14) >>> 0) / 4294967296;
        };
    }

    function hash(x, y, k) {
        let h = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(k | 0, 1274126177);
        h = Math.imul(h ^ h >>> 13, 1274126177);
        return ((h ^ h >>> 16) >>> 0) / 4294967296;
    }

    // ------------------------------------------------------------------ pixel buffer

    function makeCanvas(w, h) {
        const c = document.createElement('canvas');
        c.width = w;
        c.height = h;
        return c;
    }

    /** A canvas whose pixels are read back. It stays in ordinary memory: reading from the graphics card stops the page until the card has caught up, for half a second at the start. */
    function readable(w, h) {
        const c = makeCanvas(w, h);
        c.getContext('2d', { willReadFrequently: true });
        return c;
    }

    /** The same picture where the graphics card can draw it every frame. */
    function plain(img) {
        const c = makeCanvas(img.width, img.height);
        c.getContext('2d').drawImage(img, 0, 0);
        if (img.hd) c.hd = img.hd;
        return c;
    }

    class Buf {
        constructor(w, h) {
            this.w = w;
            this.h = h;
            this.d = new Int32Array(w * h).fill(-1); // -1 = transparent, otherwise 0xRRGGBB
            this.shade = null; // optional translucent shadow mask
        }

        set(x, y, c) {
            x |= 0;
            y |= 0;
            if (x >= 0 && y >= 0 && x < this.w && y < this.h) this.d[y * this.w + x] = c;
        }

        get(x, y) {
            return x >= 0 && y >= 0 && x < this.w && y < this.h ? this.d[y * this.w + x] : -1;
        }

        rect(x, y, w, h, c) {
            for (let j = Math.max(0, y | 0); j < Math.min(this.h, y + h); j++) {
                for (let i = Math.max(0, x | 0); i < Math.min(this.w, x + w); i++) this.d[j * this.w + i] = c;
            }
        }

        /** Rectangle shaded from v0 (top) to v1 (bottom) along a ramp, dithered. */
        grad(x, y, w, h, rmp, v0, v1, amount = 1) {
            for (let j = 0; j < h; j++) {
                const v = v0 + (v1 - v0) * (h > 1 ? j / (h - 1) : 0);
                for (let i = 0; i < w; i++) this.set(x + i, y + j, pick(rmp, v, x + i, y + j, amount));
            }
        }

        /** Raised (or sunken) metal-style box: light top/left edge, dark bottom/right edge. */
        box(x, y, w, h, face, lit, dark) {
            this.rect(x, y, w, h, face);
            this.rect(x, y, w, 1, lit);
            this.rect(x, y, 1, h, lit);
            this.rect(x, y + h - 1, w, 1, dark);
            this.rect(x + w - 1, y, 1, h, dark);
        }

        line(x0, y0, x1, y1, c, thick = 1) {
            x0 = Math.round(x0); y0 = Math.round(y0); x1 = Math.round(x1); y1 = Math.round(y1);
            const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0);
            const sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
            let err = dx + dy;
            for (;;) {
                if (thick === 1) this.set(x0, y0, c);
                else this.rect(x0 - (thick >> 1), y0 - (thick >> 1), thick, thick, c);
                if (x0 === x1 && y0 === y1) break;
                const e2 = err * 2;
                if (e2 >= dy) { err += dy; x0 += sx; }
                if (e2 <= dx) { err += dx; y0 += sy; }
            }
        }

        /** Fill where fn(x, y) returns a colour (>= 0) inside the given box. */
        plot(x, y, w, h, fn) {
            for (let j = Math.max(0, y | 0); j < Math.min(this.h, y + h); j++) {
                for (let i = Math.max(0, x | 0); i < Math.min(this.w, x + w); i++) {
                    const c = fn(i, j);
                    if (c >= 0) this.d[j * this.w + i] = c;
                }
            }
        }

        disc(cx, cy, r, c) {
            this.plot(cx - r - 1, cy - r - 1, 2 * r + 3, 2 * r + 3, (x, y) => Math.hypot(x + 0.5 - cx, y + 0.5 - cy) <= r ? c : -1);
        }

        /** Shaded ball, lit from the top left. */
        ball(cx, cy, r, rmp, amount = 0.6) {
            this.plot(cx - r - 1, cy - r - 1, 2 * r + 3, 2 * r + 3, (x, y) => {
                const dx = (x + 0.5 - cx) / r, dy = (y + 0.5 - cy) / r, q = dx * dx + dy * dy;
                if (q > 1) return -1;
                return pick(rmp, 0.45 - 0.42 * (dx + dy) - 0.12 * q, x, y, amount);
            });
        }

        /** Filled polygon; paint = colour or fn(x, y) -> colour. */
        poly(pts, paint) {
            const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
            const x0 = Math.floor(Math.min(...xs)), y0 = Math.floor(Math.min(...ys));
            const fn = typeof paint === 'function' ? paint : () => paint;
            this.plot(x0, y0, Math.ceil(Math.max(...xs)) - x0 + 1, Math.ceil(Math.max(...ys)) - y0 + 1,
                (x, y) => inside(pts, x + 0.5, y + 0.5) ? fn(x, y) : -1);
        }

        /** One-pixel outline around everything drawn so far. */
        outline(c, diagonal) {
            const src = this.d.slice(), w = this.w;
            const on = (x, y) => x >= 0 && y >= 0 && x < w && y < this.h && src[y * w + x] >= 0;
            for (let y = 0; y < this.h; y++) {
                for (let x = 0; x < w; x++) {
                    if (src[y * w + x] >= 0) continue;
                    if (on(x - 1, y) || on(x + 1, y) || on(x, y - 1) || on(x, y + 1)
                        || diagonal && (on(x - 1, y - 1) || on(x + 1, y - 1) || on(x - 1, y + 1) || on(x + 1, y + 1))) this.d[y * w + x] = c;
                }
            }
            return this;
        }

        /** Translucent cast shadow of the current picture, falling to the lower right. */
        cast(len, alpha = 100) {
            const mask = new Uint8Array(this.w * this.h);
            for (let y = 0; y < this.h; y++) {
                for (let x = 0; x < this.w; x++) {
                    if (this.d[y * this.w + x] < 0) continue;
                    for (let k = 1; k <= len; k++) {
                        if (x + k < this.w && y + k < this.h) mask[(y + k) * this.w + x + k] = alpha;
                    }
                }
            }
            this.shade = mask;
            return this;
        }

        blit(src, dx, dy, map) {
            for (let y = 0; y < src.h; y++) {
                for (let x = 0; x < src.w; x++) {
                    const c = src.d[y * src.w + x];
                    if (c >= 0) this.set(dx + x, dy + y, map ? map(c, x, y) : c);
                }
            }
        }

        canvas() {
            const out = makeCanvas(this.w, this.h);
            const ctx = out.getContext('2d');
            const img = ctx.createImageData(this.w, this.h);
            const px = new Uint32Array(img.data.buffer);
            for (let i = 0; i < this.d.length; i++) {
                const c = this.d[i];
                if (c >= 0) px[i] = 0xff000000 | (c & 255) << 16 | c & 0xff00 | c >> 16;
                else if (this.shade && this.shade[i]) px[i] = this.shade[i] << 24 | 0x100000;
            }
            ctx.putImageData(img, 0, 0);
            return out;
        }
    }

    function inside(pts, x, y) {
        let hit = false;
        for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
            const a = pts[i], b = pts[j];
            if ((a[1] > y) !== (b[1] > y) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) hit = !hit;
        }
        return hit;
    }

    // ------------------------------------------------------------------ shapes as signed distances (negative = inside)

    const S = {
        /** Rounded rectangle. */
        rr(x0, y0, x1, y1, r = 0) {
            const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, hx = (x1 - x0) / 2 - r, hy = (y1 - y0) / 2 - r;
            return {
                box: [x0, y0, x1, y1],
                d(x, y) {
                    const qx = Math.abs(x - cx) - hx, qy = Math.abs(y - cy) - hy;
                    const ox = qx > 0 ? qx : 0, oy = qy > 0 ? qy : 0;
                    return Math.sqrt(ox * ox + oy * oy) + Math.min(Math.max(qx, qy), 0) - r;
                }
            };
        },
        circ(cx, cy, rad) {
            return { box: [cx - rad, cy - rad, cx + rad, cy + rad], d: (x, y) => Math.hypot(x - cx, y - cy) - rad };
        },
        ring(cx, cy, rad, half) {
            const o = rad + half;
            return { box: [cx - o, cy - o, cx + o, cy + o], d: (x, y) => Math.abs(Math.hypot(x - cx, y - cy) - rad) - half };
        },
        /** Thick line segment. */
        seg(ax, ay, bx, by, half) {
            const dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy || 1;
            return {
                box: [Math.min(ax, bx) - half, Math.min(ay, by) - half, Math.max(ax, bx) + half, Math.max(ay, by) + half],
                d(x, y) {
                    let t = ((x - ax) * dx + (y - ay) * dy) / len2;
                    t = t < 0 ? 0 : t > 1 ? 1 : t;
                    return Math.hypot(x - ax - dx * t, y - ay - dy * t) - half;
                }
            };
        },
        poly(pts) {
            const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
            return {
                box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)],
                d(x, y) {
                    let best = 1e9;
                    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
                        const ax = pts[j][0], ay = pts[j][1], dx = pts[i][0] - ax, dy = pts[i][1] - ay;
                        let t = ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1);
                        t = t < 0 ? 0 : t > 1 ? 1 : t;
                        const ex = x - ax - dx * t, ey = y - ay - dy * t, q = ex * ex + ey * ey;
                        if (q < best) best = q;
                    }
                    best = Math.sqrt(best);
                    return inside(pts, x, y) ? -best : best;
                }
            };
        },
        /** Half-outline given for y >= 0 (front to back), mirrored across the x axis. */
        sym(half) {
            return S.poly(half.concat(half.slice().reverse().filter((p) => p[1] !== 0).map((p) => [p[0], -p[1]])));
        }
    };

    // ------------------------------------------------------------------ relief: height + material, lit from the top left

    const LX = -0.6, LY = -0.8;

    class Relief {
        /** w x h in picture pixels, res = cells per pixel, (ox, oy) = where the model's origin sits. */
        constructor(w, h, res, ox, oy) {
            this.w = w; this.h = h; this.res = res; this.ox = ox; this.oy = oy;
            this.gw = w * res; this.gh = h * res;
            this.z = new Float32Array(this.gw * this.gh);
            this.m = new Uint8Array(this.gw * this.gh);
            this.mats = [null];
        }

        mat(rmp, opts) {
            this.mats.push(Object.assign({ ramp: rmp, k: 1, base: 0.5, weight: 1 }, opts));
            return this.mats.length - 1;
        }

        each(shape, fn) {
            const b = shape.box, q = this.res;
            const x0 = Math.max(0, Math.floor((b[0] + this.ox) * q)), x1 = Math.min(this.gw - 1, Math.ceil((b[2] + this.ox) * q));
            const y0 = Math.max(0, Math.floor((b[1] + this.oy) * q)), y1 = Math.min(this.gh - 1, Math.ceil((b[3] + this.oy) * q));
            for (let gy = y0; gy <= y1; gy++) {
                const y = (gy + 0.5) / q - this.oy;
                for (let gx = x0; gx <= x1; gx++) {
                    const x = (gx + 0.5) / q - this.ox, d = shape.d(x, y);
                    if (d < 0) fn(gy * this.gw + gx, d, x, y);
                }
            }
        }

        /** Solid with a rounded edge: rises from z0 to z1 over `bevel` pixels; bumps = extra height fn(x, y). */
        solid(shape, m, z0, z1, bevel, bumps) {
            this.each(shape, (i, d, x, y) => {
                let t = bevel ? Math.min(1, -d / bevel) : 1;
                t = Math.sqrt(1 - (1 - t) * (1 - t));
                const z = z0 + (z1 - z0) * t + (bumps ? bumps(x, y) : 0);
                if (z >= this.z[i] || !this.m[i]) {
                    this.z[i] = z;
                    this.m[i] = m;
                }
            });
        }

        /** Change the material only. */
        paint(shape, m) {
            this.each(shape, (i) => { if (this.m[i]) this.m[i] = m; });
        }

        /** Push the surface down (vents, seams) or up. */
        dent(shape, dz, m) {
            this.each(shape, (i) => {
                if (!this.m[i]) return;
                this.z[i] += dz;
                if (m) this.m[i] = m;
            });
        }

        cut(shape) {
            this.each(shape, (i) => { this.m[i] = 0; this.z[i] = 0; });
        }

        /** Precompute slopes, in picture pixels, over about one pixel so light reads at final size. */
        slopes() {
            const { gw, gh, z, res } = this, step = Math.max(1, res >> 1);
            this.sx = new Float32Array(gw * gh);
            this.sy = new Float32Array(gw * gh);
            for (let y = 0; y < gh; y++) {
                const ya = Math.max(0, y - step) * gw, yb = Math.min(gh - 1, y + step) * gw;
                for (let x = 0; x < gw; x++) {
                    const i = y * gw + x;
                    if (!this.m[i]) continue;
                    const k = res / (2 * step);
                    this.sx[i] = (z[y * gw + Math.min(gw - 1, x + step)] - z[y * gw + Math.max(0, x - step)]) * k;
                    this.sy[i] = (z[yb + x] - z[ya + x]) * k;
                }
            }
        }

        /** Render turned by angle a into a size x size buffer (or w x h when a is undefined). */
        render(a, size, opts = {}) {
            if (!this.sx) this.slopes();
            const W = size || this.w, H = size || this.h, out = new Buf(W, H);
            const cos = Math.cos(a || 0), sin = Math.sin(a || 0), q = this.res, n = Math.min(4, q);
            const cx = size ? size / 2 : this.ox, cy = size ? size / 2 : this.oy;
            const lx = LX * cos + LY * sin, ly = -LX * sin + LY * cos; // light in model space
            const votes = new Float32Array(this.mats.length), lum = new Float32Array(this.mats.length), cnt = new Float32Array(this.mats.length);
            const reach = Math.hypot(Math.max(this.ox, this.w - this.ox), Math.max(this.oy, this.h - this.oy)) + 1;
            const total = n * n;
            for (let py = 0; py < H; py++) {
                for (let px = 0; px < W; px++) {
                    if (size && Math.hypot(px + 0.5 - cx, py + 0.5 - cy) > reach) continue;
                    votes.fill(0); lum.fill(0); cnt.fill(0);
                    let covered = 0;
                    for (let j = 0; j < n; j++) {
                        const wy = py + (j + 0.5) / n - cy;
                        for (let i = 0; i < n; i++) {
                            const wx = px + (i + 0.5) / n - cx;
                            const gx = ((wx * cos + wy * sin + this.ox) * q) | 0, gy = ((wy * cos - wx * sin + this.oy) * q) | 0;
                            if (gx < 0 || gy < 0 || gx >= this.gw || gy >= this.gh) continue;
                            const k = gy * this.gw + gx, m = this.m[k];
                            if (!m) continue;
                            covered++;
                            const sx = this.sx[k], sy = this.sy[k];
                            votes[m] += this.mats[m].weight;
                            cnt[m]++;
                            lum[m] -= (sx * lx + sy * ly) / Math.sqrt(1 + sx * sx + sy * sy);
                        }
                    }
                    if (covered * 2 < total) continue;
                    let best = 0, bv = 0;
                    for (let m = 1; m < votes.length; m++) if (votes[m] > bv) { bv = votes[m]; best = m; }
                    const mat = this.mats[best];
                    // Shadows bite harder than highlights, so sunlit sides keep their paint colour.
                    const l = lum[best] / cnt[best] * mat.k;
                    const v = mat.base + (l > 0 ? l * 0.62 : l * 1.05);
                    out.d[py * W + px] = pick(mat.ramp, v, px, py, mat.dither === undefined ? opts.dither || 0 : mat.dither);
                }
            }
            if (opts.outline !== undefined) out.outline(opts.outline);
            return out;
        }
    }

    const cache = new Map();
    /** Return the cached value for key, or make it. */
    function memo(key, make) {
        let v = cache.get(key);
        if (v === undefined) {
            v = make();
            cache.set(key, v);
        }
        return v;
    }

    // ------------------------------------------------------------------ fonts
    //
    // Small: 5x7 bitmaps, one base-32 digit per row (bit 4 = left column). An eighth row is a descender.
    // A '^' prefix lifts the glyph two rows for ring and dots on capitals, a '\'' prefix one row.

    const SMALL = {
        A: 'ehhvhhh', B: 'uhhuhhu', C: 'ehggghe', D: 'uhhhhhu', E: 'vgguggv', F: 'vggu ggg', G: 'ehgnhhf', H: 'hhhvhhh', I: 'e44444e', J: '72222ic',
        K: 'hikokih', L: 'ggggggv', M: 'hrllhhh', N: 'hhpljhh', O: 'ehhhhhe', P: 'uhhuggg', Q: 'ehhhlid', R: 'uhhukih', S: 'fgge11u', T: 'v444444',
        U: 'hhhhhhe', V: 'hhhhha4', W: 'hhhllla', X: 'hha4ahh', Y: 'hhha444', Z: 'v1248gv',
        a: '00e1fhf', b: 'ggmphhu', c: '00eggge', d: '11djhhf', e: '00ehvge', f: '698s888', g: '00fhhf1e', h: 'ggmphhh', i: '40c444e', j: '206222ic',
        k: 'ggikoki', l: 'c44444e', m: '00qllhh', n: '00mphhh', o: '00ehhhe', p: '00uhhugg', q: '00djhf11', r: '00mpggg', s: '00fge1u', t: '88s8896',
        u: '00hhhjd', v: '00hhha4', w: '00hhlla', x: '00ha4ah', y: '00hhhf1e', z: '00v248v',
        0: 'ehjlphe', 1: '4c4444e', 2: 'eh1248v', 3: 'v2421he', 4: '26aiv22', 5: 'vgu11he', 6: '68guhhe', 7: 'v124888', 8: 'ehhehhe', 9: 'ehhf12c',
        '.': '00000cc', ',': '00000c48', ':': '0cc0cc0', ';': '0cc0c48', '!': '4444404', '?': 'eh12404', '\'': 'c480000', '"': 'aa00000', '(': '2488842',
        ')': '8422248', '+': '044v440', '-': '000v000', '=': '00v0v00', '/': '01248g0', '\\': '0g84210', '*': '04lel40', '%': 'op248j3', '&': 'cik8lid',
        '#': 'aavavaa', '$': '4fke5u4', '@': 'eh1dlle', '<': '248g842', '>': '8421248', '[': 'e88888e', ']': 'e22222e', '{': '644c446', '}': 'c44644c',
        _: '000000v', '|': '4444444', '^': '4ah0000', '~': '008l200', '`': '8420000',
        '\u00c5': '^4aehhvhhh', '\u00c4': '^a0ehhvhhh', '\u00d6': '^a0ehhhhhe', '\u00dc': '^a0hhhhhhe', '\u00c9': '^24vggnggv', '\u00e5': '\'4a4e1fhf', '\u00e4': 'a0e1fhf', '\u00f6': 'a0ehhhe', '\u00fc': 'a0hhhjd', '\u00e9': '24ehvge',
        '\u25b6': '8cefec8', '\u25c0': '26eue62', '\u25b2': '044eev0', '\u25bc': '0vee440', '\u2192': '042v240', '\u2190': '048v840', '\u2191': '4el4444',
        '\u2193': '4444le4', '\u00d7': '0ha4ah0', '\u00b7': '0004000', '\u2022': '00eee00', '\u2605': '44veah0', '\u2713': '012k800', '\u20ac': '78u8u87', '\u00b0': '4a40000',
        '\u2665': '0avve40', '\u2026': '000000l'
    };
    const ALIAS = { '\u2013': '-', '\u2014': '-', '\u2019': '\'', '\u2018': '\'', '\u201c': '"', '\u201d': '"', '\u25ba': '\u25b6', '\u25c4': '\u25c0', '\u00a0': ' ', '\u2212': '-', 'x\u0338': 'x' };

    // Big: 9x11 armour-plate capitals with cut corners. Read each band downwards; cells are ten columns wide.
    const BIG_BANDS = [
        ['ABCDEFGH', `
.#######. ########. .######## #######.. ######### ######### .######## ###...###
######### ######### ######### ########. ######### ######### ######### ###...###
###...### ###...### ###...... ###..#### ###...... ###...... ###...... ###...###
###...### ###...### ###...... ###...### ###...... ###...... ###...... ###...###
###...### ########. ###...... ###...### #######.. #######.. ###.##### #########
######### ########. ###...... ###...### #######.. #######.. ###.##### #########
######### ###...### ###...... ###...### ###...... ###...... ###...### ###...###
###...### ###...### ###...... ###...### ###...... ###...... ###...### ###...###
###...### ###...### ###...... ###..#### ###...... ###...... ###...### ###...###
###...### ######### ######### ########. ######### ###...... ######### ###...###
###...### ########. .######## #######.. ######### ###...... .#######. ###...###`],
        ['IJKLMNOP', `
#####.... ....##### ###...### ###...... ###...### ###...### .#######. ########.
#####.... ....##### ###..#### ###...... ####.#### ####..### ######### #########
.###..... ......### ###.####. ###...... ######### #####.### ###...### ###...###
.###..... ......### #######.. ###...... ######### ######### ###...### ###...###
.###..... ......### ######... ###...... ###.#.### ######### ###...### ###...###
.###..... ......### ######... ###...... ###.#.### ###.##### ###...### #########
.###..... ......### #######.. ###...... ###...### ###..#### ###...### ########.
.###..... ###...### ###.####. ###...... ###...### ###...### ###...### ###......
.###..... ###...### ###..#### ###...... ###...### ###...### ###...### ###......
#####.... ######### ###...### ######### ###...### ###...### ######### ###......
#####.... .#######. ###...### ######### ###...### ###...### .#######. ###......`],
        ['QRSTUVWX', `
.#######. ########. .######## ######### ###...### ###...### ###...### ###...###
######### ######### ######### ######### ###...### ###...### ###...### ###...###
###...### ###...### ###...... ...###... ###...### ###...### ###...### ####.####
###...### ###...### ###...... ...###... ###...### ###...### ###...### .#######.
###...### ###...### ########. ...###... ###...### ###...### ###...### ..#####..
###...### ########. ######### ...###... ###...### ###...### ###.#.### ..#####..
###...### ########. .######## ...###... ###...### ####.#### ###.#.### ..#####..
###.#.### ###.####. ......### ...###... ###...### .#######. ######### .#######.
###.##### ###..#### ......### ...###... ###...### ..#####.. ######### ####.####
######### ###...### ######### ...###... ######### ...###... ####.#### ###...###
.######## ###...### ########. ...###... .#######. ....#.... ###...### ###...###`],
        ['YZ012345', `
###...### ######### .#######. ..####... ########. ########. ###..###. #########
###...### ######### ######### .#####... ######### ######### ###..###. #########
###...### .....#### ###...### .#####... ......### ......### ###..###. ###......
###...### ....####. ###...### ...###... ......### ......### ###..###. ###......
#########  ..####.. ###...### ...###... .######## ..######. ###..###. ########.
.#######. ..####... ###...### ...###... ########. ..######. ######### #########
...###... .####.... ###...### ...###... ###...... ......### ######### ......###
...###... ####..... ###...### ...###... ###...... ......### .....###. ......###
...###... ###...... ###...### ...###... ###...... ......### .....###. ......###
...###... ######### ######### .#######. ######### ######### .....###. #########
...###... ######### .#######. .#######. ######### ########. .....###. ########.`.replace('#########  ..####..', '######### ...####..')],
        ['6789.,:!', `
.######## ######### .#######. .#######. ......... ......... ......... ###......
######### ######### ######### ######### ......... ......... ......... ###......
###...... ......### ###...### ###...### ......... ......... ###...... ###......
###...... ......### ###...### ###...### ......... ......... ###...... ###......
########. .....#### .#######. ######### ......... ......... ###...... ###......
######### ....####. .#######. .######## ......... ......... ......... ###......
###...### ....###.. ###...### ......### ......... ......... ......... ##.......
###...### ...####.. ###...### ......### ......... ......... ###...... .........
###...### ...###... ###...### ......### ###...... ###...... ###...... ###......
######### ...###... ######### ######### ###...... ###...... ###...... ###......
.#######. ...###... .#######. ########. ###...... .##...... ......... ###......`],
        ['?-+/$\'()', `
########. ......... ......... ......### ...###... ###...... ..###.... ###......
######### ......... ......... .....###. .######## ###...... .###..... .###.....
......### ......... ...###... .....###. ######### ##....... ###...... ..###....
......### ......... ...###... ....###.. ###.#.... ......... ###...... ..###....
...###### #######.. ######### ....###.. ########. ......... ###...... ..###....
...#####. #######.. ######### ...###... ######### ......... ###...... ..###....
...###... ......... ######### ...###... .######## ......... ###...... ..###....
......... ......... ...###... ..###.... ....#.### ......... ###...... ..###....
...###... ......... ...###... ..###.... ######### ......... ###...... ..###....
...###... ......... ......... .###..... ########. ......... .###..... .###.....
...###... ......... ......... ###...... ...###... ......... ..###.... ###......`],
        ['&%#*="\u25b6\u2605', `
.######.. ###...### ..##.##.. ......... ......... ###.###.. ##....... ....#....
########. ###..###. ..##.##.. ##..#..## ......... ###.###.. ####..... ....#....
###..###. ###..###. ######### .##.#.##. #######.. ##..##... ######... ...###...
###..###. ....###.. ######### ..#####.. #######.. ......... ########. #########
.#####... ....###.. ..##.##.. ######### ......... ......... ######### #########
.#####.## ...###... ..##.##.. ######### ......... ......... ######### .#######.
######### ..###.... ######### ..#####.. #######.. ......... ########. .#######.
###.####. ..###.... ######### .##.#.##. #######.. ......... ######... .#######.
###..###. .###..### ..##.##.. ##..#..## ......... ......... ####..... ####.####
######### .###..### ..##.##.. ......... ......... ......... ##....... ##.....##
.#####.## ###...### ..##.##.. ......... ......... ......... ......... #.......#`]
    ];

    // Glyph tables: { w: width, top: first row, rows: [bitmask...] } with bit (w - 1 - x).
    const glyphs = { small: {}, big: {} };

    function trimGlyph(rows, w, top, fixed) {
        let lo = 0, hi = w - 1;
        const col = (x) => rows.some((r) => r[x]);
        if (!fixed) {
            while (lo < hi && !col(lo)) lo++;
            while (hi > lo && !col(hi)) hi--;
        }
        return { w: hi - lo + 1, top, rows: rows.map((r) => r.slice(lo, hi + 1)) };
    }

    function buildGlyphs() {
        for (const ch of Object.keys(SMALL)) {
            let code = SMALL[ch].replace(/ /g, ''), top = 0;
            if (code[0] === '^' && code.length > 1) { top = -2; code = code.slice(1); }
            if (code[0] === '\'') { top = -1; code = code.slice(1); }
            const rows = [...code].map((d) => { const v = parseInt(d, 32); return [16, 8, 4, 2, 1].map((b) => (v & b) !== 0); });
            glyphs.small[ch] = trimGlyph(rows, 5, top, ch >= '0' && ch <= '9'); // figures keep one width so clocks stand still
        }
        for (const [chars, picture] of BIG_BANDS) {
            const lines = picture.trim().split('\n');
            [...chars].forEach((ch, n) => {
                const rows = lines.map((l) => [...l.slice(n * 10, n * 10 + 9).padEnd(9, '.')].map((p) => p === '#'));
                glyphs.big[ch] = trimGlyph(rows, 9, 0, ch >= '0' && ch <= '9');
            });
        }
        // Accented capitals in the big font: squeeze a row out of the letter and put the mark on top.
        const mark = (from, to, marks) => {
            const g = glyphs.big[from];
            glyphs.big[to] = { w: 9, top: -3, rows: marks.map((m) => [...m].map((p) => p === '#')).concat(g.rows) };
        };
        mark('A', '\u00c5', ['..#####..', '..##.##..', '..#####..']);
        mark('A', '\u00c4', ['.###.###.', '.###.###.', '.........']);
        mark('O', '\u00d6', ['.###.###.', '.###.###.', '.........']);
        glyphs.ready = true;
    }

    const SPACE = { small: 4, big: 6 };

    function glyphOf(font, ch) {
        if (!glyphs.ready) buildGlyphs();
        const set = glyphs[font];
        ch = ALIAS[ch] || ch;
        if (set[ch]) return set[ch];
        const up = ch.toUpperCase();
        if (set[up]) return set[up];
        const plain = ch.normalize ? ch.normalize('NFD')[0] : '?';
        return set[plain] || set[plain.toUpperCase()] || set['?'];
    }

    // Named metal fills, top to bottom. 'steel' has the horizon line of classic chrome lettering.
    const FILLS = {
        steel: '#fff #eef #cde #9bd #68a #457 #234 #ca8 #eca #fed #fff',
        chrome: '#fff #eef #cde #9bd #68a #457 #234 #ca8 #eca #fed #fff',
        gold: '#ffe #ff9 #fe5 #fc2 #fa0 #d70 #a40 #c60 #e92 #fc5 #fe9',
        silver: '#fff #eef #dde #bbc #99a #778 #556 #778 #99a #bbc #dde',
        bronze: '#fdb #ec9 #da6 #c84 #a62 #841 #620 #841 #a62 #c84 #da6',
        fire: '#ffc #ff6 #fe0 #fc0 #fa0 #f70 #f50 #e30 #c10 #a00 #800',
        ice: '#fff #eff #cff #aef #8df #6be #49d #37b #259 #147 #135',
        copper: '#fdb #fb8 #f96 #e74 #d52 #b41 #930 #b41 #d63 #f96 #fc9',
        rust: '#fc8 #ea5 #d83 #b62 #a41 #830 #620 #410 #630 #952 #c84',
        green: '#efb #cf8 #9e5 #6d3 #3b2 #292 #173 #152 #263 #4a4 #8d6',
        sunset: '#ff8 #fd5 #fb4 #f84 #f55 #e36 #c28 #92a #62a #438 #336'
    };

    /** Rows of colour for a glyph set; index by row from -3 to 8 or 11. */
    function fillFor(font, color, gradient) {
        const n = font === 'big' ? 11 : 7;
        let list;
        if (Array.isArray(gradient)) list = gradient.map(hex);
        else if (typeof gradient === 'string') list = ramp(FILLS[gradient] || FILLS.steel);
        else if (gradient === true) list = color ? shadeRows(hex(color)) : ramp(FILLS.steel);
        else if (gradient === undefined && font === 'big') list = shadeRows(hex(color || '#fff'));
        else list = [hex(color || '#fff')];
        return (y) => list[Math.max(0, Math.min(list.length - 1, Math.round(y / (n - 1) * (list.length - 1))))];
    }

    const shadeRows = (c) => [mix(c, 0xffffff, 0.75), mix(c, 0xffffff, 0.4), mix(c, 0xffffff, 0.15), c, c, mix(c, 0x110022, 0.2), mix(c, 0x110022, 0.38), mix(c, 0x110022, 0.5), mix(c, 0x110022, 0.3), c, mix(c, 0xffffff, 0.2)];

    const atlases = new Map();

    /** Double a glyph with the Scale2x rule: slopes and corners get real pixels, straight edges stay straight. */
    function twiceAsBig(g) {
        const on = (x, y) => y >= 0 && y < g.rows.length && x >= 0 && x < g.w && Boolean(g.rows[y][x]);
        const rows = [];
        for (let y = 0; y < g.rows.length; y++) {
            const upper = [], lower = [];
            for (let x = 0; x < g.w; x++) {
                const p = on(x, y), a = on(x, y - 1), b = on(x + 1, y), c = on(x - 1, y), d = on(x, y + 1);
                upper.push(c === a && c !== d && a !== b ? a : p, a === b && a !== c && b !== d ? b : p);
                lower.push(d === c && d !== b && c !== a ? c : p, b === d && b !== a && d !== c ? d : p);
            }
            rows.push(upper, lower);
        }
        return { w: g.w * 2, top: g.top * 2, rows };
    }

    /** One drawn glyph canvas for a style. PAD pixels of margin hold outline and shadow. */
    const PAD = 2;
    function glyphImage(style, font, ch, o, twice) {
        const PAD = twice ? 4 : 2;
        let atlas = atlases.get(style);
        if (!atlas) {
            if (atlases.size > 160) atlases.clear(); // colour-cycling text must not grow the cache forever
            atlas = new Map();
            atlases.set(style, atlas);
        }
        let img = atlas.get(ch);
        if (img) return img;
        const small = glyphOf(font, ch), g = twice ? twiceAsBig(small) : small, h = g.rows.length, fill = fillFor(font, o.color, o.gradient);
        const b = new Buf(g.w + PAD * 2, h + PAD * 2);
        const on = (x, y) => y >= 0 && y < h && x >= 0 && x < g.w && g.rows[y][x];
        for (let y = 0; y < h; y++) {
            for (let x = 0; x < g.w; x++) {
                if (!on(x, y)) continue;
                let c = fill(twice ? (y + g.top) / 2 : y + g.top);
                if (font === 'big' && o.gradient !== false) {
                    // Chiselled edges: light on top and left faces, dark on right and bottom.
                    if (!on(x, y - 1) || !on(x - 1, y)) c = mix(c, 0xffffff, 0.5);
                    else if (!on(x + 1, y) || !on(x, y + 1)) c = mix(c, 0x110022, 0.38);
                }
                b.set(x + PAD, y + PAD, c);
            }
        }
        const dark = o.shadow === undefined || o.shadow === true ? 0x000011 : o.shadow ? hex(o.shadow) : -1;
        if (dark >= 0 && font === 'big') {
            b.outline(dark, true);
            const src = b.d.slice();
            const deep = twice ? 2 : 1;
            for (let k = deep; k > 0; k--) for (let y = k; y < b.h; y++) for (let x = k; x < b.w; x++) if (b.get(x, y) < 0 && src[(y - k) * b.w + x - k] >= 0) b.set(x, y, dark);
        } else if (dark >= 0 && o.shadow) {
            const src = b.d.slice();
            for (let y = 1; y < b.h; y++) for (let x = 1; x < b.w; x++) if (b.get(x, y) < 0 && (src[(y - 1) * b.w + x - 1] >= 0 || src[(y - 1) * b.w + x] >= 0 || src[y * b.w + x - 1] >= 0)) b.set(x, y, dark);
        }
        img = { img: b.canvas(), w: small.w, top: small.top, pad: PAD };
        atlas.set(ch, img);
        return img;
    }

    const fontOf = (o) => o && o.font === 'big' ? 'big' : 'small';
    const GAP = { small: 1, big: 2 };

    /** Width in pixels of a line of text (last letter's gap excluded). */
    art.textWidth = (str, opts) => {
        const font = fontOf(opts), scale = opts && opts.scale || 1;
        let w = 0;
        for (const ch of String(str)) w += (ch === ' ' ? SPACE[font] : glyphOf(font, ch).w) + (ch === ' ' ? 0 : GAP[font]);
        return Math.max(0, w - GAP[font]) * scale;
    };

    /** Draw text; y is the top of the capitals. Returns the width drawn. '\n' starts a new line. */
    art.text = (ctx, str, x, y, opts) => {
        const o = opts || {}, font = fontOf(o), scale = o.scale || 1;
        const lines = String(str).split('\n');
        const grad = Array.isArray(o.gradient) ? o.gradient.join() : o.gradient;
        const twice = font === 'big' && scale === 2, zoom = twice ? 1 : scale;
        const style = font + '|' + o.color + '|' + grad + '|' + o.shadow + (twice ? '|2' : '');
        const smooth = ctx.imageSmoothingEnabled;
        ctx.imageSmoothingEnabled = false;
        let widest = 0;
        lines.forEach((line, n) => {
            const w = art.textWidth(line, o);
            let px = Math.round(o.align === 'center' ? x - w / 2 : o.align === 'right' ? x - w : x);
            const py = Math.round(y + n * (font === 'big' ? 15 : 10) * scale);
            for (const ch of line) {
                if (ch === ' ') {
                    px += SPACE[font] * scale;
                    continue;
                }
                const g = glyphImage(style, font, ch, o, twice);
                ctx.drawImage(g.img, px - g.pad * zoom, py + g.top * scale - g.pad * zoom, g.img.width * zoom, g.img.height * zoom);
                px += (g.w + GAP[font]) * scale;
            }
            widest = Math.max(widest, w);
        });
        ctx.imageSmoothingEnabled = smooth;
        return widest;
    };

    art.fills = Object.keys(FILLS);

    // ------------------------------------------------------------------ prepared pictures and the fine screen
    //
    // The layout counts in logical pixels (256 high); the canvas has RTG.HD times as many. Pictures made for that finer
    // grid carry `hd` = their pixels per logical pixel. RTG.blit draws both kinds at the right size.

    RTG.HD = RTG.HD || 3; // game.js may lower it on slow machines, before the first picture is asked for

    /** Draw any art canvas with its top left corner at logical (x, y). */
    RTG.blit = (ctx, img, x, y, alpha) => {
        const hd = img.hd || 1, smooth = ctx.imageSmoothingEnabled, before = ctx.globalAlpha;
        ctx.imageSmoothingEnabled = hd > 1 && hd !== RTG.HD; // a prepared picture that does not fit the grid exactly
        if (alpha !== undefined) ctx.globalAlpha = before * alpha;
        ctx.drawImage(img, Math.round(x * RTG.HD) / RTG.HD, Math.round(y * RTG.HD) / RTG.HD, img.width / hd, img.height / hd);
        ctx.globalAlpha = before;
        ctx.imageSmoothingEnabled = smooth;
    };

    // RTG.PICS (pics.js) holds data URLs, so everything also works from a file and the canvases stay readable.
    const pictures = new Map(), waiting = Object.keys(RTG.PICS || {});
    let loaded = 0, aside = !!(root.createImageBitmap && root.fetch && root.setTimeout);

    /** One picture, unpacked beside the main thread, so that the loading bar never stands still. */
    function loadPicture(name) {
        const url = RTG.PICS[name], slow = () => new Promise((resolve, reject) => {
            const img = new Image();
            img.onload = () => resolve(img);
            img.onerror = () => reject(new Error('Picture ' + name + ' could not be read'));
            img.src = url;
        }).then((img) => { makeCanvas(1, 1).getContext('2d').drawImage(img, 0, 0); return img; }); // drawing it once decodes it now, not in the middle of a race
        // Should a picture hang on that road, it and all that follow take the ordinary one.
        const quick = () => new Promise((resolve, reject) => {
            const late = root.setTimeout(() => { aside = false; reject(new Error('Slow')); }, 1000);
            root.fetch(url).then((r) => r.blob()).then((b) => root.createImageBitmap(b)).then((img) => { root.clearTimeout(late); resolve(img); }, (e) => { root.clearTimeout(late); reject(e); });
        });
        const got = aside ? quick().catch(slow) : slow();
        return got.then((img) => { pictures.set(name, img); });
    }

    /** Resolves when every picture is unpacked. art.ready, at the end of the file, also waits for what the title draws first. */
    const unpacked = typeof Image === 'undefined' ? Promise.resolve() : (() => {
        const line = waiting.slice(), next = () => { // a few at a time, so that they do not all come home in the same frame
            const name = line.shift();
            return name === undefined ? undefined : loadPicture(name).catch(() => loadPicture(name)).catch((e) => console.warn(e.message)).then(() => { loaded++; return next(); });
        };
        return Promise.all(Array.from({ length: 6 }, next)).then(() => undefined);
    })();

    /** Part of a picture as a canvas of w x h logical pixels. */
    function cutOut(name, sx, sy, sw, sh, w, h, make = makeCanvas) {
        const hd = RTG.HD, out = make(Math.round(w * hd), Math.round(h * hd)), ctx = out.getContext('2d');
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(pictures.get(name), sx, sy, sw, sh, 0, 0, out.width, out.height);
        out.hd = hd;
        return out;
    }


    // ------------------------------------------------------------------ cars from above
    //
    // Model space: x forward, y to the car's right, z up, in game pixels. One model per class, colour and upgrades, turned to 32 angles.

    const FALLBACK_COLORS = [
        ['red', '#d22', '#711', '#f87'], ['blue', '#25d', '#127', '#7bf'], ['yellow', '#fc1', '#a60', '#fe8'], ['green', '#2b3', '#153', '#8f8'],
        ['orange', '#f71', '#a30', '#fb6'], ['purple', '#93c', '#416', '#d8f'], ['cyan', '#2cd', '#168', '#aff'], ['white', '#dde', '#779', '#fff']
    ];

    function carColor(colorId) {
        const list = RTG.COLORS;
        const c = list && (list[colorId] || list.find((e) => e.id === colorId));
        if (c) return [c.main, c.dark, c.light];
        const f = FALLBACK_COLORS[(colorId | 0) & 7];
        return [f[1], f[2], f[3]];
    }

    const isPale = (c) => (c >> 16 & 255) * 0.3 + (c >> 8 & 255) * 0.6 + (c & 255) * 0.1 > 175;

    /** Paint of a panel from another car: slate on warm colours, red oxide on the rest. */
    const donorRamp = (main) => ramp((hex(main) >> 16) > (hex(main) & 255) * 1.6 ? '#123 #234 #356 #478 #69a #8bc' : '#211 #421 #633 #844 #a65 #c87');

    /** Materials shared by all car models. */
    function carMats(rel, colorId) {
        const [main, dark, light] = carColor(colorId);
        const body = paintRamp(main, dark, light), pale = isPale(hex(main));
        return {
            pale,
            body: rel.mat(body, { base: 0.5 }),
            roof: rel.mat(body, { base: 0.64, k: 0.8 }),
            trim: rel.mat(pale ? R.red : R.white, { base: 0.55, weight: 1.25 }),
            num: rel.mat(R.white, { base: 0.75, weight: 1.2 }),
            ink: rel.mat(ramp('#112 #223'), { base: 0.2, weight: 1.35 }),
            tyre: rel.mat(R.rubber, { base: 0.5, k: 0.8 }),
            tread: rel.mat(R.rubber, { base: 0.75, k: 0.8 }),
            black: rel.mat(ramp('#111 #112 #223 #334 #556'), { base: 0.35 }),
            steel: rel.mat(R.steel, { base: 0.6 }),
            gun: rel.mat(R.gun, { base: 0.45 }),
            rust: rel.mat(R.rust, { base: 0.5 }),
            donor: rel.mat(donorRamp(main), { base: 0.62, weight: 1.2 }),
            primer: rel.mat(ramp('#223 #445 #667 #889 #99a #bbc'), { base: 0.66, weight: 1.2 }),
            lamp: rel.mat(ramp('#a72 #fd6 #ffb #fff'), { base: 0.7, weight: 1.7 }),
            tail: rel.mat(ramp('#500 #a00 #f22 #f76'), { base: 0.6, weight: 1.6 }),
            amber: rel.mat(ramp('#730 #c60 #fa2 #fd6'), { base: 0.6, weight: 1.5 }),
            tan: rel.mat(ramp('#321 #543 #875 #ba8 #dca'), { base: 0.55 }),
            glint: rel.mat(ramp('#8cf #bef #fff'), { base: 0.5, weight: 1.5, k: 0.3 }),
            accent: rel.mat(pale ? R.blue : ramp('#042 #165 #298 #3cb #6ed #aff'), { base: 0.55, weight: 1.2 }),
            nitro: rel.mat(R.blue, { base: 0.7, weight: 1.5 }),
            scoop: rel.mat(R.red, { base: 0.62, weight: 1.3 })
        };
    }

    const both = (fn) => { fn(1); fn(-1); };

    /** Four wheels; each entry [x centre, y centre, length, width]. */
    function wheels(r, M, list, z = 2.2, tread) {
        for (const [x, y, l, w] of list) {
            both((s) => {
                r.solid(S.rr(x - l / 2, s * y - w / 2, x + l / 2, s * y + w / 2, 0.7), M.tyre, 0, z, 0.9);
                if (tread) for (let k = -l / 2 + 0.8; k < l / 2 - 0.3; k += 1.5) r.paint(S.rr(x + k, s * y - w / 2 + 0.3, x + k + 0.7, s * y + w / 2 - 0.3), M.tread);
            });
        }
    }

    /** Race number: white roundel or plate with a dark figure. */
    function roundel(r, M, x, y, rad) {
        r.paint(S.circ(x, y, rad), M.num);
        r.paint(S.rr(x - rad * 0.55, y - 0.45, x + rad * 0.55, y + 0.45), M.ink);
    }

    /** Rear wing: end plates, blade and struts, floating above the tail. */
    function wing(r, M, x, half, chord, m, z = 7) {
        r.solid(S.rr(x - chord / 2, -half, x + chord / 2, half, 0.3), m, z - 1, z, 0.8);
        both((s) => r.solid(S.rr(x - chord / 2 - 0.6, s * half - 0.5, x + chord / 2 + 0.6, s * half + 0.5, 0.2), M.black, z, z + 0.6, 0.4));
    }

    // Bodies are low and wide, tyres fill the arches, glass is a slit.

    /** Chopped cabin: dark slit of glass all round a roof nearly as wide as the body. */
    function slitGlass(r, M, x0, x1, w0, w1, z = 5.4) {
        r.solid(S.poly([[x1, -w1], [x1, w1], [x0, w0], [x0, -w0]]), M.black, 2.6, z, 1.4);
        r.paint(S.poly([[x1 - 2.2, -w1 + 0.9], [x1 - 2.2, w1 - 0.9], [x0 + 1.6, w0 - 0.8], [x0 + 1.6, -w0 + 0.8]]), M.roof);
        r.paint(S.seg(x1 - 1.4, -w1 * 0.5, x1 - 0.6, -w1 * 0.1, 0.5), M.glint);
    }

    /** Fender standing out of the body over a wheel, so that only the edge of the tyre shows. */
    const fender = (r, m, x, l, y0, y1, z = 3.5) => both((s) => r.solid(S.poly([[x + l / 2, s * y0], [x + l * 0.36, s * y1], [x - l * 0.36, s * y1], [x - l / 2, s * y0]]), m, 0, z, 0.9));
    const lamps = (r, M, x, y, h = 0.9) => both((s) => r.paint(S.rr(x - 0.7, s * y - h, x + 0.7, s * y + h), M.lamp));
    const tails = (r, M, x, y, h = 0.9) => both((s) => r.paint(S.rr(x - 0.6, s * y - h, x + 0.6, s * y + h), M.tail));

    // Where upgrades go: eng = middle of the engine bay, ram = front end, rack = nitro, roof = [rear, front, half width] for the launcher.
    const TOPS = [
        { eng: [7.2, 0], ram: 12.6, rack: -9.6, roof: [-5, 1.6, 3.6] }, { eng: [6.4, 0], ram: 11.8, rack: -10, roof: [-7, -0.6, 3.4] },
        { eng: [6, 0], ram: 11, rack: -8.6, roof: [-7, 1.4, 3.4] }, { eng: [7, 0], ram: 11.8, rack: -9.4, roof: [-5.6, 1, 3.5] },
        { eng: [-7.4, 0], ram: 11, rack: -4.4, roof: [-3.8, 3, 2.6] }, { eng: [-6.6, 0], ram: 12.6, rack: -8.8, roof: [-2.6, 4.4, 3] },
        { eng: [-6.6, 0], ram: 12.8, rack: -9, roof: [-3.4, 3, 2.6] }, { eng: [6.4, 0], ram: 12.4, rack: -10, roof: [-5, 1, 3.4] },
        { eng: [5.6, 0], ram: 12.4, rack: -9, roof: [-5, 1.4, 3.3] }, { eng: [8, 0], ram: 13.4, rack: -5, roof: [-2, 3.4, 3.9] }
    ];

    const CAR_MODELS = [
        function derby(r, M) { // 0: muscle wreck, a rail for a bumper, two stacks through the bonnet
            wheels(r, M, [[7.4, 5.7, 4.8, 2.5], [-7.2, 5.6, 5.6, 3.3]], 2.8, true);
            r.solid(S.poly([[12.2, -4.6], [12.3, 4.2], [10.6, 5.5], [3, 5.1], [-3.6, 5.2], [-5, 6.3], [-11, 6.3], [-12.6, 4.8], [-12.6, -4.8], [-11, -6.3], [-5, -6.3], [-3.6, -5.2], [3, -5.1], [10.8, -5.4]]), M.body, 0, 3.2, 1.7);
            r.paint(S.poly([[12.9, 1.4], [12.9, 6], [5, 6], [4.4, 2.6]]), M.primer);
            r.paint(S.poly([[-5, 4.2], [-3, 6.8], [-12.6, 6.8], [-10.4, 4.8]]), M.rust);
            r.paint(S.rr(-3, -6, 2.6, -4.2), M.black);
            r.solid(S.rr(11.9, -5.8, 13, 5.8, 0.4), M.rust, 0, 3.6, 0.5);
            for (const y of [-4.4, -1.5, 1.5, 4.4]) r.solid(S.poly([[12.8, y - 0.7], [13.8, y], [12.8, y + 0.7]]), M.steel, 0, 2.6, 0.4);
            slitGlass(r, M, -6.4, 2.6, 4.4, 4.7);
            roundel(r, M, -2.2, 0, 2.3);
            both((s) => { r.solid(S.circ(4.2, s * 3.2, 0.95), M.rust, 3, 6, 0.5); r.paint(S.circ(4.2, s * 3.2, 0.45), M.ink); });
            r.paint(S.rr(11.4, -4.6, 12.6, -2.6), M.lamp);
            tails(r, M, -12.4, 3.8, 1);
        },
        function stripped(r, M) { // 1: cab at the back, everything in front of it bare
            wheels(r, M, [[8.2, 5.9, 4.4, 2.3], [-7, 5.7, 6, 3.5]], 3, true);
            both((s) => { r.solid(S.seg(11.6, s * 1.9, 1, s * 2.6, 0.6), M.steel, 0, 2.2, 0.4); r.solid(S.seg(8.2, s * 1.6, 8.2, s * 5.4, 0.55), M.steel, 0, 2, 0.4); });
            r.solid(S.sym([[3, 0], [2.8, 4.2], [0.6, 5.2], [-3.4, 5.2], [-4.6, 6.2], [-10, 6.2], [-12.2, 4.4], [-12.6, 0]]), M.body, 0, 3.6, 2);
            r.paint(S.poly([[-4, 5], [-4.4, 6.8], [-9.6, 6.8], [-7.6, 4.6]]), M.rust);
            r.solid(S.rr(3.6, -1.5, 9.4, 1.5, 0.4), M.gun, 0, 4, 0.7);
            both((s) => { for (const x of [4.6, 6, 7.4]) r.solid(S.seg(x, s * 1.4, x - 2.6, s * 4.2, 0.42), M.rust, 1.6, 3.4, 0.4); }); // open headers
            r.solid(S.rr(10.4, -2.8, 11.8, 2.8, 0.4), M.gun, 0, 4.4, 0.6);
            r.paint(S.rr(10.7, -2.2, 11.1, 2.2), M.steel);
            r.solid(S.rr(12.2, -4.8, 13, 4.8, 0.3), M.steel, 0, 2.6, 0.4);
            both((s) => { r.solid(S.circ(10.6, s * 3.9, 1.05), M.steel, 0, 4, 0.6); r.paint(S.circ(11, s * 3.9, 0.75), M.lamp); });
            slitGlass(r, M, -8.8, 1.6, 4, 4.6, 6);
            roundel(r, M, -3.8, 0, 2.1);
            tails(r, M, -12.2, 3);
        },
        function hatch(r, M) { // 2: slammed wedge, closed arches on all four corners, roof wing
            wheels(r, M, [[6.2, 5.9, 4.8, 2.5], [-6.6, 5.9, 4.8, 2.5]], 2.2);
            r.solid(S.sym([[11.4, 0], [11.2, 3.8], [9.8, 5.7], [2.8, 5.6], [-3.4, 5.5], [-10, 5.7], [-10.6, 5], [-10.8, 0]]), M.body, 0, 3.1, 1.7);
            fender(r, M.body, 6.2, 6.8, 4.8, 6.9); fender(r, M.body, -6.6, 6.8, 4.8, 6.9);
            r.solid(S.rr(11, -5.6, 12, 5.6, 0.4), M.black, 0, 1.6, 0.5);
            r.paint(S.sym([[9.4, 0], [8.8, 2.4], [3.6, 3], [3.6, 0]]), M.black);
            both((s) => r.paint(S.poly([[11.1, s * 2], [10.2, s * 5.2], [8.9, s * 5], [10, s * 1.8]]), M.lamp));
            slitGlass(r, M, -9.8, 3.1, 4.5, 4.7, 5.8);
            for (const [x, y] of [[-3.4, -2.3], [-5, 1.5], [-6, -1.3]]) r.paint(S.poly([[x + 2.6, y], [x, y + 1], [x - 2, y + 0.2], [x, y - 0.8]]), M.amber); // flames over the roof
            roundel(r, M, -1, 0.3, 1.9);
            wing(r, M, -10, 5.8, 1.8, M.black, 7);
            tails(r, M, -11, 4.4, 1);
        },
        function club(r, M) { // 3: notchback, square shoulders, two pale bands on the bonnet
            wheels(r, M, [[7, 6.2, 5, 2.7], [-6.9, 6.2, 5, 2.7]], 2.4);
            r.solid(S.sym([[12, 0], [11.8, 4.8], [10.6, 5.8], [3.4, 5.6], [-3.6, 5.6], [-11, 5.8], [-11.8, 4.8], [-11.9, 0]]), M.body, 0, 3.2, 1.5);
            fender(r, M.body, 7, 7, 5, 7.4, 3.7); fender(r, M.body, -6.9, 7, 5, 7.4, 3.7);
            both((s) => { r.paint(S.rr(3.4, s * 2.8 - 0.8, 12, s * 2.8 + 0.8), M.trim); for (const x of [7, -6.9]) r.paint(S.rr(x - 2, s * 7 - 0.4, x + 2, s * 7 + 0.5), M.black); });
            r.solid(S.rr(11.6, -5.6, 12.6, 5.6, 0.3), M.black, 0, 1.8, 0.4);
            slitGlass(r, M, -7.4, 3.2, 4.3, 4.8);
            both((s) => r.paint(S.rr(-6, s * 2.6 - 0.6, 1.2, s * 2.6 + 0.6), M.trim));
            r.solid(S.rr(-0.8, -1, 0.8, 1, 0.3), M.black, 5.4, 6.8, 0.5);
            wing(r, M, -10.8, 6.2, 2.2, M.body, 6.8);
            r.paint(S.rr(-10.9, -5.6, -10.4, 5.6), M.ink);
            lamps(r, M, 11.4, 4.4, 1); tails(r, M, -12, 4.8);
        },
        function tubes(r, M) { // 4: bare tubes, armour, two spikes, engine and stacks at the tail
            wheels(r, M, [[7.4, 5.7, 5, 2.7], [-6.8, 5.5, 5.8, 3.4]], 3, true);
            both((s) => {
                for (const [x0, x1] of [[8.8, 7.4], [5, 7.2], [-4.4, -6.8], [-9.6, -6.8]]) r.solid(S.seg(x0, s * 1.6, x1, s * 4.8, 0.55), M.steel, 0, 2, 0.4);
                r.solid(S.poly([[10.4, s * 1.6], [9, s * 5], [5.8, s * 5], [4, s * 3]]), M.body, 0, 3.6, 1.1); // plates over the wheels
                r.solid(S.poly([[-4.6, s * 2.6], [-4.8, s * 5], [-8.8, s * 5], [-9.4, s * 3]]), M.body, 0, 3.8, 1.1);
                r.solid(S.seg(11, s * 1.3, 12.7, s * 1.6, 0.5), M.steel, 0, 2.6, 0.4);
            });
            r.solid(S.sym([[12, 0], [11.4, 1.9], [6, 3.1], [2.6, 4.2], [-3.4, 4.4], [-5, 3.2], [-5, 0]]), M.body, 0, 3.6, 1.8);
            r.solid(S.rr(-10.8, -2.6, -4.6, 2.6, 0.5), M.gun, 0, 3.4, 1);
            for (const x of [-9.4, -7.7, -6]) r.paint(S.rr(x - 0.4, -1.9, x + 0.4, 1.9), M.steel);
            both((s) => { r.solid(S.seg(-9.6, s * 2.2, -12.4, s * 2.8, 0.8), M.rust, 1, 4.4, 0.5); r.paint(S.circ(-12.2, s * 2.8, 0.45), M.ink); });
            r.dent(S.rr(-3.4, -2.5, 3.8, 2.5, 1), -1.2, M.ink);
            r.solid(S.circ(-0.6, 0, 1.8), M.black, 3, 6, 1.6);
            r.paint(S.rr(0.3, -1, 1.2, 1), M.amber);
            both((s) => r.solid(S.seg(5, s * 1.7, -3.8, s * 3, 0.55), M.roof, 5.6, 6.6, 0.4));
            r.solid(S.rr(-4.2, -3.2, -2.6, 3.2, 0.3), M.roof, 5.6, 6.8, 0.4);
            lamps(r, M, 10.4, 1.2, 0.6);
        },
        function supercar(r, M) { // 5: teardrop cabin far forward, engine behind it, double wing, copper pipes
            wheels(r, M, [[7.4, 6.6, 5.2, 2.9], [-7.2, 6.5, 5.6, 3.2]], 2.4);
            r.solid(S.sym([[13, 0], [12.5, 3], [11.2, 5.8], [9.6, 7.2], [5, 7.2], [3, 5.6], [-3, 5.4], [-4.6, 7.4], [-10, 7.4], [-11.4, 6], [-11.8, 0]]), M.body, 0, 3.4, 1.9);
            r.solid(S.sym([[13.2, 0], [12.8, 3.6], [11.6, 6.8], [10.8, 6.6], [12, 3], [12.4, 0]]), M.black, 0, 1.4, 0.4);
            both((s) => {
                r.paint(S.poly([[12.4, s * 3.2], [9.4, s * 6.2], [8.6, s * 5.6], [11.6, s * 2.6]]), M.lamp);
                r.dent(S.poly([[1.6, s * 4.2], [-3.4, s * 4], [-4.8, s * 6], [0, s * 5.6]]), -1.4, M.ink);
                r.solid(S.seg(-10, s * 1.6, -12.4, s * 1.8, 0.7), M.amber, 0, 2.6, 0.5);
            });
            r.paint(S.sym([[-3.4, 0], [-3.6, 2.6], [-9.6, 2.8], [-9.6, 0]]), M.black);
            for (const x of [-5, -8.2]) r.paint(S.rr(x - 0.4, -2.3, x + 0.4, 2.3), M.steel);
            r.solid(S.sym([[7.6, 0], [6.2, 2.7], [2.4, 4], [-1.4, 3.4], [-4.2, 1.2], [-4.6, 0]]), M.black, 3, 6.6, 1.8);
            r.paint(S.sym([[3, 0], [2.6, 2.9], [-1.4, 2.6], [-4.2, 0.6], [-4.2, 0]]), M.roof);
            r.paint(S.seg(4.8, -1.7, 5.8, -0.7, 0.5), M.glint);
            wing(r, M, -11.6, 7, 3.2, M.body, 8);
            r.paint(S.rr(-11.9, -6.6, -11.3, 6.6), M.ink);
        },
        function hillclimb(r, M) { // 6: closed wings over all four wheels, canopy, planks front and rear
            wheels(r, M, [[7.6, 6.1, 5.2, 2.8], [-7.6, 6, 6, 3.2]], 2.6);
            r.solid(S.rr(11.8, -7.2, 13.7, 7.2, 0.4), M.black, 0, 1.6, 0.5);
            r.paint(S.rr(12.9, -7, 13.6, 7), M.trim);
            r.solid(S.sym([[13.2, 0], [12.2, 2.2], [10.4, 3.2], [3.4, 3.6], [2.6, 5.2], [-3.4, 5.4], [-4.6, 4.6], [-12.2, 4.4], [-12.4, 0]]), M.body, 0, 3.4, 1.9);
            both((s) => {
                r.solid(S.poly([[11.8, s * 2.4], [10.8, s * 6.4], [8.8, s * 7.3], [5.2, s * 7.2], [3.4, s * 5.2], [3.6, s * 3]]), M.body, 0, 3.9, 1.5);
                r.solid(S.poly([[-3.6, s * 4.6], [-4.8, s * 7.3], [-10.6, s * 7.3], [-11.8, s * 4]]), M.body, 0, 4, 1.5);
                r.dent(S.poly([[3, s * 3.6], [-1.8, s * 3.2], [-3, s * 5], [2.2, s * 4.9]]), -1.6, M.ink);
                r.paint(S.seg(12, s * 1.1, 4.2, s * 2.1, 0.5), M.trim);
                r.paint(S.poly([[11, s * 3.8], [10.2, s * 6.2], [9.4, s * 6], [10.2, s * 3.6]]), M.lamp);
                for (const x of [-5.2, -6.6, -8, -9.4]) r.solid(S.circ(x, s * 1.1, 0.75), M.amber, 3.4, 5.6, 0.4); // trumpets
            });
            r.solid(S.sym([[5, 0], [3.8, 1.9], [-0.6, 2.7], [-3.6, 2.1], [-4.2, 0]]), M.black, 3, 6.4, 1.6);
            r.paint(S.sym([[-0.2, 0], [-0.2, 2.4], [-3.6, 1.8], [-3.8, 0]]), M.roof);
            r.paint(S.seg(2.2, -1.2, 3.4, -0.6, 0.5), M.glint);
            wing(r, M, -12, 7.1, 2.6, M.body, 8);
            r.paint(S.rr(-13, -2.1, -11, 2.1), M.num); r.paint(S.rr(-12.4, -1.1, -11.5, 1.1), M.ink);
        },
        function winter(r, M) { // 7: long bonnet, louvred fastback, lamp bar, pale band along the sides
            wheels(r, M, [[7.8, 6.1, 4.8, 2.6], [-7, 6.1, 4.8, 2.6]], 2.4, true);
            r.solid(S.sym([[12.8, 0], [12.7, 4.6], [11.4, 6], [3.4, 5.8], [-3.4, 5.9], [-11.4, 6.1], [-12.8, 5], [-12.9, 0]]), M.body, 0, 3.1, 1.6);
            fender(r, M.body, 7.8, 6.6, 5, 7.1, 3.6); fender(r, M.body, -7, 6.6, 5, 7.1, 3.6);
            both((s) => { r.paint(S.rr(-12.4, s * 5.7 - 0.45, 12.4, s * 5.7 + 0.45), M.trim); r.solid(S.rr(-10.6, s * 6.9 - 0.8, -9.9, s * 6.9 + 0.8), M.black, 0, 1.4, 0.3); });
            r.paint(S.sym([[11, 0], [10.8, 2.8], [3, 3.6], [3, 0]]), M.black);
            r.solid(S.rr(11.9, -4.6, 12.9, 4.6, 0.4), M.steel, 0, 3.4, 0.5); // ram for snow
            for (const y of [-3, 0, 3]) { r.solid(S.circ(11.6, y, 1.25), M.black, 2, 4.6, 0.6); r.paint(S.circ(11.9, y, 0.85), M.lamp); }
            slitGlass(r, M, -9.6, 2.6, 4, 4.7);
            for (const x of [-9, -7.6, -6.2]) r.paint(S.rr(x - 0.35, -3.2, x + 0.35, 3.2), M.ink);
            roundel(r, M, -2.6, 0, 2.1);
            tails(r, M, -12.7, 4, 1.2);
        },
        function night(r, M) { // 8: lamp block like a fist, roof scoop, wing across the whole car
            wheels(r, M, [[7.4, 6.5, 5.2, 2.7], [-7.2, 6.5, 5.2, 2.7]], 2.4);
            r.solid(S.sym([[13, 0], [12.4, 3.6], [11, 5.8], [9.8, 7.1], [5, 7.1], [3.2, 5.5], [-3, 5.4], [-4.6, 7.2], [-10, 7.2], [-11.6, 6], [-12, 0]]), M.body, 0, 3.4, 1.8);
            both((s) => r.paint(S.poly([[2, s * 4.6], [-2.6, s * 4.6], [-7.6, s * 7.6], [-3.6, s * 7.6]]), M.accent));
            r.paint(S.poly([[4, -3.4], [9, -2.2], [9, 2.2], [4, 3.4]]), M.black);
            r.solid(S.rr(8.8, -3.7, 12.8, 3.7, 1.4), M.black, 2, 5, 1);
            for (const x of [9.9, 11.8]) both((s) => { r.solid(S.circ(x, s * 1.8, 1.15), M.steel, 4, 5.6, 0.4); r.paint(S.circ(x, s * 1.8, 0.95), M.lamp); });
            slitGlass(r, M, -7.6, 3.2, 3.8, 4.6);
            r.paint(S.poly([[1, -3.6], [-1.4, -3.6], [-5.4, 3], [-3, 3.2]]), M.accent);
            r.solid(S.rr(-1.8, -1.2, 1.4, 1.2, 0.4), M.black, 5.4, 7.2, 0.7); r.paint(S.rr(0.8, -0.8, 1.3, 0.8), M.ink);
            wing(r, M, -11.2, 7.2, 3, M.black, 8);
            r.paint(S.rr(-12.4, -6.6, -11.5, 6.6), M.body);
            tails(r, M, -9.2, 5.8, 0.8);
        },
        function desert(r, M) { // 9: four balloons and a chopped cab, spare in the open bed, bull bar, stacks
            wheels(r, M, [[8.6, 6.5, 6.4, 3.4], [-8.4, 6.5, 6.4, 3.4]], 3.8, true);
            r.solid(S.sym([[13, 0], [12.8, 3.8], [12, 5], [4, 5.4], [-12.6, 5.4], [-13.6, 4.8], [-13.6, 0]]), M.body, 0.5, 4.2, 1.6);
            fender(r, M.body, 8.6, 7.4, 4.4, 6.9, 4.4);
            r.paint(S.rr(4.8, -2.6, 11.4, 2.6), M.black);
            r.solid(S.rr(13.2, -5, 14.4, 5, 0.5), M.steel, 0, 4.4, 0.6);
            lamps(r, M, 12.6, 4, 0.8);
            slitGlass(r, M, -3.4, 5, 4.9, 5, 7.4);
            r.solid(S.rr(1.4, -4.3, 3, 4.3, 0.4), M.black, 7.2, 8.6, 0.5);
            for (const y of [-3.2, -1.07, 1.07, 3.2]) r.paint(S.circ(2.6, y, 0.85), M.lamp);
            roundel(r, M, -0.6, 0, 1.6);
            r.dent(S.rr(-12.6, -4.4, -4, 4.4, 0.4), -1.8, M.ink);
            r.solid(S.circ(-8.8, 0, 3.6), M.tyre, 2, 5, 1); r.paint(S.ring(-8.8, 0, 3, 0.3), M.tread); r.paint(S.circ(-8.8, 0, 1.7), M.tan); r.paint(S.circ(-8.8, 0, 0.7), M.ink);
            both((s) => { r.solid(S.seg(-12.8, s * 4.5, -4, s * 4.5, 0.5), M.steel, 4, 6.4, 0.4); r.solid(S.circ(-4.4, s * 3.4, 0.95), M.steel, 5, 8, 0.4); r.paint(S.circ(-4.4, s * 3.4, 0.5), M.ink); });
            tails(r, M, -13.6, 3.8);
        }
    ];

    // Damage from above, bold marks that still read at race size: 'cut' = corner torn off, 'dent' = knocked in, else a panel in that material.
    const SCARS = [
        [['primer', [[12.9, 0.4], [12.9, 7], [4.2, 7], [3.4, 1.6]]], ['cut', [[13.9, 2.4], [13.9, 7], [9, 7], [10.8, 4]]], ['rust', [[-4.4, -3.6], [-4, -7], [-13, -7], [-12.8, -1.6], [-8, -2.4]]], ['dent', [[-8, -7], [-13, -7], [-12.6, -2.6]]]],
        [['donor', [[-3, -3], [-9.6, -3], [-10, -7], [-2.6, -7]]], ['cut', [[-9.6, 7], [-13, 7], [-13, 1.8]]], ['rust', [[1.6, 2.6], [-2.6, 3.4], [-3.4, 7], [2.6, 7]]]],
        [['primer', [[11.6, 0.6], [11, 7.2], [2.8, 7.2], [3.2, 1.6]]], ['cut', [[12.4, -1.6], [12.4, -7], [8.4, -7.2], [10.2, -4.4]]]],
        [['donor', [[3, -3.6], [-4, -3.6], [-4, -7.6], [3, -7.6]]], ['primer', [[12, -2], [12, -7.6], [4.6, -7.6], [6.4, -2.6]]], ['cut', [[13, 2.6], [13, 7.6], [8.8, 7.6], [10.6, 4.6]]]],
        [['primer', [[2.4, -4.8], [9.4, -5.4], [9.6, -1], [3, -1.8]]], ['rust', [[-4.4, 2.2], [-9.6, 2.2], [-9.6, 5.4], [-4.4, 5.4]]]],
        [['primer', [[4, 3.6], [11.4, 3.4], [9.6, 7.6], [3.6, 7.6]]], ['cut', [[14, -2], [14, -7.6], [8.4, -7.8], [11, -4.6]]]],
        [['donor', [[-3.4, -3.6], [-3.4, -7.6], [-11.8, -7.6], [-11.8, -3]]], ['cut', [[14, 3], [14, 7.8], [9.4, 7.8], [11.4, 4.6]]], ['primer', [[10.6, -3], [10, -7.6], [4, -7.6], [4.4, -3.6]]]],
        [['donor', [[3, 3.8], [-3.8, 3.8], [-3.8, 7.4], [3, 7.4]]], ['primer', [[12, -2.6], [11.8, -7.4], [4.8, -7.4], [5.4, -2.8]]], ['cut', [[-9.4, 7.4], [-13.4, 7.4], [-13.4, 2.2]]]],
        [['primer', [[10.4, 3.4], [10, 7.6], [3.8, 7.6], [3.6, 3.6]]], ['cut', [[13.4, -2], [13.4, -7.6], [8.2, -7.6], [10.8, -4.4]]]],
        [['donor', [[12.2, -1.8], [12.2, -7.2], [4.6, -7.2], [5, -1.8]]], ['rust', [[-5, 3], [-12, 3], [-12, 5.6], [-5, 5.6]]], ['cut', [[13.2, 2.6], [13.2, 7.6], [11.2, 7.6], [11.4, 4.4]]]]
    ];

    /** What the upgrades add, seen from above. */
    function topUpgrades(r, M, T, up) {
        const [ex, ey] = T.eng, e = up.engine;
        if (e) {
            r.solid(S.rr(ex - 1.7 - e * 0.35, ey - 1.3 - e * 0.25, ex + 1.7 + e * 0.35, ey + 1.3 + e * 0.25, 0.4), e > 2 ? M.scoop : M.steel, 3, 5 + e * 0.5, 0.6);
            for (let k = -1; k <= 1; k++) r.paint(S.rr(ex + k * 1.4 - 0.3, ey - 0.9, ex + k * 1.4 + 0.3, ey + 0.9), M.ink);
        }
        if (up.armor) {
            r.solid(S.rr(T.ram, -3.6 - up.armor * 0.7, T.ram + 1, 3.6 + up.armor * 0.7, 0.3), M.steel, 0, 4.6, 0.4);
            if (up.armor > 2) for (const y of [-3, 0, 3]) r.solid(S.poly([[T.ram + 0.8, y - 0.8], [T.ram + 2.1, y], [T.ram + 0.8, y + 0.8]]), M.steel, 0, 3, 0.3);
        }
        for (let k = 0; k < up.nitro; k++) { const y = (k - (up.nitro - 1) / 2) * 1.9; r.solid(S.rr(T.rack - 1.7, y - 0.8, T.rack + 1.7, y + 0.8, 0.6), M.nitro, 5, 8.4, 0.7); }
        if (up.weapons) both((s) => { // a dark tube along each edge of the roof, red nose first
            const y = s * (T.roof[2] - 0.3);
            r.solid(S.rr(T.roof[0], y - 0.95, T.roof[1] + 1.2, y + 0.95, 0.3), M.gun, 6, 9, 0.7);
            r.paint(S.rr(T.roof[1] + 0.2, y - 0.7, T.roof[1] + 1.4, y + 0.7), M.tail);
        });
    }

    /** The model (relief) for a class, colour and set of upgrades. */
    function carModel(classId, colorId, up) {
        const rel = new Relief(34, 22, 6, 17, 11), M = carMats(rel, colorId);
        CAR_MODELS[classId](rel, M);
        for (const [what, pts] of SCARS[classId]) {
            if (what === 'cut') rel.cut(S.poly(pts));
            else if (what === 'dent') rel.dent(S.poly(pts), -1.7);
            else rel.paint(S.poly(pts), M[what]);
        }
        topUpgrades(rel, M, TOPS[classId], up);
        return rel;
    }

    // One entry per class, colour and visible upgrades. Eight cars race at a time, so a few dozen are plenty.
    const carSets = new Map(), CAR_SETS_MAX = 40;

    /**
     * 32 headings of a car, each a 48x48 canvas: index = round(angle / (2 pi) * 32) & 31.
     * upgrades (optional): { engine, armor, nitro: 0..3, weapons: truthy }; without it the car is stock.
     */
    art.car = (classId, colorId, upgrades) => {
        if (RTG.isKart(classId)) return RTG.karts.turned(classId, colorId);
        const id = Math.max(0, Math.min(9, classId | 0)), u = upgrades || {}, level = (k) => Math.max(0, Math.min(3, u[k] | 0));
        const up = { engine: level('engine'), armor: level('armor'), nitro: level('nitro'), weapons: u.weapons ? 1 : 0 };
        const key = id + '|' + colorId + '|' + up.engine + up.armor + up.nitro + up.weapons;
        let list = carSets.get(key);
        carSets.delete(key); // goes back in below as the most recent
        if (!list) {
            let rel = null;
            list = new Array(32);
            // Model and headings are made when first looked at, so eight new cars do not cost a visible pause.
            for (let i = 0; i < 32; i++) {
                Object.defineProperty(list, i, {
                    configurable: true, enumerable: true,
                    get() {
                        rel = rel || carModel(id, colorId, up);
                        const value = rel.render(i / 32 * Math.PI * 2, 48, { outline: INK }).canvas();
                        Object.defineProperty(list, i, { value, writable: true, configurable: true, enumerable: true });
                        return value;
                    }
                });
            }
            if (carSets.size >= CAR_SETS_MAX) carSets.delete(carSets.keys().next().value);
        }
        carSets.set(key, list);
        return list;
    };

    // ------------------------------------------------------------------ ground and road tiles
    //
    // Ground texture is a function of world position with a period of 4 tiles, so neighbours always join up and at most
    // 16 variants of a tile exist. Road shape follows the header of tracks.js to the pixel: distance <= 0 is road.

    const TILE = 96, HALF = 48, PERIOD = TILE * 4;

    let fields = null;

    /** Repeating noise maps: big = soft patches, mid = clods, bump = fine relief lit from the top left. */
    function noiseFields() {
        if (fields) return fields;
        const n = PERIOD, big = new Float32Array(n * n), mid = new Float32Array(n * n), bump = new Float32Array(n * n), fine = new Float32Array(n * n);
        const octave = (dst, cell, amp, seed) => {
            const g = n / cell, grid = new Float32Array(g * g);
            for (let i = 0; i < g * g; i++) grid[i] = hash(i % g, i / g | 0, seed) - 0.5;
            const w = new Float32Array(cell);
            for (let i = 0; i < cell; i++) { const t = i / cell; w[i] = t * t * (3 - 2 * t); }
            for (let y = 0; y < n; y++) {
                const gy = y / cell | 0, wy = w[y - gy * cell], r0 = gy * g, r1 = (gy + 1) % g * g;
                for (let gx = 0; gx < g; gx++) {
                    const x1 = (gx + 1) % g;
                    const a = grid[r0 + gx] + (grid[r1 + gx] - grid[r0 + gx]) * wy;
                    const b = grid[r0 + x1] + (grid[r1 + x1] - grid[r0 + x1]) * wy;
                    const o = y * n + gx * cell;
                    for (let i = 0; i < cell; i++) dst[o + i] += (a + (b - a) * w[i]) * amp;
                }
            }
        };
        octave(big, 96, 1, 1);
        octave(big, 48, 0.7, 2);
        octave(big, 24, 0.4, 3);
        octave(mid, 16, 1, 4);
        octave(mid, 8, 0.7, 5);
        octave(fine, 6, 1.6, 6);
        octave(fine, 3, 1.3, 7);
        for (let y = 0; y < n; y++) {
            for (let x = 0; x < n; x++) bump[y * n + x] = fine[y * n + x] - fine[(y + 1) % n * n + (x + 1) % n];
        }
        fields = { big, mid, bump };
        return fields;
    }

    const GROUND = {
        forest: { ramp: ramp('#010 #020 #021 #131 #142 #252 #363 #474 #695'), base: 0.42, dead: ramp('#210 #321 #431 #542 #653'), tufts: 34, bits: 'needles' },
        farm: { ramp: ramp('#131 #141 #252 #262 #373 #484 #594 #6a5 #9c6'), base: 0.5, dead: ramp('#331 #442 #552 #673 #894'), tufts: 40, bits: 'flowers' },
        circuit: { ramp: ramp('#231 #342 #442 #553 #663 #774 #885 #996 #bb8'), base: 0.48, dead: ramp('#432 #543 #653 #764 #985'), tufts: 10, bits: 'stripes' },
        field: { ramp: ramp('#241 #351 #451 #562 #672 #783 #893 #aa4 #cc7'), base: 0.5, dead: ramp('#431 #542 #752 #963 #b84'), tufts: 44, bits: 'straw' },
        club: { ramp: ramp('#021 #132 #142 #253 #263 #374 #485 #596 #8b7'), base: 0.46, dead: ramp('#321 #432 #542 #653 #764'), tufts: 34, bits: 'stones' },
        stadium: { ramp: ramp('#031 #041 #142 #152 #263 #374 #485 #5a6 #8c8'), base: 0.5, dead: ramp('#142 #152 #263 #374 #485'), tufts: 8, bits: 'stripes' },
        mountain: { ramp: ramp('#121 #232 #342 #352 #463 #573 #684 #895 #ab7'), base: 0.44, dead: ramp('#333 #444 #555 #766 #988'), tufts: 30, bits: 'scree' },
        quarry: { ramp: ramp('#532 #643 #754 #865 #976 #a87 #b98 #ca9 #edc'), base: 0.42, dead: ramp('#543 #654 #765 #876 #987'), tufts: 0, bits: 'rubble' },
        winter: { ramp: ramp('#79b #8ac #9bd #ace #bdf #cef #def #eff #fff'), base: 0.76, dead: ramp('#79b #8ac #9bd #ace #bdf'), tufts: 0, bits: 'snow' },
        alpine: { ramp: ramp('#68b #79c #8ad #9be #ace #bdf #cef #eff #fff'), base: 0.74, dead: ramp('#57a #68b #79c #8ad #9be'), tufts: 0, bits: 'snow' },
        desert: { ramp: ramp('#953 #a63 #b74 #c85 #d96 #ea7 #fb8 #fc9 #fea'), base: 0.66, dead: ramp('#953 #a63 #b74 #c85 #d96'), tufts: 0, bits: 'dunes' }
    };

    const ROAD = {
        gravel: ramp('#321 #432 #543 #654 #765 #876 #987 #a98 #cba'),
        dirt: ramp('#310 #421 #531 #642 #753 #864 #975 #a86 #b97'),
        mud: ramp('#100 #210 #321 #321 #432 #542 #653 #875 #dcb'),
        asphalt: ramp('#112 #223 #334 #445 #445 #556 #667 #889 #bbc'),
        sand: ramp('#520 #631 #742 #852 #963 #a74 #b85 #c96 #ea7'), // packed: well below the loose sand beside it
        snow: ramp('#346 #457 #568 #679 #78a #89b #9ac #ace #dff'), // packed and blue against fluffy white
        ice: ramp('#147 #258 #269 #37a #48b #6ac #8ce #bef #fff'),
        rock: ramp('#322 #433 #544 #655 #765 #876 #987 #ba9 #dcb'),
        grass: GROUND.club.ramp,
        water: ramp('#013 #025 #037 #149 #26b #48c #7be #cff')
    };
    // The same surface has other colours in other places.
    const ROAD_BY_THEME = {
        quarry: { gravel: ramp('#443 #554 #665 #776 #887 #998 #aa9 #cba #edc'), dirt: ramp('#310 #421 #532 #643 #754 #865 #976 #a87 #cba') },
        club: { gravel: ramp('#421 #532 #643 #754 #865 #976 #a87 #ba8 #dcb') },
        stadium: { gravel: ramp('#521 #632 #743 #854 #965 #a76 #b87 #ca8 #edb'), dirt: ramp('#410 #521 #632 #742 #853 #964 #a75 #b86 #da8') },
        field: { dirt: ramp('#421 #531 #642 #752 #863 #974 #a85 #b96 #dc8') },
        winter: { gravel: ramp('#223 #334 #445 #556 #667 #778 #889 #99a #ccd') },
        desert: { rock: ramp('#321 #432 #543 #654 #765 #876 #987 #b98 #dba') }
    };

    const KERB = {
        club: [ramp('#600 #a11 #d22 #f54'), ramp('#889 #bbc #eee #fff')],
        stadium: [ramp('#014 #027 #04b #37f'), ramp('#889 #bbc #eee #fff')],
        mountain: [ramp('#600 #a11 #d22 #f54'), ramp('#889 #bbc #eee #fff')],
        alpine: [ramp('#630 #a50 #e80 #fb3'), ramp('#79a #abc #def #fff')]
    };

    const SNOWBANK = ramp('#46a #57b #68b #79c #8ad #ace #cdf #eef #fff #fff');
    const PAINT = ramp('#778 #99a #bbc #dde #fff');

    /** Wear at a point: two wheel tracks around the racing line, 0..1. */
    function wearAt(off) {
        const a = Math.abs(off), w = (a - 6) / 5.5;
        return Math.exp(-w * w);
    }

    /** Part of a long bend: a ring round a point that may lie in another tile. */
    function arcShape(arc, c, r, R) {
        const mx = (c + 0.5) * TILE - arc.x, my = (r + 0.5) * TILE - arc.y;
        return (x, y, o) => {
            const qx = x + mx, qy = y + my, rad = Math.hypot(qx, qy) || 1, off = rad - arc.rad, s = off < 0 ? -1 : 1;
            o.d = RTG.track.arcDistance(arc, qx + arc.x, qy + arc.y, R);
            o.nx = s * qx / rad;
            o.ny = s * qy / rad;
            o.along = Math.atan2(Math.abs(qy), Math.abs(qx)) * arc.rad / HALF % (Math.PI / 2); // kerb stones as long as in a short bend
            o.ring = s;
            o.wear = wearAt(off + 14 * Math.sin(2 * Math.atan2(Math.abs(qy), Math.abs(qx))));
        };
    }

    /** Road shape inside a tile, in the terms of tracks.js. Returns a function filling `o` for a local point. */
    function roadShape(dirs, R) {
        const parts = [];
        if ((dirs & 10) === 10) parts.push({ ew: true });
        if ((dirs & 5) === 5) parts.push({ ns: true });
        for (const sy of [-1, 1]) {
            if (!(dirs & (sy < 0 ? 1 : 4))) continue;
            for (const sx of [-1, 1]) if (dirs & (sx < 0 ? 8 : 2)) parts.push({ sx, sy });
        }
        const apex = R * 0.34;
        return (x, y, o) => {
            o.d = 1e9;
            o.wear = 0;
            o.ring = 0;
            for (const p of parts) {
                let d, nx, ny, wear, along, ring = 0;
                if (p.ew) {
                    d = Math.abs(y) - R; nx = 0; ny = y < 0 ? -1 : 1; along = x; wear = wearAt(y);
                } else if (p.ns) {
                    d = Math.abs(x) - R; nx = x < 0 ? -1 : 1; ny = 0; along = y; wear = wearAt(x);
                } else {
                    const u = HALF - p.sx * x, v = HALF - p.sy * y, rad = Math.sqrt(u * u + v * v), off = rad - HALF;
                    d = Math.abs(off) - R;
                    const s = off < 0 ? 1 : -1; // n points away from the road
                    nx = s * p.sx * u / (rad || 1);
                    ny = s * p.sy * v / (rad || 1);
                    along = Math.atan2(v, u);
                    ring = off < 0 ? -1 : 1;
                    wear = wearAt(off + apex * Math.sin(2 * along)); // the line clips the apex
                }
                if (wear > o.wear) o.wear = wear;
                if (d < o.d) { o.d = d; o.nx = nx; o.ny = ny; o.along = along; o.ring = ring; }
            }
        };
    }

    /** Loose stones: 2x2 pebbles on a jittered 4-pixel lattice, each with a lit and a dark corner. */
    function pebble(x, y, density) {
        const r = hash(x >> 2, y >> 2, 21);
        if (r > density) return 0;
        const k = r * 997 % 1, px = (x & 3) - (k * 3 | 0), py = (y & 3) - (k * 31 % 3 | 0);
        if (px < 0 || py < 0 || px > 1 || py > 1) return 0;
        return px + py === 0 ? 0.26 : px + py === 2 ? -0.24 : 0.1;
    }

    /** One pixel of road. e = closeness to the edge (1 at the edge), w = wear. */
    function roadPixel(surface, rmp, x, y, i, w, e, f) {
        const big = f.big[i], mid = f.mid[i], bump = f.bump[i], h = hash(x, y, 11);
        let v, dith = 0.7;
        switch (surface) {
            case 'gravel':
                v = 0.5 + big * 0.16 + mid * 0.1 + bump * (0.17 - w * 0.09) - w * 0.13 + e * 0.1 + pebble(x, y, 0.62 - w * 0.5 + e * 0.3);
                break;
            case 'dirt':
                v = 0.5 + big * 0.2 + mid * 0.16 + bump * 0.12 - w * 0.15 + e * 0.07 + pebble(x, y, 0.12 + e * 0.25);
                break;
            case 'mud': {
                v = 0.46 + big * 0.2 + mid * 0.3 + bump * 0.18 - w * 0.2 + e * 0.12;
                const wet = mid + big * 0.5 - w * 0.25;
                if (wet < -0.3) v = 0.2 + (bump > 0.32 ? 0.62 : bump > 0.12 ? 0.3 : 0); // standing water with a glint
                break;
            }
            case 'asphalt':
                v = 0.5 + big * 0.12 + mid * 0.05 + (h - 0.5) * 0.18 - w * 0.17 + e * 0.05;
                if (h > 0.985) v += 0.25;
                dith = 0.8;
                break;
            case 'sand':
                v = 0.5 + big * 0.16 + mid * 0.1 + bump * 0.1 - w * 0.2 + e * 0.1 + pebble(x, y, 0.1 + e * 0.2);
                break;
            case 'snow':
                v = 0.6 + big * 0.14 + mid * 0.1 + bump * (0.1 + w * 0.06) - w * 0.26 + e * 0.1;
                break;
            case 'ice': {
                v = 0.45 + big * 0.3 + mid * 0.12 - w * 0.06 + e * 0.12;
                const g = (x + y * 2 + big * 60 + 4096) % 48;
                if (g < 5) v += 0.16; // sheen bands
                if (Math.abs(mid * 1.3 + big * 0.35 - 0.05) < 0.014) v += 0.3; // cracks
                dith = 0.9;
                break;
            }
            case 'rock': {
                v = 0.5 + big * 0.2 + mid * 0.12 + bump * 0.16 - w * 0.12 + e * 0.05 + pebble(x, y, 0.1 + e * 0.25);
                const c = Math.abs(mid * 0.9 + big * 0.5), c2 = Math.abs(mid * 0.7 - big * 0.8 + 0.12);
                if (c < 0.02 || c2 < 0.016) v -= 0.3;
                else if (c < 0.045) v += 0.1;
                break;
            }
            default:
                v = 0.5 + big * 0.2 + bump * 0.2;
        }
        return pick(rmp, v, x, y, dith);
    }

    /** One pixel of open ground. */
    function groundPixel(g, x, y, i, f) {
        const big = f.big[i], mid = f.mid[i], bump = f.bump[i];
        let v = g.base + big * 0.2 + mid * 0.09, rmp = g.ramp;
        switch (g.bits) {
            case 'dunes': {
                // Wind ripples: a sharp lee edge, then a long lit slope.
                const p = ((x * 0.35 + y + mid * 7 + big * 26 + 4096) % 9) / 9;
                v += p < 0.18 ? -0.16 : p < 0.34 ? 0.12 : 0.05 - p * 0.08;
                break;
            }
            case 'snow':
                v += bump * 0.05 + big * 0.12;
                if (hash(x, y, 5) > 0.994) v = 1; // sparkle
                break;
            case 'rubble':
                v += bump * 0.2;
                if (big + mid * 0.6 < -0.28) rmp = g.dead;
                break;
            case 'stripes':
                v += (y / 16 & 1 ? 0.07 : -0.06) + bump * 0.11;
                break;
            case 'scree':
                v += bump * 0.19;
                if (big + mid * 0.5 > 0.34) rmp = g.dead;
                break;
            default:
                v += bump * 0.2;
                if (big + mid * 0.8 < -0.4) rmp = g.dead;
        }
        return pick(rmp, v, x, y, 0.7);
    }

    const GREY = ramp('#333 #444 #666 #888 #aaa #ccc');

    /** Sprinkle small things on open ground, each fully inside the tile so seams stay clean. */
    function sprinkle(b, theme, g, rnd, clear) {
        const spot = (m, fn, n) => {
            for (let k = 0; k < n; k++) {
                const x = m + Math.floor(rnd() * (TILE - 2 * m)), y = m + Math.floor(rnd() * (TILE - 2 * m));
                if (clear(x, y) > m + 3) fn(x, y);
            }
        };
        const n = g.ramp.length;
        spot(4, (x, y) => { // grass tuft: dark foot, bright blades
            const c = g.ramp[n - 3 + (rnd() * 2 | 0)], d = g.ramp[1];
            b.rect(x - 1, y + 1, 4, 1, d);
            b.rect(x, y - 1, 1, 2, c);
            b.set(x - 1, y - 1, g.ramp[n - 4]);
            b.set(x + 1, y - 1, g.ramp[n - 4]);
            if (rnd() > 0.5) { b.set(x + 1, y - 2, c); b.set(x - 1, y - 2, g.ramp[n - 3]); }
        }, g.tufts);
        const stone = (rmp, big) => (x, y) => {
            const w = 2 + (rnd() * big | 0), h = 2 + (rnd() * (big - 1) | 0);
            b.rect(x + 1, y + 1, w + 1, h, mix(g.ramp[1], g.ramp[2], 0.5));
            for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) b.set(x + i, y + j, pick(rmp, 0.85 - (i / w + j / h) * 0.42, x + i, y + j, 0.4));
        };
        switch (g.bits) {
            case 'needles':
                spot(3, (x, y) => { b.set(x, y, 0x774422); b.set(x + 1, y, 0x996633); }, 14);
                spot(4, stone(GREY, 3), 3);
                if (rnd() > 0.6) spot(5, (x, y) => { b.rect(x, y, 3, 1, 0xcc2211); b.set(x + 1, y - 1, 0xee4422); b.set(x + 1, y, 0xffeedd); b.rect(x + 1, y + 1, 1, 2, 0xddccaa); }, 2);
                break;
            case 'flowers':
                spot(4, (x, y) => {
                    const c = [0xffffff, 0xffdd22, 0xffffff, 0xdd66ee][rnd() * 4 | 0];
                    b.set(x, y - 1, c); b.set(x - 1, y, c); b.set(x + 1, y, c); b.set(x, y + 1, c); b.set(x, y, 0xffaa00);
                }, 5);
                spot(3, (x, y) => b.set(x, y, 0xffee66), 8);
                break;
            case 'straw':
                spot(4, (x, y) => { b.line(x, y, x + 3, y - 1, 0xeedd88); b.line(x, y + 1, x + 3, y, 0x776633); }, 16);
                break;
            case 'stones':
                spot(4, stone(GREY, 3), 3);
                spot(3, (x, y) => b.set(x, y, 0xeeee99), 4);
                break;
            case 'scree':
                spot(6, stone(ramp('#333 #445 #667 #889 #aab #ccc'), 5), 9);
                break;
            case 'rubble':
                spot(6, stone(ramp('#432 #654 #876 #a98 #cba #edc'), 5), 12);
                spot(3, stone(ramp('#432 #654 #876 #a98 #cba'), 2), 14);
                break;
            case 'snow':
                spot(6, (x, y) => { // small drift
                    const w = 4 + (rnd() * 5 | 0);
                    b.rect(x - (w >> 1), y, w, 1, g.ramp[n - 1]);
                    b.rect(x - (w >> 1) + 1, y + 1, w, 1, g.ramp[2]);
                }, 7);
                if (theme === 'winter' && rnd() > 0.5) spot(6, (x, y) => { b.set(x, y, 0x553322); b.set(x, y - 1, 0x774433); b.set(x + 1, y - 2, 0x774433); b.set(x - 1, y - 2, 0x553322); b.set(x + 2, y - 3, 0x553322); }, 2);
                break;
            case 'dunes':
                spot(5, stone(ramp('#632 #743 #965 #b87 #da9 #fcb'), 3), 4);
                break;
            default:
        }
    }

    // Surfaces of a road tile's neighbours, found through its track: stones and dirt get dragged across the joins.
    let lastTrack = null;

    function neighbourSurfaces(theme, info, c, r) {
        const owns = (t) => t && t.grid && t.grid[r * t.w + c] === info;
        if (!owns(lastTrack)) {
            lastTrack = null;
            for (let i = 0; !lastTrack && RTG.getTrack && i < (RTG.TRACK_COUNT || 0); i++) {
                const cls = RTG.CLASSES && RTG.CLASSES[RTG.classOf(i)];
                if (cls && cls.theme === theme && owns(RTG.getTrack(i))) lastTrack = RTG.getTrack(i);
            }
        }
        if (!lastTrack) return null;
        const at = (cc, rr, bit) => {
            const t = info.dirs & bit ? lastTrack.grid[rr * lastTrack.w + cc] : null;
            return t && t.surface !== info.surface ? t.surface : null;
        };
        return [at(c, r - 1, 1), at(c + 1, r, 2), at(c, r + 1, 4), at(c - 1, r, 8)];
    }

    /** The yard round a crossing on the level, on top of the roads that lead through it. */
    function yardShape(yard, dirs, c, r, R) {
        const roads = roadShape(dirs, R), dx = (c + 0.5) * TILE - yard.x, dy = (r + 0.5) * TILE - yard.y;
        return (x, y, o) => {
            roads(x, y, o);
            const far = Math.hypot(x + dx, y + dy), d = far - yard.r;
            o.ring = 0;
            if (d < o.d) { o.d = d; o.nx = (x + dx) / (far || 1); o.ny = (y + dy) / (far || 1); o.along = 0; }
        };
    }

    function drawTile(theme, info, vc, vr, R, joins, bend) {
        const f = noiseFields(), g = GROUND[theme] || GROUND.club, b = new Buf(TILE, TILE);
        const shape = bend || (info ? roadShape(info.dirs, R) : null);
        const surface = info && info.surface;
        const own = ROAD_BY_THEME[theme] || {};
        const rampOf = (s) => own[s] || ROAD[s] || ROAD.gravel;
        const rmp = info && rampOf(surface);
        const kerb = surface === 'asphalt' ? KERB[theme] || KERB.club : null;
        const snowy = g.bits === 'snow', sandy = g.bits === 'dunes' || g.bits === 'rubble';
        const bankWidth = HALF - R, o = { d: 1e9, wear: 0, nx: 0, ny: 0, along: 0, ring: 0 };
        // Banks are the road's own spoil pushed aside; hard roads have a narrow dusty shoulder.
        const spoil = snowy ? SNOWBANK : sandy ? g.ramp : kerb ? ramp('#321 #432 #543 #654 #765 #876') : rampOf(surface || 'dirt');
        for (let py = 0; py < TILE; py++) {
            for (let px = 0; px < TILE; px++) {
                const x = vc * TILE + px, y = vr * TILE + py, i = y * PERIOD + x;
                if (shape) shape(px + 0.5 - HALF, py + 0.5 - HALF, o);
                const d = o.d;
                let c;
                if (d <= 0) {
                    let s = surface, sr = rmp;
                    if (joins) {
                        // Ragged join: the neighbour's material thins out over a few pixels.
                        const h = hash(x, y, 31), near = [py, TILE - 1 - px, TILE - 1 - py, px];
                        for (let k = 0; k < 4; k++) if (joins[k] && h < 0.55 - near[k] / 9 + f.mid[i] * 0.5) { s = joins[k]; sr = rampOf(s); }
                    }
                    c = roadPixel(s, sr, x, y, i, o.wear, Math.max(0, 1 + d / 11), f);
                    if (kerb) {
                        if (o.ring) {
                            if (d > -5) {
                                // Painted blocks with a rounded top, lit on the side towards the light.
                                const parts = o.ring < 0 && !bend ? 5 : 21;
                                const k = kerb[Math.min(parts - 1, Math.floor(o.along / (Math.PI / 2) * parts)) & 1];
                                const lit = -(o.nx * 0.6 + o.ny * 0.8) * (d + 2.5) / 2.5;
                                c = pick(k, 0.62 + lit * 0.42 + (hash(x, y, 9) - 0.5) * 0.2, x, y, 0.2);
                            } else if (d > -6) c = rmp[1];
                        } else if (d > -4 && d < -1.9 && hash(x >> 1, y >> 1, 13) > 0.12) c = pick(PAINT, 0.6 + f.mid[i] * 0.4, x, y, 0.6);
                    } else if (d > -1.2) c = pick(sr, 0.2 - 0.12 * (o.nx + o.ny), x, y, 0.4); // foot of the bank
                } else {
                    c = groundPixel(g, x, y, i, f);
                    const ragged = bankWidth * (snowy ? 0.95 : sandy ? 0.85 : 0.42) + f.mid[i] * (snowy ? 3 : 7);
                    const width = Math.max(2, Math.min(bankWidth - 0.5, ragged));
                    if (d < width) {
                        // Bank cross-section: steep face to the road, rounded top, gentle outside.
                        const t = d / width, slope = t < 0.4 ? 1 - t * 1.6 : -(t - 0.4) * 0.9;
                        const faces = o.nx * 0.6 + o.ny * 0.8; // > 0: the face looks to the light
                        const v = (snowy ? 0.72 : 0.52) + faces * slope * (snowy ? 0.5 : 0.45) + f.bump[i] * 0.16;
                        c = pick(spoil, v, x, y, 0.6);
                    } else if (d < width + 1.2) c = g.ramp[snowy || sandy ? 2 : 1];
                }
                b.d[py * TILE + px] = c;
            }
        }
        const rnd = rng(vc * 17 + vr * 131 + (info ? info.dirs * 1009 : 7) + theme.length * 77);
        const probe = {};
        const clear = (x, y) => { if (!shape) return 99; shape(x + 0.5 - HALF, y + 0.5 - HALF, probe); return probe.d; };
        sprinkle(b, theme, g, rnd, clear);
        if (surface === 'asphalt') scars(b, rmp, rnd, clear);
        if (info && (snowy || g.bits === 'dunes')) edgeMarkers(b, info.dirs, R, snowy, clear);
        return b.canvas();
    }

    /** Snow stakes or painted stones just outside the road, so white-on-white and sand-on-sand roads read at a glance. */
    function edgeMarkers(b, dirs, R, snowy, clear) {
        const put = (x, y) => {
            x = Math.round(x); y = Math.round(y);
            if (x < 3 || y < 7 || x > 92 || y > 92 || clear(x, y) < 1) return;
            if (snowy) {
                b.rect(x + 1, y + 1, 4, 1, 0x7799bb);
                b.rect(x, y - 5, 2, 7, 0xdd3311);
                b.rect(x, y - 5, 1, 7, 0xff7733);
                b.rect(x, y - 3, 2, 2, 0xffffff);
            } else {
                b.rect(x - 1, y, 5, 3, 0x773311);
                b.rect(x - 1, y - 1, 4, 3, 0xccbbaa);
                b.rect(x - 1, y - 1, 3, 1, 0xffffff);
                b.set(x + 2, y + 1, 0x887766);
            }
        };
        const off = R + 4;
        for (const s of [-1, 1]) {
            for (const k of [-32, 0, 32]) {
                if ((dirs & 10) === 10) put(HALF + k, HALF + s * off + (s < 0 ? 0 : 3));
                if ((dirs & 5) === 5) put(HALF + s * off, HALF + k);
            }
        }
        for (const sy of [-1, 1]) {
            for (const sx of [-1, 1]) {
                if (!(dirs & (sy < 0 ? 1 : 4)) || !(dirs & (sx < 0 ? 8 : 2))) continue;
                for (const t of [0.22, 0.5, 0.78, 1.06, 1.34]) {
                    put(HALF + sx * (HALF - Math.cos(t) * (HALF + off)), HALF + sy * (HALF - Math.sin(t) * (HALF + off)));
                }
            }
        }
    }

    /** Cracks and repair patches in old asphalt. */
    function scars(b, rmp, rnd, clear) {
        for (let k = 0; k < 2; k++) {
            let x = 12 + rnd() * 72, y = 12 + rnd() * 72, a = rnd() * 6.28;
            const n = 10 + rnd() * 24;
            for (let i = 0; i < n; i++) {
                if (clear(x, y) < -8 && x > 2 && y > 2 && x < 93 && y < 93) { b.set(x, y, rmp[1]); if (i % 3) b.set(x + 1, y + 1, rmp[6]); }
                a += (rnd() - 0.5) * 1.5;
                x += Math.cos(a);
                y += Math.sin(a);
            }
        }
        if (rnd() > 0.55) {
            const x0 = 18 + rnd() * 40 | 0, y0 = 18 + rnd() * 40 | 0, w = 10 + rnd() * 12 | 0, h = 8 + rnd() * 12 | 0;
            for (let y = 0; y < h; y++) {
                for (let x = 0; x < w; x++) {
                    if (clear(x0 + x, y0 + y) > -9) continue;
                    const edge = x === 0 || y === 0 || x === w - 1 || y === h - 1;
                    b.set(x0 + x, y0 + y, edge ? rmp[1] : mix(b.get(x0 + x, y0 + y), 0x111122, 0.25));
                }
            }
        }
    }

    art.tile = (theme, info, c, r, roadHalf, yard) => {
        const vc = c & 3, vr = r & 3, R = roadHalf || 36;
        const joins = info ? neighbourSurfaces(theme, info, c, r) : null;
        const mixed = joins && joins.some(Boolean) ? joins : null;
        const key = 'tile' + theme + vc + vr + (info ? info.surface + info.dirs + '/' + R + (mixed ? mixed.join() : '') : '');
        if (yard && !(info && info.arc) && Math.hypot((c + 0.5) * TILE - yard.x, (r + 0.5) * TILE - yard.y) < yard.r + 80) {
            const tile = info || yard;
            return memo(key + 'yard' + [c, r, yard.x, yard.y, yard.r, yard.surface], () => drawTile(theme, tile, vc, vr, R, mixed, yardShape(yard, tile.dirs, c, r, R)));
        }
        if (info && info.arc) return memo(key + 'arc' + [c, r, info.arc.x, info.arc.y, info.arc.rad], () => drawTile(theme, info, vc, vr, R, null, arcShape(info.arc, c, r, R)));
        return memo(key, () => drawTile(theme, info, vc, vr, R, mixed));
    };

    /** Chequered line with a painted border. horizontal = cars travel left-right, so the line stands upright. */
    art.finishLine = (horizontal) => memo('finish' + !!horizontal, () => {
        const len = 70, wide = 14, b = horizontal ? new Buf(wide, len) : new Buf(len, wide);
        for (let y = 0; y < len; y++) {
            for (let x = 0; x < wide; x++) {
                const worn = hash(x, y, 3);
                if (worn > 0.95) continue; // paint has flaked off here
                const border = x < 1 || x > wide - 2;
                const white = border || (Math.floor((x - 1) / 4) + Math.floor(y / 5)) & 1;
                const c = white ? pick(PAINT, 0.75 + worn * 0.25, x, y, 0.4) : worn > 0.6 ? 0x222233 : 0x111122;
                if (horizontal) b.set(x, y, c);
                else b.set(y, x, c);
            }
        }
        return b.canvas();
    });

    // ------------------------------------------------------------------ trackside objects
    //
    // Props stand upright and are seen from the front and slightly above; (ox, oy) is the middle of the foot.
    // Heights stay within the TALL table of tracks.js so nothing hides the road. Several types have variants:
    // each request hands out the next one, so a forest or a grandstand does not look cloned.

    /** Outline, ground shadow and packaging. rx, ry = size of the shadow on the ground. */
    function finish(b, ox, oy, rx, ry, ink = INK) {
        if (ink >= 0) b.outline(ink);
        if (rx) {
            b.shade = new Uint8Array(b.w * b.h);
            const cx = ox + rx * 0.45, cy = oy - ry * 0.2;
            for (let y = 0; y < b.h; y++) {
                for (let x = 0; x < b.w; x++) {
                    const dx = (x + 0.5 - cx) / rx, dy = (y + 0.5 - cy) / ry;
                    if (dx * dx + dy * dy < 1) b.shade[y * b.w + x] = 95;
                }
            }
        }
        return { img: b.canvas(), ox, oy };
    }

    /** Small-font text inside a pixel buffer. */
    function write(b, str, x, y, c, center) {
        if (center) x = Math.round(x - art.textWidth(str) / 2);
        for (const ch of str) {
            if (ch === ' ') { x += 4; continue; }
            const g = glyphOf('small', ch);
            g.rows.forEach((row, j) => row.forEach((on, i) => { if (on) b.set(x + i, y + g.top + j, typeof c === 'function' ? c(j) : c); }));
            x += g.w + 1;
        }
    }

    /** Leafy clump: a ball broken up into leaf-sized bits of light and dark. */
    function leaves(b, cx, cy, r, rmp, seed) {
        b.plot(cx - r - 1, cy - r - 1, 2 * r + 3, 2 * r + 3, (x, y) => {
            const dx = (x + 0.5 - cx) / r, dy = (y + 0.5 - cy) / r;
            const q = dx * dx + dy * dy + (hash(x >> 1, y >> 1, seed) - 0.5) * 0.35;
            if (q > 1) return -1;
            const leaf = hash(x >> 1, y, seed + 1) - 0.5;
            return pick(rmp, 0.46 - 0.3 * dx - 0.36 * dy - 0.1 * q + leaf * 0.34, x, y, 0.4);
        });
    }

    const TREE_RAMPS = {
        forest: R.leaf, club: ramp('#021 #132 #243 #264 #385 #5a6 #9d7'), field: ramp('#130 #241 #352 #473 #694 #8b5 #bd7'),
        farm: ramp('#120 #231 #342 #463 #584 #7a4 #ad6'), mountain: ramp('#210 #420 #641 #972 #c93 #eb5 #fd8'), desert: ramp('#231 #342 #453 #674 #895 #ab7 #cd9')
    };

    function conifer(v, snowy) {
        const tall = 37 - v % 3 * 3, b = new Buf(32, 44), cx = 15, foot = 40, top = foot - tall + 1;
        b.rect(cx - 1, foot - 5, 3, 5, 0x553322);
        b.rect(cx - 1, foot - 5, 1, 5, 0x885533);
        const tiers = 4, rmp = v & 1 ? R.pine : ramp('#010 #021 #132 #143 #264 #485 #7a7');
        for (let t = tiers - 1; t >= 0; t--) { // lowest first, each skirt overlaps the one below
            const y0 = top + t * (tall - 12) / tiers, y1 = y0 + (tall - 4) / tiers + 4.5, half = 3.5 + t * 2.8;
            for (let y = Math.floor(y0); y <= y1; y++) {
                const k = (y - y0) / (y1 - y0), jag = hash(y, t, v) * 1.6;
                const w = half * Math.pow(k, 0.85) + jag * k;
                for (let x = Math.floor(cx + 0.5 - w); x < cx + 0.5 + w; x++) {
                    const dx = (x + 0.5 - cx - 0.5) / (w || 1);
                    if (y > y1 - 2 && hash(x, t, v + 3) > 0.55) continue; // ragged hem
                    let c = pick(rmp, 0.5 - dx * 0.3 - k * 0.28 + (hash(x, y, v) - 0.5) * 0.3, x, y, 0.4);
                    if (snowy && k < 0.72 - Math.abs(dx) * 0.2 + (hash(x, t, v + 9) - 0.5) * 0.45) c = pick(R.snow, 0.84 - dx * 0.24 - k * 0.3, x, y, 0.6);
                    b.set(x, y, c);
                }
            }
        }
        return finish(b, cx, foot, 11, 4, 0x001111);
    }

    function boulder(v, theme) {
        const rmp = theme === 'desert' ? ramp('#421 #632 #853 #a64 #c86 #ea8 #fdb') : theme === 'quarry' ? ramp('#433 #554 #776 #998 #bba #ddc #fff')
            : ramp('#223 #334 #556 #778 #99a #bbc #eef');
        const w = 17 + v % 3 * 2, h = 12 + v % 2 * 3, b = new Buf(w + 12, h + 8), ox = (w + 6) / 2 | 0, oy = h + 3;
        const rnd = rng(v * 71 + 5), pts = [];
        for (let i = 0; i < 9; i++) {
            const a = Math.PI + i / 8 * Math.PI, k = 0.82 + rnd() * 0.2;
            pts.push([ox + Math.cos(a) * w / 2 * k, oy - 2 + Math.sin(a) * h * k]);
        }
        pts.push([ox + w * 0.42, oy + 1], [ox - w * 0.4, oy + 1]);
        const px = ox + 1 - v % 3, py = oy - h * 0.5; // facets meet here
        b.poly(pts, (x, y) => {
            const dx = x - px, dy = y - py;
            const v0 = dy < -Math.abs(dx) * 0.35 ? 0.82 : dx < 0 ? 0.6 : dx > w * 0.22 ? 0.2 : 0.36;
            return pick(rmp, v0 + (hash(x, y >> 1, v) - 0.5) * 0.22, x, y, 0.6);
        });
        if (theme === 'winter' || theme === 'alpine') {
            b.poly(pts, (x, y) => y < py - 1 + Math.abs(x - px) * 0.1 - hash(x >> 1, 1, v) * 3 ? pick(R.snow, 0.95 - (x - px) / w * 0.5, x, y, 0.5) : -1);
        }
        return finish(b, ox, oy, w * 0.55, 4);
    }

    /** One spectator, about 6 x 13, waving or not. */
    function fan(b, x, y, rnd) {
        const shirts = [0xdd2222, 0x2255dd, 0xffcc11, 0x22aa33, 0xeeeeee, 0xff7711, 0x9933cc, 0x33bbcc];
        const skin = [0xffccaa, 0xeebb99, 0xbb7744, 0x885533][rnd() * 4 | 0], hair = [0x442211, 0xddaa55, 0x222222, 0xbb5522, 0xdd2222, 0x2255dd][rnd() * 6 | 0];
        const c = shirts[rnd() * 8 | 0], d = mix(c, 0x110022, 0.4);
        b.rect(x + 1, y - 3, 1, 3, 0x223355); b.rect(x + 3, y - 3, 1, 3, 0x223355);
        b.rect(x, y - 8, 5, 5, c); b.rect(x + 4, y - 7, 1, 4, d); b.rect(x + 1, y - 4, 3, 1, d);
        b.rect(x + 1, y - 11, 3, 3, skin); b.rect(x + 1, y - 12, 3, 1, hair); b.set(x + 3, y - 11, hair);
        if (rnd() > 0.55) { b.rect(x - 1, y - 12, 1, 5, skin); b.rect(x + 5, y - 12, 1, 5, skin); } else { b.rect(x - 1, y - 7, 1, 3, d); b.rect(x + 5, y - 7, 1, 3, d); }
    }

    function gable(b, x, y, w, wall, roof, rmpWall, rmpRoof, plank) {
        // Front wall with planks, then a gambrel or plain gable roof seen slightly from above.
        b.plot(x, y - wall, w, wall, (px, py) => pick(rmpWall, 0.62 - (px - x) / w * 0.22 - ((px - x) % plank === 0 ? 0.22 : 0) + (hash(px >> 1, py, 4) - 0.5) * 0.1, px, py, 0.5));
        b.plot(x - 3, y - wall - roof, w + 6, roof, (px, py) => {
            const k = (py - (y - wall - roof)) / roof, inset = (1 - k) * 5;
            if (px < x - 3 + inset || px >= x + w + 3 - inset) return -1;
            return pick(rmpRoof, 0.78 - k * 0.42 - (py % 3 === 0 ? 0.16 : 0) + (hash(px >> 2, py / 3 | 0, 8) - 0.5) * 0.16, px, py, 0.5);
        });
        b.rect(x - 3, y - wall - 1, w + 6, 1, rmpRoof[0]);
    }

    function window2(b, x, y, w, h, lit) {
        b.rect(x - 1, y - 1, w + 2, h + 2, 0xeeeeee);
        b.grad(x, y, w, h, lit ? ramp('#a50 #e92 #fd5 #ffb') : R.glass, lit ? 0.9 : 0.75, lit ? 0.4 : 0.2);
        b.rect(x + (w >> 1), y, 1, h, 0xeeeeee);
    }

    const ADS = [
        ['NITRO', 'COLA', '#d22', '#fff'], ['MOOSE', 'TYRES', '#fc1', '#111'], ['RUST-EX', 'PAINT', '#147', '#fd6'], ['TURBO', 'SAUNA', '#722', '#fc8'],
        ['BERTIL', 'OIL CO', '#152', '#ffc'], ['MEGA', 'SPARK', '#314', '#6ef'], ['CRISPY', 'BREAD', '#e70', '#fff']
    ];

    const PROP_ART = {
        tree(v, theme) {
            const b = new Buf(40, 42), cx = 18, foot = 37, rmp = TREE_RAMPS[theme] || R.leaf, s = v * 13;
            b.rect(cx - 2, foot - 12, 4, 12, 0x553311);
            b.rect(cx - 2, foot - 12, 1, 12, 0x996633);
            b.rect(cx + 1, foot - 12, 1, 12, 0x331100);
            b.rect(cx - 3, foot - 1, 6, 1, 0x553311);
            const j = (k) => (hash(k, v, 5) - 0.5) * 3;
            leaves(b, cx - 6 + j(1), foot - 15, 7, rmp, s);
            leaves(b, cx + 7 + j(2), foot - 14, 7, rmp, s + 1);
            leaves(b, cx + 5 + j(3), foot - 22, 7, rmp, s + 2);
            leaves(b, cx - 3 + j(4), foot - 23, 9, rmp, s + 3);
            return finish(b, cx, foot, 13, 5, 0x001100);
        },
        pine: (v) => conifer(v, false),
        snowpine: (v) => conifer(v, true),
        palm(v) {
            const b = new Buf(44, 44), cx = 20, foot = 40, lean = v & 1 ? 4 : -4;
            let tx = cx, ty = foot;
            for (let i = 0; i < 26; i++) {
                const k = i / 25;
                tx = Math.round(cx + lean * k * k); ty = foot - 1 - i;
                b.rect(tx - 1, ty, 3, 1, i % 4 === 0 ? 0x664422 : 0xaa7744);
                b.set(tx - 1, ty, i % 4 === 0 ? 0x885533 : 0xddaa66);
                b.set(tx + 1, ty, 0x775533);
            }
            const rmp = ramp('#021 #142 #263 #485 #7a5 #ad6');
            for (const [ex, ey, bend] of [[-15, 7, 9], [15, 8, 9], [-16, -1, 7], [16, 0, 7], [-9, -7, 5], [10, -7, 5], [-6, 11, 4], [7, 11, 4]]) {
                for (let i = 0; i <= 16; i++) {
                    const k = i / 16, x = Math.round(tx + ex * k), y = Math.round(ty + ey * k * k - bend * Math.sin(k * Math.PI) * 0.7);
                    const c = pick(rmp, 0.72 - (ey > 5 ? 0.35 : 0) - (ex > 0 ? 0.12 : 0), x, y, 0.8);
                    b.set(x, y, mix(c, 0xffffaa, 0.25));
                    b.set(x, y + 1, c);
                    if (i > 2 && i % 2) b.set(x, y + 2, mix(c, 0x001111, 0.35));
                }
            }
            b.disc(tx - 1, ty + 2, 1.6, 0x774411); b.disc(tx + 2, ty + 3, 1.6, 0x553300);
            return finish(b, cx, foot, 12, 4, 0x001111);
        },
        cactus(v) {
            const b = new Buf(26, 26), cx = 11, foot = 23, rmp = ramp('#021 #132 #253 #374 #596 #8b7 #be9');
            const limb = (x, y0, y1, w) => {
                for (let y = y0; y <= y1; y++) for (let i = 0; i < w; i++) if (!(y === y0 && (i === 0 || i === w - 1))) b.set(x + i, y, pick(rmp, 0.85 - i / w * 0.75 - (i & 1 ? 0.15 : 0), x + i, y, 0.2));
            };
            limb(cx - 2, foot - 19 + v % 3 * 2, foot, 5);
            limb(cx - 8, foot - 14, foot - 8, 3); b.rect(cx - 7, foot - 9, 5, 2, rmp[3]); b.rect(cx - 7, foot - 9, 5, 1, rmp[4]);
            if (v % 3 !== 1) { limb(cx + 5, foot - 16, foot - 6, 3); b.rect(cx + 3, foot - 7, 4, 2, rmp[1]); }
            if (v & 1) { b.rect(cx - 1, foot - 20 + v % 3 * 2, 3, 1, 0xff5588); b.set(cx, foot - 21 + v % 3 * 2, 0xffaacc); }
            return finish(b, cx, foot, 8, 3);
        },
        rock: boulder,
        tyres(v) {
            const b = new Buf(24, 24), cx = 10, foot = 20;
            for (let k = 0; k < 4; k++) {
                const y = foot - 4 - k * 3, c = (k + v) & 1 ? ramp('#500 #911 #d22 #f65') : ramp('#667 #99a #dde #fff');
                for (let i = 0; i < 15; i++) {
                    const round = i === 0 || i === 14 ? 1 : 0;
                    b.rect(cx - 7 + i, y + round, 1, 4 - round, 0x111122);
                    if (!round) b.rect(cx - 7 + i, y + 1, 1, 2, pick(c, 0.9 - i / 14 * 0.8, i, y, 0.3));
                }
            }
            b.plot(cx - 7, foot - 17, 15, 6, (x, y) => {
                const q = Math.pow((x + 0.5 - cx - 0.5) / 7.5, 2) + Math.pow((y + 0.5 - foot + 14) / 3, 2);
                return q > 1 ? -1 : q < 0.25 ? 0x000011 : q < 0.6 ? 0x333344 : x < cx ? 0x778899 : 0x445566;
            });
            return finish(b, cx, foot, 9, 4);
        },
        cone() {
            const b = new Buf(16, 15), cx = 6, foot = 12;
            b.rect(cx - 4, foot - 2, 9, 2, 0xbb3300); b.rect(cx - 4, foot - 2, 8, 1, 0xff7722);
            for (let i = 0; i < 9; i++) {
                const w = 1 + (i * 0.66 | 0), y = foot - 11 + i, white = i > 2 && i < 6;
                b.rect(cx - (w >> 1), y, w, 1, white ? 0xddddee : 0xee5511);
                b.set(cx - (w >> 1), y, white ? 0xffffff : 0xffaa55);
                if (w > 2) b.set(cx - (w >> 1) + w - 1, y, white ? 0x9999aa : 0xaa3300);
            }
            return finish(b, cx, foot, 5, 2);
        },
        bale(v, theme) {
            const b = new Buf(28, 22), cx = 12, foot = 18, rmp = ramp('#531 #742 #963 #b84 #da5 #ec7 #fea');
            b.plot(cx - 10, foot - 14, 21, 14, (x, y) => {
                const face = Math.hypot((x + 0.5 - cx - 4.5), (y + 0.5 - foot + 7) * 0.95), body = x < cx + 4 && x >= cx - 10 && !(x < cx - 8 && (y < foot - 12 || y > foot - 3));
                if (face < 6.8) return pick(rmp, 0.62 + (Math.sin(face * 2.2) > 0.2 ? 0.14 : -0.16) - (y - foot + 7) * 0.02, x, y, 0.3); // spiral end
                if (!body) return -1;
                return pick(rmp, 0.95 - (y - foot + 14) / 14 * 0.85 + (hash(x >> 1, y, v) - 0.5) * 0.24, x, y, 0.4);
            });
            if (theme === 'winter') b.plot(cx - 9, foot - 15, 17, 3, (x, y) => hash(x >> 1, 2, v) * 2 + y > foot - 12.6 ? -1 : 0xeeffff);
            return finish(b, cx, foot, 11, 4);
        },
        barrel(v, theme) {
            const b = new Buf(20, 22), cx = 8, foot = 18, paint = [R.red, R.blue, R.yellow, R.rust][theme === 'desert' ? v % 2 * 3 : v & 3];
            for (let y = foot - 13; y < foot; y++) {
                for (let i = 0; i < 11; i++) {
                    if (y === foot - 1 && (i < 1 || i > 9)) continue;
                    const hoop = y === foot - 10 || y === foot - 5, band = y > foot - 9 && y < foot - 5 && v % 2 === 0;
                    b.set(cx - 5 + i, y, pick(band ? R.white : paint, 0.74 - Math.abs(i - 3) * 0.085 + (hoop ? 0.16 : 0), i, y, 0.3));
                }
            }
            b.plot(cx - 5, foot - 16, 11, 5, (x, y) => {
                const q = Math.pow((x + 0.5 - cx - 0.5) / 5.5, 2) + Math.pow((y + 0.5 - foot + 13.5) / 2.5, 2);
                return q > 1 ? -1 : q > 0.55 ? paint[5] : paint[2];
            });
            return finish(b, cx, foot, 7, 3);
        },
        fence(v, theme) {
            // 22 px wide without outline at the ends, so a row of them joins into one rail fence.
            const b = new Buf(26, 20), foot = 16, rmp = theme === 'club' ? R.white : ramp('#321 #543 #764 #986 #ba8 #dca #fed');
            for (const y of [foot - 10, foot - 5]) {
                b.rect(0, y - 1, 22, 1, INK);
                for (let x = 0; x < 22; x++) { b.set(x, y, pick(rmp, 0.85, x, y, 0.6)); b.set(x, y + 1, pick(rmp, 0.55 + (hash(x >> 2, y, 3) - 0.5) * 0.3, x, y, 0.4)); }
                b.rect(0, y + 2, 22, 1, INK);
            }
            b.rect(8, foot - 14, 6, 15, INK);
            b.rect(9, foot - 13, 4, 13, rmp[3]); b.rect(9, foot - 13, 1, 13, rmp[6]); b.rect(12, foot - 13, 1, 13, rmp[1]); b.rect(9, foot - 13, 4, 1, rmp[6]);
            return finish(b, 11, foot, 6, 2, -1);
        },
        barn(v) {
            const b = new Buf(70, 56), x = 7, foot = 51, w = 50, red = ramp('#400 #611 #822 #a32 #c43 #e65');
            gable(b, x, foot, w, 25, 21, red, v & 1 ? ramp('#223 #334 #445 #667 #889 #aab') : ramp('#311 #422 #644 #855 #a76 #c98'), 4);
            b.rect(x, foot - 25, 2, 25, 0xeeeeee); b.rect(x + w - 2, foot - 25, 2, 25, 0xbbbbcc); // corner boards
            b.box(x + 16, foot - 19, 18, 19, red[1], 0xeeeeee, 0xbbbbcc);
            b.line(x + 17, foot - 18, x + 24, foot - 2, 0xeeeeee); b.line(x + 24, foot - 18, x + 17, foot - 2, 0xddddee);
            b.line(x + 26, foot - 18, x + 32, foot - 2, 0xeeeeee); b.line(x + 32, foot - 18, x + 26, foot - 2, 0xddddee);
            b.rect(x + 25, foot - 18, 1, 18, INK);
            window2(b, x + 6, foot - 15, 6, 6); window2(b, x + 38, foot - 15, 6, 6);
            b.rect(x + 20, foot - 42, 10, 9, 0xeeeeee); b.rect(x + 21, foot - 41, 8, 8, 0x331111); b.rect(x + 22, foot - 36, 6, 3, 0xddaa44); // hay loft
            return finish(b, x + 25, foot, 30, 8);
        },
        house(v, theme) {
            const b = new Buf(62, 50), x = 7, foot = 45, w = 42, cold = theme === 'winter' || theme === 'alpine';
            const wall = cold ? ramp('#210 #321 #532 #743 #965 #b87') : [ramp('#631 #852 #a73 #c94 #eb6 #fd9'), ramp('#457 #679 #89b #abd #cde #eff'), ramp('#400 #611 #822 #a32 #c43 #e65')][v % 3];
            gable(b, x, foot, w, 20, 18, wall, cold ? R.snow : ramp('#211 #422 #633 #844 #a65 #c87'), cold ? 99 : 3);
            if (cold) {
                for (let y = foot - 18; y < foot; y += 4) b.rect(x, y, w, 1, wall[0]); // logs
                b.plot(x - 3, foot - 21, w + 6, 4, (px, py) => py < foot - 19 + hash(px >> 1, 3, v) * 2.6 ? 0xddeeff : -1);
            }
            b.box(x + 17, foot - 14, 8, 14, cold ? 0x774422 : 0x336655, 0xeeeeee, 0x999999);
            b.set(x + 23, foot - 7, 0xffdd44);
            window2(b, x + 5, foot - 14, 8, 7, cold); window2(b, x + 30, foot - 14, 8, 7, cold);
            b.rect(x + 31, foot - 40, 6, 9, 0x995544); b.rect(x + 31, foot - 40, 2, 9, 0xcc8866); b.rect(x + 30, foot - 41, 8, 2, cold ? 0xffffff : 0x664433);
            return finish(b, x + 21, foot, 26, 7);
        },
        crowd(v) {
            const b = new Buf(32, 22), rnd = rng(v * 991 + 17), foot = 19;
            for (let k = 0; k < 4; k++) fan(b, 3 + k * 6 + (rnd() * 2 | 0), foot - 4, rnd);
            b.outline(INK);
            const front = new Buf(32, 22);
            for (let k = 0; k < 4; k++) fan(front, 1 + k * 6 + (rnd() * 2 | 0), foot - (rnd() * 2 | 0), rnd);
            front.outline(INK);
            b.blit(front, 0, 0);
            return finish(b, 14, foot - 1, 13, 4, -1);
        },
        tent(v, theme) {
            const b = new Buf(48, 34), x = 5, foot = 29, w = 32;
            const paint = theme === 'desert' ? ramp('#532 #754 #976 #b98 #dba #fec') : [R.red, R.blue, R.orange, R.yellow][v & 3];
            b.rect(x + 1, foot - 13, 2, 13, 0xccccdd); b.rect(x + w - 3, foot - 13, 2, 13, 0x8888aa);
            b.grad(x + 3, foot - 12, w - 6, 12, ramp('#112 #223 #334'), 0.1, 0.9);
            b.rect(x + 7, foot - 6, 11, 4, 0x997755); b.rect(x + 7, foot - 7, 11, 1, 0xddbb88); // work bench
            b.rect(x + 21, foot - 7, 5, 6, 0xcc2222); b.rect(x + 21, foot - 5, 5, 1, 0xffffff);
            b.plot(x - 2, foot - 25, w + 4, 13, (px, py) => {
                const k = (py - foot + 25) / 12, half = 3 + k * (w / 2 - 1);
                const dx = (px + 0.5 - x - w / 2) / half;
                if (Math.abs(dx) > 1 || k > 0.9 && (px & 3) === 0) return -1;
                const stripe = Math.floor((dx + 1) * 3.5) & 1;
                return pick(stripe ? R.white : paint, 0.74 - dx * 0.22 - k * 0.2, px, py, 0.5);
            });
            return finish(b, x + 16, foot, 18, 6);
        },
        flag(v) {
            const b = new Buf(22, 28), foot = 25, x = 4, c = [R.red, R.yellow, R.blue, null][v & 3];
            b.rect(x, foot - 22, 1, 22, 0xeeeeee); b.rect(x + 1, foot - 22, 1, 22, 0x8888aa);
            for (let i = 0; i < 12; i++) {
                const y = foot - 21 + Math.round(Math.sin(i * 0.65) * 1.4), lit = 0.6 + Math.cos(i * 0.65) * 0.25;
                for (let j = 0; j < 8; j++) b.set(x + 2 + i, y + j, c ? pick(j > 2 && j < 5 ? R.white : c, lit, i, j, 0.3) : (i >> 1) + (j >> 1) & 1 ? pick(R.white, lit, i, j, 0.2) : 0x222233);
            }
            return finish(b, x, foot, 5, 2);
        },
        sign(v, theme, a) {
            // Chevron board: points the way the track goes. a = direction after the corner.
            const b = new Buf(30, 28), foot = 24, x = 3, dx = Math.round(Math.cos(a)), dy = Math.round(Math.sin(a));
            if (!dx) { // up or down: an upright board with two bold arrowheads, since flat ones melt into a blob
                b.rect(x + 7, foot - 4, 2, 4, 0x9999aa); b.rect(x + 14, foot - 4, 2, 4, 0x666677);
                b.box(x + 3, foot - 22, 17, 19, 0x112233, 0xffffff, 0xbbbbcc);
                for (let k = 0; k < 2; k++) for (let j = -6; j < 7; j++) b.rect(x + 11 + j, foot - 20 + k * 7 + (dy < 0 ? Math.abs(j) : 6 - Math.abs(j)), 1, 3, 0xffcc11);
                return finish(b, x + 11, foot, 9, 3);
            }
            b.rect(x + 4, foot - 8, 2, 8, 0x9999aa); b.rect(x + 17, foot - 8, 2, 8, 0x666677);
            b.box(x, foot - 19, 23, 12, 0x112233, 0xffffff, 0xbbbbcc);
            for (let k = 0; k < 3; k++) {
                for (let j = -4; j < 5; j++) {
                    b.rect(x + (dx > 0 ? 5 : 3) + k * 6 + (dx > 0 ? 1 - Math.abs(j) / 2 : Math.abs(j) / 2) + 1, foot - 13 + j, 2, 1, 0xffcc11);
                }
            }
            return finish(b, x + 11, foot, 11, 3);
        },
        lamp() {
            const b = new Buf(26, 34), foot = 31, x = 11;
            b.rect(x, foot - 24, 2, 24, 0xaaaabb); b.rect(x + 1, foot - 24, 1, 24, 0x556677);
            b.rect(x - 2, foot - 2, 6, 2, 0x778899);
            b.box(x - 8, foot - 29, 18, 8, 0x445566, 0x99aabb, 0x223344);
            for (let k = 0; k < 3; k++) { b.rect(x - 6 + k * 5, foot - 27, 4, 4, 0xffeeaa); b.rect(x - 5 + k * 5, foot - 26, 2, 2, 0xffffff); }
            return finish(b, x + 1, foot, 7, 3);
        },
        truck(v, theme) {
            // Service lorry, side view: box body, cab, stripe.
            const b = new Buf(52, 30), x = 4, foot = 25, c = [R.blue, R.red, R.orange, R.white][(v + (theme === 'desert' ? 2 : 0)) & 3], s = c === R.white ? R.red : R.white;
            b.grad(x, foot - 21, 27, 18, c, 0.78, 0.36);
            b.rect(x, foot - 21, 27, 1, c[5]); b.rect(x, foot - 21, 1, 18, c[5]);
            for (let i = 0; i < 27; i++) { const y = foot - 9 - (i >> 1); b.rect(x + i, y > foot - 20 ? y : foot - 20, 1, 4, pick(s, 0.7 - i / 90, i, y, 0.4)); }
            b.rect(x + 27, foot - 6, 2, 3, 0x222233);
            b.grad(x + 29, foot - 16, 9, 13, c, 0.85, 0.4); b.rect(x + 36, foot - 9, 3, 6, c[2]);
            b.poly([[x + 31, foot - 14], [x + 36, foot - 14], [x + 38, foot - 9], [x + 31, foot - 9]], (px, py) => pick(R.glass, 0.85 - (px + py - x - foot + 14 - 31) * 0.07, px, py, 0.3));
            b.rect(x + 37, foot - 6, 2, 2, 0xffffaa);
            for (const wx of [x + 5, x + 11, x + 32]) { b.disc(wx + 0.5, foot - 2, 3.4, 0x222233); b.disc(wx + 0.5, foot - 2, 1.5, 0x99aabb); }
            return finish(b, x + 19, foot, 22, 5);
        },
        wreck(v) {
            // An old racer that never made it home: no wheels, no glass, all rust.
            const rel = new Relief(34, 22, 4, 17, 11), M = carMats(rel, v & 7);
            M.glint = M.black;
            M.tyre = M.gun;
            M.glass = M.black;
            M.roof = v & 1 ? M.rust : M.roof;
            M.primer = M.rust;
            CAR_MODELS[v % 4](rel, M);
            const rust = rng(v + 3);
            for (let k = 0; k < 9; k++) rel.paint(S.circ((rust() - 0.5) * 24, (rust() - 0.5) * 12, 1 + rust() * 2.6), M.rust);
            const b = rel.render(0.35 + v * 0.9, 40, { dither: 0.3 });
            const r = finish(b, 20, 22, 14, 9);
            return r;
        },
        bush(v, theme) {
            const dry = theme === 'desert' || theme === 'quarry', cold = theme === 'winter' || theme === 'alpine';
            const b = new Buf(28, 20), cx = 12, foot = 16, rmp = dry ? ramp('#321 #542 #763 #985 #ba7 #dc9') : cold ? R.pine : TREE_RAMPS[theme] || R.leaf;
            leaves(b, cx - 4, foot - 5, 5, rmp, v * 7);
            leaves(b, cx + 5, foot - 4.5, 4.6, rmp, v * 7 + 1);
            leaves(b, cx + 1, foot - 7, 5, rmp, v * 7 + 2);
            if (cold) b.plot(2, 1, 22, foot - 5, (x, y) => b.get(x, y) >= 0 && y < foot - 6 + Math.abs(x - cx) * 0.25 + hash(x >> 1, 2, v) * 3 - 1.5 ? pick(R.snow, 0.95 - (y - foot + 12) * 0.05 - (x - cx) * 0.02, x, y, 0.5) : -1);
            if (!dry && !cold && v & 1) for (let k = 0; k < 5; k++) b.set(cx - 6 + hash(k, v, 1) * 13, foot - 10 + hash(k, v, 2) * 8, [0xffffff, 0xff4466, 0xffdd44][v % 3]);
            return finish(b, cx, foot, 10, 3);
        },
        billboard(v) {
            const ad = ADS[v % ADS.length], b = new Buf(62, 42), x = 4, foot = 37, w = 50, base = hex(ad[2]), ink = hex(ad[3]);
            const rmp = [mix(base, 0x000022, 0.5), mix(base, 0x000022, 0.25), base, mix(base, 0xffffff, 0.25), mix(base, 0xffffff, 0.5)];
            b.rect(x + 6, foot - 12, 3, 12, 0x887766); b.rect(x + 40, foot - 12, 3, 12, 0x665544);
            b.rect(x, foot - 35, w, 25, 0x99aabb); b.rect(x, foot - 35, w, 1, 0xffffff); b.rect(x + w - 1, foot - 34, 1, 24, 0x445566); b.rect(x, foot - 11, w, 1, 0x445566);
            b.plot(x + 2, foot - 33, w - 4, 21, (px, py) => pick(rmp, 0.85 - (py - foot + 33) / 21 * 0.8 + ((px + py) % 14 < 3 ? 0.1 : 0), px, py, 0.8));
            for (const [k, y] of [[0, foot - 31], [1, foot - 21]]) {
                write(b, ad[k], x + w / 2 + 1, y + 1, rmp[0], true);
                write(b, ad[k], x + w / 2, y, ink, true);
            }
            return finish(b, x + 25, foot, 24, 5);
        }
    };
    const VARIANTS = { tree: 5, pine: 5, snowpine: 5, palm: 2, cactus: 6, rock: 6, tyres: 2, bale: 2, barrel: 4, barn: 2, house: 3, crowd: 9, tent: 4, flag: 4, truck: 4, wreck: 6, bush: 6, billboard: 7 };
    const turnstile = {};

    // The things of a race circuit have plain stand-ins here. The bridge with the lamps is left out: it would hide the start.
    const PLAIN_PROP = { pits: 'house', stand: 'crowd', post: 'tent', mill: 'barn', power: 'barn', stack: 'barrel', tank: 'barrel', steam: 'truck', heap: 'rock', millstone: 'rock' };
    PROP_ART.armco = () => { const b = new Buf(18, 12); b.rect(1, 1, 14, 6, 0x778088); b.rect(1, 1, 14, 1, 0xddddcc); b.rect(1, 4, 14, 1, 0x445055); b.rect(6, 6, 3, 4, 0x444444); return finish(b, 8, 9, 7, 3); };
    PROP_ART.pitwall = () => { const b = new Buf(18, 12); b.rect(1, 2, 14, 7, 0x999088); b.rect(1, 2, 14, 2, 0xccc4b4); b.rect(1, 7, 7, 2, 0x992a22); return finish(b, 8, 9, 7, 3); };
    PROP_ART.tyrewall = (v) => { const b = new Buf(18, 16); for (let k = 0; k < 3; k++) { b.rect(1, 2 + k * 3, 14, 3, v ? [0x222226, 0xb9b2a4, 0x222226][k] : [0x222226, 0x9a2a22, 0x222226][k]); b.rect(1, 2 + k * 3, 14, 1, 0x44444c); } return finish(b, 8, 11, 7, 3); };
    VARIANTS.tyrewall = 2;

    art.prop = (type, theme, a) => {
        if (type === 'gantry') return null;
        type = PLAIN_PROP[type] || type;
        const draw = PROP_ART[type] || PROP_ART.rock, n = VARIANTS[type] || 1;
        const v = n > 1 ? turnstile[type] = ((turnstile[type] || 0) + 1) % n : 0;
        const turn = type === 'sign' ? Math.round((a || 0) / (Math.PI / 2)) & 3 : 0;
        return memo('prop' + type + theme + v + turn, () => draw(v, theme, turn * Math.PI / 2));
    };

    // ------------------------------------------------------------------ things lying on the road

    function blob(size, rad, v) {
        // Wobbly outline shared by oil and puddles; returns signed distance-like value.
        return (x, y) => {
            const dx = x + 0.5 - size / 2, dy = (y + 0.5 - size / 2) * 1.12, t = Math.atan2(dy, dx);
            return Math.hypot(dx, dy) - rad * (0.88 + 0.1 * Math.sin(t * 3 + v) + 0.07 * Math.sin(t * 5 + v * 2.1));
        };
    }

    const HAZARD_ART = {
        oil() {
            const b = new Buf(34, 34), f = blob(34, 14, 1), sheen = ramp('#112 #213 #335 #247 #266 #462 #641 #415');
            b.plot(0, 0, 34, 34, (x, y) => {
                const d = f(x, y);
                if (d > 0) return hash(x, y, 2) > 0.93 && d < 4 ? 0x111122 : -1;
                if (d > -1.2) return 0x000011;
                const band = d + Math.sin(x * 0.45 + y * 0.2) * 1.6;
                if (band > -6 && band < -3) return sheen[2 + Math.floor((x + y * 1.4) / 5) % 6]; // rainbow film
                if (Math.hypot(x - 11, y - 11) < 1.6) return 0xbbccee;
                return pick(ramp('#001 #112 #223'), 0.4 - (x + y - 34) / 60, x, y, 1);
            });
            return { img: b.canvas(), ox: 17, oy: 17 };
        },
        puddle() {
            const b = new Buf(38, 38), f = blob(38, 16, 4), water = ramp('#124 #236 #358 #57a #8ac #bde #fff');
            b.plot(0, 0, 38, 38, (x, y) => {
                const d = f(x, y);
                if (d > 1) return -1;
                if (d > -0.6) return x + y < 38 ? 0x332211 : 0xaa9977; // wet rim: shadow above, light below
                let v = 0.3 + (y / 38) * 0.35;
                if ((y * 3 + Math.sin(x * 0.5) * 2) % 17 < 2) v += 0.3;
                if (d > -3 && x + y < 38) v -= 0.2;
                return pick(water, v, x, y, 0.8);
            });
            b.rect(11, 12, 5, 1, 0xffffff); b.rect(10, 13, 3, 1, 0xffffff);
            return { img: b.canvas(), ox: 19, oy: 19 };
        },
        jump(a) {
            // Take-off ramp: rises along the driving direction, then drops. Chevrons show the way.
            const rel = new Relief(38, 60, 3, 19, 30), wood = rel.mat(ramp('#210 #421 #632 #853 #a74 #c96 #eb8'), { base: 0.6, dither: 0.5 });
            const red = rel.mat(R.red, { base: 0.65, dither: 0.3 }), white = rel.mat(R.white, { base: 0.7, dither: 0.3 }), dark = rel.mat(ramp('#111 #221 #321'), { base: 0.3 });
            const deck = S.rr(-15, -27, 13, 27);
            rel.each(deck, (i, d, x) => { rel.z[i] = (x + 15) * 0.28; rel.m[i] = wood; });
            for (let k = -27; k < 27; k += 6) rel.paint(S.rr(-15, k, 13, k + 0.7), dark); // plank gaps
            rel.solid(S.rr(12, -27, 17, 27), dark, 0, 0.4, 0); // shadowed drop behind the lip
            for (const y of [-18, 0, 18]) {
                for (const s of [-1, 1]) {
                    rel.paint(S.seg(-6, y + s * 7, 0, y, 1.3), white);
                    rel.paint(S.seg(1, y + s * 7, 7, y, 1.3), red);
                }
            }
            for (let k = 0; k < 9; k++) rel.paint(S.rr(9.5, -27 + k * 6, 13, -21 + k * 6), k & 1 ? white : red);
            const b = rel.render(a, 64, { outline: INK });
            return { img: b.canvas(), ox: 32, oy: 32 };
        },
        rut(a) {
            const rel = new Relief(40, 26, 3, 20, 13), mud = rel.mat(ramp('#100 #210 #321 #431 #542 #764 #986'), { base: 0.42, k: 1.4, dither: 0.5 }), deep = rel.mat(ramp('#100 #210 #321'), { base: 0.3, k: 1 });
            for (const s of [-1, 1]) {
                const wavy = (k) => s * 5.5 + Math.sin(k * 0.3 + s) * 1.3;
                for (let k = -17; k < 17; k += 2) rel.each(S.seg(k, wavy(k), k + 2, wavy(k + 2), 3.4), (i, d) => {
                    const t = -d / 3.4; // raised lips either side of a groove
                    const z = t < 0.45 ? t * 5 : 2.2 - (t - 0.45) * 9;
                    if (!rel.m[i] || z < rel.z[i]) rel.z[i] = z;
                    rel.m[i] = t > 0.72 ? deep : rel.m[i] === deep ? deep : mud;
                });
            }
            return { img: rel.render(a, 44).canvas(), ox: 22, oy: 22 };
        }
    };

    art.hazard = (type, a) => {
        const step = Math.round((a || 0) / (Math.PI / 4)) & 7, draw = HAZARD_ART[type];
        return draw ? memo('hazard' + type + (type === 'jump' || type === 'rut' ? step : ''), () => draw(step * Math.PI / 4)) : null;
    };

    /** Spinning coin, 8 frames of 16x16. */
    art.cash = (frame) => {
        const n = ((Math.floor(frame || 0) % 8) + 8) % 8;
        return memo('cash' + n, () => {
            const b = new Buf(16, 16), half = [6.4, 5.6, 3.6, 1.4, 1.2, 1.4, 3.6, 5.6][n], back = n > 3;
            b.plot(0, 0, 16, 15, (x, y) => {
                const dx = (x + 0.5 - 8) / half, dy = (y + 0.5 - 7.5) / 6.4, q = dx * dx + dy * dy;
                if (q > 1) return -1;
                const rim = q > 0.66;
                return pick(R.gold, (rim ? 0.72 : 0.56) - (dx * 0.28 + dy * 0.34) * (rim ? 1 : -0.6), x, y, 0.3);
            });
            if (half > 5) {
                const mark = ['..#..', '.####', '#.#..', '.###.', '..#.#', '####.', '..#..'];
                if (!back) mark.forEach((row, j) => [...row].forEach((p, i) => { if (p === '#') { b.set(6 + i, 5 + j, R.gold[6]); b.set(5 + i, 4 + j, R.gold[1]); } }));
                else b.box(5, 5, 6, 5, R.gold[3], R.gold[1], R.gold[6]);
            }
            b.outline(0x331100);
            if (n === 0 || n === 7) { b.set(11, 2, 0xffffff); b.set(12, 3, 0xffffff); b.set(11, 3, 0xffffff); b.set(10, 3, 0xffffff); b.set(11, 4, 0xffffff); }
            return b.canvas();
        });
    };

    // ------------------------------------------------------------------ weapons on the road
    //
    // Same light from the top left as everything else. Each has a dark outline and a bright edge inside it, so that it
    // reads on snow as well as on asphalt at night.

    /** Paints fn(u, v) turned by a, where u points forwards. Returns what art.prop returns. */
    function turned(size, a, fn, outline = true) {
        const b = new Buf(size, size), c = Math.cos(a), s = Math.sin(a), m = size / 2;
        b.plot(0, 0, size, size, (x, y) => { const dx = x + 0.5 - m, dy = y + 0.5 - m; return fn(dx * c + dy * s, dy * c - dx * s, x, y, dx, dy); });
        if (outline) b.outline(INK);
        return { img: b.canvas(), ox: m, oy: m };
    }

    /** Rockets: metal tube, coloured nose, fins and a flame of two alternating lengths. */
    function missile(a, frame, nose, fin, body, long) {
        const s = Math.sin(a), c = Math.cos(a), lit = (v) => 0.55 + (v * s - v * c) * 0.17; // v axis against the light
        return turned(34, a, (u, v, x, y) => {
            const w = Math.abs(v), front = 9 + long;
            if (u > front || u < -15) return -1;
            if (u > 5 + long) return w < 2.6 - (u - 5 - long) * 0.5 ? pick(nose, lit(v), x, y, 0.3) : -1;
            if (u > -7) {
                if (w < 2.6) return u > -4 && u < -2 ? nose[2] : pick(body, lit(v), x, y, 0.3);
                return u < -2 && w < 2.6 + (-2 - u) * 0.9 && w < 6 ? pick(fin, lit(v), x, y, 0.3) : -1;
            }
            const len = frame & 1 ? 7.5 : 5, q = (-7 - u) / len;
            return q < 1 && w < 2.4 * (1 - q) + 0.4 ? q < 0.35 ? 0xffffdd : q < 0.7 ? 0xffcc33 : 0xff6611 : -1;
        });
    }

    const WEAPON_ART = {
        oil: { turns: 8, frames: 4, draw(a, frame) { // ink-black slick with a lilac rim and a rainbow that wanders
            return turned(32, 0, (u, v, x, y) => {
                const t = Math.atan2(v, u) + a, d = Math.hypot(u, v * 1.18) / (12.6 * (0.88 + 0.09 * Math.sin(t * 3) + 0.07 * Math.sin(t * 5 + 1)));
                if (d > 1) return -1;
                if (d > 0.86) return u + v < 1 ? 0xbbaaee : 0x554488;
                const band = Math.sin(d * 9 - frame * Math.PI / 2 + u * 0.12);
                if (u + v < -4 && d > 0.42 && d < 0.6) return 0xeeeeff;
                return band > 0.72 ? (u < -2 ? 0x44bbaa : u < 4 ? 0xbb55bb : 0xcc8844) : pick(ramp('#001 #112 #224'), 0.5 - (u + v) / 40, x, y, 0.8);
            });
        } },
        spikes: { turns: 16, frames: 4, draw(a, frame) { // mat across the road: rows of teeth, one glint at a time
            return turned(40, a, (u, v, x, y, dx, dy) => {
                if (Math.abs(u) > 6 || Math.abs(v) > 15) return -1;
                if (Math.abs(v) > 13.4) return (Math.floor(u / 3 + 9) & 1) ? 0xffcc11 : 0x222233; // hazard ends
                if (Math.abs(u) > 5) return dx + dy < 0 ? 0xccd4dd : 0x667788;
                const row = Math.floor((v + 15) / 5), col = u < 0 ? 0 : 1, pu = u - (col ? 2.5 : -2.5), pv = v + 15 - row * 5 - 2.5, d = Math.abs(pu) + Math.abs(pv);
                if (d < 2.2) return (row * 2 + col * 3) % 4 === (frame & 3) || d < 0.8 ? 0xffffff : pu + pv < 0 ? 0xddeeff : 0x8899bb;
                return pick(R.gun, 0.3, x, y, 0.4);
            });
        } },
        mine: { turns: 1, frames: 8, draw(a, frame) { // lamp is on for four frames and off for four
            const on = (frame & 7) < 4, r = turned(24, 0, (u, v, x, y) => {
                const d = Math.hypot(u, v), t = Math.atan2(v, u);
                if (d < 2.4) return on ? (d < 1.2 ? 0xffffff : 0xff4422) : (d < 1.2 ? 0xaa2222 : 0x551111);
                if (d < 7) return d > 6 ? (u + v < 0 ? 0xddeeff : 0x556677) : d > 3.2 && d < 4.4 ? 0xffcc11 : pick(R.gun, 0.6 - (u + v) / 18, x, y, 0.5);
                return d < 9.4 && Math.abs(Math.sin(t * 4)) < 0.36 ? (u + v < 0 ? 0xeeeeff : 0x8899aa) : -1;
            });
            if (on) { const ctx = r.img.getContext('2d'); ctx.fillStyle = 'rgba(255,68,34,0.35)'; ctx.fillRect(8, 9, 8, 6); ctx.fillRect(9, 8, 6, 8); }
            return r;
        } },
        rocket: { turns: 32, frames: 2, draw: (a, frame) => missile(a, frame, R.red, R.red, R.white, 1) },
        homing: { turns: 32, frames: 2, draw: (a, frame) => missile(a, frame, ramp('#030 #062 #1a4 #4d6 #afb'), ramp('#030 #062 #1a4 #4d6 #afb'), R.yellow, -1) }
    };

    /** Object on the road, centred on (ox, oy). frame is any counter: oil 4 steps, spikes 4, mine 8, rockets 2. */
    art.weapon = (type, a, frame) => {
        const w = WEAPON_ART[type] || WEAPON_ART.mine, n = w.turns, turn = ((Math.round((a || 0) / (Math.PI * 2) * n) % n) + n) % n, f = (((frame | 0) % w.frames) + w.frames) % w.frames;
        return memo('weapon' + type + turn + '_' + f, () => w.draw(turn / n * Math.PI * 2, f));
    };

    // ------------------------------------------------------------------ iron: parts shared by garages and cars

    /** Round off a point list (Catmull-Rom) for flowing bodywork. */
    function curve(pts) {
        const out = [], n = pts.length;
        for (let i = 0; i < n; i++) {
            const p0 = pts[(i + n - 1) % n], p1 = pts[i], p2 = pts[(i + 1) % n], p3 = pts[(i + 2) % n];
            for (let k = 0; k < 6; k++) {
                const t = k / 6, f = (a, b, c, d) => 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t);
                out.push([f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1])]);
            }
        }
        return out;
    }

    /** Box or wing painted with a vertical gradient and outlined top and bottom. */
    function slab(b, x, y, w, h, rmp, v0 = 0.9, v1 = 0.3) {
        b.rect(x - 1, y - 1, w + 2, h + 2, INK);
        b.grad(x, y, w, h, rmp, v0, v1, 0.6);
    }

    /** White number plate, wide enough for its digits. */
    function plateNumber(b, x, y, str) {
        const w = art.textWidth(str) + 5, x0 = x - (w >> 1);
        b.rect(x0, y - 6, w, 13, INK); b.rect(x0 - 1, y - 5, w + 2, 11, INK);
        b.rect(x0 + 1, y - 5, w - 2, 11, 0xeeeeee); b.rect(x0, y - 4, w, 9, 0xeeeeee);
        b.rect(x0 + 1, y + 5, w - 2, 1, 0xaaaabb);
        write(b, str, x0 + 3, y - 3, INK);
    }

    const SOOT = ramp('#001 #112 #223 #334 #446 #668 #99b'), BRASS = ramp('#210 #431 #751 #a82 #ca4 #ec7 #ffc'), COPPER = ramp('#200 #411 #732 #a53 #c75 #ea8 #fdc');
    const FIRE = [0xffffff, 0xffee88, 0xffaa22, 0xee5511, 0xaa2211];

    /** Exhaust flame from (x, y) in direction (dx, dy), n pixels long. set(x, y, color) draws one pixel. */
    function pipeFire(set, x, y, dx, dy, n) {
        const l = Math.hypot(dx, dy) || 1, ux = dx / l, uy = dy / l;
        for (let i = 0; i < n; i++) {
            const u = i / n, half = (1 - u) * 2.6 * Math.min(1, i / 2 + 0.5), wave = Math.sin(i * 0.9) * u * 1.6;
            for (let j = -3; j <= 3; j++) if (Math.abs(j) <= half) set(Math.round(x + ux * i - uy * (j + wave)), Math.round(y + uy * i + ux * (j + wave)), FIRE[Math.min(4, u * 4 + Math.abs(j) * 0.55 | 0)]);
        }
    }

    const rivet = (b, x, y) => { b.set(x, y, 0xddddee); b.set(x + 1, y + 1, 0x000011); };

    /** Steel plate with rivets and a crusty weld all round. */
    function weld(b, x, y, w, h, rmp = R.steel, v0 = 0.75, v1 = 0.35) {
        b.rect(x - 1, y - 1, w + 2, h + 2, INK);
        b.plot(x, y, w, h, (i, j) => pick(rmp, v0 + (v1 - v0) * (j - y) / h + (hash(i >> 2, j, 31) - 0.5) * 0.25, i, j, 0.6));
        for (let i = 0; i < w; i += 2) { b.set(x + i, y - 1, i & 2 ? 0x998877 : 0x554433); b.set(x + i, y + h, i & 2 ? 0x776655 : 0x332222); }
        if (w > 7 && h > 5) for (const [i, j] of [[1, 1], [w - 3, 1], [1, h - 3], [w - 3, h - 3]]) rivet(b, x + i, y + j);
    }

    /** Row of steel spikes. dir: 0 right, 1 up, 2 left. */
    function spikes(b, x, y, n, step, len, dir) {
        for (let k = 0; k < n; k++) for (let i = 0; i < len; i++) {
            const half = (1 - i / len) * 2, c = i > len - 2 ? 0xffffff : 0xccccdd;
            for (let j = -1; j <= 1; j++) if (Math.abs(j) <= half) {
                const col = j < 0 ? c : j ? 0x556677 : 0x99aabb;
                if (dir === 1) b.set(x + k * step + j, y - i, col); else b.set(x + (dir ? -i : i), y + k * step + j, col);
            }
        }
    }

    const SKULL = ['..xxxxx..', '.xxxxxxx.', 'xxxxxxxxx', 'x...x...x', 'x..xxx..x', 'xxxx.xxxx', '.xxx.xxx.', '..xxxxx..', '..x.x.x..', '..x.x.x..'];
    const skull = (b, x, y, c = 0xeeeedd) => stamp(b, x, y, SKULL, { x: c });

    /** Bent chrome or rusty pipe through the points, with a dark mouth. */
    function pipe(b, pts, rmp = R.steel, thick = 3) {
        for (let k = 1; k < pts.length; k++) b.line(pts[k - 1][0], pts[k - 1][1], pts[k][0], pts[k][1], INK, thick + 2);
        for (let k = 1; k < pts.length; k++) b.line(pts[k - 1][0], pts[k - 1][1], pts[k][0], pts[k][1], rmp[2], thick);
        for (let k = 1; k < pts.length; k++) b.line(pts[k - 1][0], pts[k - 1][1] - 1, pts[k][0], pts[k][1] - 1, rmp[5]);
        const e = pts[pts.length - 1]; b.rect(e[0] - 1, e[1] - 1, 2, 2, 0x000011);
    }

    /** Engine seen from the side, standing on y; stage 0-3 grows upwards: filter, carburettor, trumpets, blower with scoop. */
    function motor(b, x, y, stage) {
        if (stage < 1) { weld(b, x - 7, y - 3, 15, 4, R.gun); b.rect(x - 5, y - 6, 11, 3, INK); b.rect(x - 4, y - 5, 9, 1, 0x99aabb); return; }
        weld(b, x - 9, y - 4, 19, 6, R.gun, 0.9, 0.3);
        for (let k = 0; k < 5; k++) b.rect(x - 8 + k * 4, y - 3, 2, 4, 0x8899aa);
        if (stage === 1) { b.rect(x - 7, y - 9, 15, 5, INK); b.grad(x - 6, y - 8, 13, 3, R.rust, 0.9, 0.5); return; }
        if (stage === 3) {
            slab(b, x - 8, y - 11, 16, 6, R.steel, 1, 0.25); for (let k = 0; k < 7; k++) b.rect(x - 7 + k * 2, y - 10, 1, 5, 0x556677);
            b.disc(x + 11, y - 8, 3.4, INK); b.disc(x + 11, y - 8, 2.2, 0xaaaabb); b.disc(x + 11, y, 3.4, INK); b.disc(x + 11, y, 2.2, 0x778899); b.rect(x + 13, y - 8, 1, 8, 0x111122);
            b.poly([[x - 9, y - 12], [x - 7, y - 19], [x + 8, y - 20], [x + 10, y - 12]], INK); b.poly([[x - 7, y - 13], [x - 5, y - 18], [x + 6, y - 19], [x + 7, y - 13]], (i, j) => pick(R.red, 0.95 - (j - y + 19) * 0.1, i, j, 0.5));
            b.rect(x + 6, y - 18, 3, 5, 0x000011); b.rect(x + 6, y - 16, 3, 1, 0x667788);
            return;
        }
        for (let k = 0; k < 4; k++) { const i = x - 9 + k * 5; b.rect(i, y - 13, 5, 9, INK); b.rect(i + 1, y - 10, 2, 6, 0x99aabb); b.rect(i + 1, y - 12, 3, 2, 0xddeeff); b.rect(i + 1, y - 12, 1, 7, 0xffffff); }
    }

    /** Narrow glowing eye: the face every car wears. Points: rear top, front top, front bottom, rear bottom. */
    function glare(b, pts, c = 0xffdd66) {
        b.poly(pts.map(([x, y], i) => [x + (i === 0 || i === 3 ? -1.5 : 1.5), y + (i < 2 ? -1.5 : 1.5)]), INK);
        b.poly(pts, c); b.line(pts[0][0] + 2, pts[0][1] + 1, pts[1][0] - 2, pts[1][1] + 1, 0xffffff);
    }

    /** Slats of an air intake. */
    function vent(b, x, y, n, h) { for (let k = 0; k < n; k++) { b.line(x + k * 4, y, x + k * 4 - 2, y + h, INK, 2); b.line(x + k * 4 + 1, y, x + k * 4 - 1, y + h, 0x556677); } }

    /** Wing with end plate and struts. */
    function blade(b, x, y, w, rmp, foot, plate = 9) {
        for (const sx of [x + w * 0.45 | 0, x + w * 0.8 | 0]) { b.line(sx, y, sx + 3, foot, INK, 4); b.line(sx, y, sx + 3, foot, 0x778899, 1); }
        slab(b, x, y, w, 3, rmp, 1, 0.35);
        b.rect(x - 2, y - 3, 8, plate + 2, INK); b.grad(x - 1, y - 2, 6, plate, SOOT, 0.7, 0.3); b.rect(x - 1, y - 2, 6, 1, 0xaabbcc);
    }

    /** Matt black panel over whatever body is there. */
    const sooty = (b, x, y, w, h) => b.plot(x, y, w, h, (i, j) => b.get(i, j) >= 0 ? pick(SOOT, 0.55 - (j - y) / h * 0.3 + (hash(i >> 1, j, 8) - 0.5) * 0.1, i, j, 0.6) : -1);

    // ---- lettering with a wide brush and too much paint ----

    // Strokes on a 4 x 6 grid, two digits a point; ~ = curve.
    const STROKES = {
        0: '~10 01 05 16 36 45 41 30 10', 1: '11 20 26', 2: '~01 10 30 41 42 06|06 46', 3: '~01 10 30 41 42 23|~23 33 44 45 36 16 05', 4: '30 04 44|30 36', 5: '40 00 03|~03 22 33 44 45 36 16 05', 6: '~40 20 02 05 16 36 45 44 33 13 04', 7: '00 40 16',
        8: '~20 10 01 02 13 33 44 45 36 16 05 04 13 33 42 41 30 20', 9: '~43 33 13 02 01 10 30 41 43 44 26 16', A: '06 20 46|14 34', B: '00 06|~00 30 41 42 33 03|~03 33 44 45 36 06', C: '~41 30 10 01 05 16 36 45', D: '00 06|~00 20 41 45 26 06', E: '40 00 06 46|03 33', F: '40 00 06|03 33',
        G: '~41 30 10 01 05 16 36 45|45 43 23', H: '00 06|40 46|03 43', I: '20 26', J: '~30 35 26 16 05', K: '00 06|40 03 46', L: '00 06 46', M: '06 00 23 40 46', N: '06 00 46 40', O: '~10 01 05 16 36 45 41 30 10', P: '00 06|~00 30 41 42 33 03', Q: '~10 01 05 16 36 45 41 30 10|24 46',
        R: '00 06|~00 30 41 42 33 03|23 46', S: '~41 30 10 01 02 13 33 44 45 36 16 05', T: '00 40|20 26', U: '~00 05 16 36 45 40', V: '00 26 40', W: '00 16 23 36 40', X: '00 46|40 06', Y: '00 23 40|23 26', Z: '00 40 06 46'
    };

    /** Text painted by hand, as a canvas with `pad` pixels round it. rgb = colour, seed = the painter's mood. */
    function brushText(text, high, rgb, seed, pad = 9) {
        const S = 3, unit = high / 6, narrow = (ch) => ch === '1' || ch === 'I' ? 2.6 : ch === ' ' ? 2.4 : 5.3, wide = [...text].reduce((a, ch) => a + narrow(ch), 0) * unit * 0.92;
        const c = makeCanvas(Math.ceil(wide) + pad * 2, Math.ceil(high) + pad * 2 + 8), big = makeCanvas(c.width * S, c.height * S), ctx = big.getContext('2d'), thick = high * 0.17;
        ctx.scale(S, S);
        ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        const path = (stroke, x0, y0, tilt, dx, dy) => {
            const curve = stroke[0] === '~', pts = stroke.replace('~', '').split(' ').map((p) => { const x = (p[0] - (narrow.one || 0)) * unit * 0.92, y = p[1] * unit; return [x0 + x + dx - y * 0.09, y0 + y + x * tilt + dy]; });
            ctx.beginPath(); ctx.moveTo(pts[0][0], pts[0][1]);
            for (let k = 1; k < pts.length; k++) {
                if (curve && k < pts.length - 1) { const last = k === pts.length - 2, n = pts[k + 1]; ctx.quadraticCurveTo(pts[k][0], pts[k][1], last ? n[0] : (pts[k][0] + n[0]) / 2, last ? n[1] : (pts[k][1] + n[1]) / 2); } else if (!curve) ctx.lineTo(pts[k][0], pts[k][1]);
            }
            ctx.stroke();
        };
        const each = (draw) => { let x = pad + thick * 0.4; [...text].forEach((ch, i) => { const lean = (hash(i, seed, 93) - 0.5) * 0.12, up = (hash(i, seed, 94) - 0.5) * high * 0.1; narrow.one = narrow(ch) < 3 ? 1.2 : 0; if (STROKES[ch]) STROKES[ch].split('|').forEach((s, n) => draw(s, x, pad + up, lean, i * 5 + n)); x += narrow(ch) * unit * 0.92; }); };
        // old dark paint wiped over first, so that the letters read on any colour
        ctx.strokeStyle = 'rgba(15,12,12,0.34)';
        if (rgb[0] + rgb[1] + rgb[2] > 220) for (const w of [2.5, 1.9]) { ctx.lineWidth = thick * w; each((s, x, y, t, n) => path(s, x, y, t, 0.8, 1 + (n & 1))); }
        // the hairs of the brush: held at one angle, some of them dry
        for (let b = -4; b <= 4; b++) {
            const off = b / 4 * thick * 0.42;
            each((s, x, y, t, n) => {
                const dry = hash(b + 9, n, seed + 95), v = 0.8 + hash(b + 9, n, seed + 96) * 0.2;
                ctx.strokeStyle = `rgba(${rgb.map((q) => Math.round(q * v)).join()},${0.72 + dry * 0.28})`;
                ctx.lineWidth = thick * 0.3;
                ctx.setLineDash(dry < 0.35 ? [high * (0.3 + dry), high * 0.07, high * 0.5, high * 0.03] : []);
                path(s, x, y, t, off * 0.75, off * 0.65);
            });
        }
        ctx.setLineDash([]);
        if (high > 15) each((s, x, y, t, n) => { // a few runs of paint
            if (n % 5 || hash(n, seed, 97) < 0.35) return;
            const len = high * (0.12 + hash(n, seed, 98) * 0.3), px = x + unit * (hash(n, seed, 99) > 0.5 ? 2.9 : 1.2), py = y + high;
            ctx.strokeStyle = `rgba(${rgb.map((q) => Math.round(q * 0.9)).join()},0.85)`; ctx.lineWidth = Math.max(0.7, high * 0.035);
            ctx.beginPath(); ctx.moveTo(px - high * 0.09, py); ctx.lineTo(px - high * 0.09, py + Math.min(len, 7)); ctx.stroke();
        });
        const out = c.getContext('2d');
        out.imageSmoothingQuality = 'high';
        out.drawImage(big, 0, 0, c.width, c.height);
        return c;
    }

    // ------------------------------------------------------------------ cars from the side: painted wrecks
    //
    // pics.js holds each car as car_<name> in red, 512 x 340 pixels with the wheels standing at y = 310, and glow_<name> with
    // its painted smoke, fire and neon. Here they get a body colour, number, sponsor, upgrades, the light of the room and life.
    // All positions below are in those picture pixels, three to a logical one.

    const CAR_W = 512, CAR_H = 340, CAR_ROAD = 310;

    // fire = mouths of stacks that burn, fume = [x, y, colour] where it smokes, lamps = [x, y, reach, colour, strength, 1 if it hardly works].
    // hubs = wheel centres and radius of the rim. num = centre and height of the number, logo = box for the sponsor.
    // hood = where a bigger engine stands, rack = the bottles, sill = plate between the wheels, roof = launcher, pipe = exhaust tip.
    // Which painted car each class drives. Swap a car by changing its name here; `butcher` is kept for a boss or bonus car: art.carSide('butcher', ...).
    const CLASS_CAR = ['sedan', 'derby', 'rat', 'joker', 'tour', 'brit', 'rally', 'winter', 'alpine', 'raid'];

    const LOOK = {
        sedan: { seed: 10, hubs: [[112, 272, 24], [327, 269, 26]], num: [147, 208, 21], mark: [221, 209, 56], logo: [180, 239, 78, 15], hood: [376, 166], rack: [72, 180], sill: [154, 262, 288], roof: [222, 106], pipe: null, extent: [28, 484], fire: [[43, 145]], fume: [[42, 136, '#363636']], lamps: [[466, 189, 40, '#ffc060', 0.44]] },
        derby: { seed: 0, hubs: [[71, 253, 21], [253, 262, 27]], ground: [289, 309], num: [168, 196, 26], mark: [256, 189, 36], logo: [130, 230, 76, 13], hood: [364, 147], rack: [40, 167], sill: [116, 249, 214], roof: [246, 71], pipe: [38, 233, 0.5], extent: [16, 488], lamps: [[335, 230, 30, '#ffc040', 0.42], [471, 183, 26, '#ffc040', 0.36]] },
        butcher: { seed: 1, hubs: [[101, 254, 27], [322, 263, 28]], num: [83, 178, 26], logo: [160, 200, 88, 28], hood: [330, 164], rack: [40, 158], sill: [150, 258, 285], roof: [176, 107], pipe: [146, 259, 0.5], extent: [24, 505] },
        rat: { seed: 2, hubs: [[54, 252, 24], [280, 254, 29]], ground: [298, 309], num: [152, 192, 22], mark: [204, 201, 54], logo: [128, 232, 84, 14], hood: [318, 122], rack: [30, 194], sill: [108, 262, 226], roof: [196, 104], pipe: [178, 272, 0.6], extent: [28, 488], lamps: [[362, 197, 44, '#ffc848', 0.46], [449, 171, 38, '#ffc848', 0.4]] },
        joker: { seed: 3, hubs: [[68, 260, 22], [252, 263, 27]], ground: [299, 309], num: [152, 201, 22], mark: [197, 207, 38], logo: [130, 232, 76, 13], hood: [358, 160], rack: [44, 190], sill: [122, 254, 206], roof: [244, 98], pipe: [45, 252, 0.6], extent: [14, 486], lamps: [[348, 200, 34, '#e8f0ff', 0.4], [462, 161, 30, '#e8f0ff', 0.36]] },
        tour: { seed: 4, scoop: true, hubs: [[67, 265, 21], [252, 261, 26]], ground: [303, 309], num: [147, 224, 21], mark: [190, 224, 50], logo: [128, 252, 78, 14], hood: [352, 176], rack: [44, 206], sill: [106, 268, 216], roof: [214, 128], pipe: [104, 281, 0.6], extent: [26, 488], lamps: [[342, 211, 34, '#ffd9a0', 0.42], [361, 206, 30, '#ffd9a0', 0.42], [451, 174, 28, '#ffd9a0', 0.36], [466, 169, 26, '#ffd9a0', 0.36]] },
        brit: { seed: 5, scoop: true, hubs: [[61, 261, 20], [276, 264, 25]], ground: [298, 309], num: [168, 222, 21], mark: [212, 220, 50], logo: [150, 250, 78, 14], hood: [368, 162], rack: [44, 204], sill: [102, 268, 230], roof: [200, 114], pipe: [92, 281, 0.6], extent: [28, 488], lamps: [[366, 214, 36, '#e8f0ff', 0.42], [466, 184, 28, '#e8f0ff', 0.36]] },
        rally: { seed: 6, scoop: true, hubs: [[67, 262, 20], [246, 263, 26]], ground: [299, 310], num: [162, 211, 21], mark: [206, 216, 50], logo: [150, 248, 78, 14], hood: [330, 158], rack: [47, 191], sill: [117, 270, 207], roof: [190, 110], pipe: [44, 252, 0.6], extent: [26, 488], lamps: [[352, 165, 28, '#ffe070', 0.45], [381, 160, 28, '#ffe070', 0.45], [421, 151, 28, '#ffe070', 0.45], [447, 146, 28, '#ffe070', 0.45], [348, 202, 24, '#e8f0ff', 0.3]] },
        winter: { seed: 7, hubs: [[66, 270, 23], [277, 261, 27]], ground: [309, 309], num: [147, 222, 19], mark: [191, 219, 56], logo: [150, 250, 78, 14], hood: [338, 176], rack: [62, 188], sill: [122, 264, 222], roof: [222, 118], pipe: [31, 271, 0.6], extent: [26, 486], fume: [[336, 156, '#606060']], lamps: [[364, 206, 26, '#ffd020', 0.4], [380, 203, 26, '#ffd020', 0.4], [465, 189, 30, '#ffd020', 0.4], [381, 171, 28, '#ffd020', 0.4], [400, 168, 28, '#ffd020', 0.4], [419, 165, 28, '#ffd020', 0.4], [438, 162, 28, '#ffd020', 0.4]] },
        alpine: { seed: 8, hubs: [[80, 254, 25], [265, 263, 28]], ground: [298, 309], num: [150, 196, 19], mark: [194, 214, 62], logo: [142, 240, 78, 15], hood: [356, 180], rack: [58, 184], sill: [134, 264, 208], roof: [228, 121], pipe: [50, 256, 0.7], extent: [34, 474], fume: [[392, 156, '#4a4a4a']], lamps: [[352, 212, 44, '#ffb020', 0.42], [351, 246, 32, '#ffb020', 0.42], [456, 192, 40, '#ffb020', 0.42]] },
        raid: { seed: 9, hubs: [[64, 269, 19], [126, 268, 23], [340, 266, 27]], num: [134, 160, 24], mark: [188, 160, 60], logo: [122, 194, 90, 16], hood: [396, 162], rack: [96, 124], sill: [180, 262, 292], roof: [250, 104], pipe: null, extent: [26, 486], fire: [[93, 111], [117, 113]], fume: [[92, 102, '#303030'], [116, 104, '#303030']], lamps: [[402, 206, 32, '#ffb050', 0.45], [470, 203, 28, '#ffb050', 0.4], [328, 106, 18, '#ffb050', 0.45], [348, 109, 16, '#ffb050', 0.4]] }
    };

    // The go-karts stand here with their driver. No parts and no skull, so most places are never used.
    LOOK.kartjr = { seed: 11, hubs: [[102, 268, 26], [381, 272, 25]], num: [225, 266, 16], logo: [180, 262, 78, 14], hood: null, rack: [72, 180], sill: [154, 262, 288], roof: [222, 106], pipe: null, extent: [28, 482] };
    LOOK.kartsr = { seed: 12, hubs: [[98, 268, 27], [384, 274, 24]], num: [226, 269, 18], logo: [180, 262, 78, 14], hood: null, rack: [72, 180], sill: [154, 262, 288], roof: [222, 106], pipe: null, extent: [26, 484] };

    /** The cut-outs have hard steps along their outline: let the outermost pixel fade. */
    function softEdge(ctx) {
        const img = ctx.getImageData(0, 0, CAR_W, CAR_H), d = img.data, a = new Uint8Array(CAR_W * CAR_H);
        for (let i = 0; i < a.length; i++) a[i] = d[i * 4 + 3];
        for (let y = 1; y < CAR_H - 1; y++) for (let x = 1; x < CAR_W - 1; x++) {
            const i = y * CAR_W + x;
            if (a[i]) d[i * 4 + 3] = Math.min(a[i], (a[i] * 4 + (a[i - 1] + a[i + 1] + a[i - CAR_W] + a[i + CAR_W]) * 2 + a[i - CAR_W - 1] + a[i - CAR_W + 1] + a[i + CAR_W - 1] + a[i + CAR_W + 1]) / 16 * 1.12);
        }
        ctx.putImageData(img, 0, 0);
    }

    /** The red paint becomes the body colour; rust, steel, mud, chrome and neon stay. Red is the paint as it was made. */
    const paintedBody = (id, colorId) => memo('paint' + id + '|' + colorId, () => {
        const c = makeCanvas(CAR_W, CAR_H), ctx = c.getContext('2d'), pic = pictures.get('car_' + id);
        if (!pic) return c;
        ctx.drawImage(pic, 0, 0);
        softEdge(ctx);
        if (!colorId) return c;
        const img = ctx.getImageData(0, 0, CAR_W, CAR_H), d = img.data, rgb = (s) => { const v = hex(s); return [v >> 16 & 255, v >> 8 & 255, v & 255]; };
        const [main, dark, light] = carColor(colorId).map(rgb), grime = [70, 56, 46];
        for (let i = 0; i < d.length; i += 4) {
            if (d[i + 3] < 40) continue;
            const r = d[i], g = d[i + 1], b = d[i + 2], top = Math.max(r, g, b), low = Math.min(r, g, b), span = top - low;
            if (r !== top || span < 18) continue;
            const hue = (g - b) / span * 60; // -60 = magenta, 0 = red, 60 = yellow
            const isPaint = Math.min(1, Math.max(0, (hue + 26) / 8), Math.max(0, (15 - hue) / 6)) * Math.min(1, Math.max(0, (span / top - 0.32) / 0.16));
            if (isPaint < 1 && hue < 14 && hue > -45) { // half worn off: rust or bare metal shows, not pink
                const p = i >> 2, l = r * 0.3 + g * 0.59 + b * 0.11 + 4, rust = Math.min(1, Math.max(0, (speckle(p % CAR_W, p / CAR_W | 0, 63) - 0.35) * 4));
                d[i] = l * (1.02 + rust * 0.4); d[i + 1] = l * (1 - rust * 0.1); d[i + 2] = l * (0.97 - rust * 0.34);
            }
            if (isPaint <= 0) continue;
            const v = top / 158, k = Math.min(1, Math.max(0, v - 1) * 0.9), shade = Math.min(1, v), deep = Math.max(0, 0.75 - v) * 0.8;
            for (let n = 0; n < 3; n++) {
                const base = main[n] * 0.86 + grime[n] * 0.14, to = (base * (1 - deep) + dark[n] * deep) * shade * (1 - k) + light[n] * k;
                d[i + n] = d[i + n] * (1 - isPaint) + to * isPaint;
            }
        }
        ctx.putImageData(img, 0, 0);
        return c;
    });

    /** Blotchy noise, spread evenly over 0..1. */
    const speckle = (x, y, s) => {
        const at = (u, v, n) => { const i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j; return (hash(i, j, n) * (1 - a) + hash(i + 1, j, n) * a) * (1 - b) + (hash(i, j + 1, n) * (1 - a) + hash(i + 1, j + 1, n) * a) * b; };
        return Math.min(1, Math.max(0, (at(x / 11, y / 7, s) * 0.55 + at(x / 4, y / 3, s + 1) * 0.3 + at(x / 1.6, y / 1.6, s + 2) * 0.15 - 0.2) / 0.6));
    };

    /** Paint `art` on the car as if it had always been there: it follows light and dents, panel gaps stay open, and it is chipped. */
    function paintOn(ctx, art, x, y, wear, seed, keep = 0.12) { // keep = what is left where it is worn off; small words need more
        const w = art.width, h = art.height, under = ctx.getImageData(x, y, w, h), over = art.getContext('2d').getImageData(0, 0, w, h), u = under.data, o = over.data;
        for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
            const p = (j * w + i) * 4;
            let a = o[p + 3] / 255;
            if (!a || !u[p + 3]) continue;
            const lum = u[p] * 0.4 + u[p + 1] * 0.4 + u[p + 2] * 0.2, n = speckle(x + i, y + j, seed);
            if (lum < 24) a *= Math.max(0.15, keep); else if (n > wear) a *= keep; else if (n > wear - 0.07) a *= 0.6;
            const k = Math.min(1.15, 0.5 + lum / 170);
            for (let c = 0; c < 3; c++) u[p + c] = u[p + c] * (1 - a) + Math.min(255, o[p + c] * k) * a;
        }
        ctx.putImageData(under, x, y);
    }

    /** Smooth enlargement with hard edges, for lettering cut out of cardboard. */
    function stencilCut(src, w, h, color) {
        const c = makeCanvas(w, h), ctx = c.getContext('2d');
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(src, 0, 0, w, h);
        const img = ctx.getImageData(0, 0, w, h), d = img.data, [r, g, b] = color;
        for (let i = 0; i < d.length; i += 4) { d[i + 3] = d[i + 3] > 118 ? 255 : d[i + 3] > 84 ? 110 : 0; d[i] = r; d[i + 1] = g; d[i + 2] = b; }
        ctx.putImageData(img, 0, 0);
        return c;
    }

    /** Race number, brushed on in white. */
    const sprayNumber = (label, high) => brushText(label.toUpperCase(), high, [238, 232, 214], label.length * 7 + label.charCodeAt(0));

    /** Sponsor, lettered by hand straight on the metal: mark and first word, as large as the door allows. */
    function slapSponsor(sponsor, w, h) {
        const k = brandOf(sponsor), rows = MARKS[k.mark][1], mw = Math.max(...rows.map((v) => v.length)), word = k.name.toUpperCase().replace(/[^A-Z0-9 ]/g, '').split(' ').filter((v) => v && !['THE', 'AND', 'OF'].includes(v))[0] || '';
        const small = new Buf(mw + 2, rows.length + 2), c = makeCanvas(w, h), ctx = c.getContext('2d'), pale = light(k.front) > light(k.back) ? k.front : k.back, tone = mix(pale, 0xf0e4c8, 0.6), rgb = [tone >> 16 & 255, tone >> 8 & 255, tone & 255];
        stamp(small, 1, 1, rows, { x: 0xffffff, o: 0xffffff });
        const high = h - 8, text = brushText(word, high, rgb, word.length, 3), iw = Math.round(small.w / small.h * (h - 1)), free = w - iw - 3, fit = Math.min(1, free / (text.width - 2)), tw = Math.round(text.width * fit), x0 = Math.round((w - iw - tw - 1) / 2);
        ctx.imageSmoothingQuality = 'high';
        const spot = ['drop', 'tool', 'star', 'cup', 'wave', 'tyre', 'bolt', 'sun', 'wing'].indexOf(k.mark);
        if (spot >= 0 && pictures.has('i_marks')) { // the same stencil as on the sponsor's sign
            const m = makeCanvas(h - 1, h - 1), x = m.getContext('2d');
            x.imageSmoothingQuality = 'high'; x.drawImage(pictures.get('i_marks'), spot * 96, 0, 96, 96, 0, 0, h - 1, h - 1);
            x.globalCompositeOperation = 'source-in'; x.fillStyle = `rgb(${rgb.join()})`; x.fillRect(0, 0, h, h);
            ctx.drawImage(m, x0 + (iw - h + 1) / 2, 0);
        } else ctx.drawImage(stencilCut(small.canvas(), iw, h - 1, rgb), x0, 0);
        ctx.drawImage(text, x0 + iw + 1, 0, tw, text.height);
        return c;
    }

    // ---- upgrades, painted like the cars: ink outline, hard light from above, rust ----

    /** Lying cylinder: dark edges, one hot line of light. */
    function cylinder(b, x, y, w, h, rmp, seed) {
        b.rect(x - 2, y - 2, w + 4, h + 4, INK);
        b.plot(x, y, w, h, (i, j) => { const v = (j - y + 0.5) / h, lit = v < 0.2 ? 0.5 + v * 2 : v < 0.36 ? 0.98 : 0.86 - (v - 0.36) * 1.25; const n = speckle(i, j, seed); return n > 0.57 && v > 0.22 ? pick(R.rust, lit * 0.62, i, j, 0.12) : pick(rmp, lit * (n > 0.5 ? 0.55 : 0.78), i, j, 0.12); });
    }

    function armourPlate(b, x, y, w, h, seed) {
        b.poly([[x - 2, y - 1], [x + w * 0.4, y - 3], [x + w + 2, y - 2], [x + w + 1, y + h + 2], [x - 1, y + h + 2]], INK);
        b.plot(x, y, w, h, (i, j) => { const e = j === y || i === x, r = speckle(i, j, seed); return pick(r > 0.55 ? R.rust : R.steel, (e ? 0.95 : 0.66) - (j - y) / h * 0.42 + (speckle(i * 0.5, j, seed + 1) - 0.5) * 0.3, i, j, 0.15); });
        for (let i = x + 5; i < x + w - 3; i += 17) { b.rect(i, y + 3, 3, 3, INK); b.set(i, y + 3, 0xddddee); b.set(i + 1, y + 3, 0x99a0aa); }
    }

    const thorn = (b, x, y, h, lean) => { b.poly([[x - 6, y + 1], [x + lean, y - h - 3], [x + 6, y + 1]], INK); b.poly([[x - 4, y], [x + lean, y - h], [x + 4, y]], (i, j) => pick(R.steel, i < x + lean * (y - j) / h ? 0.9 : 0.35, i, j, 0.1)); };

    function hardware(id, up) {
        const b = new Buf(CAR_W, CAR_H), L = LOOK[id];
        for (let k = 0; k < up.nitro; k++) { // bottles strapped on behind
            const x = L.rack[0] + k * 5, y = L.rack[1] - 2 - k * 15;
            cylinder(b, x, y - 12, 44, 12, ramp(k & 1 ? '#000 #111 #221 #332 #443 #665 #887' : '#001 #011 #122 #233 #344 #466 #688'), 3 + k); b.rect(x + 44, y - 9, 8, 6, INK); b.rect(x + 45, y - 8, 6, 4, BRASS[3]); b.rect(x + 45, y - 8, 6, 1, BRASS[6]);
            b.disc(x + 22, y - 15, 6, INK); b.disc(x + 22, y - 15, 4.6, BRASS[3]); b.disc(x + 22, y - 15, 3.4, 0xa89c7c); b.line(x + 22, y - 15, x + 24, y - 17, 0xaa1111); // pressure gauge
            for (const s of [9, 31]) { b.rect(x + s, y - 14, 5, 15, INK); b.rect(x + s + 1, y - 13, 2, 12, 0x8a7a60); }
        }
        if (up.armor) armourPlate(b, L.sill[0], L.sill[1], L.sill[2] - L.sill[0], 13, L.seed);
        if (up.armor > 1) for (let x = L.sill[0] + 10; x < L.sill[2] - 4; x += 20) { b.poly([[x - 6, L.sill[1] + 12], [x + 7, L.sill[1] + 26], [x + 7, L.sill[1] + 12]], INK); b.poly([[x - 3, L.sill[1] + 13], [x + 5, L.sill[1] + 22], [x + 5, L.sill[1] + 13]], 0x8b9099); }
        if (up.armor > 2) for (let k = 0; k < 4; k++) thorn(b, L.roof[0] - 40 + k * 15, L.roof[1] + 3, 13 + (k & 1) * 4, -4);
        return b.canvas();
    }

    /** Two rocket tubes made from drainpipe and dug-up shells, welded to the roof with a bit of upward tilt. */
    const launcher = () => memo('launcher', () => {
        const b = new Buf(130, 62), iron = ramp('#000 #111 #222 #333 #544 #766 #998'), brick = ramp('#100 #300 #511 #722 #933 #b65');
        for (const x of [38, 74]) { b.poly([[x - 7, 61], [x, 36], [x + 7, 36], [x + 10, 61]], INK); b.poly([[x - 4, 61], [x + 2, 38], [x + 4, 38], [x + 6, 61]], (i, j) => pick(speckle(i, j, 3) > 0.5 ? R.rust : iron, 0.7 - (i - x) / 16, i, j, 0.15)); }
        for (const k of [1, 0]) {
            const x = 8 + k * 8, y = 26 - k * 17;
            cylinder(b, x, y, 80, 14, iron, 8 + k * 3);
            for (const s of [5, 40, 72]) { b.rect(x + s - 1, y - 3, 7, 20, INK); b.plot(x + s, y - 2, 5, 18, (i, j) => pick(speckle(i, j, 12) > 0.45 ? R.rust : iron, 0.95 - (j - y) / 22, i, j, 0.15)); }
            for (let n = 0; n < 3; n++) b.set(x + 41 + n, y + 2 + n * 4, 0xbbaa99);
            b.poly([[x + 80, y - 2], [x + 95, y + 1], [x + 105, y + 7], [x + 95, y + 13], [x + 80, y + 16]], INK);
            b.poly([[x + 81, y], [x + 94, y + 3], [x + 102, y + 7], [x + 94, y + 11], [x + 81, y + 14]], (i, j) => { const n = speckle(i, j, 15); return pick(n > 0.66 ? iron : brick, 0.95 - (j - y) / 16 - (n > 0.5 ? 0.15 : 0), i, j, 0.12); });
            b.rect(x + 86, y + 1, 2, 12, 0x2a1512);
            b.rect(x - 5, y - 1, 5, 16, INK); b.rect(x - 4, y + 3, 2, 8, 0x0a0608);
        }
        for (let q = 0; q < 10; q++) b.disc(58 + Math.sin(q) * 3 + q * 2, 23 + Math.sin(q * 0.8) * 3 + q, 1.6, q & 1 ? 0x4a4038 : 0x17120f); // chain round both
        return b.canvas();
    });

    /** The supercharger, borrowed from an old wreck and washed clean of its green light. */
    const blower = () => memo('blower', () => {
        const c = makeCanvas(84, 62), ctx = c.getContext('2d');
        ctx.beginPath(); // cut along its outline
        [[8, 16], [22, 5], [56, 2], [72, 5], [72, 22], [58, 27], [70, 36], [74, 46], [72, 54], [62, 60], [44, 58], [4, 48], [2, 38], [12, 30], [18, 26]].forEach(([x, y], k) => ctx[k ? 'lineTo' : 'moveTo'](x, y));
        ctx.clip();
        ctx.drawImage(pictures.get('part_blower'), 0, 0);
        const img = ctx.getImageData(0, 0, 84, 62), d = img.data;
        for (let i = 0; i < d.length; i += 4) { const v = d[i] * 0.45 + d[i + 1] * 0.3 + d[i + 2] * 0.25; d[i] = v * 0.8; d[i + 1] = v * 0.77; d[i + 2] = v * 0.78; }
        ctx.putImageData(img, 0, 0);
        return c;
    });

    /** An old wreck's exhaust, cut out along its outline. */
    const stack = () => memo('stack', () => {
        const c = makeCanvas(46, 106), ctx = c.getContext('2d');
        ctx.beginPath();
        [[1, 6], [10, 1], [21, 9], [29, 26], [41, 62], [45, 100], [31, 104], [25, 68], [15, 28], [6, 17]].forEach(([x, y], k) => ctx[k ? 'lineTo' : 'moveTo'](x, y));
        ctx.clip();
        ctx.drawImage(pictures.get('part_stack'), 0, 0);
        return c;
    });

    /** Mouths of the added stacks: a row beside the engine, one more for every step. */
    const stacksOf = (id, engine) => {
        const L = LOOK[id], [x, y] = L.hood || [L.rack[0] + 70, L.rack[1] + 10], list = [];
        if (L.scoop) return engine ? [{ x: L.pipe[0] + 14, y: L.pipe[1] + 46, k: 0.5 }] : []; // only the mouth of the pipe at the sill
        if (engine) for (let k = 0; k <= engine; k++) list.push({ x: x - 24 - k * 13, y: y + 8, k: 0.5 + engine * 0.05 + (k * 7 % 5) * 0.025 });
        return list;
    };

    /** Race cars: a black scoop on the bonnet, more trumpets and a pipe along the sill for every step. */
    function hoodScoop(L, n) {
        const b = new Buf(CAR_W, CAR_H), [x, y] = L.hood, w = 36 + n * 6, h = 8 + n * 3, x0 = x - w / 2, tin = ramp('#111 #222 #333 #444 #555 #777 #999');
        if (n > 2) cylinder(b, L.sill[0] - 2, L.sill[1] + 6, L.sill[2] - L.sill[0] + 6, 7, ramp('#111 #333 #554 #776 #998 #bba #ddc'), 21);
        for (let k = 0; k < (n - 1) * 2; k++) { // brass trumpets
            const tx = x0 + 9 + k * 9, ty = y - h - 7 - k * 0.6;
            b.rect(tx - 2, ty, 7, 12, INK); b.rect(tx - 1, ty + 2, 5, 10, BRASS[3]); b.rect(tx - 1, ty + 2, 1, 10, BRASS[6]); b.rect(tx - 4, ty - 2, 11, 4, INK); b.rect(tx - 3, ty - 1, 9, 2, BRASS[5]);
        }
        const top = (i) => y - h + 2 - (i - x0) * 0.07 + (i < x0 + 14 ? (x0 + 14 - i) * h / 16 : 0);
        b.plot(x0 - 2, y - h - 4, w + 5, h + 8, (i, j) => {
            const t = top(i), foot = y + 3 - (i - x0) * 0.1;
            if (i < x0 - 2 || j < t - 2 || j > foot + 2) return -1;
            if (i < x0 || i > x0 + w || j < t || j > foot) return INK;
            if (i > x0 + w - 7 && j > t + 2 && j < foot - 2) return 0x060607; // its mouth looks forward
            return pick(speckle(i, j, 33) > 0.8 ? R.rust : tin, 0.78 - (j - t) / (foot - t + 1) * 0.6 + (speckle(i / 2, j, 34) - 0.5) * 0.25, i, j, 0.12);
        });
        for (let i = x0 + 12; i < x0 + w - 8; i += 11) { b.rect(i, y - 1 - Math.round((i - x0) * 0.1), 3, 3, INK); b.set(i + 1, y - 1 - Math.round((i - x0) * 0.1), 0xbbbbaa); }
        return b.canvas();
    }

    const RIM_TINT = [null, [170, 180, 196], [225, 232, 240], [240, 190, 84]];

    /** Complete car without light: paint, number, sponsor, upgrades. */
    function builtCar(id, colorId, up, label, sponsor, rival) {
        const c = makeCanvas(CAR_W, CAR_H), ctx = c.getContext('2d'), L = LOOK[id];
        ctx.drawImage(paintedBody(id, colorId), 0, 0);
        if (!pictures.has('car_' + id)) return c;
        if (up.tyres) { // better rims: steel, chrome, brass
            const tint = RIM_TINT[up.tyres];
            for (const [x, y, r] of L.hubs) {
                const q = r + 2, img = ctx.getImageData(x - q, y - q, 2 * q, 2 * q), d = img.data;
                for (let j = 0; j < 2 * q; j++) for (let i = 0; i < 2 * q; i++) { const p = (j * 2 * q + i) * 4, v = Math.max(d[p], d[p + 1], d[p + 2]); if (Math.hypot(i - q, j - q) < r && v > 38) for (let n = 0; n < 3; n++) d[p + n] = Math.min(255, tint[n] * v / 128); }
                ctx.putImageData(img, x - q, y - q);
            }
        }
        const plate = sprayNumber(label, L.num[2]);
        paintOn(ctx, plate, Math.round(L.num[0] - plate.width / 2), Math.round(L.num[1] - L.num[2] / 2 - 9), 0.9, L.seed);
        if (L.mark) { // the skull, sprayed over a stencil
            const [x, y, size] = L.mark, decal = makeCanvas(size, size), dctx = decal.getContext('2d'), pic = pictures.get(rival ? 'mark_rival' : 'mark_player');
            if (pic) { dctx.imageSmoothingQuality = 'high'; dctx.drawImage(pic, 0, 0, size, size); paintOn(ctx, decal, Math.round(x - size / 2), Math.round(y - size / 2), 0.93, L.seed + 40); }
        }
        if (sponsor) paintOn(ctx, slapSponsor(sponsor, L.logo[2], L.logo[3]), L.logo[0], L.logo[1], 0.97, L.seed + 20, 0.62);
        ctx.imageSmoothingQuality = 'high';
        if (!L.scoop) for (const p of stacksOf(id, up.engine)) ctx.drawImage(stack(), p.x - 41 * p.k, p.y - 102 * p.k, 46 * p.k, 106 * p.k);
        if (up.engine && L.scoop) ctx.drawImage(hoodScoop(L, up.engine), 0, 0);
        else if (up.engine && L.hood) { const k = 0.5 + up.engine * 0.17; ctx.imageSmoothingQuality = 'high'; ctx.drawImage(blower(), L.hood[0] - 42 * k, L.hood[1] - 52 * k, 84 * k, 62 * k); }
        ctx.drawImage(hardware(id, up), 0, 0);
        if (up.weapons) { ctx.save(); ctx.imageSmoothingQuality = 'high'; ctx.translate(L.roof[0], L.roof[1] + 6); ctx.rotate(-0.09); ctx.drawImage(launcher(), -56, -54, 117, 56); ctx.restore(); }
        return c;
    }

    // ---- the light of the room ----
    //
    // Darkness first: ambient = what little is left of the car's colours without a lamp. Each lamp then gives the colours back
    // where it reaches: at = its place seen from the car (picture pixels), reach, colour, power, flicker (0..1).

    const ROOM_LIGHT = {
        garage0: { ambient: [0.4, 0.36, 0.38], lamps: [{ at: [585, 175], reach: 520, color: [255, 132, 48], power: 1.5, flicker: 1 }, { at: [232, -60], reach: 330, color: [255, 222, 168], power: 1.15, flicker: 0 }] },
        garage1: { ambient: [0.34, 0.35, 0.41], lamps: [{ at: [720, 70], reach: 660, color: [255, 122, 50], power: 1.35, flicker: 0.15 }, { at: [220, -70], reach: 350, color: [222, 232, 248], power: 1.2, flicker: 0 }] },
        garage4: { ambient: [0.33, 0.31, 0.42], lamps: [{ at: [730, 120], reach: 680, color: [176, 60, 255], power: 1.5, flicker: 0.1 }, { at: [260, -70], reach: 350, color: [240, 240, 218], power: 1.2, flicker: 0 }] },
        garage5: { ambient: [0.38, 0.38, 0.45], lamps: [{ at: [640, 20], reach: 640, color: [255, 176, 96], power: 1.3, flicker: 0 }, { at: [300, -90], reach: 380, color: [232, 238, 246], power: 1.2, flicker: 0 }, { at: [180, 40], reach: 300, color: [120, 160, 210], power: 0.5, flicker: 0 }] },
        garage6: { ambient: [0.36, 0.39, 0.5], lamps: [{ at: [660, 20], reach: 640, color: [255, 184, 100], power: 1.35, flicker: 0.05 }, { at: [240, -90], reach: 380, color: [170, 196, 240], power: 1.05, flicker: 0 }] },
        garage7: { ambient: [0.36, 0.36, 0.42], lamps: [{ at: [-60, 40], reach: 420, color: [255, 190, 64], power: 1.1, flicker: 0.1 }, { at: [240, -70], reach: 350, color: [240, 242, 230], power: 1.25, flicker: 0 }, { at: [740, 240], reach: 560, color: [255, 56, 36], power: 0.8, flicker: 0.3 }] },
        garage8: { ambient: [0.34, 0.36, 0.45], lamps: [{ at: [720, 100], reach: 640, color: [255, 190, 124], power: 1.2, flicker: 0 }, { at: [240, -70], reach: 350, color: [232, 238, 255], power: 1.2, flicker: 0 }] },
        garage9: { ambient: [0.38, 0.33, 0.36], lamps: [{ at: [750, 110], reach: 700, color: [255, 106, 52], power: 1.55, flicker: 0 }, { at: [240, -70], reach: 350, color: [255, 232, 196], power: 1.2, flicker: 0 }, { at: [-70, 30], reach: 330, color: [255, 60, 150], power: 0.7, flicker: 0.2 }] },
        garage3: { ambient: [0.36, 0.33, 0.44], lamps: [{ at: [690, 40], reach: 640, color: [255, 44, 150], power: 1.35, flicker: 0.2 }, { at: [232, -60], reach: 340, color: [255, 224, 176], power: 1.25, flicker: 0 }] },
        garage2: { ambient: [0.32, 0.34, 0.4], lamps: [{ at: [575, 10], reach: 600, color: [60, 255, 120], power: 1.4, flicker: 0.15 }, { at: [225, -80], reach: 350, color: [255, 224, 190], power: 1.15, flicker: 0 }, { at: [1080, 40], reach: 900, color: [190, 60, 255], power: 0.75, flicker: 0 }] },
        kartbay: { day: true, ambient: [0.9, 0.88, 0.84], lamps: [{ at: [200, -160], reach: 620, color: [255, 246, 224], power: 0.55, flicker: 0 }] },
        other: { ambient: [0.42, 0.42, 0.48], lamps: [{ at: [330, -90], reach: 420, color: [196, 214, 255], power: 1.2, flicker: 0 }, { at: [560, 200], reach: 300, color: [255, 150, 70], power: 0.7, flicker: 0.6 }] }
    };
    let roomNow = 'other', calmNow = false; // set by art.animate: the room that was drawn last is the one the car stands in

    /** What one lamp gives back: the car's own colours times the light, fading to black, and a hard rim on edges that face it. */
    function lightOn(car, lamp) {
        const c = makeCanvas(CAR_W, CAR_H), ctx = c.getContext('2d'), s = car.getContext('2d').getImageData(0, 0, CAR_W, CAR_H).data, img = ctx.createImageData(CAR_W, CAR_H), d = img.data;
        const cover = (x, y) => { let v = 0; for (let j = -1; j < 2; j++) for (let i = -1; i < 2; i++) v += x + i >= 0 && y + j >= 0 && x + i < CAR_W && y + j < CAR_H ? s[((y + j) * CAR_W + x + i) * 4 + 3] : 0; return v / 2295; }, [lx, ly] = lamp.at, bright = Math.max(...lamp.color);
        for (let y = 30; y < CAR_ROAD; y++) for (let x = 0; x < CAR_W; x++) {
            const p = (y * CAR_W + x) * 4;
            if (s[p + 3] < 30) continue;
            const dx = lx - x, dy = ly - y, far = Math.hypot(dx, dy), near = Math.max(0, 1 - far / lamp.reach);
            if (!near || y > CAR_ROAD - 26 && s[p] + s[p + 1] + s[p + 2] < 60) continue; // the painted ground shadow takes no light
            const lum = (s[p] + s[p + 1] + s[p + 2]) / 765, fall = Math.pow(near, 1.25), ex = Math.round(dx / far * 2), ey = Math.round(dy / far * 2);
            const rim = lum > 0.07 && y < CAR_ROAD - 14 && x > 2 && x < CAR_W - 3 ? Math.pow(1 - cover(x + ex, y + ey), 1.5) * (0.12 + near * 0.4) : 0;
            for (let n = 0; n < 3; n++) d[p + n] = Math.min(255, (s[p + n] * fall * (0.52 + 0.48 * lamp.color[n] / bright) + (lum * 90 * fall + rim * 200) * lamp.color[n] / bright) * lamp.power);
            d[p + 3] = s[p + 3];
        }
        ctx.putImageData(img, 0, 0);
        return c;
    }

    /** What the car does to the floor: contact shadow, long shadow away from the fire, reflection in the wet concrete. */
    function floorUnder(car, id, light) {
        const c = makeCanvas(CAR_W, CAR_H), ctx = c.getContext('2d'), [x0, x1] = LOOK[id].extent, away = light.lamps[0].at[0] > CAR_W / 2 ? 1 : -1;
        const shade = memo('shade', () => { const s = makeCanvas(128, 128), g = s.getContext('2d'), r = g.createRadialGradient(64, 64, 0, 64, 64, 64); r.addColorStop(0, '#000000'); r.addColorStop(0.55, '#000000c0'); r.addColorStop(1, '#00000000'); g.fillStyle = r; g.fillRect(0, 0, 128, 128); return s; });
        const oval = (cx, cy, rx, ry, a) => { ctx.globalAlpha = a; ctx.drawImage(shade, cx - rx, cy - ry, rx * 2, ry * 2); };
        const mid = (x0 + x1) / 2, w = x1 - x0;
        oval(mid - away * 34, CAR_ROAD - 6, w * 0.6, 34, 0.62);
        oval(mid, CAR_ROAD - 8, w * 0.52, 20, 0.95);
        LOOK[id].hubs.forEach(([x, y, r], k) => oval(x, (LOOK[id].ground || [])[k] || CAR_ROAD - (y > 270 ? 1 : 8), r * 2.1, 9, 1));
        ctx.globalAlpha = 0.17; // reflection
        ctx.save(); ctx.beginPath(); ctx.rect(0, CAR_ROAD + 1, CAR_W, 30); ctx.clip(); ctx.translate(0, CAR_ROAD * 2 + 2); ctx.scale(1, -1); ctx.drawImage(car, 0, 0); ctx.restore();
        ctx.globalAlpha = 1;
        ctx.globalCompositeOperation = 'destination-in'; // never a hard edge at the bottom of the picture
        const g = ctx.createLinearGradient(0, CAR_ROAD, 0, CAR_H); g.addColorStop(0, '#000'); g.addColorStop(1, '#0000'); ctx.fillStyle = g; ctx.fillRect(0, 0, CAR_W, CAR_H);
        return c;
    }

    // ---- smoke, fire, neon: moving copies of the painted ones ----

    /** Clip from a glow picture, pulled long and short about an anchor. Twelve pictures a second, like hand-drawn fire. */
    function lick(ctx, pic, [x, y, w, h], ax, ay, t, seed, dx = x, dy = y, k = 1) {
        const n = Math.floor(t * 12), a = 0.86 + hash(n, seed, 71) * 0.3, b = 0.86 + hash(n, seed, 72) * 0.3;
        ctx.globalAlpha = 0.8 + hash(n, seed, 73) * 0.2;
        const soft = memo('lick' + [seed, x, y, w, h], () => { // the clip fades out towards its edges
            const c = makeCanvas(w, h), g = c.getContext('2d');
            g.drawImage(pic, x, y, w, h, 0, 0, w, h);
            const img = g.getImageData(0, 0, w, h);
            for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) img.data[(j * w + i) * 4 + 3] *= Math.min(1, (i + 1) / 8, (w - i) / 5, (j + 1) / 8, (h - j) / 9);
            g.putImageData(img, 0, 0);
            return c;
        });
        ctx.drawImage(soft, 0, 0, w, h, dx + (ax - ax * a) * k, dy + (ay - ay * b) * k, w * a * k, h * b * k);
        ctx.globalAlpha = 1;
    }

    function alive(ctx, id, t, up) {
        if (up.engine) { // soot from the stacks, steam from the block
            const row = stacksOf(id, up.engine), beat = hash(Math.floor(t * 12), LOOK[id].seed, 76), [hx, hy] = LOOK[id].hood || [row[0].x + 20, row[0].y];
            for (let k = 0; k < 12; k++) {
                const a = wrap1(t * 0.36 + k / 12), white = k % 6 === 5, p = row[k % row.length], r = 6 + a * 24, px = (white ? hx + 24 : p.x - 37 * p.k) - a * a * 64 + Math.sin(t + k * 2) * 5, py = (white ? hy - 8 : p.y - 100 * p.k) - a * 74;
                art.smoke(ctx, px, py, r * 1.25, Math.sin(Math.min(1, a * 1.4 + 0.12) * Math.PI) * (white ? 0.3 : 0.8), k, white ? '#6c6c6c' : '#282828', t * 0.3 + k);
            }
            ctx.globalCompositeOperation = 'lighter';
            row.forEach((p, k) => { const x = p.x - 37 * p.k, y = p.y - 98 * p.k, r = 9 + hash(Math.floor(t * 12), k, 77) * 9; ctx.globalAlpha = 0.8; ctx.drawImage(softLight('#ff7a20'), x - r, y - r - 3, 2 * r, 2 * r); ctx.globalAlpha = 0.5 + beat * 0.4; ctx.drawImage(softLight('#ffe08a'), x - 5, y - 8, 9, 10); });
            ctx.globalCompositeOperation = 'source-over';
            ctx.globalAlpha = 1;
        }
        const own = pictures.get('glow_' + id), shared = pictures.get('part_fire'), add = () => { ctx.globalCompositeOperation = 'lighter'; }, plain = () => { ctx.globalCompositeOperation = 'source-over'; };
        const glow = (x, y, r, c, a) => { ctx.globalAlpha = a; ctx.drawImage(softLight(c), x - r, y - r, 2 * r, 2 * r); ctx.globalAlpha = 1; };
        const n = Math.floor(t * 12), beat = hash(n, LOOK[id].seed, 74);
        const L = LOOK[id];
        (L.fume || []).forEach(([x, y, color], j) => {
            for (let k = 0; k < 18; k++) { const a = wrap1(t * 0.2 + k / 18 + j * 0.37); art.smoke(ctx, x - a * a * 58 + Math.sin(t * 0.8 + k * 2 + j) * 7 * a, y - a * Math.min(125, y - 16), 12 + a * 46, Math.min(1, a * 9) * Math.min(1, (1 - a) * 1.7), k + j * 3, color, t * 0.24 + k); }
        });
        add();
        (L.fire || []).forEach(([x, y], j) => { // leans with the draught
            glow(x, y - 7, 40 + beat * 10, '#ff6a1a', 0.4);
            for (let k = 0; k < 12; k++) { const a = wrap1(t * 2.2 + k / 12 + j * 0.41), r = (7 - a * 5) * (0.8 + hash(k, n + j, 78) * 0.5); glow(x - a * a * 9 + Math.sin(t * 13 + k * 2 + j) * 3 * a, y - a * (20 + beat * 9), r, a < 0.35 ? '#ffe08a' : '#ff6a1a', 0.75 * (1 - a * 0.7)); }
        });
        (L.lamps || []).forEach(([x, y, r, c, a, weak]) => glow(x, y, r, c, weak && !(t % 4.7 > 4.2 && beat > 0.4) ? a * 0.2 : a));
        plain();
        const pipe = LOOK[id].pipe;
        if (pipe && shared) { // coughs of fire; a bigger engine coughs harder
            const [x, y, k] = pipe, size = k * (0.8 + up.engine * 0.12), on = id === 'butcher' || t % 3.1 < 0.5 + up.engine * 0.3 || t % 3.1 > 2.2 && t % 3.1 < 2.4;
            if (on) { add(); lick(ctx, shared, [0, 0, 51, 66], 51, 54, t, 3, x - 51 * size, y - 54 * size, size); glow(x - 12, y, 40 * k + beat * 12, '#ff7a20', 0.4); plain(); }
        }
    }

    const garageCars = new Map(), GARAGE_CARS_MAX = 6;

    /**
     * The car as it stands in the room that art.animate drew last. The same canvas (hd 3, wheels 10 logical pixels above its lower
     * edge) comes back every call with fresh fire, smoke and flicker, so draw it at once.
     * number 1-99 is optional. sponsorId (or upgrades.sponsor) puts the main sponsor on the door.
     * upgrades.mark: 'rival' paints the favourites' skull instead of the player's.
     */
    art.carSide = (classId, colorId, upgrades, number, sponsorId) => {
        const cls = Math.max(0, Math.min(9, classId | 0)), id = classId === 'butcher' ? classId : RTG.isKart(classId) ? classId === RTG.JUNIOR_KART ? 'kartjr' : 'kartsr' : CLASS_CAR[cls], u = upgrades || {}, up = {};
        for (const k of ['engine', 'gearbox', 'tyres', 'brakes', 'armor', 'nitro']) up[k] = Math.max(0, Math.min(3, u[k] | 0));
        up.weapons = u.weapons ? 1 : 0;
        const n = Math.floor(Number(number)), label = n >= 1 && n <= 99 ? String(n) : String(13 + cls * 7), sponsor = sponsorId || u.sponsor || '', rival = u.mark === 'rival';
        const room = ROOM_LIGHT[roomNow] ? roomNow : 'other', key = [id, colorId, Object.values(up).join(''), label, sponsor, room, rival].join('|');
        let set = garageCars.get(key);
        garageCars.delete(key); // back in below as the most recent
        if (!set) {
            const light = ROOM_LIGHT[room], car = builtCar(id, colorId | 0, up, label, sponsor, rival), body = makeCanvas(CAR_W, CAR_H), ctx = body.getContext('2d');
            ctx.drawImage(car, 0, 0);
            ctx.globalCompositeOperation = 'multiply';
            const [r, g, b] = light.ambient.map((v) => Math.round(v * 255)), dusk = ctx.createLinearGradient(0, 110, 0, CAR_ROAD);
            dusk.addColorStop(0, `rgb(${r},${g},${b})`); dusk.addColorStop(1, light.day ? `rgb(${r * 0.8 | 0},${g * 0.78 | 0},${b * 0.78 | 0})` : `rgb(${r * 0.3 | 0},${g * 0.28 | 0},${b * 0.34 | 0})`);
            ctx.fillStyle = dusk; ctx.fillRect(0, 0, CAR_W, CAR_H);
            ctx.globalCompositeOperation = 'destination-in'; ctx.drawImage(car, 0, 0);
            set = { body, floor: floorUnder(car, id, light), lights: light.lamps.map((k) => ({ img: lightOn(car, k), flicker: k.flicker })), out: makeCanvas(CAR_W, CAR_H) };
            set.out.hd = 3;
            if (garageCars.size >= GARAGE_CARS_MAX) garageCars.delete(garageCars.keys().next().value);
        }
        garageCars.set(key, set);
        const ctx = set.out.getContext('2d'), t = calmNow ? 0.8 : performance.now() / 1000, flick = calmNow ? 0.85 : 0.72 + wobble(t * 1.5, 1) * 0.28;
        ctx.clearRect(0, 0, CAR_W, CAR_H);
        ctx.drawImage(set.floor, 0, 0);
        const shiver = !calmNow && Math.floor(t * 14) % 3 === 0 ? 1 : 0; // a lumpy idle: the shell shakes, the wheels stand
        const both = (img) => { const cut = 238 + shiver; ctx.drawImage(img, 0, cut, CAR_W, CAR_H - cut, 0, cut, CAR_W, CAR_H - cut); ctx.drawImage(img, 0, 0, CAR_W, 238, 0, shiver, CAR_W, 238); };
        both(set.body);
        ctx.globalCompositeOperation = 'lighter';
        for (const l of set.lights) { ctx.globalAlpha = 1 - l.flicker + l.flicker * flick; both(l.img); }
        ctx.globalAlpha = 1;
        ctx.globalCompositeOperation = 'source-over';
        alive(ctx, id, t, up);
        ctx.globalCompositeOperation = 'destination-out'; // smoke and glow thin out before the edge of the picture
        ctx.drawImage(memo('sidefade', () => { const f = makeCanvas(CAR_W, CAR_H), g = f.getContext('2d'); for (const [x0, x1] of [[0, 26], [CAR_W, CAR_W - 10]]) { const l = g.createLinearGradient(x0, 0, x1, 0); l.addColorStop(0, '#000000'); l.addColorStop(1, '#00000000'); g.fillStyle = l; g.fillRect(Math.min(x0, x1), 0, Math.abs(x1 - x0), CAR_H); } return f; }), 0, 0);
        ctx.globalCompositeOperation = 'source-over';
        return set.out;
    };

    /** The skull as a square decal, size in logical pixels: 'player' = our team, 'rival' = the favourites. Null without pics.js. */
    art.mark = (kind, size) => {
        const pic = pictures.get(kind === 'rival' ? 'mark_rival' : 'mark_player'), n = Math.max(4, Math.min(85, size | 0 || 32));
        return pic ? memo('mark' + kind + n, () => { const c = makeCanvas(n * 3, n * 3), ctx = c.getContext('2d'); ctx.imageSmoothingQuality = 'high'; ctx.drawImage(pic, 0, 0, n * 3, n * 3); c.hd = 3; return c; }) : null;
    };

    // ------------------------------------------------------------------ cars from straight above, for the WebGL race view
    //
    // pics.js holds five layers per car, 416 x 256 pixels, nose to the right, 384 pixels from bumper to bumper, without light or shadow.

    const TOP_CAR = ['sedan', 'derby', 'rat', 'joker', 'tour', 'brit', 'rally', 'winter', 'alpine', 'raid'];

    // rear and front axle, half track, tyre length and width; pipes = mouth and direction of each exhaust
    // Written by a script, together with the picture: head lamps that work, then tail lamps, as [x, y, width] on the edge of the car.
    const LAMPS = {
        sedan: [[[389.5, 80.5, 25], [389.5, 175.5, 25]], [[26, 77.5, 23], [26, 178.5, 23]]],
        derby: [[[397, 84, 18], [397, 172, 18]], [[13, 69, 15], [13, 182, 15]]],
        rat: [[[364, 89.5, 16], [364, 166.5, 16]], [[35, 102, 14], [35, 154, 14]]],
        joker: [[[370, 81, 20], [370, 175, 20]], [[84, 65, 14], [84, 188, 14]]],
        tour: [[[377, 88.5, 21], [377, 168.5, 21]], [[66, 87, 20], [66, 169, 20]]],
        brit: [[[361, 84, 20], [361, 172, 20]], [[54.5, 66, 13], [54.5, 190, 13]]],
        rally: [[[351, 93, 17], [351, 116, 17], [351, 140, 17], [351, 163, 17]], [[48.5, 76.5, 13], [48.5, 177.5, 13]]],
        winter: [[[376.5, 83, 21], [376.5, 179, 21]], [[49.5, 63, 12], [50, 199, 12]]],
        alpine: [[[379.5, 81, 19], [379, 179, 19]], [[53, 64, 10], [52, 198, 12]]],
        raid: [[[399, 87.5, 20], [399, 168.5, 20]], [[19, 69, 14], [19, 187, 14]]]
    };

    // wheels, if they differ or stand outside the body: rear pair, front pair as [x, distance from the middle, length, width]; dark: how light their rubber is in the open sun
    const CHASSIS = {
        sedan: { axles: [104, 316], track: 76, tyre: [66, 28], pipes: [[43, 178, -1, 0.2]] },
        derby: { wheels: [[101, 74, 74, 34], [326, 75, 72, 34]], pipes: [[24, 172, -1, 0.1]] },
        rat: { length: 370, wheels: [[90.5, 78, 84, 42], [341.5, 72, 58, 30]], dark: 0.42, pipes: [[309, 79, 0.3, -1], [126, 53, -1, 0], [305, 191, 0.2, 1], [126, 202, -1, 0]] },
        joker: { length: 400, wheels: [[132, 84, 72, 34], [308, 84, 72, 34]], pipes: [[84, 180, -1, 0.1]] },
        tour: { slick: true, length: 350, axles: [114, 299], track: 80, tyre: [58, 26], pipes: [[190, 187, -0.6, 0.8]] }, // length: drawn larger, because the wing and the splitter stand out
        brit: { slick: true, length: 372, axles: [103, 304], track: 85, tyre: [62, 28], pipes: [[50, 186, -1, 0.2]] },
        rally: { length: 372, axles: [95, 315], track: 80, tyre: [58, 26], pipes: [[46, 186, -1, 0.2]] },
        winter: { axles: [108, 318], track: 84, tyre: [68, 30], pipes: [[44, 192, -1, 0.2]], steam: [[318, 101], [326, 130], [314, 177]] },
        alpine: { axles: [115, 310], track: 85, tyre: [68, 30], pipes: [[46, 196, -1, 0.2]], steam: [[318, 124]] },
        raid: { axles: [64, 126, 338], track: 80, tyre: [60, 32], pipes: [[43, 98, -1, 0], [240, 38, 0.2, -1]] }
    };

    /** One tyre from above, muddy. The tread repeats along x, so scrolling it makes the wheel roll. */
    function treadTyre(w, h, slick) { // slick: smooth, clean rubber
        const color = readable(w, h), relief = readable(w, h), cc = color.getContext('2d'), rc = relief.getContext('2d');
        cc.imageSmoothingQuality = 'high';
        for (const k of [0, 1]) cc.drawImage(pictures.get('top_tyre'), k * w / 2, 0, w / 2, h);
        const a = cc.getImageData(0, 0, w, h), b = rc.createImageData(w, h);
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
            const p = (y * w + x) * 4, side = Math.abs((y + 0.5) / h * 2 - 1), round = Math.sqrt(Math.max(0, 1 - side * side * 0.8)), lum = slick ? 34 + 9 * mist(x / 3, y / 3, 66) : a.data[p] * 0.4 + a.data[p + 1] * 0.4 + a.data[p + 2] * 0.2;
            const u = x / w * Math.PI * 2, mud = slick ? 0 : Math.max(0, Math.min(0.75, (mist(4 + Math.cos(u) * 2.4 + y / 9, 4 + Math.sin(u) * 2.4, 64) * 0.7 + mist(9 + Math.cos(u) * 7 + y / 3, 9 + Math.sin(u) * 7, 65) * 0.4 + side * 0.2 - 0.68) * 2.6)); // runs in a ring, so it meets itself
            const k = 0.55 + round * 0.3 + Math.max(-0.35, Math.min(0.5, (lum - 50) / 45)); // deep grooves, worn knobs
            for (let c = 0; c < 3; c++) a.data[p + c] = (slick ? lum : a.data[p + c]) * k * (1 - mud) + [70, 54, 39][c] * (0.4 + lum / 90) * mud;
            b.data[p] = b.data[p + 1] = b.data[p + 2] = Math.max(6, 20 + round * 46 + Math.max(-22, Math.min(16, (lum - 50) * 0.9))); b.data[p + 3] = 255;
        }
        cc.putImageData(a, 0, 0); rc.putImageData(b, 0, 0);
        return [color, relief];
    }

    /**
     * Layers of a car from straight above, or null while pics.js is missing. All canvases are `size`, origin at the top left.
     * body: colour with real alpha, team paint in neutral grey. paint: how much of a pixel takes the team colour:
     *     rgb = mix(body, body * team * 1.25, paint)
     * height: 0 = ground, about 90 = bonnet, 200 = roof. rough: 0 = mirror, 255 = matt. glow: light the car gives off, on black.
     * wheels: centre and size, to be drawn below the body with `wheel` (tread along x) and `wheelHeight`.
     * wheelMask does not scroll: multiply the tread by its colour and cut it by its alpha.
     */
    art.carTop = (classId) => {
        if (RTG.isKart(classId)) return RTG.karts.top(classId);
        const name = TOP_CAR[Math.max(0, Math.min(9, classId | 0))], pic = (layer) => pictures.get('top_' + name + '_' + layer);
        if (!cache.has('carTop' + name) && (!pictures.has('top_tyre') || !['body', 'paint', 'height', 'rough', 'glow'].every(pic))) return null;
        return memo('carTop' + name, () => {
            const g = CHASSIS[name], mid = 128, pairs = g.wheels || g.axles.map((x) => [x, g.track - g.tyre[1] / 2 + 3, ...g.tyre]), [, , w, h] = pairs[0], [wheel, wheelHeight] = treadTyre(w, h, g.slick);
            const layer = (id) => {
                const c = readable(416, 256), img = pic(id);
                c.getContext('2d').drawImage(img, 0, 0);
                pictures.delete('top_' + name + '_' + id); // nobody else needs the original: no second copy in memory
                if (img.close) img.close();
                return c;
            };
            return {
                size: [416, 256], length: g.length || 384, // smaller: drawn larger, the collision box stays
                body: layer('body'), paint: layer('paint'), height: layer('height'), rough: layer('rough'), glow: layer('glow'),
                wheels: pairs.flatMap(([x, off, w, h], k) => [-1, 1].map((s) => ({ x, y: mid + s * off, w, h, front: k === pairs.length - 1 }))),
                wheel, wheelHeight, wheelMask: memo('wheelMask' + w + 'x' + h + (g.dark || ''), () => { // stands still while the tread rolls: round shoulders, darker towards front and rear
                    const c = makeCanvas(w, h), m = c.getContext('2d'), i = m.createImageData(w, h);
                    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const u = Math.abs((x + 0.5) / w * 2 - 1), v = Math.abs((y + 0.5) / h * 2 - 1), e = Math.pow(Math.pow(u, 5) + Math.pow(v, 6), 0.2), p = (y * w + x) * 4; i.data[p] = i.data[p + 1] = i.data[p + 2] = 255 * (g.dark || 1) * (1 - Math.pow(u, 3) * 0.62); i.data[p + 3] = 255 * Math.max(0, Math.min(1, (1 - e) * 14)); }
                    m.putImageData(i, 0, 0);
                    return c;
                }),
                points: { lamps: LAMPS[name][0], tails: LAMPS[name][1], pipes: g.pipes, steam: g.steam || [] },
                neon: g.neon || null
            };
        });
    };

    // ---- upgrades and race number from above ----

    // roof = middle and size of the free panel, engine = middle of the bonnet, tank = rear deck, flank = where the doors end
    const FITTINGS = {
        sedan: { roof: [175, 127, 104, 84], engine: [318, 128], tank: [62, 124], flank: 72 },
        derby: { roof: [234, 126, 54, 104], mark: [331, 61, 44], engine: [328, 128], tank: [128, 128], flank: 72 },
        rat: { roof: [180, 127, 58, 80], mark: [72, 127, 46], engine: [283, 128], tank: [72, 128], flank: 52 },
        joker: { roof: [154, 128, 84, 100], mark: [310, 45, 40], engine: [318, 128], tank: [76, 128], flank: 78 },
        tour: { roof: [180, 128, 100, 84], engine: [318, 128], tank: [84, 128], flank: 59, scoop: true },
        brit: { roof: [150, 128, 100, 84], engine: [304, 128], tank: [56, 128], flank: 72, scoop: true },
        rally: { roof: [155, 128, 66, 84], engine: [304, 128], tank: [66, 128], flank: 72, scoop: true },
        winter: { roof: [160, 128, 98, 88], engine: [296, 128], tank: [54, 128], flank: 86 },
        alpine: { roof: [172, 128, 98, 86], engine: [316, 122], tank: [58, 128], flank: 84 },
        raid: { roof: [216, 128, 126, 92], engine: [354, 128], tank: [94, 160], flank: 74 }
    };

    /** A pair of canvases, colour and height, that hard shapes are written to pixel by pixel; the highest one wins. */
    function topRelief() {
        const w = 416, h = 256, body = readable(w, h), height = readable(w, h), bc = body.getContext('2d'), hc = height.getContext('2d'), a = bc.createImageData(w, h), b = hc.createImageData(w, h);
        const put = (x, y, z, col, v) => {
            if (x < 0 || y < 0 || x >= w || y >= h) return;
            const p = (y * w + x) * 4;
            if (b.data[p + 3] && b.data[p] > z) return;
            for (let c = 0; c < 3; c++) { a.data[p + c] = col[c] * v; b.data[p + c] = z; }
            a.data[p + 3] = b.data[p + 3] = 255;
        };
        const worn = (x, y, col, seed) => speckle(x * 1.3, y * 1.3, seed) > 0.66 ? [96, 58, 38] : col;
        const kit = {
            /** Round bar, bottle or barrel. */
            rod(x0, y0, x1, y1, r, z, col, seed = 3) {
                const len = Math.hypot(x1 - x0, y1 - y0) || 1, ux = (x1 - x0) / len, uy = (y1 - y0) / len;
                for (let y = Math.floor(Math.min(y0, y1) - r); y <= Math.max(y0, y1) + r; y++) for (let x = Math.floor(Math.min(x0, x1) - r); x <= Math.max(x0, x1) + r; x++) {
                    const t = (x - x0) * ux + (y - y0) * uy, q = Math.abs((x - x0) * -uy + (y - y0) * ux) / r;
                    if (q > 1 || t < 0 || t > len) continue;
                    const up = Math.sqrt(1 - q * q);
                    put(x, y, Math.min(255, z + up * r * 2), worn(x, y, col, seed), (0.5 + up * 0.44) * (0.74 + speckle(x, y, seed + 1) * 0.35));
                }
            },
            disc(x, y, r, z, col, v = 1) {
                for (let j = -Math.ceil(r); j <= r; j++) for (let i = -Math.ceil(r); i <= r; i++) if (i * i + j * j <= r * r) put(Math.round(x + i), Math.round(y + j), z, col, v);
            },
            /** Scrap plate with a torn outline, bevelled edge and rivets. */
            plate(x, y, w2, h2, z, col, seed) {
                for (let j = 0; j < h2; j++) for (let i = 0; i < w2; i++) {
                    const cut = 1.4 + speckle((i + j * 3) * 0.5, seed * 9, seed) * 3.4, e = Math.min(i, j, w2 - 1 - i, h2 - 1 - j);
                    if (e < cut - 1.4) continue;
                    put(x + i, y + j, z + Math.min(3, e) * 1.6, worn(x + i, y + j, col, seed), (e < cut + 0.6 ? 0.5 : 0.85) * (0.66 + speckle(x + i, (y + j) * 2.4, seed + 2) * 0.5));
                }
                for (let i = 6; i < w2 - 4; i += 11) for (const j of [5, h2 - 6]) kit.disc(x + i, y + j, 1.5, z + 11, [150, 140, 122]);
            },
            done() {
                for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { // oil and soot over everything
                    const p = (y * w + x) * 4;
                    if (!a.data[p + 3]) continue;
                    const k = Math.max(0.35, 1.05 - Math.max(0, mist(x / 13, y / 9, 77) - 0.4) * 1.3) * (0.86 + mist(x / 2, y / 2, 78) * 0.24);
                    for (let c = 0; c < 3; c++) a.data[p + c] *= k;
                }
                bc.putImageData(a, 0, 0); hc.putImageData(b, 0, 0);
                const c = readable(w, h), ctx = c.getContext('2d'); // the dark gap under each part
                ctx.shadowColor = 'rgba(0,0,0,0.85)'; ctx.shadowBlur = 5; ctx.shadowOffsetX = 1; ctx.shadowOffsetY = 1;
                ctx.drawImage(body, 0, 0);
                ctx.shadowColor = 'rgba(0,0,0,0)';
                ctx.drawImage(body, 0, 0);
                return { body: c, height };
            }
        };
        return kit;
    }

    /**
     * Overlay for carTop: blend colour in by the alpha of body, leave out team paint by the same amount, take height where height has alpha.
     * Number and skull have soft edges, so their alpha is not only 0 or 255. upgrades.mark: 'player' or 'rival' for the skull; without it there is none.
     * upgrades: { engine, armor, nitro 0..3, weapons } - number: up to three characters, or nothing.
     */
    art.carTopParts = (classId, upgrades, number) => {
        if (RTG.isKart(classId)) return RTG.karts.topParts(classId, upgrades, number);
        const top = art.carTop(classId), up = upgrades || {}, at = (id) => Math.max(0, Math.min(3, up[id] | 0)), label = number === undefined || number === null ? '' : String(number).slice(0, 3);
        if (!top) return null;
        const name = TOP_CAR[Math.max(0, Math.min(9, classId | 0))], armed = up.weapons ? 1 : 0, mark = up.mark === 'rival' || up.mark === 'player' ? up.mark : '';
        return (() => { // not kept: racegl.js keeps the finished car
            const f = FITTINGS[name], r = topRelief(), [ex, ey] = f.engine, iron = [88, 82, 78], pale = [128, 120, 108], [rx, ry, rw, rh] = f.roof;
            for (let k = 0; k < at('armor') * 2; k++) { // welded plates along the flanks, then over the nose; no two sit alike
                const s = k & 1 ? 1 : -1, x = [196, 252, 140][k >> 1] + Math.round((hash(k, 3, 81) - 0.5) * 16), w = 44 + Math.round(hash(k, 4, 81) * 14);
                r.plate(x - 26, Math.round(128 + s * (f.flank - 7) - 9 + hash(k, 5, 81) * 3), w, 18, 84, k % 3 ? iron : pale, 11 + k);
            }
            if (at('armor') > 2) r.plate(362, 98, 20, 58, 88, iron, 19);
            if (f.scoop && at('engine')) { // race cars: a black scoop bolted on, open trumpets in it, a pipe along each side
                const n = at('engine'), half = 13 + n * 3, long = 26 + n * 6;
                for (let j = -half; j <= half; j++) for (let i = 0; i < long; i++) {
                    const e = Math.min(i, long - 1 - i, half - Math.abs(j)), mouth = i > long - 7 && Math.abs(j) < half - 3;
                    r.disc(ex - 20 + i, ey + j, 0.5, 96 + Math.min(4, e) * 5 + n * 4, mouth ? [10, 9, 10] : [52, 50, 52], (e < 1 ? 0.55 : 0.9) + (i / long) * 0.25);
                }
                for (const [i, j] of [[3, -half + 3], [3, half - 3], [long - 10, -half + 3], [long - 10, half - 3]]) r.disc(ex - 20 + i, ey + j, 1.5, 135, pale);
                if (n > 1) for (let k = 0; k < 4; k++) { r.disc(ex - 10 + (n > 2 ? 4 : 0), ey - 13.5 + k * 9, 4.2, 150, [150, 112, 54]); r.disc(ex - 10 + (n > 2 ? 4 : 0), ey - 13.5 + k * 9, 2.8, 151, [10, 9, 9]); }
                if (n > 2) for (const s of [-1, 1]) r.rod(150, 128 + s * (f.flank + 3), 262, 128 + s * (f.flank + 3), 4, 60, pale, 27);
            } else for (let k = 0; k < at('engine'); k++) for (const s of [-1, 1]) { // more stacks and pipes for every step
                const y = ey + s * (22 + k * 9), end = ex - 34 + Math.round(hash(k, s + 2, 82) * 12);
                r.rod(ex + 16 - k * 7, Math.min(ey + s * 8, y), ex + 16 - k * 7, Math.max(ey + s * 8, y), 3.4, 100 + k * 6, [128, 88, 54], 23 + k);
                r.rod(end, y, ex + 18 - k * 7, y, 4.2, 104 + k * 5, iron, 26 + k);
                r.disc(end, y, 4.6, 150, pale, 0.9);
                r.disc(end, y, 3, 151, [9, 8, 8]);
            }
            if (at('engine') && !f.scoop) for (let k = 0; k <= at('engine'); k++) { // hoses that sag across the bonnet
                let px = ex + 22 - k * 9, py = ey - 20 + k * 3;
                for (let n = 1; n <= 9; n++) { const t = n / 9, nx = ex + 22 - k * 9 - Math.sin(t * Math.PI) * (12 + k * 5), ny = ey - 20 + k * 3 + t * (38 - k * 4); r.rod(px, Math.min(py, ny), nx, Math.max(py, ny), 1.5, 158 + k * 3, k & 1 ? [92, 34, 26] : [30, 28, 28], 50 + k); px = nx; py = ny; }
            }
            if (at('engine') > 1 && !f.scoop) for (let k = 0; k < at('engine'); k++) { // butterfly valves on the blower
                r.disc(ex + 14 - k * 13, ey, 7, 170, iron, 0.9);
                r.disc(ex + 14 - k * 13, ey, 4.8, 171, [12, 11, 11]);
                r.rod(ex + 14 - k * 13, ey - 5, ex + 14 - k * 13, ey + 5, 0.9, 172, pale);
            }
            for (let k = 0; k < at('nitro'); k++) { // pressure bottles, strapped across the rear deck
                const [tx, ty] = f.tank, x = tx - 14 + k * 14, lean = Math.round((hash(k, 6, 81) - 0.5) * 5);
                r.rod(x, ty - 24, x + lean, ty + 20, 6, 122, [58, 50, 46], 31 + k);
                r.rod(x + lean, ty + 20, x + lean, ty + 26, 2.6, 126, [150, 112, 54], 34);
                for (const d of [-12, 10]) r.rod(x - 7, ty + d, x + 7, ty + d, 1.8, 140, [70, 64, 60], 35);
            }
            if (armed) for (const s of [-1, 1]) { // rocket tubes along the edge of the roof
                const x = (f.launcher || rx) + s * 2, y = 128 + s * (f.rail || rh / 2 - 2);
                r.rod(x - 32, y, x + 30, y, 6.4, 205, [74, 76, 58], 41);
                for (const d of [-20, 18]) r.rod(x + d, y - 7, x + d, y + 7, 2, 216, iron, 42);
                r.disc(x + 30, y, 5, 214, [10, 9, 9]);
                r.rod(x + 22, y, x + 33, y, 2.6, 216, [150, 52, 32], 43);
            }
            const out = r.done(), both = mark && !f.mark && rw >= 74, spots = []; // number behind, skull in front of it
            if (label) spots.push([sprayNumber(label, Math.round(rh * (f.mark ? 0.86 : both ? 0.58 : 0.62))), both ? rx - rw * 0.27 : rx, ry + 3, both ? rw * 0.56 : rw + 6]);
            if (mark) { const [mx, my, size] = f.mark || [both ? rx + rw * 0.2 : f.engine[0], ry, both ? rw * 0.7 : 46], skull = makeCanvas(Math.round(size), Math.round(size)), q = skull.getContext('2d'); q.imageSmoothingQuality = 'high'; q.drawImage(pictures.get('mark_' + mark), 0, 0, skull.width, skull.height); spots.push([skull, mx, my, size]); }
            for (const [spray, cx, cy, room] of spots) { // sprayed on: it lies in the roof and takes the roof's height
                const k = Math.min(1, room / spray.width), w = Math.round(spray.width * k), h = Math.round(spray.height * Math.min(1, k * 1.6));
                const x = Math.round(cx - w / 2), y = Math.round(cy - h / 2), small = readable(w, h), sctx = small.getContext('2d');
                sctx.imageSmoothingQuality = 'high';
                sctx.drawImage(spray, 0, 0, w, h);
                const read = (c) => c.getContext('2d').getImageData(x, y, w, h), ink = sctx.getImageData(0, 0, w, h).data, over = read(out.body), deep = read(out.height), roof = read(top.height).data, skin = read(top.body).data;
                for (let i = 0; i < ink.length; i += 4) {
                    if (deep.data[i + 3] || !skin[i + 3] || ink[i + 3] < 12) continue;
                    const chip = speckle(x + (i >> 2) % w, y + Math.floor((i >> 2) / w), 57), lum = (skin[i] + skin[i + 1] + skin[i + 2]) / 3; // holes and gaps in the roof stay open
                    const a = ink[i + 3] / 255 * (chip > 0.86 ? 0.1 : chip > 0.78 ? 0.6 : 1) * (lum < 26 ? 0.1 : 1), v = Math.min(1.1, 0.55 + lum / 260);
                    for (let c = 0; c < 3; c++) { over.data[i + c] = ink[i + c] * v * 0.9; deep.data[i + c] = roof[i + c]; }
                    over.data[i + 3] = a * 255; deep.data[i + 3] = 255;
                }
                out.body.getContext('2d').putImageData(over, x, y);
                out.height.getContext('2d').putImageData(deep, x, y);
            }
            return out;
        })();
    };

    // ------------------------------------------------------------------ logo, trophies, icons, faces

    /** Big letters as a relief mask: glyph pixels enlarged, slanted, corners cut by smoothing. Returns fn(x, y) -> inside. */
    function letterMask(str, zoom, slant) {
        const rows = 11, cells = [];
        let w = 0;
        for (const ch of str) { const g = glyphOf('big', ch); cells.push([w, g]); w += g.w + 1; }
        const at = (gx, gy) => {
            if (gy < 0 || gy >= rows) return 0;
            for (const [x0, g] of cells) if (gx >= x0 && gx < x0 + g.w) return g.rows[gy][gx - x0] ? 1 : 0;
            return 0;
        };
        const width = Math.ceil(w * zoom + rows * zoom * slant), height = rows * zoom;
        return {
            width, height,
            inside(x, y) {
                const gx = (x + 0.5 - (height - y) * slant) / zoom - 0.5, gy = (y + 0.5) / zoom - 0.5;
                const ix = Math.floor(gx), iy = Math.floor(gy), fx = gx - ix, fy = gy - iy;
                return at(ix, iy) * (1 - fx) * (1 - fy) + at(ix + 1, iy) * fx * (1 - fy) + at(ix, iy + 1) * (1 - fx) * fy + at(ix + 1, iy + 1) * fx * fy >= 0.5;
            }
        };
    }

    /** Chiselled word with a thick dark extrusion. face(y 0..1, x, y) -> [ramp, brightness]. */
    function chisel(b, str, x0, y0, zoom, slant, deep, face) {
        const m = letterMask(str, zoom, slant), W = m.width, H = m.height, on = new Uint8Array((W + 2) * (H + 2));
        for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (m.inside(x, y)) on[(y + 1) * (W + 2) + x + 1] = 1;
        const at = (x, y) => x >= 0 && y >= 0 && x < W && y < H && on[(y + 1) * (W + 2) + x + 1];
        const word = new Buf(b.w, b.h);
        for (let y = 0; y < H; y++) {
            for (let x = 0; x < W; x++) {
                if (!at(x, y)) continue;
                let edge = 0; // + light side, - dark side
                for (let k = 1; k <= 2 && !edge; k++) {
                    if (!at(x, y - k) || !at(x - k, y)) edge = 3 - k;
                    else if (!at(x, y + k) || !at(x + k, y)) edge = k - 3;
                }
                const [rmp, v] = face(y / H, x, y);
                word.set(x0 + x, y0 + y, pick(rmp, v + edge * (edge > 0 ? 0.2 : 0.22), x, y, edge ? 0.3 : 0.7));
            }
        }
        const body = new Buf(b.w, b.h);
        body.blit(word, 0, 0);
        body.outline(INK, true);
        for (let k = deep; k > 0; k--) b.blit(body, k, k, () => k === deep ? 0x000011 : 0x221122);
        b.blit(body, 0, 0);
        return W;
    }

    art.logo = () => memo('logo', () => {
        const b = new Buf(254, 74), rusty = ramp('#310 #520 #731 #942 #b53 #d74 #e96 #fc9 #fed');
        const steel = ramp('#223 #445 #667 #889 #aab #cdd #fff'), gold = ramp('#410 #730 #a50 #d80 #fb1 #fd5 #ff9 #ffd #fff');
        // Chequered ribbon behind both words.
        for (let x = 0; x < 250; x++) {
            const y0 = 36 - Math.round((x - 125) * 0.05) + Math.round(Math.sin(x / 26) * 2);
            for (let y = 0; y < 13; y++) {
                const lit = 0.55 + Math.cos(x / 26) * 0.3, cell = (x / 6 | 0) + (y / 4.4 | 0) & 1;
                if (x > 1 && x < 248) b.set(x, y0 + y, y === 0 || y === 12 ? INK : pick(cell ? R.white : R.gun, cell ? lit + 0.2 : lit * 0.4, x, y, 0.6));
            }
        }
        chisel(b, 'RUST', 20, 3, 3, 0.18, 4, (t, x, y) => {
            const f = noiseFields(), n = f.mid[(y + 40) * PERIOD + x + 30] + f.bump[(y + 40) * PERIOD + x + 30] * 0.25;
            if (n > 0.16 - t * 0.12) return [rusty, 0.5 - t * 0.16 + n * 0.25]; // paint gone, bare rust
            return [steel, 0.86 - t * 0.5 - n * 0.2];
        });
        chisel(b, 'TO', 166, 12, 2, 0.18, 3, (t) => [R.red, 0.8 - t * 0.4]);
        chisel(b, 'GLORY', 60, 37, 3, 0.18, 4, (t) => {
            const v = t < 0.5 ? 0.98 - t * 0.9 : 0.12 + (t - 0.5) * 1.5; // sky, horizon, ground
            return [gold, v];
        });
        // Rust runs down from the first word.
        for (const [x, y, n] of [[34, 37, 5], [57, 37, 7], [113, 37, 6]]) {
            for (let k = 0; k < n; k++) if (b.get(x, y + k) >= 0) { b.set(x, y + k, rusty[4 - (k >> 1)]); if (k < 3) b.set(x + 1, y + k, rusty[2]); }
        }
        for (const [x, y, n] of [[80, 40, 5], [232, 41, 4], [160, 64, 3], [130, 7, 3]]) { // sparkles
            for (let k = -n; k <= n; k++) { const c = Math.abs(k) > n / 2 ? 0xffeeaa : 0xffffff; b.set(x + k, y, c); b.set(x, y + k, c); }
            b.rect(x - 1, y - 1, 3, 3, 0xffffff);
        }
        return b.canvas();
    });

    /** 26 x 36, standing on the lower edge. The canvas carries `hd`. */
    art.trophy = (metal) => memo('trophy' + metal + RTG.HD, () => {
        if (pictures.has('i_cups')) return cutOut('i_cups', Math.max(0, ['gold', 'silver', 'bronze'].indexOf(metal)) * 208, 0, 208, 288, 26, 36);
        const rmp = R[metal] || R.gold, b = new Buf(26, 36), cx = 12;
        // Half-width of the cup per row, from rim to foot.
        const rows = [8, 8, 7, 7, 7, 7, 7, 6, 6, 6, 5, 5, 4, 3, 2, 1, 1, 2, 1, 1, 2, 3, 4];
        for (const s of [-1, 1]) { // handles
            b.plot(0, 2, 26, 14, (x, y) => {
                const dx = (x + 0.5 - (cx + 0.5 + s * 8)) / 3.6, dy = (y + 0.5 - 8) / 4.6, q = dx * dx + dy * dy;
                return q < 1.15 && q > 0.35 ? pick(rmp, s < 0 ? 0.75 : 0.4, x, y, 0.4) : -1;
            });
        }
        rows.forEach((w, i) => {
            for (let x = -w; x <= w; x++) {
                const t = x / (w + 0.5);
                let v = 0.62 - t * 0.42 + (Math.abs(t + 0.45) < 0.16 ? 0.35 : 0) - (t > 0.75 ? 0.15 : 0) + (t > 0.9 ? 0.2 : 0);
                if (i === 0) v = 0.95;
                if (i === 2) v -= 0.25; // engraved ring
                if (i > 11 && i < 16) v -= 0.12;
                b.set(cx + x, 3 + i, pick(rmp, v, x + 40, i, 0.35));
            }
        });
        const star = ['..#..', '#####', '.###.', '.#.#.'];
        star.forEach((r, j) => [...r].forEach((p, i) => { if (p === '#') b.set(cx - 2 + i, 7 + j, rmp[1]); }));
        b.grad(cx - 5, 26, 11, 2, rmp, 0.9, 0.4);
        b.grad(cx - 6, 28, 13, 5, R.wood, 0.55, 0.1);
        b.rect(cx - 3, 29, 7, 3, rmp[4]); b.rect(cx - 2, 30, 5, 1, rmp[1]);
        b.outline(INK);
        b.set(cx - 4, 5, 0xffffff); b.rect(cx - 5, 6, 1, 3, 0xffffff);
        return b.canvas();
    });

    const ICONS = {
        oil(b) { // can with a drip and a puddle
            b.plot(1, 11, 14, 5, (x, y) => Math.hypot((x - 7.5) / 7, (y - 13) / 2.3) < 1 ? (y < 12 ? 0x7766bb : 0x332255) : -1); b.rect(4, 12, 4, 1, 0xccaaff);
            b.box(6, 3, 8, 8, 0xdd8811, 0xffdd66, 0x884400); b.rect(6, 6, 8, 2, 0x222233); b.line(6, 4, 2, 2, 0xccccdd, 2); b.rect(9, 1, 3, 2, 0xccccdd); b.rect(2, 5, 1, 3, 0x9988dd); b.rect(1, 6, 3, 2, 0x9988dd);
        },
        spikes(b) {
            b.box(1, 11, 14, 4, 0x445566, 0x99aabb, 0x222233);
            for (let k = 0; k < 4; k++) for (let j = 0; j < 8; j++) { const w = j >> 2; b.rect(3 + k * 3 - w + (k > 1 ? 1 : 0), 3 + j + (k & 1), 1 + w * 2, 1, j < 3 ? 0xffffff : 0xaabbcc); }
        },
        rocket(b) {
            for (let k = 0; k < 8; k++) { b.rect(5 + k, 8 - k, 3, 3, k > 5 ? 0xee3322 : 0xdde0ee); b.set(5 + k, 8 - k, k > 5 ? 0xffaa88 : 0xffffff); b.set(7 + k, 10 - k, k > 5 ? 0x881111 : 0x778899); }
            b.rect(3, 6, 4, 2, 0xee3322); b.rect(8, 10, 2, 4, 0xaa1111); b.rect(3, 10, 3, 3, 0xffcc22); b.rect(1, 12, 3, 3, 0xff7711); b.rect(4, 11, 1, 1, 0xffffff);
        },
        mine(b) {
            for (const [x, y] of [[8, 1], [8, 14], [1, 8], [14, 8], [3, 3], [13, 3], [3, 13], [13, 13]]) b.line(8, 8, x, y, 0x99aabb, 2);
            b.ball(8, 8, 5.4, R.gun, 0.4); b.rect(7, 6, 3, 3, 0xff2211); b.rect(7, 6, 1, 1, 0xffccaa); b.set(5, 5, 0xddeeff);
        },
        homing(b) { // rocket inside a sight
            b.plot(0, 0, 16, 16, (x, y) => { const d = Math.hypot(x - 7.5, y - 7.5); return d < 7.6 && d > 6.2 && Math.abs(x - 7.5) > 1.5 && Math.abs(y - 7.5) > 1.5 ? 0x44ff77 : -1; });
            for (const [x, y, w, h] of [[7, 0, 2, 3], [7, 13, 2, 3], [0, 7, 3, 2], [13, 7, 3, 2]]) b.rect(x, y, w, h, 0xccffcc);
            b.rect(5, 7, 5, 3, 0xdde0ee); b.rect(5, 7, 5, 1, 0xffffff); b.rect(10, 7, 2, 3, 0x33bb55); b.rect(4, 5, 2, 7, 0x229944); b.rect(3, 8, 1, 1, 0xffaa22);
        },
        engine(b) {
            b.box(3, 5, 9, 8, 0x889aab, 0xddeeff, 0x445566); b.rect(4, 3, 7, 2, 0xdd2211); b.rect(4, 3, 7, 1, 0xff8866);
            b.rect(5, 7, 1, 5, 0x334455); b.rect(7, 7, 1, 5, 0x334455); b.rect(9, 7, 1, 5, 0x334455);
            b.box(12, 7, 2, 5, 0x778899, 0xccddee, 0x334455); b.rect(1, 8, 2, 3, 0x667788); b.rect(5, 1, 5, 2, 0xffcc11); b.rect(5, 1, 5, 1, 0xffee88);
        },
        gearbox(b) {
            b.plot(0, 0, 16, 16, (x, y) => {
                const dx = x + 0.5 - 8, dy = y + 0.5 - 8, d = Math.hypot(dx, dy), t = Math.atan2(dy, dx);
                if (d > (Math.cos(t * 8) > 0 ? 6.8 : 5) || d < 2) return -1;
                return pick(R.gold, 0.55 - (dx * 0.6 + dy * 0.8) / 16 + (d > 2 && d < 3.2 ? -0.25 : 0), x, y, 0.3);
            });
        },
        tyres(b) {
            b.disc(8, 8, 6.8, 0x222233);
            b.plot(0, 0, 16, 16, (x, y) => {
                const dx = x + 0.5 - 8, dy = y + 0.5 - 8, d = Math.hypot(dx, dy), t = Math.atan2(dy, dx);
                if (d > 6.8) return -1;
                if (d > 5.8) return Math.floor(t * 5) & 1 ? 0x111122 : 0x555566;
                if (d > 4) return dx + dy < -3 ? 0x555566 : 0x333344;
                return d < 1.3 ? 0xffffff : Math.cos(t * 5) > 0.1 ? pick(R.silver, 0.7 - (dx + dy) / 14, x, y, 0.2) : 0x222233;
            });
        },
        brakes(b) {
            b.plot(0, 0, 16, 16, (x, y) => {
                const dx = x + 0.5 - 7.5, dy = y + 0.5 - 8.5, d = Math.hypot(dx, dy);
                if (d > 6.4 || d < 1.4) return -1;
                if (d < 2.8) return 0x445566;
                if (d > 3.4 && d < 5.4 && hash(Math.floor((Math.atan2(dy, dx) + 4) * 2.5), 1, 1) > 0.75) return 0x334455;
                return pick(R.steel, 0.68 - (dx * 0.6 + dy * 0.8) / 18, x, y, 0.3);
            });
            b.box(9, 1, 5, 9, 0xdd2211, 0xff8866, 0x881100); b.rect(11, 3, 1, 5, 0xffcc88);
        },
        armor(b) {
            const half = [6, 6, 6, 6, 6, 5, 5, 5, 4, 4, 3, 2, 1];
            half.forEach((w, i) => { for (let x = -w; x <= w; x++) b.set(8 + x, 2 + i, pick(x < 0 ? R.blue : R.steel, 0.75 - x * 0.03 - i * 0.035 + (Math.abs(x) === w || i === 0 ? 0.2 : 0), x + 8, i, 0.3)); });
            b.rect(8, 3, 1, 11, 0xffffff); b.set(4, 4, 0xffffff); b.set(12, 4, 0xffffff);
        },
        nitro(b) {
            b.rect(6, 1, 4, 2, 0xddddee); b.rect(7, 3, 2, 1, 0xffcc11); b.rect(4, 2, 2, 1, 0xdd2211);
            for (let y = 4; y < 15; y++) for (let x = 4; x < 12; x++) if (!((y === 4 || y === 14) && (x === 4 || x === 11))) b.set(x, y, pick(R.blue, 0.9 - (x - 4) / 8 * 0.7, x, y, 0.2));
            b.rect(4, 7, 8, 5, 0xffffff); b.rect(6, 8, 1, 3, 0x1144cc); b.rect(9, 8, 1, 3, 0x1144cc); b.set(7, 8, 0x1144cc); b.set(8, 9, 0x1144cc); b.rect(11, 7, 1, 5, 0xaabbdd);
        },
        money(b) {
            b.box(1, 6, 13, 8, 0x44aa55, 0xaaeeaa, 0x226633); b.box(2, 4, 13, 8, 0x55bb66, 0xbbffbb, 0x226633);
            b.disc(8.5, 8, 2.8, 0xddffcc); write(b, '$', 6, 5, 0x115522);
        },
        flag(b) {
            b.rect(2, 1, 1, 14, 0xffffff); b.rect(3, 1, 1, 14, 0x8888aa);
            for (let y = 0; y < 8; y++) for (let x = 0; x < 11; x++) b.set(4 + x, 2 + y + (x > 3 && x < 8 ? 1 : 0), (x >> 1) + (y >> 1) & 1 ? (x > 6 ? 0xccccdd : 0xffffff) : 0x222233);
        },
        clock(b) {
            b.rect(7, 0, 3, 2, 0xddddee); b.rect(12, 2, 2, 2, 0xaaaabb);
            b.disc(8.5, 8.5, 6.4, 0xccccdd); b.disc(8.5, 8.5, 5, 0xffffff); b.rect(8, 5, 1, 4, INK); b.line(8, 8, 11, 10, 0xdd2211);
            for (const [x, y] of [[8, 4], [12, 8], [8, 12], [4, 8]]) b.set(x, y, 0x556677);
        },
        joker(b) {
            // Jester's cap: three horns with bells.
            b.poly([[2, 3], [7, 7], [8, 13], [3, 13]], R.red[3]); b.poly([[14, 3], [9, 7], [8, 13], [13, 13]], R.blue[4]); b.poly([[8, 1], [11, 8], [8, 13], [5, 8]], R.yellow[3]);
            b.line(2, 4, 3, 12, R.red[5]); b.line(8, 2, 6, 8, R.yellow[6]); b.line(13, 4, 10, 8, R.blue[6]);
            b.rect(3, 12, 11, 2, 0xffffff); b.rect(3, 13, 11, 1, 0xaaaacc);
            for (const [x, y] of [[1, 2], [13, 2], [7, 0]]) { b.rect(x, y, 2, 2, 0xffee66); b.set(x, y, 0xffffff); }
        },
        lock(b) {
            b.plot(3, 1, 11, 7, (x, y) => { const d = Math.hypot(x + 0.5 - 8.5, Math.min(0, y + 0.5 - 6)); return d < 4.4 && d > 2.4 ? pick(R.steel, 0.9 - (x - 3) / 12 * 0.6, x, y, 0.2) : -1; });
            for (let y = 7; y < 15; y++) for (let x = 3; x < 14; x++) b.set(x, y, pick(R.gold, 0.85 - (x + y - 10) / 17 * 0.6 + (y === 7 || x === 3 ? 0.15 : 0), x, y, 0.4));
            b.rect(8, 9, 1, 4, INK); b.rect(7, 9, 3, 2, INK);
        }
    };

    // Painted icons: sheet, column, row. Tiles are 128 px.
    const PAINTED = {};
    [['i_homing', 1, 'homing'], ['i_tools', 4, 'repair engine gearbox tyres brakes armor nitro rocket mine oil spikes'], ['i_more', 3, '- money flag clock joker lock']].forEach(([sheet, cols, ids]) =>
        ids.split(' ').forEach((id, k) => { PAINTED[id] = [sheet, (k % cols) * 128, Math.floor(k / cols) * 128]; }));

    /** 16 x 16. The canvas carries `hd`. */
    art.icon = (id) => memo('icon' + id + RTG.HD, () => {
        const at = PAINTED[id];
        if (at && pictures.has(at[0])) return cutOut(at[0], at[1], at[2], 128, 128, 16, 16);
        const b = new Buf(16, 16);
        (ICONS[id] || ICONS.flag)(b);
        return b.outline(INK).canvas();
    });

    // ------------------------------------------------------------------ faces, 32x32

    // Everybody in the game sits in a sheet of portraits, 4 x 4 (visitors 3 x 3). Places count in cells of 256, whatever the size of the picture.
    const SHEETS = {
        people1: ['sixten', 'gunnel', 'pekka', 'moa', 'bosse', 'colin', 'dolores', 'baptiste', 'nkechi', 'otto', 'mei', 'viktor', 'aino', 'rocco', 'zahra', 'iron'],
        people2: ['bengt', 'tova', 'ronny', 'vera', 'siv', 'jinx', 'perry', 'hedda', 'eskil', 'celestine', 'chip', 'samira', 'player1', 'player2', 'player3', 'player4'],
        people3: ['player5', 'player6', 'player7', 'player8', 'player9', 'player10', 'player11', 'player12', 'player13', 'player14', 'player15', 'player16', 'mechanic1', 'mechanic2', 'mechanic3', 'official'],
        people4: ['is-hekla', 'ie-cormac', 'nl-femke', 'be-joris', 'ch-seraina', 'at-severin', 'pl-kalina', 'cz-radek', 'hu-emese', 'ro-horia', 'ee-liis', 'lv-andris', 'lt-milda', 'ua-taras', 'gr-danae', 'pt-duarte'],
        people5: ['us-wade', 'ca-harper', 'mx-mateo', 'jm-shanelle', 'cu-yoel', 'br-jaciara', 'ar-lautaro', 'cl-rayen', 'pe-amaru', 'co-valeria', 'au-angus', 'nz-aroha', 'za-lwazi', 'ke-akinyi', 'eg-tarek', 'et-selam'],
        people6: ['jp-akane', 'kr-dohyun', 'in-kavya', 'np-pasang', 'mn-sarnai', 'kz-arman', 'tr-elif', 'ge-levan', 'lb-yasmine', 'sa-faris', 'id-ayu', 'ph-dante', 'th-malee', 'vn-quang', 'sn-awa', 'gh-kwabena'],
        people7: ['batong', 'falk', 'tolk', 'kaliber', 'slant', 'krona', 'kvitto', 'nilsson', 'ranta'] // visitors, 3 x 3
    };
    // Until people5 and people6 are painted, these faces stand in for them, in the same order.
    const STAND_IN = {
        people5: 'player12 player5 player16 player3 mechanic2 player14 player1 mechanic1 player13 player14 player7 mechanic1 player11 player3 player4 player14'.split(' '),
        people6: 'mechanic1 player4 player14 player13 mechanic1 player4 player5 player1 player14 player16 player14 player16 mechanic1 player13 player3 player8'.split(' '),
        people7: Array(9).fill('player13') // the screens have their own stand-ins, and know by this face that the real one is missing
    };
    const PLACE = {};
    for (const sheet of Object.keys(SHEETS)) SHEETS[sheet].forEach((id, k) => { const n = sheet === 'people7' ? 3 : 4; PLACE[id] = [sheet, k % n * 256, Math.floor(k / n) * 256, n * 256]; });

    /** Every name art.portrait knows. */
    art.people = Object.keys(PLACE);

    /** The player's faces. Saves keep only the number. */
    art.looks = SHEETS.people2.slice(12).concat(SHEETS.people3.slice(0, 12)).map((pic) => ({ pic }));

    /** Accepts a name from art.people, a driver or journalist, or the look of one. */
    function whoIs(who) {
        const own = (id) => typeof id === 'string' && Object.prototype.hasOwnProperty.call(PLACE, id) ? id : null;
        if (!who || typeof who !== 'object') return own(String(who)) || 'player13';
        const same = JSON.stringify(who.look || who);
        const press = (RTG.MAGAZINES || []).map((m) => m.journalist).filter(Boolean).find((j) => j.name === who.name || JSON.stringify(j.look) === same);
        const driver = (RTG.DRIVERS || []).find((d) => JSON.stringify(d.look) === same);
        const first = press && press.name.toLowerCase().replace('dr ', '').split(' ')[0];
        return own(who.pic) || own(who.id) || own(first) || driver && own(driver.id) || who.build && 'bengt' || 'player' + (13 + Math.floor(hash(same.length, same.charCodeAt(same.length >> 1), 7) * 4));
    }

    // Logical size, then the part of the 256 px portrait that fills it (the sheets have dark lines along the cell edges).
    const FRAMES = { small: [32, 32, 26, 8, 204, 204], press: [48, 56, 22, 5, 212, 247], bust: [64, 72, 18, 5, 220, 247] };

    /** Take the dark studio backdrop away: spread inwards from the edges over everything that looks like it. */
    function lift(img) {
        const w = img.width, h = img.height, ctx = img.getContext('2d'), data = ctx.getImageData(0, 0, w, h), d = data.data;
        const ref = [0, 0, 0], corners = [w * 0.05 | 0, w * 0.95 | 0].map((x) => (h * 0.05 | 0) * w + x);
        for (const i of corners) for (let c = 0; c < 3; c++) ref[c] += d[i * 4 + c] / 2;
        const isBack = (i) => Math.abs(d[i] - ref[0]) + Math.abs(d[i + 1] - ref[1]) + Math.abs(d[i + 2] - ref[2]) < 22;
        const gone = new Uint8Array(w * h), stack = [];
        const visit = (x, y) => { const i = y * w + x; if (x >= 0 && y >= 0 && x < w && y < h && !gone[i] && isBack(i * 4)) { gone[i] = 1; stack.push(i); } };
        for (let x = 0; x < w; x++) visit(x, 0);
        for (let y = 0; y < h; y++) { visit(0, y); visit(w - 1, y); }
        while (stack.length) { const i = stack.pop(), x = i % w, y = i / w | 0; visit(x + 1, y); visit(x - 1, y); visit(x, y + 1); visit(x, y - 1); }
        for (let i = 0; i < w * h; i++) if (gone[i]) d[i * 4 + 3] = 0;
        ctx.putImageData(data, 0, 0);
        return img;
    }

    /**
     * The same for people4 to people7: their backdrop is blue and uneven, and their black hair is nearly as dark. So the colour
     * is judged on a softened copy and against a backdrop that changes across the picture. Crumbs go, edges are soft.
     */
    function liftBlue(img, deep) { // deep: how far down the backdrop goes on getting lighter
        const w = img.width, h = img.height, n = w * h, ctx = img.getContext('2d'), data = ctx.getImageData(0, 0, w, h), d = data.data, calm = readable(w, h), cc = calm.getContext('2d');
        cc.filter = 'blur(' + (w / 200).toFixed(2) + 'px)';
        cc.drawImage(img, 0, 0);
        const s = cc.getImageData(0, 0, w, h).data, spot = (fx, fy) => { const c = [0, 0, 0], q = w * 0.03 | 0; let k = 0; for (let y = h * fy - q | 0; y < h * fy + q; y++) for (let x = w * fx - q | 0; x < w * fx + q; x++) { for (let i = 0; i < 3; i++) c[i] += s[(y * w + x) * 4 + i]; k++; } return c.map((v) => v / k); };
        const nw = spot(0.05, 0.06), ne = spot(0.95, 0.06), sw = spot(0.05, 0.42), se = spot(0.95, 0.42), far = new Float32Array(n);
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
            const u = x / w, v = Math.min(deep, y / h / 0.42), p = (y * w + x) * 4;
            let sum = 0, blue = 0;
            for (let c = 0; c < 3; c++) { const ref = (nw[c] * (1 - u) + ne[c] * u) * (1 - v) + (sw[c] * (1 - u) + se[c] * u) * v; sum += Math.abs(s[p + c] - ref); blue += (c === 2 ? 1 : c ? 0 : -1) * (s[p + c] - ref); }
            far[y * w + x] = sum + Math.max(0, -blue) * 1.6; // black hair and dark cloth are less blue than the backdrop
        }
        const spread = (seeds, ok, mark) => { const stack = []; for (const i of seeds) if (!mark[i] && ok(i)) { mark[i] = 1; stack.push(i); } let size = stack.length; while (stack.length) { const i = stack.pop(), x = i % w; for (const j of [x ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) if (j >= 0 && j < n && !mark[j] && ok(j)) { mark[j] = 1; stack.push(j); size++; } } return size; };
        const gone = new Uint8Array(n), rim = [];
        for (let x = 0; x < w; x++) rim.push(x);
        for (let y = 0; y < h * 0.8; y++) rim.push(y * w, y * w + w - 1);
        spread(rim, (i) => far[i] < (i > n / 2 ? deep > 2 ? 34 : 22 : 17), gone);
        for (let i = 0; i < n * 0.8; i++) if (!gone[i] && far[i] < 5) { const hole = new Uint8Array(n); if (spread([i], (j) => far[j] < 9 && !gone[j], hole) > n / 500) for (let j = 0; j < n; j++) gone[j] |= hole[j]; else for (let j = 0; j < n; j++) if (hole[j]) far[j] = 9; } // backdrop shut in behind a lock of hair
        const body = new Uint8Array(n);
        spread([(h * 0.9 | 0) * w + (w >> 1)], (i) => !gone[i], body); // only what hangs together with the chest stays
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
            let sum = 0, k = 0;
            for (let j = Math.max(0, y - 1); j <= Math.min(h - 1, y + 1); j++) for (let i = Math.max(0, x - 1); i <= Math.min(w - 1, x + 1); i++) { sum += body[j * w + i]; k++; }
            d[(y * w + x) * 4 + 3] = body[y * w + x] ? 255 * sum / k : 0;
        }
        ctx.putImageData(data, 0, 0);
        return img;
    }

    // The namesakes of real drivers wear closed helmets, so nobody's face is shown: all from the side, in the same light. The shells are
    // painted in pure red and blue, so their paint can be told from glass and rubber; it is dyed here and keeps every shine and scratch.
    // look.helmet = pattern, dye of the shell, dye of the band, shell (a, b ...), dye of the thin line, colon, painted emblem (EMBLEM_AT).
    // Wax Van Tappen (driver id vax) alone has a picture of his own, RTG.PICS.helmet_vax: that helmet is his sign in the whole game and is never dyed or drawn again.
    const HELMET_DYES = { o: [218, 104, 30], y: [226, 172, 40], g: [70, 122, 50], t: [22, 140, 132], b: [46, 104, 190], v: [112, 66, 158], p: [214, 74, 130], w: [226, 220, 204], k: [38, 38, 44], r: [186, 32, 28], c: [158, 92, 56], s: [126, 134, 144], m: [140, 200, 156],
        i: [214, 230, 244], e: [22, 104, 240], n: [212, 238, 34], u: [184, 98, 46], d: [18, 82, 54], q: [84, 38, 136], l: [196, 202, 214] };
    // [which dye, outline in a box of 256 x 214, line width or nothing for a filled shape]
    const PATTERNS = [
        [[1, 'M2 104C18 50 68 26 118 24 162 24 194 46 212 80', 17], [2, 'M8 118C26 66 74 42 118 40 154 41 180 58 196 84', 4], [1, 'M203 140 212 212', 16], [2, 'M188 140 197 212', 4]],
        [[1, 'M0 132C70 166 130 158 172 138L256 142V214H0Z'], [2, 'M0 130C70 164 130 156 172 136L256 140', 4.500]],
        [[1, 'M0 0H256V92L206 70C160 38 90 42 0 104Z'], [2, 'M0 106C90 44 160 40 212 74', 4], [1, 'M190 138H256V214H204Z'], [2, 'M189 138 203 214', 4]],
        [[1, 'M8 84C36 38 78 17 124 17 170 18 200 40 218 72', 7], [1, 'M4 106C26 56 74 33 120 32 160 33 188 52 206 78', 7], [2, 'M0 186C80 200 160 196 256 184', 7]],
        [[1, 'M256 138 186 140 20 184 40 214H256Z'], [2, 'M256 134 186 136 14 182', 5]],
        [[1, 'M0 0H86C34 50 30 150 78 214H0Z'], [2, 'M90 0C38 50 34 150 82 214', 5], [2, 'M212 138 220 212', 7]],
        [[1, 'M150 0C126 30 124 60 134 90 150 130 160 170 166 214H256V0Z'], [2, 'M147 0C123 30 121 60 131 90 147 130 157 170 163 214', 5]],
        [[1, 'M10 74C40 32 80 16 126 16 172 17 200 38 218 70', 15], [2, 'M0 168C80 186 160 184 256 168', 4], [1, 'M0 180C80 198 160 196 256 180', 14]]
    ];
    const EMBLEM_AT = 'umbrella crown koala pawn chart bell iron phone heart cat pencil bear tophat bowtie megaphone robin moon moose wolf fox hedgehog boar reindeer bee snail crab rocket owl frog mug moka drum lantern clover plane trumpet toolbox pillow mouse stopwatch greyhound polarbear beetle trophy disco rooster guitar camera lobster eagle suitcase record turtle beaver alarm seal elephant hare squirrel swan sausage badger flame pizza penguin backpack falcon waffle raven dragon kangaroo camel crane koi milk toucan thistle bowler balloon brush soup duck sunflower icecream snowflake crocodile apple butter chili parrot kiwi laugh piano signpost compass bubble cactus lemon star croissant eclair kettle zipper web burger pears bottles albatross hammer olives hatch tortellini windsock saw barrel'.split(' ');
    const HEAD = { small: [32, 32, 1, 3.200, 30], press: [48, 56, 10, 1.500, 36, -1, 0.2, 51.500, 57.800], bust: [64, 72, 14, 1.700, 45, 0, 0, 64, 72] }; // canvas, corner and width of the helmet, box of the shoulders
    // The go-karts: the player's helmet by colour (RTG.COLORS), and the rivals' by the name of the design karts.js paints on them from above.
    const KART_HELMETS = { own: ['1rwak', '1bwak', '1ykak', '1gwak', '1wkas', '1owak', '1vwak', '1kwas'],
        band: '1boaw', umbrella: '3isaw:umbrella', leaf: '1wgag', sun: '6yuau', stripes: '4wrar', split: '2wtat', checks: '6lkak' };
    const helmetOf = (who) => {
        const id = who && typeof who === 'object' ? who.pic || who.id || who.look && who.look.pic : who, driver = (RTG.DRIVERS || []).find((d) => d.id === id);
        return driver && driver.look.helmet && pictures.has('helmets') ? { id, code: driver.look.helmet } : null;
    };
    // The helmet alone on a clear ground, `width` pixels wide (height: 214 / 256 of it).
    function helmetAlone(id, code, width) {
        const W = Math.round(width), H = Math.round(width * 214 / 256), own = pictures.get('helmet_' + id), out = readable(W, H), ctx = out.getContext('2d');
        ctx.imageSmoothingQuality = 'high';
        if (own) { ctx.drawImage(own, 0, 0, W, H); return out; }
        const sheet = pictures.get('helmets'), dyes = [HELMET_DYES[code[1]], HELMET_DYES[code[2]], HELMET_DYES[code[4]]];
        ctx.drawImage(sheet, (code.charCodeAt(3) - 97) * 256, 0, 256, 214, 0, 0, W, H);
        const mask = readable(W, H), m = mask.getContext('2d');
        m.scale(W / 256, H / 214);
        for (const [dye, path, line] of PATTERNS[code[0] - 1]) { // red of the mask: the second dye, green: the third
            const shape = new Path2D(path);
            m.fillStyle = m.strokeStyle = dye === 1 ? '#f00' : '#0f0';
            m.lineWidth = line || 0;
            if (line) m.stroke(shape); else m.fill(shape);
        }
        const data = ctx.getImageData(0, 0, W, H), d = data.data, a = m.getImageData(0, 0, W, H).data;
        for (let i = 0; i < d.length; i += 4) {
            const r = d[i], g = d[i + 1], b = d[i + 2], low = Math.min(r, g, b), high = Math.max(r, g, b), full = high - low;
            if (full < 14 || g === high || r > b && (g - b) > full * 0.45) continue;
            const paint = Math.max(0, Math.min(1, (full / high - 0.26) / 0.24)), one = a[i] / 255, two = a[i + 1] / 255;
            for (let c = 0; c < 3; c++) d[i + c] = (low + full * 0.3) * (1 - paint) + (low * 0.7 + (dyes[0][c] * (1 - one - two) + dyes[1][c] * one + dyes[2][c] * two) * Math.min(1.1, full / 205)) * paint;
        }
        ctx.putImageData(data, 0, 0);
        const at = EMBLEM_AT.indexOf(code.slice(6));
        if (at >= 0 && pictures.has('emblems')) { // painted on the side, behind the hinge of the visor
            const size = W * 0.375, k = pictures.get('emblems').width / 12;
            ctx.save();
            ctx.globalCompositeOperation = 'source-atop';
            ctx.translate(W * 0.272, H * 0.605);
            ctx.rotate(0.05);
            ctx.drawImage(pictures.get('emblems'), at % 12 * k, Math.floor(at / 12) * k, k, k, -size / 2, -size / 2, size, size);
            ctx.restore();
        }
        if (id === 'vance') { // repaired with tape, and well scratched
            ctx.save();
            ctx.scale(W / 256, H / 214);
            for (const [color, line, path] of [['#cfcabb', 9, 'M206 158 238 176'], ['#bfb9a8', 9, 'M210 178 234 156'], ['rgba(214,214,220,0.6)', 1.2, 'M150 34 186 48M158 44 178 50M60 176 92 186M112 60 128 52']]) {
                ctx.strokeStyle = color;
                ctx.lineWidth = line;
                ctx.stroke(new Path2D(path));
            }
            ctx.restore();
        }
        const shade = ctx.createLinearGradient(W * 0.3, 0, W * 0.55, H);
        ['00', '10', '58', '90'].forEach((s, n) => shade.addColorStop([0, 0.4, 0.8, 1][n], '#05050c' + s));
        ctx.globalCompositeOperation = 'source-atop';
        ctx.fillStyle = shade;
        ctx.fillRect(0, 0, W, H);
        return out;
    }
    function helmet({ id, code }, form) {
        const [w, h, x, y, wide, ...body] = HEAD[form], hd = RTG.HD;
        return memo('helmet' + id + form + hd, () => {
            const out = makeCanvas(Math.round(w * hd), Math.round(h * hd)), o = out.getContext('2d'), W = out.width, H = out.height;
            out.hd = hd;
            if (form !== 'bust') { const back = o.createRadialGradient(W * 0.4, H * 0.35, 0, W * 0.5, H * 0.5, H * 0.8); back.addColorStop(0, '#39455a'); back.addColorStop(1, '#10141d'); o.fillStyle = back; o.fillRect(0, 0, W, H); }
            o.imageSmoothingQuality = 'high';
            if (form !== 'small' && pictures.has('driverbody')) o.drawImage(pictures.get('driverbody'), ...body.map((v) => v * hd));
            o.drawImage(helmetAlone(id, code, wide * hd), Math.round(x * hd), Math.round(y * hd));
            return out;
        });
    }
    // A helmet from above, nose to the right, in a square of `size`: shell, two bands along it, a thin line. For the open cockpits.
    function paintTop(o, size, shell, band, second, thin) {
        const egg = new Path2D('M12 50C12 24 30 11 54 11 78 11 93 28 93 50 93 72 78 89 54 89 30 89 12 76 12 50Z');
        o.save();
        o.scale(size / 100, size / 100);
        o.fillStyle = shell;
        o.fill(egg);
        o.save();
        o.clip(egg);
        for (const side of [-1, 1]) { // as on the picture from the side: yellow in the middle, red beside it, the thin line outside
            const line = (color, y, width) => { o.strokeStyle = color; o.lineWidth = width; o.beginPath(); o.moveTo(8, 50 + side * y * 0.72); o.quadraticCurveTo(48, 50 + side * y * 1.16, 96, 50 + side * y * 0.96); o.stroke(); };
            line(band, 11, 9);
            line(second, 21, 8);
            if (thin) line(thin, 28, 2.2);
        }
        const glass = new Path2D('M70 8C80 24 83 38 83 50 83 62 80 76 70 92L100 100V0Z'); // the visor
        o.fillStyle = '#0c0d11';
        o.fill(glass);
        o.strokeStyle = 'rgba(190,205,225,0.5)';
        o.lineWidth = 1.6;
        o.beginPath();
        o.arc(48, 50, 41, -0.5, 0.05);
        o.stroke();
        const light = o.createRadialGradient(44, 34, 2, 52, 50, 48);
        light.addColorStop(0, 'rgba(255,255,255,0.42)');
        light.addColorStop(0.3, 'rgba(255,255,255,0.06)');
        light.addColorStop(0.7, 'rgba(0,0,0,0.12)');
        light.addColorStop(1, 'rgba(0,0,0,0.62)');
        o.fillStyle = light;
        o.fillRect(0, 0, 100, 100);
        o.restore();
        o.strokeStyle = '#0b0b0e';
        o.lineWidth = 2.4;
        o.stroke(egg);
        o.restore();
    }
    /** A loaded picture of RTG.PICS, or undefined. */
    art.picture = (name) => pictures.get(name);
    /** The closed helmet of a driver with a name of his own, from the side, `width` real pixels wide; null for everybody else. */
    /**
     * The paint of a driver's helmet for a picture of a whole person, seen half from the front: { colorAt(u, v), emblem(ctx, x, y, rx, ry) },
     * u and v from -1 to 1 across the helmet. The patterns are the same ones as from the side, laid over that view.
     */
    art.helmetPaint = (id) => {
        const who = helmetOf(id);
        return who ? memo('helmetpaint' + id, () => {
            const code = who.code, dyes = [HELMET_DYES[code[1]], HELMET_DYES[code[2]], HELMET_DYES[code[4]]], mask = readable(256, 214), m = mask.getContext('2d');
            for (const [dye, path, line] of PATTERNS[code[0] - 1]) {
                const shape = new Path2D(path);
                m.fillStyle = m.strokeStyle = dye === 1 ? '#f00' : '#0f0';
                m.lineWidth = (line || 0) * 1.2;
                if (line) m.stroke(shape); else m.fill(shape);
            }
            const a = m.getImageData(0, 0, 256, 214).data, at = EMBLEM_AT.indexOf(code.slice(6));
            return {
                colorAt: (u, v) => {
                    const i = (Math.max(0, Math.min(213, (v + 1) * 107 | 0)) * 256 + Math.max(0, Math.min(255, (u + 1) * 128 | 0))) * 4, one = a[i] / 255, two = a[i + 1] / 255;
                    return dyes[0].map((c, n) => c * (1 - one - two) + dyes[1][n] * one + dyes[2][n] * two);
                },
                emblem: (ctx, x, y, rx, ry) => { // on the side of the shell, which turns away from us
                    if (at < 0 || !pictures.has('emblems')) return;
                    const size = ry * 0.68, k = pictures.get('emblems').width / 12;
                    ctx.save();
                    ctx.beginPath();
                    ctx.ellipse(x, y, rx * 0.96, ry * 0.96, 0, 0, 7);
                    ctx.clip();
                    ctx.globalCompositeOperation = 'source-atop';
                    ctx.translate(x - rx * 0.52, y + ry * 0.26);
                    ctx.transform(0.74, 0.06, 0, 1, 0, 0);
                    ctx.drawImage(pictures.get('emblems'), at % 12 * k, Math.floor(at / 12) * k, k, k, -size / 2, -size / 2, size, size);
                    ctx.restore();
                }
            };
        }) : null;
    };
    art.helmetAlone = (id, width) => { const who = helmetOf(id); return who ? memo('helmetalone' + id + Math.round(width), () => helmetAlone(who.id, who.code, width)) : null; };
    /** The helmet alone, `size` wide, for tables: only for a driver whose helmet is a picture of his own (Wax Van Tappen), else null. */
    art.helmetSign = (id, size) => pictures.has('helmet_' + id) ? memo('helmetsign' + id + size + RTG.HD, () => {
        const c = helmetAlone(id, '', size * RTG.HD);
        c.hd = RTG.HD;
        return c;
    }) : null;
    /** The helmet of a driver from above, nose to the right, `size` pixels square: for a car with an open cockpit. */
    art.helmetTop = (id, size) => memo('helmettop' + id + size, () => {
        const c = makeCanvas(size, size), driver = helmetOf(id), dye = (letter) => 'rgb(' + HELMET_DYES[letter] + ')';
        if (id === 'vax') paintTop(c.getContext('2d'), size, '#1b2c56', '#edb714', '#cc2020', '#ef7d1c');
        else if (driver) paintTop(c.getContext('2d'), size, dye(driver.code[1]), dye(driver.code[2]), dye(driver.code[4]));
        return c;
    });

    /** The coach of the go-karts, cut out, 84 pixels wide. mood = 'calm', 'laugh' or 'grave'. Null without the picture. */
    art.coach = (mood) => {
        const pic = pictures.get('coach_' + mood) || pictures.get('coach_calm');
        return pic ? memo('coach' + mood + RTG.HD, () => cutOut('coach_' + (pictures.has('coach_' + mood) ? mood : 'calm'), 0, 0, pic.width, pic.height, 84, Math.round(84 * pic.height / pic.width))) : null;
    };

    /** size: none = 32 x 32, 'press' = 48 x 56, 'bust' = 64 x 72 without a backdrop. The canvas carries `hd`. */
    art.portrait = (who, size) => {
        // Young drivers are only ever seen in a closed helmet. { kart: colour } = a player in the go-karts.
        const kid = who && typeof who === 'object' && who.kart !== undefined ? who : (RTG.DRIVERS || []).find((d) => d.young && (d.id === who || d === who));
        if (kid) return helmet(kid.kart !== undefined ? { id: 'kart' + kid.kart, code: KART_HELMETS.own[kid.kart] } : { id: kid.id, code: KART_HELMETS[kid.look.helmet] }, HEAD[size] ? size : 'small');
        const driver = helmetOf(who);
        if (driver) return helmet(driver, HEAD[size] ? size : 'small');
        const wanted = whoIs(who), stand = STAND_IN[PLACE[wanted][0]], id = stand && !pictures.has(PLACE[wanted][0]) ? stand[SHEETS[PLACE[wanted][0]].indexOf(wanted)] : wanted, form = FRAMES[size] ? size : 'small', [sheet, x, y, wide] = PLACE[id], late = /[567]$/.test(sheet), [w, h, ox, oy, sw, sh] = late && form === 'small' ? [32, 32, 40, 8, 176, 176] : FRAMES[form]; // late: painted last, with smaller heads and in a softer light
        return memo('face' + id + form + RTG.HD, () => {
            if (!pictures.has(sheet)) return makeCanvas(w, h);
            const k = pictures.get(sheet).width / wide;
            let img = cutOut(sheet, (x + ox) * k, (y + oy) * k, sw * k, sh * k, w, h, form === 'bust' ? readable : makeCanvas);
            if (form === 'bust') img = plain(late || sheet === 'people4' ? liftBlue(img, late ? 1.2 : 2.1) : lift(img));
            const ctx = img.getContext('2d'), g = ctx.createLinearGradient(img.width * 0.3, 0, img.width, img.height * 0.25); // one side stays in the dark
            (late ? ['00', '30', '70', '40'] : ['00', '80', 'a8', '60']).forEach((a, k) => g.addColorStop([0, 0.5, 0.85, 1][k], '#05050c' + a));
            ctx.globalCompositeOperation = 'source-atop';
            ctx.fillStyle = g;
            ctx.fillRect(0, 0, img.width, img.height);
            ctx.globalCompositeOperation = 'source-over';
            return img;
        });
    };

    // ---- flags of the drivers' countries: 12 x 8 logical pixels, painted at four times that, a bit dirty and wavy ----

    const DYE = { R: '#c81e2c', M: '#8c1c30', C: '#c2123c', O: '#f08028', Y: '#f4c01c', A: '#b8881e', T: '#7a4e2c', G: '#128a3e', D: '#0a5a32', S: '#5cb0dc', B: '#1f4fa8', N: '#14245c', W: '#ecebe4', K: '#141416' };

    // Steps on a 48 x 32 field. h/v = stripes (letter + share), + = Nordic cross, others see flagTools.
    const CLOTH = {
        SE: 'h:B1|+:Y6', NO: 'h:R1|+:W9|+:N4', DK: 'h:R1|+:W5', FI: 'h:W1|+:B8', IS: 'h:B1|+:W9|+:R4',
        GB: 'jack:0,0,48,32', IE: 'v:G1W1O1', NL: 'h:R1W1B1', BE: 'v:K1Y1R1', FR: 'v:B1W1R1', ES: 'h:R1Y2R1|box:M,11,13,6,7', PT: 'v:D2R3|disc:Y,19,16,7|box:R,16,12,6,8|box:W,18,14,2,4',
        DE: 'h:K1R1Y1', CH: 'h:R1|box:W,20.5,6,7,20|box:W,14,12.5,20,7', AT: 'h:R1W1R1', IT: 'v:G1W1R1', PL: 'h:W1R1', CZ: 'h:W1R1|tri:B,24', HU: 'h:R1W1G1', RO: 'v:B1Y1R1', EE: 'h:B1K1W1', LV: 'h:M2W1M2', LT: 'h:Y1G1R1', UA: 'h:B1Y1',
        GR: 'h:B1W1B1W1B1W1B1W1B1|box:B,0,0,18,17.8|box:W,7.2,0,3.6,17.8|box:W,0,7.1,18,3.6',
        US: 'h:R1W1R1W1R1W1R1W1R1W1R1W1R1|box:N,0,0,21,17.2|stars:W,1.1,3 3,7 3,11 3,15 3,19 3,5 6,9 6,13 6,17 6,3 9,7 9,11 9,15 9,19 9,5 12,9 12,13 12,17 12,3 15,7 15,11 15,15 15,19 15',
        CA: 'v:R1W2R1|leaf:R', MX: 'v:G1W1R1|disc:T,24,16,3.6|disc:G,24,19,2', JM: 'h:G1|tri:K,21|irt:K,21|x:Y,6', CU: 'h:B1W1B1W1B1|tri:R,26|stars:W,4.6,9 16', BR: 'h:G1|gem:Y|disc:N,24,16,6.6|arc:W', AR: 'h:S1W1S1|disc:Y,24,16,3.4', CL: 'h:W1R1|box:B,0,0,16,16|stars:W,4.4,8 8.4', PE: 'v:R1W1R1', CO: 'h:Y2B1R1',
        AU: 'h:N1|jack:0,0,24,16|stars:W,3.6,12 24|stars:W,2.3,36 6,30 14,41 12,36 26,38.6 17', NZ: 'h:N1|jack:0,0,24,16|stars:W,3.1,36 6,30.5 14,41 12,36 25|stars:R,2,36 6,30.5 14,41 12,36 25',
        ZA: 'h:R5B5|zed:W,11|zed:G,6.4|tri:Y,19|tri:K,14', KE: 'h:K6W1R6W1G6|disc:M,24,16,7,10|disc:W,24,16,1.6,8|box:K,18,14,2,4|box:K,28,14,2,4', EG: 'h:R1W1K1|disc:A,24,16,3.4,4.6', ET: 'h:G1Y1R1|disc:B,24,16,8.4|stars:Y,6.4,24 16.6', NG: 'v:G1W1G1', MA: 'h:R1|stars:D,8,24 17|stars:R,4.4,24 17', SN: 'v:G1Y1R1|stars:G,5.4,24 16.6', GH: 'h:R1Y1G1|stars:K,5.8,24 16.6',
        JP: 'h:W1|disc:C,24,16,9.4', KR: 'h:W1|yin:|bars:8,7|bars:40,25|bars:40,7|bars:8,25', CN: 'h:R1|stars:Y,5,8 8.6|stars:Y,1.8,16 3.6,19 7,19 11.4,16 14.6', IN: 'h:O1W1G1|ring:N,24,16,3.9', NP: 'nepal:', MN: 'v:R1B1R1|box:Y,6,8,1.6,16|box:Y,9.4,14,1.6,10|disc:Y,8.4,11.6,2.2', KZ: 'h:S1|disc:Y,24,14,5.4|bird:Y|box:Y,2,0,2,32',
        TR: 'h:R1|disc:W,18,16,8|disc:R,20.4,16,6.4|stars:W,4,29.4 16.4', GE: 'h:W1|box:R,21,0,6,32|box:R,0,13,48,6|plus:R,10.5,6.5|plus:R,37.5,6.5|plus:R,10.5,25.5|plus:R,37.5,25.5', LB: 'h:R1W2R1|cedar:G', SA: 'h:D1|sword:W', ID: 'h:R1W1', MC: 'h:R1W1', QA: 'h:M1|saw:W', PH: 'h:B1R1|tri:W,25|disc:Y,8.4,16,3|stars:Y,1.8,2.8 4.4,2.8 27.8,20.6 16', TH: 'h:R1W1B2W1R1', VN: 'h:R1|stars:Y,9,24 17'
    };

    const flagTools = (c) => {
        const ink = (k) => { c.fillStyle = c.strokeStyle = DYE[k]; };
        const poly = (pts) => { c.beginPath(); pts.forEach(([x, y], k) => c[k ? 'lineTo' : 'moveTo'](x, y)); c.closePath(); c.fill(); };
        const stripes = (def, tall) => { const list = def.match(/[A-Z][\d.]+/g).map((s) => [s[0], Number(s.slice(1))]), sum = list.reduce((a, s) => a + s[1], 0), size = tall ? 32 : 48; let at = 0; for (const [k, n] of list) { ink(k); const len = n / sum * size; if (tall) c.fillRect(0, at, 48, len + 0.3); else c.fillRect(at, 0, len + 0.3, 32); at += len; } };
        const tool = {
            h: (d) => stripes(d, true),
            v: (d) => stripes(d, false),
            '+': (d) => { const n = Number(d.slice(1)); ink(d[0]); c.fillRect(17 - n / 2, 0, n, 32); c.fillRect(0, 16 - n / 2, 48, n); },
            box: (d) => { const [k, x, y, w, h] = d.split(','); ink(k); c.fillRect(+x, +y, +w, +h); },
            disc: (d) => { const [k, x, y, r, r2] = d.split(','); ink(k); c.beginPath(); c.ellipse(+x, +y, +r, +(r2 || r), 0, 0, 7); c.fill(); },
            ring: (d) => { const [k, x, y, r] = d.split(',').map((v, i) => i ? +v : v); ink(k); c.lineWidth = 0.9; c.beginPath(); c.arc(x, y, r, 0, 7); for (let n = 0; n < 12; n++) { c.moveTo(x, y); c.lineTo(x + Math.cos(n * Math.PI / 6) * r, y + Math.sin(n * Math.PI / 6) * r); } c.stroke(); },
            tri: (d) => { const [k, n] = d.split(','); ink(k); poly([[0, 0], [+n, 16], [0, 32]]); },
            saw: (d) => { ink(d); const pts = [[0, 0]]; for (let n = 0; n < 9; n++) pts.push([13, n * 32 / 9], [19, (n + 0.5) * 32 / 9]); poly(pts.concat([[13, 32], [0, 32]])); },
            irt: (d) => { const [k, n] = d.split(','); ink(k); poly([[48, 0], [48 - n, 16], [48, 32]]); },
            x: (d) => { const [k, n] = d.split(','); ink(k); c.lineWidth = +n; c.beginPath(); c.moveTo(-3, -2); c.lineTo(51, 34); c.moveTo(51, -2); c.lineTo(-3, 34); c.stroke(); },
            zed: (d) => { const [k, n] = d.split(','); ink(k); c.lineWidth = +n; c.beginPath(); c.moveTo(-3, -4); c.lineTo(20, 16); c.lineTo(-3, 36); c.moveTo(18, 16); c.lineTo(50, 16); c.stroke(); },
            gem: (d) => { ink(d); poly([[24, 3], [45, 16], [24, 29], [3, 16]]); },
            arc: (d) => { ink(d); c.lineWidth = 1.4; c.beginPath(); c.arc(21, 27, 11.6, -2.05, -0.75); c.stroke(); },
            stars: (d) => { const [k, r, ...at] = d.split(','); ink(k); for (const p of at) { const [x, y] = p.split(' ').map(Number), pts = []; for (let n = 0; n < 10; n++) { const a = n * Math.PI / 5 - Math.PI / 2, q = n & 1 ? r * 0.42 : +r; pts.push([x + Math.cos(a) * q, y + Math.sin(a) * q]); } poly(pts); } },
            plus: (d) => { const [k, x, y] = d.split(','); ink(k); c.fillRect(x - 3, y - 1, 6, 2); c.fillRect(x - 1, y - 3, 2, 6); },
            leaf: (d) => { ink(d); const half = [[0, -10], [2, -6.4], [4, -7.4], [3.2, -2.4], [6, -5], [6.6, -3.2], [9.6, -3.4], [8.4, 0], [9.6, 1], [4.6, 5], [5, 6.8], [0.6, 6.2], [0.6, 10]]; poly(half.concat(half.slice().reverse().map(([x, y]) => [-x, y])).map(([x, y]) => [24 + x, 16 + y])); },
            cedar: (d) => { ink('T'); c.fillRect(23, 20, 2, 4); ink(d); poly([[24, 8], [28, 13], [26.6, 13], [31, 17], [28.6, 17], [33, 21], [15, 21], [19.4, 17], [17, 17], [21.4, 13], [20, 13]]); },
            bird: (d) => { ink(d); poly([[15, 19], [21, 22], [24, 21], [27, 22], [33, 19], [29, 25], [24, 26], [19, 25]]); },
            sword: (d) => { ink(d); c.lineCap = 'round'; c.lineWidth = 1.5; c.beginPath(); c.moveTo(13, 21.4); c.quadraticCurveTo(24, 24.6, 34, 22.4); c.stroke(); c.lineWidth = 1.1; c.beginPath(); c.moveTo(31.4, 20.2); c.lineTo(32, 25); c.moveTo(34, 22.4); c.lineTo(35.6, 20.8); c.stroke(); c.lineWidth = 1.7; c.beginPath(); c.moveTo(12.5, 13); c.bezierCurveTo(18, 10.4, 21, 15.2, 26, 12.4); c.bezierCurveTo(29, 10.8, 32, 14.4, 35.5, 11.8); c.stroke(); },
            yin: () => { c.save(); c.translate(24, 16); c.rotate(0.58); ink('C'); c.beginPath(); c.arc(0, 0, 8, Math.PI, 0); c.fill(); ink('B'); c.beginPath(); c.arc(0, 0, 8, 0, Math.PI); c.fill(); ink('C'); c.beginPath(); c.arc(-4, 0, 4, 0, 7); c.fill(); ink('B'); c.beginPath(); c.arc(4, 0, 4, 0, 7); c.fill(); c.restore(); },
            bars: (d) => { const [x, y] = d.split(',').map(Number); ink('K'); c.save(); c.translate(x, y); c.rotate((x < 24) === (y < 16) ? -0.98 : 0.98); for (const k of [-2.6, 0, 2.6]) c.fillRect(-3.6, k - 0.8, 7.2, 1.6); c.restore(); },
            nepal: () => { ink('B'); poly([[2, 0], [31, 16], [14, 16], [30, 32], [2, 32]]); ink('C'); poly([[4, 3.4], [23.4, 14], [9.4, 14], [25.4, 30], [4, 30]]); tool.disc('W,9.4,10,2.6'); tool.disc('C,9.4,8.8,2.4'); tool.stars('W,3.6,9.6 23'); },
            jack: (d) => {
                const [x, y, w, h] = d.split(',').map(Number);
                c.save(); c.beginPath(); c.rect(x, y, w, h); c.clip(); c.translate(x, y); c.scale(w / 48, h / 32);
                ink('N'); c.fillRect(0, 0, 48, 32); tool.x('W,7'); tool.x('R,2.6'); ink('W'); c.fillRect(18.5, 0, 11, 32); c.fillRect(0, 10.5, 48, 11); ink('R'); c.fillRect(21, 0, 6, 32); c.fillRect(0, 13, 48, 6);
                c.restore();
            }
        };
        return tool;
    };

    /** Flag of a country in RTG.COUNTRIES as a canvas of 13 x 9 logical pixels with its shadow (hd 4), or null. */
    art.flag = (code) => CLOTH[code] ? memo('flag' + code, () => {
        const c = makeCanvas(48, 32), ctx = c.getContext('2d'), tool = flagTools(ctx);
        for (const step of CLOTH[code].split('|')) { const cut = step.indexOf(':'); tool[step.slice(0, cut)](step.slice(cut + 1)); }
        const img = ctx.getImageData(0, 0, 48, 32), d = img.data;
        for (let y = 0; y < 32; y++) for (let x = 0; x < 48; x++) { // folds, dirt and a frayed end
            const p = (y * 48 + x) * 4, fold = 0.9 + Math.sin(x * 0.34 + y * 0.06 + 0.6) * 0.12, dirt = 0.84 + mist(x / 7, y / 6, 91) * 0.24;
            for (let k = 0; k < 3; k++) d[p + k] = Math.min(255, d[p + k] * fold * (code === 'SA' ? 1 : dirt));
            if (code !== 'SA' && x > 45 + hash(0, y >> 1, 92) * 3) d[p + 3] = 0;
        }
        ctx.putImageData(img, 0, 0);
        const out = makeCanvas(52, 36), o = out.getContext('2d');
        o.filter = 'none'; o.globalAlpha = 0.6; o.drawImage(c, 3, 3); o.globalCompositeOperation = 'source-in'; o.fillStyle = '#020206'; o.fillRect(0, 0, 52, 36);
        o.globalCompositeOperation = 'source-over'; o.globalAlpha = 1; o.drawImage(c, 0, 0);
        out.hd = 4;
        return out;
    }) : null;

    // ------------------------------------------------------------------ team emblems, 24x24

    /** Mirror a half picture (last column = centre line). */
    const mirror = (half) => half.map((r) => r + [...r.slice(0, -1)].reverse().join(''));

    // # metal, h team-coloured highlight, x shade, k ink, o bright, r red, b blue
    const FIGURES = [
        { shape: 'round', rows: ['..........###..', '.........###...', '.........##...#', '.........###.##', '........#######', '.......#######.', '......#####....', '.....#####.....',
            '....#####......', '.#######.......', '#######........', '##.###.........', '#...##.........', '...###.........', '..###..........'] }, // spanner
        { shape: 'shield', rows: mirror(['o.o.o....', 'ooooo.o..', '.oooooo..', '..ooooooo', '.....####', '..#######', '...##k###', '.....####', '.....####', '.....####', '....#####', '....#k###', '....#####', '.....####']) }, // moose
        { shape: 'shield', fire: true, rows: ['......#......', '.....##......', '.....###.....', '....####..#..', '.#..#####.#..', '.##.#####.##.', '.##########..', '#####oo#####.', '####oooo####.', '###oooooo###.', '###oowwoo###.', '.##owwwwo##..', '..##owwo##...', '....####.....'] },
        { shape: 'round', rows: mirror(['....hhhh', '..hhhhhh', '..hhhhhh', '.hhhhhhh', '.kkkkkkk', '..######', '..#kk###', '..#kkk##', '..#kk##k', '..#####k', '...#####', '....#k#k', '....#k#k', '....####']) }, // skull in a helmet
        { shape: 'diamond', brass: true, rows: ['.########.', '##########', '#kkkkkkkk#', '##########', '#kkkkkkkk#', '####kk####', '.########.', '....##....', '....##....', '...####...', '..##kk##..', '..##kk##..', '...####...'] }, // piston
        { shape: 'shield', rows: mirror(['#.......', '##......', '###...##', '########', '########', '#kk#####', '##kk####', '.#######', '.#######', '..######', '...##xxx', '....#kkk', '.....#k#', '......##']) }, // wolf
        { shape: 'round', royal: true, rows: mirror(['.......#', '......##', '#..#..##', '#..#.###', '##.##.##', '########', '########', '#r##b##r', '########', 'xxxxxxxx', '########']) },
        { shape: 'round', rows: mirror(['###.........', '#####....###', '.#####..####', 'xxxxxx.##kkk', '.#####.#kk##', '..####k#k###', '..xxxxk#k##o', '..####k#k###', '...###.#kk##', '...xxx.##kkk', '....##..####', '.........###']) } // winged wheel, wings wider than its badge
    ];

    art.emblem = (index, colorId) => {
        const n = ((index | 0) % 8 + 8) % 8;
        return memo('emblem' + n + '|' + colorId + RTG.HD, () => {
            const [main, dark, light] = carColor(colorId);
            if (pictures.has('i_badges')) { // the enamel field takes the team colour, bone and steel stay as painted
                const at = [(n & 3) * 192, (n >> 2) * 192, 192, 192, 24, 24], out = cutOut('i_badges', ...at), field = cutOut('i_badges_field', ...at), f = field.getContext('2d');
                f.globalCompositeOperation = 'source-atop';
                f.globalAlpha = 0.45;
                f.fillStyle = '#ffffff';
                f.fillRect(0, 0, field.width, field.height);
                f.globalAlpha = 1;
                f.globalCompositeOperation = 'multiply';
                f.fillStyle = main;
                f.fillRect(0, 0, field.width, field.height);
                f.globalCompositeOperation = 'destination-in';
                f.drawImage(cutOut('i_badges_field', ...at), 0, 0);
                out.getContext('2d').drawImage(field, 0, 0);
                return out;
            }
            const team = paintRamp(main, dark, light), pale = isPale(hex(main)), f = FIGURES[n];
            const b = new Buf(24, 24), field = pale ? ramp('#112 #223 #335 #447 #559 #77b') : [team[0], team[1], team[2], team[3], team[4]];
            const edge = (x, y) => { // distance inside the badge, in pixels
                const dx = Math.abs(x + 0.5 - 12), dy = y + 0.5 - 12;
                if (f.shape === 'round') return 11 - Math.hypot(dx, dy);
                if (f.shape === 'diamond') return (14.2 - dx - Math.abs(dy)) * 0.8 + Math.min(0, 11 - Math.max(dx, Math.abs(dy))) * 4;
                return Math.min(y - 0.5, 10.5 - dx, y > 12 ? (22.8 - y) * 0.95 - dx * 0.62 + 1.2 : 99); // shield
            };
            for (let y = 0; y < 24; y++) {
                for (let x = 0; x < 24; x++) {
                    const e = edge(x, y);
                    if (e < 0) continue;
                    if (e < 1.7) b.set(x, y, pick(pale ? team : R.silver, 0.78 - (x + y - 12) / 34, x, y, 0.3)); // bright rim
                    else if (e < 2.5) b.set(x, y, field[0]);
                    else b.set(x, y, pick(field, 0.9 - y / 24 * 0.75, x, y, 0.8));
                }
            }
            b.outline(INK);
            const h = f.rows.length, w = f.rows[0].length, ox = Math.round((24 - w) / 2), oy = Math.round((24 - h) / 2) - (f.shape === 'shield' ? 1 : 0);
            const metal = f.brass || f.royal ? R.gold : f.fire ? ramp('#810 #b20 #e41 #f72 #f93') : ramp('#556 #889 #bbc #dde #fff #fff');
            const fig = new Buf(24, 24);
            f.rows.forEach((row, j) => [...row].forEach((p, i) => {
                const v = 0.98 - j / h * 0.55 - i / w * 0.12;
                const c = { '#': pick(metal, v, i, j, 0.4), x: metal[1], k: INK, h: pick(pale ? R.red : team, v - 0.05, i, j, 0.3), o: 0xffbb22, w: 0xffff99, r: 0xee2222, b: 0x2266ee }[p];
                if (c !== undefined) fig.set(ox + i, oy + j, c);
            }));
            fig.outline(INK);
            b.blit(fig, 0, 0);
            return b.canvas();
        });
    };

    // ------------------------------------------------------------------ backgrounds, W x 256

    /** Copper sky: dithered bands with the faint line structure of a copper list. */
    function copper(b, y0, y1, rmp) {
        b.plot(0, y0, b.w, y1 - y0, (x, y) => {
            const v = (y - y0) / (y1 - y0 - 1);
            return pick(rmp, v + (y % 6 === 0 ? 0.018 : 0), x, y, 1);
        });
    }

    /** Ridge line from a few sine waves and noise; fn gets (x, y, depth below the ridge). */
    function ridge(b, base, amp, seed, y1, paint, shape) {
        for (let x = 0; x < b.w; x++) {
            const h = shape ? shape(x) : Math.sin(x * 0.021 + seed) * 0.5 + Math.sin(x * 0.047 + seed * 2.3) * 0.3 + Math.sin(x * 0.13 + seed * 5) * 0.12 + (hash(x >> 1, 1, seed) - 0.5) * 0.1;
            const top = Math.round(base - h * amp);
            for (let y = Math.max(0, top); y < y1; y++) { const c = paint(x, y, y - top); if (c >= 0) b.set(x, y, c); }
        }
    }

    /** Paste a canvas-free copy of a side view into a buffer, optionally mirrored. */
    function pasteCanvas(b, canvas, dx, dy, flip) {
        const w = canvas.width, h = canvas.height, px = canvas.getContext('2d').getImageData(0, 0, w, h).data;
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = (y * w + (flip ? w - 1 - x : x)) * 4; if (px[i + 3] > 200) b.set(dx + x, dy + y, px[i] << 16 | px[i + 1] << 8 | px[i + 2]); }
    }

    /** Dark fir silhouette with a rim of evening light. */
    function firShadow(b, cx, foot, tall, body, rim) {
        for (let y = 0; y < tall; y++) {
            const k = y / tall, w = 1 + k * tall * 0.24 * (0.65 + (y % 9) / 9 * 0.5);
            for (let x = Math.floor(cx - w); x <= cx + w; x++) b.set(x, foot - tall + y, x > cx + w - 1.6 && (y + x) % 3 ? rim : body);
        }
    }

    const BACKS = {
        podium(b, W) {
            const mid = W >> 1, deck = 146;
            copper(b, 0, 110, ramp('#001 #002 #013 #024 #125 #237 #348 #45a'));
            for (let k = 0; k < 60; k++) b.set(hash(k, 1, 6) * W, hash(k, 2, 6) * 70, k % 3 ? 0x8899cc : 0xffffff);
            // Crossing light beams, dithered.
            for (const [x0, x1] of [[14, mid + 50], [W - 14, mid - 50], [mid - 90, mid - 130], [mid + 90, mid + 130]]) {
                b.plot(0, 26, W, deck - 26, (x, y) => {
                    const t = (y - 26) / (deck - 26), c = x0 + (x1 - x0) * t, w = 2 + t * 24, d = Math.abs(x - c) / w;
                    return d < 1 && BAYER[(y & 3) << 2 | x & 3] + 0.5 < (1 - d) * 0.75 * (1 - t * 0.5) ? mix(b.get(x, y), 0xaaccff, 0.42) : -1;
                });
            }
            for (const x of [14, W - 14, mid - 90, mid + 90]) { b.box(x - 9, 16, 19, 10, 0x334455, 0x778899, 0x112233); for (let k = 0; k < 3; k++) { b.rect(x - 7 + k * 6, 18, 4, 5, 0xffffcc); b.rect(x - 6 + k * 6, 19, 2, 3, 0xffffff); } b.rect(x, 26, 2, 60, 0x223344); }
            // Grandstand: rows of heads, brighter towards the front.
            for (let row = 0; row < 9; row++) {
                const y = 84 + row * 7;
                b.rect(0, y + 3, W, 7, row & 1 ? 0x111122 : 0x181830 & 0x111133);
                for (let x = -3 + (row & 1) * 3; x < W; x += 6) {
                    const h = hash(x, row, 9), lit = 0.35 + row / 26, shirt = [0xdd2222, 0x2255dd, 0xffcc11, 0x22aa33, 0xeeeeee, 0xff7711, 0x9933cc][h * 7 | 0];
                    if (h > 0.96) continue;
                    const up = hash(x, row, 5) > 0.7 ? 1 : 0;
                    b.rect(x, y + 4 - up, 5, 4 + up, mix(0x110022, shirt, lit));
                    b.rect(x + 1, y + 1 - up, 3, 3, mix(0x110022, h * 13 % 1 > 0.3 ? 0xffccaa : 0x996644, lit + 0.12));
                    if (up) { b.rect(x - 1, y - 2, 1, 5, mix(0x110022, 0xffccaa, lit)); b.rect(x + 5, y - 2, 1, 5, mix(0x110022, 0xffccaa, lit)); }
                    if (h > 0.9) { b.rect(x + 2, y - 7, 1, 8, 0x999999); b.rect(x + 3, y - 7, 6, 4, mix(0x110022, shirt, 0.9)); }
                }
            }
            b.rect(0, deck - 7, W, 7, 0x222233);
            for (let x = 0; x < W; x++) for (let y = 0; y < 5; y++) b.set(x, deck - 6 + y, (x >> 2) + (y >> 1) & 1 ? 0xdddddd : 0x222233);
            const wood = ramp('#112 #213 #324 #436 #648 #86a');
            b.plot(0, deck, W, 256 - deck, (x, y) => {
                const d = (y - deck) / 84, wx = (x - mid) / (0.5 + d * 1.1), glow = Math.max(0, 1 - Math.hypot((x - mid) / 170, (y - 164) / 44)) * 0.55;
                return pick(wood, 0.25 + glow - (Math.abs(wx % 22) < 0.8 ? 0.2 : 0) + (hash(x >> 3, y, 3) - 0.5) * 0.1, x, y, 0.9);
            });
            const bits = [0xff4455, 0xffcc22, 0x44bbff, 0x66dd55, 0xffffff, 0xff88cc];
            for (let k = 0; k < 90; k++) { const x = hash(k, 1, 12) * W | 0, y = hash(k, 2, 12) * 240 | 0; b.rect(x, y, k & 1 ? 2 : 1, k & 1 ? 1 : 2, bits[k % 6]); }
        },
        map(b, W) {
            // The tour map: snow in the north, forests, farmland, then desert in the south, with the route of all ten classes.
            const f = noiseFields(), P = PERIOD;
            const hgt = (x, y) => { const i = (y + P) % P * P + (x + P) % P; return f.big[i] * 1.15 + f.mid[i] * 0.16; };
            const snow = ramp('#68a #8ac #ace #cef #fff'), wood = ramp('#021 #132 #243 #364 #485'), farm = ramp('#241 #352 #574 #785 #9a6'), dune = ramp('#742 #953 #b74 #d96 #fb8'), rock = ramp('#333 #555 #777 #99a #ccd');
            b.plot(0, 0, W, 256, (x, y) => {
                const h = hgt(x, y) + 0.2 - Math.pow(Math.abs(x - W / 2) / (W * 0.5), 4) * 0.35;
                const lit = (hgt(x, y) - hgt(x + 2, y + 2)) * 5;
                if (h < 0) return h > -0.03 ? 0x88ccdd : pick(ramp('#013 #024 #136 #248 #36a'), 0.85 + h * 2.4 + ((y + (x >> 3)) % 9 === 0 ? 0.12 : 0), x, y, 0.9);
                if (h < 0.025) return 0xddbb77;
                const zone = y / 256 + (hash(x >> 2, y >> 2, 4) - 0.5) * 0.06 + f.mid[y % P * P + x] * 0.1;
                const rmp = h > 0.62 ? (zone < 0.6 ? snow : rock) : zone < 0.24 ? snow : zone < 0.48 ? wood : zone < 0.7 ? farm : dune;
                return pick(rmp, 0.5 + lit + (rmp === wood ? (hash(x >> 1, y >> 1, 8) - 0.5) * 0.4 : 0), x, y, 0.8);
            });
            for (let x = 32; x < W; x += 48) for (let y = 0; y < 256; y += 3) b.set(x, y, mix(b.get(x, y), 0x000022, 0.5));
            for (let y = 32; y < 256; y += 48) for (let x = 0; x < W; x += 3) b.set(x, y, mix(b.get(x, y), 0x000022, 0.5));
            const stops = [[0.2, 0.62], [0.3, 0.47], [0.42, 0.58], [0.38, 0.75], [0.54, 0.7], [0.6, 0.5], [0.5, 0.32], [0.64, 0.17], [0.8, 0.28], [0.82, 0.8]].map(([u, v]) => [u * W | 0, v * 256 | 0]);
            for (let k = 0; k < 9; k++) {
                const [x0, y0] = stops[k], [x1, y1] = stops[k + 1], len = Math.hypot(x1 - x0, y1 - y0), bend = k & 1 ? 9 : -9;
                for (let s = 0; s < len; s++) {
                    if (s % 7 > 4) continue;
                    const t = s / len, q = Math.sin(t * Math.PI) * bend, x = x0 + (x1 - x0) * t - (y1 - y0) / len * q, y = y0 + (y1 - y0) * t + (x1 - x0) / len * q;
                    b.rect(x, y + 1, 2, 2, 0x331111); b.rect(x, y, 2, 2, 0xff4422);
                }
            }
            stops.forEach(([x, y], k) => { b.disc(x + 1, y + 2, 8, 0x111122); b.disc(x + 0.5, y + 0.5, 7.5, 0xffffff); b.disc(x + 0.5, y + 0.5, 6.2, 0xcc2211); write(b, String(k + 1), x + 1, y - 3, 0xffffff, true); });
        },
        results(b, W) {
            // Riveted steel plates under a waving chequered flag.
            const plate = ramp('#112 #113 #224 #335 #446 #668'), f = noiseFields();
            b.plot(0, 0, W, 256, (x, y) => {
                const i = y % PERIOD * PERIOD + x % PERIOD, px = x % 64, py = y % 64;
                let v = 0.42 - y / 256 * 0.2 + f.big[i] * 0.1 + (hash(x >> 4, y, 2) - 0.5) * 0.12 + ((x + y) % 170 < 26 ? 0.1 : 0);
                if (px === 0 || py === 0) v = 0.02;
                else if (px === 1 || py === 1) v += 0.28;
                else if (px === 63 || py === 63) v -= 0.18;
                const rx = Math.min(Math.abs(px - 6), Math.abs(px - 58)), ry = Math.min(Math.abs(py - 6), Math.abs(py - 58));
                if (rx < 2 && ry < 2) v = (px % 52 < 6 ? 1 : 0.4) - (py % 52 >= 6 ? 0.4 : 0);
                return pick(plate, v, x, y, 0.8);
            });
            b.plot(0, 0, W, 72, (x, y) => {
                const wave = Math.sin(x * 0.032) * 9 + Math.sin(x * 0.071 + 1) * 3, slope = Math.cos(x * 0.032), v = y - wave - 4;
                if (v < 0 || v > 44) return v > 44 && v < 49 ? mix(b.get(x, y), 0x000011, 0.6) : -1;
                const cell = (Math.floor((x + wave * 0.6) / 11) + Math.floor(v / 11)) & 1;
                return pick(cell ? ramp('#334 #556 #778 #99a #bbc') : ramp('#000 #001 #112 #223 #334'), 0.5 + slope * 0.4, x, y, 0.8);
            });
        }
    };


    // ------------------------------------------------------------------ showpiece scenes: the toolbox
    //
    // A scene is painted in plain daylight colours first, then lit: every pixel is multiplied by the ambient light plus
    // a few coloured lamps and dithered back to 12 bits. Things that shine themselves (lamps, windows, fire) go on last.

    /** lights: { x, y, rx, ry, c: [r, g, b] strength (1 = full), spread: cone half-width per pixel downwards }. */
    function illuminate(b, ambient, lights) {
        const w = b.w, d = b.d;
        for (let y = 0; y < b.h; y++) {
            const near = lights.filter((l) => Math.abs(y - l.y) < l.ry && (!l.spread || y >= l.y));
            for (let x = 0; x < w; x++) {
                const i = y * w + x, c = d[i] < 0 ? 0 : d[i];
                let r = ambient[0], g = ambient[1], bl = ambient[2];
                for (const l of near) {
                    const dx = (x - l.x) / l.rx, dy = (y - l.y) / l.ry, q = dx * dx + dy * dy;
                    if (q >= 1) continue;
                    let k = (1 - q) * (1 - q);
                    if (l.spread) {
                        const edge = 1 - Math.abs(x - l.x) / ((y - l.y) * l.spread + 7);
                        if (edge <= 0) continue;
                        k *= edge > 0.3 ? 1 : edge / 0.3;
                    }
                    r += l.c[0] * k; g += l.c[1] * k; bl += l.c[2] * k;
                }
                const t = BAYER[(y & 3) << 2 | x & 3] * 0.95 + 0.5;
                const f = (v) => { v = v / 17 + t | 0; return v > 15 ? 15 : v; };
                d[i] = f((c >> 16) * r) * 17 << 16 | f((c >> 8 & 255) * g) * 17 << 8 | f((c & 255) * bl) * 17;
            }
        }
    }

    /** Add light on top of what is there (halos, beams, mist), dithered. fn(x, y) -> 0..1. */
    function shine(b, x0, y0, w, h, color, fn) {
        const cr = color >> 16, cg = color >> 8 & 255, cb = color & 255;
        b.plot(x0, y0, w, h, (x, y) => {
            const k = fn(x, y);
            if (k <= 0) return -1;
            const c = Math.max(0, b.d[y * b.w + x]), t = BAYER[(y & 3) << 2 | x & 3] * 0.95 + 0.5;
            const f = (v, a) => { v = (v + (a - v * 0.35) * k) / 17 + t | 0; return (v > 15 ? 15 : v < 0 ? 0 : v) * 17; };
            return f(c >> 16, cr) << 16 | f(c >> 8 & 255, cg) << 8 | f(c & 255, cb);
        });
    }

    const halo = (b, x, y, r, color, k = 0.8) => shine(b, x - r, y - r, 2 * r, 2 * r, color, (px, py) => {
        const q = Math.hypot(px + 0.5 - x, py + 0.5 - y) / r;
        return q < 1 ? (1 - q) * (1 - q) * k : 0;
    });

    /** Blend a region towards a colour (distance haze, deep shadow), dithered. */
    function veil(b, x0, y0, w, h, color, fn) {
        b.plot(x0, y0, w, h, (x, y) => {
            const k = fn(x, y);
            if (k <= 0) return -1;
            const c = Math.max(0, b.d[y * b.w + x]), t = BAYER[(y & 3) << 2 | x & 3] * 0.95 + 0.5;
            const f = (s) => { const v = c >> s & 255; return Math.max(0, Math.min(15, (v + ((color >> s & 255) - v) * k) / 17 + t | 0)) * 17; };
            return f(16) << 16 | f(8) << 8 | f(0);
        });
    }

    const fieldAt = (map, x, y) => map[((y | 0) % PERIOD + PERIOD) % PERIOD * PERIOD + ((x | 0) % PERIOD + PERIOD) % PERIOD];

    /** Surfaces as functions of position, each returning a daylight colour. */
    const TEX = {
        /** Upright boards, weathered, with knots and gaps. */
        boards(rmp, wide, seed = 1) {
            return (x, y) => {
                const k = Math.floor(x / wide), px = x - k * wide, tone = hash(k, 1, seed);
                if (px === 0) return rmp[0];
                const grain = hash(x, (y + tone * 90) >> 3, seed) - 0.5, knot = Math.hypot(px - wide / 2, (y + tone * 200) % 47 - 20) < 1.8;
                return pick(rmp, knot ? 0.12 : 0.42 + tone * 0.26 + grain * 0.22 + (px === 1 ? 0.16 : px === wide - 1 ? -0.14 : 0), x, y, 0.5);
            };
        },
        /** Round logs lying on each other. */
        logs(rmp, high, seed = 1) {
            return (x, y) => {
                const k = Math.floor(y / high), py = y - k * high, t = py / (high - 1);
                return pick(rmp, 0.92 - t * 0.85 + (hash(x >> 3, y, seed) - 0.5) * 0.18 + (hash((x + k * 31) >> 5, k, seed) - 0.5) * 0.12, x, y, 0.5);
            };
        },
        brick(rmp, seed = 2) {
            return (x, y) => {
                const row = Math.floor(y / 7), bx = x + (row & 1) * 8;
                if (y % 7 === 0 || bx % 16 === 0) return rmp[0];
                return pick(rmp, 0.5 + (hash(bx >> 4, row, seed) - 0.5) * 0.36 + (y % 7 === 1 ? 0.14 : y % 7 === 6 ? -0.14 : 0) + (hash(x, y, 3) - 0.5) * 0.1, x, y, 0.6);
            };
        },
        /** Corrugated sheet with rust creeping up from the seams. */
        ribs(rmp, step, rusty = 0) {
            const f = noiseFields();
            return (x, y) => {
                const v = 0.5 + Math.cos(x / step * Math.PI * 2) * 0.3 + (hash(x >> 2, y >> 3, 4) - 0.5) * 0.08, n = fieldAt(f.mid, x * 1.3, y * 0.6) + fieldAt(f.big, x, y) * 0.5;
                return pick(n > 0.52 - rusty ? R.rust : rmp, v - (y % 38 === 0 ? 0.3 : 0), x, y, 0.6);
            };
        },
        /** Hanging canvas with folds. */
        cloth(rmp, seed = 1) {
            const f = noiseFields();
            return (x, y) => pick(rmp, 0.55 + Math.sin(x * 0.19 + fieldAt(f.big, x + seed * 50, y >> 1) * 5) * 0.2 + fieldAt(f.mid, x, y >> 1) * 0.16, x, y, 0.8);
        }
    };

    /** Floor in perspective below y0. fn(u, v, x, y) gets ground coordinates in pixels at the car's distance. */
    function ground(b, y0, fn) {
        const mid = b.w >> 1;
        for (let y = y0; y < 256; y++) {
            const z = 34 / (y - y0 + 22); // 1 at the car's wheels
            const v = z * 130;
            for (let x = 0; x < b.w; x++) b.d[y * b.w + x] = fn((x - mid) * z, v, x, y);
        }
    }

    /** Soft contact shadow where the car will stand. */
    function carShadow(b, bay) {
        veil(b, bay - 82, 82, 164, 16, 0x000011, (x, y) => { const q = Math.pow((x - bay) / 74, 2) + Math.pow((y - 89) / 6, 2); return q < 1 ? (1 - q) * 1.3 : 0; });
    }

    /** Where screens.js parks the car: left column of the centred layout. */
    const bayOf = (W) => (W - Math.min(W, 384) >> 1) + 6 + 78;

    // Pixel lists of small canvases, so that finished props can be pasted into a scene.
    function pasteProp(b, type, theme, x, y, v = 0, flip) {
        const p = memo('stage' + type + theme + v, () => PROP_ART[type](v, theme, 0));
        pasteCanvas(b, p.img, Math.round(x - (flip ? p.img.width - p.ox : p.ox)), Math.round(y - p.oy), flip);
    }

    /** Picture from rows of letters; key maps letters to colours. */
    function stamp(b, x, y, rows, key, flip) {
        rows.forEach((row, j) => { for (let i = 0; i < row.length; i++) { const c = key[row[flip ? row.length - 1 - i : i]]; if (c !== undefined) b.set(x + i, y + j, c); } });
    }

    /** Draw into a scratch buffer, outline it, paste it: gives scene objects the same ink line as the sprites. */
    function inked(b, x, y, w, h, draw, ink = INK) {
        const t = new Buf(w + 2, h + 2);
        t.set = function (px, py, c) { Buf.prototype.set.call(this, px + 1, py + 1, c); };
        const rect = Buf.prototype.rect, plot = Buf.prototype.plot;
        t.rect = function (px, py, pw, ph, c) { rect.call(this, px + 1, py + 1, pw, ph, c); };
        t.plot = function (px, py, pw, ph, fn) { plot.call(this, px + 1, py + 1, pw, ph, (i, j) => fn(i - 1, j - 1)); };
        draw(t);
        if (ink >= 0) t.outline(ink);
        b.blit(t, Math.round(x) - 1, Math.round(y) - 1);
    }

    function stars(b, y1, n, seed) {
        for (let k = 0; k < n; k++) { const y = Math.pow(hash(k, 1, seed), 1.3) * y1; b.set(hash(k, 2, seed) * b.w, y, [0x556699, 0x8899cc, 0xaabbee, 0xffffff][hash(k, 3, seed) * 4 | 0]); }
    }


    // ------------------------------------------------------------------ title: one car, two lives
    //
    // A racer seen head-on. Its left half is the folkrace wreck in the storm, its right half the desert legend at sunset.
    // The tagline sits on the sun strip of the windscreen and the menu where the grille is; headlamps blaze on both sides.

    const HERO = { w: 300, h: 150, top: 78 };

    function heroCar() {
        const W2 = 150, r = new Relief(HERO.w, HERO.h, 1, W2, 0), m = {};
        const def = (name, rmp, o) => { m[name] = r.mat(rmp, Object.assign({ dither: 0.6 }, o)); };
        def('paint', ramp('#300 #500 #800 #b10 #d31 #f63 #fb8 #fed'), { base: 0.46 });
        def('stripe', ramp('#630 #a60 #d90 #fc3 #fe8 #fff'), { base: 0.6 });
        def('glass', ramp('#001 #013 #125 #247 #469 #8ad'), { base: 0.34, k: 0.8 });
        def('strip', ramp('#001 #112 #223'), { base: 0.3 });
        def('tyre', ramp('#000 #111 #223 #334 #556'), { base: 0.4 });
        def('steel', R.steel, { base: 0.55 });
        def('black', ramp('#000 #112 #223 #335'), { base: 0.3 });
        def('lamp', ramp('#fd8 #ffb #fff #fff'), { base: 0.8, k: 0.4 });
        def('rustA', ramp('#100 #310 #420 #631 #842 #a53 #c74'), { base: 0.44 });
        def('primer', ramp('#112 #233 #344 #566 #788 #9aa #bcc'), { base: 0.44 });
        def('dead', ramp('#011 #122 #233 #455'), { base: 0.4 });
        const pair = (fn) => { fn(1); fn(-1); };
        // Tyres first, then body from the ground up.
        pair((s) => {
            r.solid(S.rr(s * 118 - 19, 82, s * 118 + 19, 145, 7), m.tyre, 0, 7, 6);
            for (let y = 86; y < 144; y += 7) for (const x of [-13, -3, 7]) r.solid(S.rr(s * 118 + x, y + (x === -3 ? 3 : 0), s * 118 + x + 7, y + 4 + (x === -3 ? 3 : 0), 1), m.tyre, 7, 9, 1);
        });
        r.solid(S.rr(-100, 104, 100, 130, 4), m.black, 0, 6, 3);
        r.solid(S.poly([[-88, 20], [88, 20], [112, 60], [-112, 60]]), m.paint, 2, 12, 5); // cabin sides
        r.solid(S.poly([[-98, 2], [98, 2], [108, 8], [110, 22], [-110, 22], [-108, 8]]), m.paint, 6, 20, 5); // roof
        r.solid(S.poly([[-106, 6], [106, 6], [107, 20], [-107, 20]]), m.strip, 14, 21, 1.5);
        r.solid(S.poly([[-100, 21], [100, 21], [108, 52], [-108, 52]]), m.glass, 6, 14, 3);
        r.solid(S.poly([[-112, 50], [112, 50], [128, 66], [130, 82], [-130, 82], [-128, 66]]), m.paint, 6, 26, 9); // bonnet edge
        pair((s) => r.solid(S.poly([[s * 84, 58], [s * 128, 56], [s * 143, 66], [s * 147, 96], [s * 139, 100], [s * 134, 84], [s * 102, 82], [s * 86, 96]]), m.paint, 8, 30, 8)); // box arches
        r.solid(S.rr(-98, 76, 98, 112, 6), m.paint, 6, 24, 6);
        r.solid(S.rr(-74, 80, 74, 104, 4), m.black, 20, 22, 2);
        for (let x = -70; x < 72; x += 10) r.solid(S.rr(x, 82, x + 4, 102, 1), m.steel, 20, 24, 1.5);
        r.solid(S.poly([[-34, 50], [34, 50], [28, 70], [-28, 70]]), m.paint, 26, 36, 5); // bonnet scoop
        r.solid(S.rr(-24, 60, 24, 69, 2), m.black, 34, 37, 1);
        r.paint(S.poly([[52, 50], [70, 50], [80, 78], [60, 78]]), m.stripe);
        pair((s) => { // headlamps with chrome rings
            r.solid(S.circ(s * 111, 80, 15), m.steel, 24, 36, 4);
            r.solid(S.circ(s * 111, 80, 11.5), s > 0 ? m.lamp : m.dead, 30, 38, 8);
        });
        r.solid(S.rr(-118, 112, 118, 121, 3), m.steel, 10, 28, 3); // bull bar
        pair((s) => { r.solid(S.rr(s * 66 - 4, 74, s * 66 + 4, 122, 3), m.steel, 20, 32, 3); r.solid(S.seg(s * 140, 40, s * 116, 48, 2.4), m.black, 10, 16, 2); r.solid(S.rr(s * 141 - 8, 30, s * 141 + 8, 43, 3), m.paint, 10, 20, 4); });
        for (let k = 0; k < 6; k++) { // roof lamps, only the legend's half is complete
            const x = -80 + k * 32;
            if (k === 0) continue;
            r.solid(S.rr(x - 9, -1, x + 9, 6, 3), x > 0 || k === 2 ? m.lamp : m.dead, 20, 26, 3);
        }
        // The other life: everything left of the middle ages thirty years.
        const f = noiseFields(), g = r.gw;
        for (let y = 0; y < r.gh; y++) {
            for (let x = 0; x < W2; x++) {
                const i = y * g + x, mat = r.m[i];
                if (!mat) continue;
                const n = fieldAt(f.mid, x * 1.1, y) + fieldAt(f.big, x + 90, y + 40) * 0.7, dent = fieldAt(f.mid, x * 0.7 + 200, y * 0.7) * 5;
                if (mat === m.paint) { r.m[i] = n > -0.16 + (y < 50 ? 0.15 : 0) ? m.rustA : n < -0.42 ? m.primer : x > 100 && y > 48 && y < 76 ? m.primer : m.paint; r.z[i] += dent; }
                if (mat === m.steel && n > -0.25) r.m[i] = m.rustA;
            }
        }
        return r.render(undefined, 0);
    }

    BACKS.title = (b, W) => {
        const mid = W >> 1, horizon = 178, f = noiseFields();
        // Sky: storm on the left, blazing evening on the right, light bursting out from behind the car.
        const storm = ramp('#001 #012 #013 #124 #235 #346 #457 #679 #9aa'), dusk = ramp('#102 #204 #306 #517 #825 #b33 #e42 #f72 #fa3 #fd6 #ffb');
        b.plot(0, 0, W, horizon, (x, y) => {
            const side = (x - mid) / 26 + fieldAt(f.big, x, y * 2) * 3, v = y / horizon, a = Math.atan2(y - 128, (x - mid) * 0.8);
            const ray = Math.sin(a * 23) > 0.35 ? 0.07 : 0, cloud = fieldAt(f.big, x * 0.8, y * 2.4) + fieldAt(f.mid, x * 0.7, y * 2) * 0.3;
            if (side + BAYER[(y & 3) << 2 | x & 3] * 2 < 0) return pick(storm, v * 0.82 + cloud * 0.3 * (0.4 + v) + ray * 0.6, x, y, 1);
            const streak = cloud > 0.22 && v > 0.25 ? -0.13 : cloud > 0.14 && v > 0.25 ? 0.07 : 0; // lit undersides of thin cloud
            return pick(dusk, Math.pow(v, 1.15) * 0.98 + ray * (0.3 + v) + streak, x, y, 1);
        });
        for (let k = 0; k < 40; k++) b.set(mid + 10 + hash(k, 2, 2) * W / 2, hash(k, 1, 2) * 60, k % 3 ? 0x9988cc : 0xffffff);
        // Low sun on the far right.
        const sx = mid + Math.min(W / 2 - 22, 176);
        halo(b, sx, 150, 70, 0xffaa44, 0.8);
        b.disc(sx, 152, 19, 0xffffcc);
        b.plot(sx - 20, 150, 40, 22, (x, y) => (y - 150) % 5 === 4 && Math.hypot(x - sx, y - 152) < 19 ? 0xff9944 : -1);
        // Far ridges: firs and rock on one side, mesas on the other.
        const mesaTop = (x) => { const s = Math.floor((x - mid) / 19), h = hash(s, 7, 3); return x > mid ? 0.25 + (h > 0.4 ? h * 0.75 : 0) : 0; };
        ridge(b, horizon + 2, 40, 0, horizon + 4, (x, y, d) => pick(ramp('#402 #613 #823 #a33 #d53 #f84'), 0.5 - d / 70 + (d < 2 ? 0.45 : 0) + (hash(x >> 1, 4, 4) - 0.5) * 0.25, x, y, 0.7), mesaTop);
        for (let k = 0; k < mid / 5; k++) {
            const x = k * 5 + hash(k, 1, 8) * 5, near = 1 - x / mid;
            firShadow(b, x, horizon + 6, 24 + near * 34 + hash(k, 2, 8) * 16, k % 3 ? 0x001111 : 0x112222, 0x334455);
        }
        // Ground.
        const mud = ramp('#011 #112 #122 #233 #344 #556 #788'), sand = ramp('#410 #621 #832 #a43 #c63 #e84 #fb6');
        b.plot(0, horizon, W, 256 - horizon, (x, y) => {
            const desert = (x - mid) / 20 + fieldAt(f.mid, x, y) * 4 + BAYER[(y & 3) << 2 | x & 3] * 2 > 0;
            const wave = Math.sin(y * 1.1 + x * 0.05 + fieldAt(f.mid, x, y) * 6) * 0.12;
            if (y > 219 && y < 255) {
                if (y === 220 || y === 254) return desert ? 0xffaa66 : 0x556677;
                const rut = Math.abs(y - 232) < 2 || Math.abs(y - 243) < 2;
                return pick(desert ? ramp('#310 #421 #632 #743 #954') : ramp('#001 #112 #223 #334 #445'), 0.5 - (rut ? 0.24 : 0) + fieldAt(f.bump, x, y) * 0.3, x, y, 0.8);
            }
            return pick(desert ? sand : mud, 0.55 - (y - horizon) / 90 + (desert ? wave : fieldAt(f.bump, x, y) * 0.3), x, y, 0.8);
        });
        // Dust thrown up behind the wheels.
        const cloudAt = (cx, cy, rx, ry, c, k) => shine(b, cx - rx, cy - ry, rx * 2, ry * 2, c, (x, y) => {
            const q = Math.pow((x - cx) / rx, 2) + Math.pow((y - cy) / ry, 2) + fieldAt(f.mid, x * 1.4, y * 1.6) * 0.7;
            return q < 1 ? (1 - q) * k : 0;
        });
        cloudAt(mid + 150, 186, 74, 46, 0xffaa66, 0.9);
        cloudAt(mid - 150, 192, 66, 34, 0x667788, 0.7);
        // The car, rim-lit by the sky behind it.
        const car = heroCar(), ox = mid - 150, oy = HERO.top;
        veil(b, ox, 206, 300, 20, 0x000011, (x, y) => { const q = Math.pow((x - mid) / 146, 2) + Math.pow((y - 218) / 9, 2); return q < 1 ? 1.2 * (1 - q) : 0; });
        const rim = new Buf(car.w, car.h);
        for (let x = 0; x < car.w; x++) {
            for (let y = 0; y < car.h; y++) {
                const c = car.get(x, y);
                if (c < 0) continue;
                const open = car.get(x, y - 1) < 0 || car.get(x, y - 2) < 0, side = x > 150 ? car.get(x + 1, y) < 0 || car.get(x + 2, y) < 0 : car.get(x - 1, y) < 0;
                rim.d[y * car.w + x] = y < 108 && (open || side) ? (x > 150 ? 0xffcc77 : 0x88aabb) : c;
            }
        }
        // Windscreen: storm clouds mirrored on one side, sunset and a slash of glare on the other.
        for (let y = 23; y < 51; y++) {
            for (let x = 46 - (y - 21) * 0.2 | 0; x < 254 + (y - 21) * 0.2; x++) {
                const t = (y - 22) / 30, u = x - 150, glare = (u + y * 1.3 + 400) % 92;
                rim.set(x, y, u + fieldAt(f.mid, x, y) * 20 < 0 ? pick(ramp('#001 #012 #123 #235 #346'), 0.7 - t * 0.7 + fieldAt(f.big, x, y * 3) * 0.5, x, y, 1)
                    : pick(ramp('#102 #213 #415 #824 #c43 #f84 #fc8'), 0.62 - t * 0.6 + (glare < 13 ? 0.32 : glare > 17 && glare < 20 ? 0.25 : 0) + fieldAt(f.big, x, y * 3) * 0.3, x, y, 1));
            }
        }
        for (const s of [-1, 1]) for (let k = 0; k < 40; k++) rim.set(150 + s * 46 - k * 0.8, 50 - k * 0.12 | 0, 0x000011); // wipers
        rim.outline(0x000011);
        b.blit(rim, ox, oy);
        // Story: number 13 on the dead half, sponsor-gold star on the other.
        write(b, '13', mid - 48, oy + 64, 0xddccaa);
        b.line(mid - 90, oy + 34, mid - 62, oy + 48, 0x99bbcc); b.line(mid - 78, oy + 40, mid - 82, oy + 52, 0x99bbcc); b.line(mid - 76, oy + 41, mid - 66, oy + 34, 0x6688aa); // cracked screen
        for (const [x, r] of [[111, 46], [16, 14], [48, 14], [80, 14]]) halo(b, mid + x, oy + (x > 100 ? 80 : 2), r, 0xffeeaa, x > 100 ? 1 : 0.7);
        for (let k = -34; k <= 34; k++) { const c = Math.abs(k) > 20 ? 0xffcc77 : 0xffffff; b.set(mid + 111 + k, oy + 80, c); if (Math.abs(k) < 22) b.set(mid + 111, oy + 80 + k, c); }
    };

    // ------------------------------------------------------------------ hardware for the drawn scenes

    const len = (a, b, c = 0) => Math.sqrt(a * a + b * b + c * c); // Math.hypot is ten times slower
    const melt = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; }; // union with a rounded joint

    /** Darken the corners and the lower floor, where the menus live. */
    function vignette(b, k = 0.55) {
        const mid = b.w / 2;
        veil(b, 0, 0, b.w, 256, 0x000011, (x, y) => Math.max(0, (Math.abs(x - mid) / mid - 0.72) * k * 1.6) + Math.max(0, (y - 96) / 160) * k);
    }

    const TWO = Math.PI * 2;

    /** Cog wheel; turn in radians. */
    function gear(b, cx, cy, r, teeth, rmp, turn = 0, hub = 0.3) {
        b.plot(Math.floor(cx - r - 2), Math.floor(cy - r - 2), 2 * r + 5, 2 * r + 5, (x, y) => {
            const dx = x + 0.5 - cx, dy = y + 0.5 - cy, d = len(dx, dy), t = Math.atan2(dy, dx) - turn, tooth = Math.cos(t * teeth) > 0 ? 0 : r * 0.13 + 1, lit = -(dx * 0.6 + dy * 0.8) / r;
            if (d > r - tooth) return d > r - tooth + 1.2 || d > r ? -1 : INK;
            if (d > r * 0.72) return pick(rmp, 0.5 + lit * 0.4 + (d > r - tooth - 1.5 ? 0.2 : 0), x, y, 0.6);
            if (d < r * hub) return d < r * 0.1 ? INK : pick(rmp, 0.6 + lit * 1.2, x, y, 0.4);
            if (d > r * 0.66 || Math.abs(Math.sin(t * 2.5)) < 0.18 * r / d * hub * 2.2) return pick(rmp, 0.35 + lit * 0.3, x, y, 0.5);
            return -1;
        });
    }

    /** Brass pressure gauge, k = 0..1. */
    function gauge(b, x, y, r, k) {
        b.disc(x, y, r + 1.5, INK); b.plot(x - r - 1, y - r - 1, 2 * r + 2, 2 * r + 2, (i, j) => { const dx = i + 0.5 - x, dy = j + 0.5 - y, d = len(dx, dy), t = Math.atan2(dx, -dy); return d > r ? -1 : d > r - 2 ? pick(BRASS, 0.6 - (dx + dy) / r * 0.4, i, j, 0.5) : d > r - 3.4 && r > 5 && t > 1.2 && t < 2.4 ? 0xdd2211 : pick(ramp('#a97 #dca #ffe'), 0.8 - (dx + dy) / r * 0.3, i, j, 0.5); });
        const a = -2.3 + k * 4.6; b.line(x, y, x + Math.sin(a) * (r - 3), y - Math.cos(a) * (r - 3), 0x991111); b.rect(x, y, 1, 1, INK);
    }

    function chain(b, x, y0, y1) { for (let y = y0, k = 0; y < y1; y += 3, k++) { b.rect(x - 1, y, 3, 4, INK); if (k & 1) b.rect(x, y, 1, 3, 0x8899aa); else { b.rect(x - 1, y, 1, 3, 0x99aabb); b.rect(x + 1, y, 1, 3, 0x556677); } } }

    /** Rusty I-beam from (x0, y0) to (x1, y1), axis-parallel. */
    function beam(b, x0, y0, x1, y1, rmp = R.rust) {
        const up = x0 === x1, w = up ? 9 : x1 - x0, h = up ? y1 - y0 : 9, x = up ? x0 - 4 : x0, y = up ? y0 : y0 - 4;
        b.rect(x - 1, y - 1, w + 2, h + 2, INK);
        b.plot(x, y, w, h, (i, j) => { const k = up ? i - x : j - y; return pick(rmp, [0.95, 0.75, 0.2, 0.42, 0.45, 0.42, 0.35, 0.7, 0.25][k] + (hash(i >> 1, j >> 1, 21) - 0.5) * 0.25, i, j, 0.6); });
        for (let k = 6; k < (up ? h : w) - 3; k += 14) rivet(b, up ? x + 4 : x + k, up ? y + k : y + 4);
    }


    // ------------------------------------------------------------------ lobby, versus, creator, finale

    /** Large trophy drawn at full resolution: a turned metal body with handles on a stepped plinth. */
    function grandCup(b, cx, foot, rmp) {
        const h = 84, top = foot - h - 14;
        const half = (t) => t < 0.05 ? 25 : t < 0.5 ? 23 - Math.pow(t / 0.5, 3) * 15 : t < 0.58 ? 8 - (t - 0.5) * 60 : t < 0.64 ? 6.5 : t < 0.82 ? 3.6 + Math.pow((t - 0.64) / 0.18, 3) * 5 : 9 + (t - 0.82) * 48;
        inked(b, cx - 42, top, 84, h, (t) => {
            for (const s of [-1, 1]) t.plot(0, 4, 84, 42, (x, y) => { const d = Math.hypot((x + 0.5 - 42 - s * 24) / 13, (y + 0.5 - 22) / 17); return d < 1 && d > 0.68 ? pick(rmp, (s < 0 ? 0.72 : 0.42) - (d - 0.84) * 1.6, x, y, 0.6) : -1; });
            for (let y = 0; y < h; y++) {
                const w = half(y / h);
                for (let x = Math.ceil(42 - w); x <= 41 + w; x++) {
                    const u = (x + 0.5 - 42) / w;
                    let v = 0.6 - u * 0.4 + Math.exp(-Math.pow((u + 0.5) / 0.13, 2)) * 0.45 + Math.exp(-Math.pow((u - 0.78) / 0.1, 2)) * 0.25;
                    if (y < 4) v = 0.95 - u * 0.25; else if (y === 5 || y === 6) v -= 0.35;
                    if (y > 28 && y < 34) v += (x + y & 2) ? 0.12 : -0.2; // engraved band
                    t.set(x, y, pick(rmp, v, x, y, 0.7));
                }
            }
            const star = [[0, -8], [2, -2.6], [8, -2.4], [3.4, 1.2], [5, 7], [0, 3.6], [-5, 7], [-3.4, 1.2], [-8, -2.4], [-2, -2.6]].map(([x, y]) => [42 + x, 18 + y]);
            t.plot(30, 6, 24, 24, (x, y) => inside(star, x + 0.5, y + 0.5) ? rmp[x < 42 ? 1 : 2] : -1);
        });
        inked(b, cx - 26, foot - 14, 52, 14, (t) => { t.grad(4, 0, 44, 6, R.wood, 0.8, 0.3); t.grad(0, 6, 52, 8, R.wood, 0.6, 0.1); t.rect(14, 8, 24, 4, rmp[4]); t.rect(16, 10, 20, 1, rmp[1]); });
    }

    /** Lit turntable for the car on the VS and tournament screens; it stands with its wheels on y = 222. */
    function turntable(b, W, light, rim) {
        const x = bayOf(W) + 1;
        shine(b, x - 100, 128, 200, 106, light, (px, py) => { const w = 30 + (py - 128) * 0.62, d = Math.abs(px - x) / w; return d < 1 ? (1 - d * d) * 0.3 * Math.min(1, (py - 128) / 50) : 0; });
        b.plot(x - 88, 208, 176, 28, (px, py) => {
            const q = Math.hypot((px + 0.5 - x) / 86, (py - 219) / 9), low = Math.hypot((px + 0.5 - x) / 86, (py - 223) / 9);
            if (q < 1) return q > 0.94 ? rim : pick(ramp('#112 #223 #446 #779 #aac'), 0.62 - Math.max(0, 1 - Math.hypot((px - x) / 72, (py - 221) / 6)) * 0.9, px, py, 0.8);
            return low < 1 && py > 219 ? pick(R.gun, 0.6 - (px - x) / 220, px, py, 0.6) : -1;
        });
    }

    BACKS.lobby = (b, W) => { // night of the tournament: eight banners, one cup
        const mid = W >> 1, f = noiseFields(), deck = 150;
        b.plot(0, 0, W, deck, (x, y) => pick(ramp('#001 #103 #115 #127 #239'), y / deck * 0.9 + fieldAt(f.big, x, y) * 0.1, x, y, 1));
        // Stand full of people, fading into the dark at the top.
        for (let row = 0; row < 11; row++) {
            const y = 62 + row * 8;
            for (let x = -4 + (row & 1) * 4; x < W; x += 7) {
                const h = hash(x, row, 19), glow = Math.max(0.12, 0.62 - Math.abs(x - mid) / W * 0.8) * (0.35 + row / 14);
                const shirt = [0xdd3322, 0x3366dd, 0xffcc22, 0x33aa44, 0xeeeeee, 0xff7711, 0x9944cc][h * 7 | 0];
                b.rect(x, y + 4, 6, 6, mix(0x000022, shirt, glow)); b.rect(x + 1, y, 4, 4, mix(0x000022, h * 13 % 1 > 0.35 ? 0xffccaa : 0x885533, glow + 0.06));
            }
            b.rect(0, y + 10, W, 1, 0x000011);
        }
        // Roof truss with lamps.
        for (let x = 0; x < W; x++) { b.set(x, 8, 0x8899aa); b.set(x, 18, 0x556677); const k = x % 20; b.set(x, 8 + (k < 10 ? k : 20 - k), 0x667788); }
        // Banners: the eight team colours with their emblems.
        for (let k = 0; k < 8; k++) {
            const left = k < 4, n = left ? k : k - 4, gap = (mid - 56) / 4, x = Math.round(left ? 6 + n * gap : mid + 52 + n * gap), len = 56 + (left ? n : 3 - n) * 9, [m, d, l] = carColor(k), rmp = paintRamp(m, d, l), w = Math.min(30, gap - 4 | 0);
            for (let i = 0; i < w; i++) {
                const tail = Math.abs(i - w / 2) * 0.7 | 0;
                for (let y = 19; y < 19 + len + tail; y++) b.set(x + i, y, pick(rmp, 0.5 + Math.sin(i * 0.5 + y * 0.03) * 0.2 - (y - 19) / 260 + (i === 0 || i === w - 1 ? -0.3 : 0), x + i, y, 0.7));
            }
            b.rect(x - 1, 18, w + 2, 2, 0xddaa44);
            pasteCanvas(b, art.emblem(k, k === 4 ? 0 : 4), x + (w - 24 >> 1), 28);
        }
        // Polished stage with a red carpet.
        for (let y = deck; y < 256; y++) for (let x = 0; x < W; x++) {
            const z = 34 / (y - deck + 14), u = (x - mid) * z, v = z * 130, carpet = Math.abs(u) < 60;
            b.d[y * W + x] = carpet ? pick(ramp('#200 #511 #822 #b33'), Math.abs(u) > 55 ? 1 : 0.55 + (hash(x, y, 3) - 0.5) * 0.2, x, y, 0.8) : pick(ramp('#112 #224 #336 #44a'), 0.5 - (Math.abs((u + 995) % 30) < 0.8 || v % 24 < 1 ? 0.4 : 0), x, y, 0.8);
        }
        inked(b, mid - 48, deck - 22, 96, 28, (t) => { t.grad(8, 0, 80, 9, R.steel, 0.85, 0.4); t.grad(4, 9, 88, 9, R.steel, 0.65, 0.3); t.grad(0, 18, 96, 10, R.steel, 0.5, 0.15); });
        illuminate(b, [0.62, 0.62, 0.72], [{ x: mid, y: 0, rx: 120, ry: 230, c: [0.8, 0.72, 0.5], spread: 0.42 }]);
        shine(b, mid - 90, 18, 180, deck, 0xffdd88, (x, y) => { const w = 10 + (y - 18) * 0.42, d = Math.abs(x - mid) / w; return d < 1 ? (1 - d) * 0.42 * (1 - y / 230) : 0; });
        halo(b, mid, 76, 74, 0xffcc55, 0.6);
        grandCup(b, mid, deck - 21, R.gold);
        shine(b, mid - 40, deck + 8, 80, 40, 0xffcc55, (x, y) => Math.max(0, 1 - Math.abs(x - mid) / 26) * 0.4 * (1 - (y - deck - 8) / 40)); // its mirror on the floor
        for (const x of [mid - 96, mid - 36, mid + 36, mid + 96]) { b.box(x - 6, 14, 13, 8, 0x334455, 0x8899aa, 0x111122); b.rect(x - 4, 18, 9, 3, 0xffffdd); halo(b, x, 20, 13, 0xffeeaa, 0.6); }
        vignette(b, 0.62);
        turntable(b, W, 0xffdd99, 0xffdd77);
    };

    /** Head and shoulders of a driver in a closed helmet, 108 x 132, looking right (or mirrored). */
    function racer(b, x, y, main, dark, light, flip, eye) {
        const suit = paintRamp(main, dark, light), rel = new Relief(108, 100, 1, 0, 0), shell = rel.mat(suit, { base: 0.42, dither: 0.7 }), band = rel.mat(R.white, { base: 0.5, dither: 0.6 });
        const rubber = rel.mat(R.gun, { base: 0.25, dither: 0.5 });
        rel.solid(S.poly(curve([[10, 50], [15, 24], [36, 7], [62, 5], [86, 18], [96, 40], [95, 56], [101, 70], [97, 86], [78, 93], [44, 90], [20, 80]])), shell, 0, 40, 30);
        rel.paint(S.poly([[4, 46], [30, 20], [92, 16], [98, 24], [34, 29], [8, 56]]), band);
        rel.paint(S.poly([[36, 96], [52, 74], [104, 74], [104, 80], [56, 81], [46, 96]]), band);
        rel.solid(S.poly([[46, 31], [92, 29], [99, 42], [97, 60], [60, 65], [44, 53]]), rubber, 34, 42, 3);
        rel.solid(S.circ(41, 45, 6), rubber, 38, 47, 3);
        const head = rel.render(undefined, 0), p = new Buf(108, 132), pane = [[50, 35], [90, 33], [95, 43], [93, 56], [61, 60], [49, 51]];
        // Shoulders and collar first, the helmet sits on them.
        p.poly(curve([[0, 132], [4, 112], [24, 98], [44, 88], [78, 90], [92, 100], [102, 116], [104, 132]]), (i, j) => pick(suit, 0.62 - (i - 20) / 150 - (j - 88) / 90 + Math.sin(i * 0.22 + j * 0.12) * 0.08, i, j, 0.8));
        p.poly([[28, 97], [38, 91], [52, 132], [38, 132]], (i, j) => pick(R.white, 0.7 - (j - 90) / 70, i, j, 0.7));
        p.poly([[40, 86], [80, 90], [84, 98], [36, 97]], (i, j) => pick(R.gun, 0.4 - (i - 40) / 160, i, j, 0.5));
        p.blit(head, 0, 0);
        // Visor: dark glass with the opponent's colour in it, and a pair of eyes that gives nothing away.
        p.poly(pane, (i, j) => pick(ramp('#001 #012 #124 #247 #37a #7ce'), 0.5 - (j - 33) / 40 + (i > 86 ? 0.25 : 0), i, j, 0.9));
        p.plot(60, 42, 34, 11, (i, j) => inside(pane, i + 0.5, j + 0.5) && Math.abs(j - 47) < 5.5 - Math.max(0, 66 - i) * 0.6 ? pick(ramp('#421 #742 #a64 #c86'), 0.75 - (i - 58) / 60 - (j - 42) / 22, i, j, 0.7) : -1);
        for (const [i, w] of [[68, 9], [84, 7]]) { p.rect(i, 46, w, 4, 0xeeeeee); p.rect(i + w - 5, 46, 4, 4, eye); p.rect(i + w - 4, 47, 2, 2, INK); }
        p.line(65, 41, 78, 46, INK, 2); p.line(92, 41, 84, 45, INK, 2); // frown
        p.line(54, 38, 84, 36, 0xffffff); p.line(54, 40, 68, 39, 0xaaddff); p.line(53, 50, 58, 38, 0x88bbdd); // glare
        for (let k = 0; k < 4; k++) { p.rect(82 + k * 4, 68, 2, 5, INK); p.rect(83 + k * 4, 68, 1, 5, suit[4]); } // breather
        p.outline(INK);
        for (let j = 0; j < 132; j++) for (let i = 0; i < 108; i++) {
            const c = p.get(i, j), at = x + (flip ? 107 - i : i);
            if (c >= 0 && (j < 104 || (j - 104) / 28 < BAYER[(j & 3) << 2 | at & 3] + 0.5)) b.set(at, y + j, c); // chest dissolves into the dark
        }
    }

    BACKS.versus = (b, W) => { // fire on one side, ice on the other, no love lost
        const mid = W >> 1, f = noiseFields(), split = (y) => mid + (((y % 52) < 26 ? y % 26 : 26 - y % 26) - 13) * 0.9 + (128 - y) * 0.12;
        const fire = ramp('#100 #200 #401 #702 #a21 #d41 #f82 #fc5'), ice = ramp('#001 #013 #025 #038 #15b #38d #7ce #cff');
        for (let y = 0; y < 256; y++) {
            for (let x = 0; x < W; x++) {
                const s = split(y), left = x < s, dx = x - s, a = Math.atan2(y - 74, Math.abs(dx) + 30);
                const speed = hash(Math.floor((a + 2) * 34), left ? 1 : 2, 3), near = Math.max(0, 1 - Math.abs(dx) / (W * 0.5));
                const v = 0.2 + near * 0.3 + (speed > 0.72 ? 0.13 : 0) + fieldAt(f.big, x, y) * 0.12 - Math.max(0, y - 110) / 420;
                b.d[y * W + x] = pick(left ? fire : ice, v, x, y, 1);
            }
        }
        const hx = Math.round(W * 0.2);
        halo(b, hx, 66, 84, 0xff7722, 0.5); halo(b, W - hx, 66, 84, 0x44aaff, 0.5);
        racer(b, hx - 54, 14, '#d22', '#600', '#f97', false, 0xffcc44);
        racer(b, W - hx - 54, 14, '#25d', '#013', '#8cf', true, 0xccffff);
        // The crack between them.
        for (let y = 0; y < 256; y++) {
            const s = Math.round(split(y));
            for (let k = -16; k <= 16; k++) { const q = 1 - Math.abs(k) / 17; if (q * q * 0.8 > BAYER[(y & 3) << 2 | s + k & 3] + 0.5) b.set(s + k, y, mix(b.get(s + k, y), k < 0 ? 0xffaa44 : 0x66ddff, 0.55)); }
            b.rect(s - 4, y, 9, 1, 0x111122); b.rect(s - 3, y, 3, 1, 0xffcc44); b.rect(s, y, 1, 1, 0xffffff); b.rect(s + 1, y, 3, 1, 0x88eeff);
        }
        // Tarmac for the duel, dark enough for menus.
        veil(b, 0, 116, W, 140, 0x000011, (x, y) => Math.min(0.55, (y - 116) / 90));
        vignette(b, 0.35);
        turntable(b, W, 0xff9955, 0xffaa55);
    };

    BACKS.creator = (b, W) => { // the shed where teams are born: old signs on the wall, an empty board for yours
        const bay = bayOf(W) + 1, f = noiseFields(), bx = bay + 80, bw = Math.min(W, 384) - 176, floor = 84;
        b.plot(0, 0, W, floor, TEX.boards(ramp('#211 #433 #654 #876 #a97 #cb9'), 14, 9));
        ground(b, floor, (u, v, x, y) => pick(ramp('#212 #434 #656 #878 #a9a'), 0.45 + fieldAt(f.mid, u, v * 2) * 0.3 - (fieldAt(f.big, u + 40, v * 2) > 0.33 ? 0.22 : 0), x, y, 0.8));
        const splat = (x, y, r, c) => b.plot(x - r * 2, y - r, r * 4, r * 2, (i, j) => Math.hypot((i - x) / 2, j - y) < r * (0.75 + hash(i >> 2, j, 7) * 0.3) ? pick([mix(c, 0x000011, 0.4), c, mix(c, 0xffffff, 0.35)], 0.5 + (y - j) / r * 0.4, i, j, 0.5) : -1);
        splat(bay - 54, 104, 5, 0xdd2222); splat(bay + 50, 110, 7, 0x2255dd); splat(bay + 4, 118, 5, 0xffcc11); splat(bay + 120, 104, 6, 0x22aa44); // years of spilt paint
        // Enamel signs of the teams that came before.
        const names = ['GRIP', 'MUD', 'AUNTS', 'OIL', 'LOUD', 'WOLF', 'CONE', 'ROSE'], colors = [0, 2, 1, 3, 5, 6, 7, 4];
        const sign = (x, y, n) => {
            const e = n % 8, c = colors[e], [m, d, l] = carColor(c), rmp = paintRamp(m, d, l);
            inked(b, x, y, 36, 42, (t) => {
                t.plot(0, 0, 36, 42, (i, j) => i < 2 || j < 2 || i > 33 || j > 39 ? pick(R.white, 0.7 - (i + j) / 200, i, j, 0.4) : fieldAt(f.mid, i * 2 + n * 60, j * 2) > 0.4 ? pick(R.rust, 0.5, i, j, 0.9) : pick(rmp, 0.52 - (i + j) / 200, i, j, 0.7));
                for (const i of [4, 31]) t.set(i, 4, INK);
            });
            pasteCanvas(b, art.emblem(e, c === 4 ? 1 : 4), x + 6, y + 3);
            write(b, names[e], x + 19, y + 30, isPale(hex(m)) ? INK : 0xffffff, true);
        };
        let n = 0;
        for (let x = bay - 74; x < bay + 70; x += 38) sign(x, 17 + (n * 7 & 3), n++);
        for (const x of [bay - 112, bay - 150]) { sign(x, 18, n++); }
        for (let x = bx + bw + 6; x < W; x += 38) sign(x, 18, n++);
        // The empty board: yours.
        inked(b, bx - 4, 15, bw + 8, 80, (t) => t.plot(0, 0, bw + 8, 80, (x, y) => { const e = Math.min(x, y, bw + 7 - x, 79 - y); return e < 4 ? pick(R.gold, x < 4 || y < 4 ? 0.8 - e * 0.1 : 0.35, x, y, 0.4) : pick(ramp('#112 #123 #234 #345'), 0.5 + fieldAt(f.big, x, y) * 0.3, x, y, 0.9); }));
        [[bay - 84, '#d22'], [bay - 98, '#fc1'], [bay - 112, '#25d']].forEach(([x, c]) => inked(b, x, 78, 13, 15, (t) => { t.grad(0, 2, 13, 13, R.steel, 0.9, 0.3); t.rect(0, 5, 13, 6, hex(c)); t.rect(0, 0, 13, 3, 0xccddee); t.rect(2, 1, 9, 1, hex(c)); t.rect(3, 2, 2, 5, hex(c)); }));
        // Below: the long workbench front, plain and dark, because the whole form is printed there.
        illuminate(b, [0.3, 0.28, 0.4], [{ x: bay - 34, y: 10, rx: 100, ry: 120, c: [1, 0.78, 0.46] }, { x: bay + 38, y: 10, rx: 100, ry: 120, c: [1, 0.78, 0.46] }, { x: bx + bw / 2, y: 30, rx: 150, ry: 110, c: [0.6, 0.5, 0.36] }]);
        for (const x of [bay - 36, bay + 40]) { inked(b, x - 11, 9, 23, 7, (t) => { for (let j = 0; j < 7; j++) t.rect(8 - j, j, 7 + j * 2, 1, pick(R.gold, 0.8 - j * 0.06, 0, j, 0)); }); b.rect(x - 8, 16, 17, 2, 0xffffdd); halo(b, x, 18, 24, 0xffdd88, 0.6); }
        vignette(b, 0.6);
        carShadow(b, bay);
    };

    /** The old wreck stands under the driver portrait, at the left edge of the text column. */
    const monument = (W) => (W - Math.min(W, 384) >> 1) - 6;

    BACKS.finale = (b, W) => { // sunrise at the end of the desert; the wreck has become a monument
        const mid = W >> 1, f = noiseFields(), hor = 192;
        copper(b, 0, hor, ramp('#002 #003 #105 #206 #317 #427 #637 #846 #a45 #b43 #c52 #d72')); // never too bright: the credits roll over it
        stars(b, 90, W / 3, 14);
        b.plot(0, 0, W, hor, (x, y) => { // rays from the rising sun, clouds lit from below
            const a = Math.atan2(y - hor, x - mid), c = fieldAt(f.big, x * 0.8, y * 3) + fieldAt(f.mid, x * 0.6, y * 2) * 0.3;
            if (c > 0.27 && y > 40 && y < 170) return mix(b.get(x, y), c > 0.31 ? 0x551144 : 0xffbb77, 0.45);
            return Math.sin(a * 26) > 0.45 && y > 50 ? mix(b.get(x, y), 0xffdd88, 0.05 + (y - 50) / 900) : -1;
        });
        halo(b, mid, hor, 130, 0xee5522, 0.35);
        b.plot(mid - 46, hor - 46, 92, 46, (x, y) => Math.hypot(x + 0.5 - mid, y - hor) < 46 ? (y > hor - 30 && (hor - y) % 7 < (y - hor + 34) / 9) ? -1 : pick(ramp('#b32 #d52 #e72 #e93 #eb4'), (hor - y) / 46, x, y, 1) : -1);
        ridge(b, hor + 1, 34, 0, hor + 2, (x, y, d) => pick(ramp('#413 #724 #a44 #d74'), 0.4 - d / 60 + (d < 2 ? 0.6 : 0) + (hash(x >> 1, 4, 4) - 0.5) * 0.2, x, y, 0.7), (x) => { const s = Math.floor(x / 21), h = hash(s, 7, 13); return Math.abs(x - mid) > 66 && h > 0.45 ? h * 0.9 : 0.04; });
        b.plot(0, hor, W, 256 - hor, (x, y) => (y > 201 && y < 235) ? (y === 202 || y === 234 ? 0xffcc88 : pick(ramp('#421 #632 #854 #a75'), 0.6 + fieldAt(f.bump, x, y) * 0.25 - (Math.abs(y - 213) < 2 || Math.abs(y - 224) < 2 ? 0.2 : 0), x, y, 0.8))
            : pick(ramp('#521 #832 #b53 #d84 #fb6 #fda'), 0.66 - (y - hor) / 90 + Math.sin(y * 1.2 + x * 0.06 + fieldAt(f.mid, x, y) * 7) * 0.12 + Math.max(0, 1 - Math.abs(x - mid) / 90) * 0.2, x, y, 0.8));
        for (let x = 0, k = 0; x < W; x += 6, k++) { // everyone came
            const h = hash(k, 1, 31), y = hor - 2 + h * 4;
            b.rect(x, y - 3, 5, 12, 0x331122); b.rect(x + 1, y - 7, 3, 4, 0x331122); b.set(x + 1, y - 7, 0xffaa66); b.set(x, y - 3, 0xdd7744);
            if (h > 0.6) { b.rect(x - 1, y - 10, 1, 8, 0x331122); b.rect(x + 5, y - 10, 1, 8, 0x331122); }
        }
        // Folkrace car on a pedestal, left; palms and a flag tower, right.
        const px = monument(W);
        inked(b, px + 16, 188, 124, 14, (t) => { t.plot(0, 0, 124, 14, (x, y) => pick(ramp('#423 #745 #a76 #da8 #fdb'), y < 3 ? 0.9 : 0.6 - (y % 9 === 0 || (x + (y / 9 & 1) * 9) % 18 === 0 ? 0.35 : 0), x, y, 0.6)); t.rect(42, 3, 40, 10, R.gold[4]); t.rect(42, 3, 40, 1, R.gold[6]); });
        write(b, 'NO. 13', px + 79, 193, 0x552200, true);
        { const small = makeCanvas(171, 113), sctx = small.getContext('2d'); sctx.imageSmoothingQuality = 'high'; sctx.drawImage(art.carSide(0, 0, {}), 0, 0, 171, 113); pasteCanvas(b, small, px - 10, 86); }
        for (const [x, y, v] of [[mid + 124, 198, 0], [mid + 146, 200, 1], [mid + 206, 198, 0]]) if (x < W + 10) pasteProp(b, 'palm', 'desert', x, y, v);
        vignette(b, 0.25);
    };

    // ------------------------------------------------------------------ moving parts of the scenes
    //
    // Everything is a function of time, so there is no state to reset. Only small rectangles and cached sprites are drawn.

    const css = (c) => '#' + (c + 0x1000000).toString(16).slice(1);

    /** Dithered glow as a sprite; two strengths of the same colour keep it looking like hardware colours. */
    function glow(r, color, k = 0.8) {
        return memo('glow' + r + color + k, () => {
            const c = makeCanvas(r * 2, r * 2), ctx = c.getContext('2d'), img = ctx.createImageData(r * 2, r * 2), px = new Uint32Array(img.data.buffer);
            for (let y = 0; y < r * 2; y++) for (let x = 0; x < r * 2; x++) {
                const q = Math.hypot(x + 0.5 - r, y + 0.5 - r) / r, v = q < 1 ? (1 - q) * (1 - q) * k * 4 : 0, a = Math.floor(v + BAYER[(y & 3) << 2 | x & 3] + 0.5);
                if (a > 0) px[y * r * 2 + x] = Math.min(4, a) * 48 << 24 >>> 0 | (color & 255) << 16 | color & 0xff00 | color >> 16;
            }
            ctx.putImageData(img, 0, 0);
            return c;
        });
    }

    /** Drawing helpers bound to a context; dot() keeps everything on whole pixels. */
    function brush(ctx) {
        const dot = (x, y, w, h, c) => { ctx.fillStyle = c; ctx.fillRect(Math.round(x), Math.round(y), w, h); };
        const lamp = (x, y, r, c, a = 1) => { if (a <= 0) return; ctx.globalAlpha = Math.min(1, a); ctx.drawImage(glow(r, c), Math.round(x) - r, Math.round(y) - r); ctx.globalAlpha = 1; };
        return { dot, lamp };
    }

    const wrap1 = (v) => v - Math.floor(v);
    const wobble = (t, k) => Math.sin(t * 2.3 + k * 1.7) * 0.5 + Math.sin(t * 5.1 + k * 2.9) * 0.3 + Math.sin(t * 7.7 + k * 5.3) * 0.2;

    /** Fire built from columns: red outside, white heart. */
    function flames(p, x, y, w, h, t) {
        for (let i = 0; i < w; i += 2) {
            const u = 1 - Math.abs(i + 1 - w / 2) / (w / 2), n = Math.max(1, h * u * (0.72 + wobble(t, i) * 0.34));
            p.dot(x - w / 2 + i, y - n, 2, n, '#dd3311');
            if (n > 4) p.dot(x - w / 2 + i, y - n * 0.72, 2, n * 0.72, '#ff8822');
            if (n > 7) p.dot(x - w / 2 + i, y - n * 0.45, 2, n * 0.45, '#ffdd55');
            if (n > h * 0.75) p.dot(x - w / 2 + i, y - n * 0.2, 2, n * 0.2, '#ffffdd');
        }
    }

    function embers(p, x, y, t, n, rise) {
        for (let k = 0; k < n; k++) {
            const a = wrap1(t * (0.28 + hash(k, 1, 40) * 0.2) + hash(k, 2, 40));
            p.dot(x + (hash(k, 3, 40) - 0.5) * 14 + Math.sin(t * 1.3 + k * 2 + a * 5) * 8 * a, y - a * rise, 1, 1, a < 0.4 ? '#ffee88' : a < 0.75 ? '#ff8833' : '#aa3322');
        }
    }

    function steam(p, x, y, t, n = 5, c = '#ccddee') {
        for (let k = 0; k < n; k++) { const a = wrap1(t * 0.35 + k / n); p.dot(x + Math.sin(a * 7 + k) * 2.4, y - a * 15, a < 0.5 ? 2 : 1, 1, a < 0.6 ? c : '#778899'); }
    }

    function snowfall(p, x0, y0, w, h, t, n, seed, drift = 9) {
        for (let k = 0; k < n; k++) {
            const s = 0.1 + hash(k, 1, seed) * 0.16, a = wrap1(t * s + hash(k, 2, seed)), x = wrap1(hash(k, 3, seed) + t * drift / w * s + Math.sin(t + k) * 0.012);
            p.dot(x0 + x * w, y0 + a * h, k % 4 ? 1 : 2, k % 4 ? 1 : 2, k % 3 ? '#cceeff' : '#ffffff');
        }
    }

    function pennants(p, x0, x1, y, sag, t) {
        const colors = ['#ee3322', '#ffcc22', '#3377ee', '#eeeeee', '#33aa44'];
        for (let x = x0, k = 0; x < x1; x += 10, k++) {
            const u = (x - x0) / (x1 - x0), py = y + Math.sin(u * Math.PI) * sag, blow = Math.sin(t * 2.4 - x * 0.09) * 1.6;
            p.dot(x, py, 10, 1, '#554433');
            for (let j = 0; j < 7; j++) p.dot(x + 1 + (j >> 1) + blow * j / 7, py + 1 + j, 7 - (j >> 1) * 2, 1, colors[k % 5]);
        }
    }

    /** Slow searchlight: a dithered cone from the lamp at (x, y), drawn as short bars. */
    function searchlight(ctx, x, y, a, len, c) {
        ctx.fillStyle = c;
        ctx.globalAlpha = 0.16;
        const dx = Math.sin(a), dy = Math.cos(a);
        for (let s = 0; s < len; s += 3) { const w = 2 + s * 0.17; ctx.fillRect(Math.round(x + dx * s - w), Math.round(y + dy * s), Math.round(w * 2), 3); if (s < len * 0.7) ctx.fillRect(Math.round(x + dx * s - w / 2), Math.round(y + dy * s), Math.round(w), 3); }
        ctx.globalAlpha = 1;
    }

    function fireworks(p, W, t) {
        for (let k = 0; k < 3; k++) {
            const cycle = t / 3.6 + k / 3, n = Math.floor(cycle), a = (cycle - n) * 3.6, x = 30 + hash(n, k, 50) * (W - 60), y = 34 + hash(n, k, 51) * 62;
            const c = [['#ff6655', '#aa2233'], ['#66ccff', '#2255bb'], ['#ffdd66', '#bb7722'], ['#88ee77', '#227744'], ['#ee99ff', '#7733aa']][hash(n, k, 52) * 5 | 0];
            if (a < 0.8) { const u = a / 0.8; p.dot(x, 190 - (190 - y) * u * (2 - u), 1, 3, '#ffeecc'); continue; }
            const b = (a - 0.8) / 2.2;
            if (b > 1) continue;
            for (let i = 0; i < 30; i++) { const g = i / 30 * TWO, r = (i % 3 ? 34 : 22) * (1 - Math.pow(1 - b, 3)); p.dot(x + Math.cos(g) * r, y + Math.sin(g) * r + b * b * 16, b < 0.4 ? 2 : 1, b < 0.4 ? 2 : 1, b < 0.18 ? '#ffffff' : b < 0.65 ? c[0] : c[1]); }
        }
    }

    const MOVES = {
        title(ctx, p, t, W, calm) {
            const mid = W >> 1, back = art.background('title', W);
            // Heat haze over the desert horizon: single lines of the picture slide sideways.
            if (!calm) for (let y = 158; y < 184; y++) { const off = Math.round(Math.sin(y * 0.9 + t * 3.2) * 1.1); if (off) ctx.drawImage(back, mid + 152, y, W - mid - 153, 1, mid + 152 + off, y, W - mid - 153, 1); }
            // The good headlamp breathes, the bad one tries.
            p.lamp(mid + 111, 158, 40, 0xffeeaa, calm ? 0.5 : 0.55 + Math.sin(t * 1.7) * 0.3);
            const u = t % 5.5, spark = calm ? 0 : u < 0.35 ? Math.sin(u / 0.35 * Math.PI) * 0.7 : u > 0.8 && u < 2 ? Math.sin((u - 0.8) / 1.2 * Math.PI) : 0;
            p.lamp(mid - 111, 158, 22, 0xffaa44, spark);
            if (calm) return;
            for (let k = 0; k < 34; k++) { // rain on the wreck's side only
                const a = wrap1(t * (1.1 + hash(k, 1, 60) * 0.5) + hash(k, 2, 60)), x = hash(k, 3, 60) * (mid - 20) - a * 24 + 14, y = a * 222;
                p.dot(x, y, 1, 5, '#557799'); p.dot(x - 1, y + 5, 1, 3, '#88aabb');
            }
            for (let k = 0; k < 26; k++) { // golden dust on the other
                const a = wrap1(t * (0.1 + hash(k, 1, 61) * 0.12) + hash(k, 2, 61)), x = mid + 96 + a * (W - mid - 80), y = 205 - a * 46 * hash(k, 3, 61) + Math.sin(t + k) * 3;
                p.dot(x, y, k % 3 ? 1 : 2, 1, a < 0.6 ? '#ffcc77' : '#cc7744');
            }
            const w = t % 2.6; // the loose bumper throws sparks
            if (w < 0.8) for (let k = 0; k < 9; k++) { const vx = -20 - hash(k, 1, 62) * 50, vy = -30 - hash(k, 2, 62) * 40; p.dot(mid - 116 + vx * w, 196 + vy * w + 110 * w * w, 1, 1, w < 0.4 ? '#ffffaa' : '#ff8833'); }
            const bolt = t % 9; // one stroke of lightning every nine seconds
            if (bolt < 0.55) {
                ctx.globalAlpha = 0.26 * (1 - bolt / 0.55);
                p.dot(0, 0, mid - 60, 178, '#99bbdd');
                ctx.globalAlpha = 1;
                if (bolt < 0.22) { let x = 22 + hash(Math.floor(t / 9), 1, 63) * Math.max(10, mid - 150), y = 0; for (let k = 0; y < 128; k++) { const nx = x + (hash(k, Math.floor(t / 9), 64) - 0.5) * 16; for (let j = 0; j < 9; j++) p.dot(x + (nx - x) * j / 9, y + j, 2, 1, '#eeffff'); x = nx; y += 9; } }
            }
        },
        lobby(ctx, p, t, W, calm) {
            const mid = W >> 1, s = calm ? 0 : t;
            searchlight(ctx, mid - 96, 22, 0.5 + Math.sin(s * 0.5) * 0.45, 130, '#aaccff');
            searchlight(ctx, mid + 96, 22, -0.5 + Math.sin(s * 0.43 + 2) * 0.45, 130, '#ffccaa');
            const g = calm ? 1 : t % 4; // a star walks over the cup
            if (g < 1.4) { const n = Math.sin(g / 1.4 * Math.PI) * 9 | 0, x = mid - 13 + g * 8, y = 42 + g * 14; p.dot(x - n, y, n * 2 + 1, 1, '#ffffee'); p.dot(x, y - n, 1, n * 2 + 1, '#ffffee'); p.dot(x - 1, y - 1, 3, 3, '#ffffff'); }
            if (calm) return;
            for (let k = 0; k < 4; k++) { const n = Math.floor(t * 0.8 + k / 4), a = wrap1(t * 0.8 + k / 4); if (a < 0.16) p.dot(hash(n, k, 81) * W, 66 + hash(n, k, 82) * 76, 2, 2, '#ffffff'); }
            for (let k = 0; k < 30; k++) { const a = wrap1(t * (0.05 + hash(k, 1, 83) * 0.05) + hash(k, 2, 83)); p.dot(hash(k, 3, 83) * W + Math.sin(t * 1.2 + k) * 6, a * 256, Math.sin(t * 4 + k) > 0 ? 2 : 1, 1, ['#ffcc33', '#ffee99', '#ee4433', '#66bbff'][k % 4]); }
        },
        versus(ctx, p, t, W, calm) {
            const mid = W >> 1, s = calm ? 0 : t;
            if (calm) return;
            for (let k = 0; k < 26; k++) { // embers climb on one side, snow falls on the other
                const a = wrap1(t * (0.09 + hash(k, 1, 84) * 0.12) + hash(k, 2, 84)), x = hash(k, 3, 84) * (mid - 26);
                p.dot(x + Math.sin(t + k + a * 6) * 7, 256 - a * 256, k % 4 ? 1 : 2, k % 4 ? 1 : 2, a < 0.45 ? '#ffcc44' : a < 0.8 ? '#ff7722' : '#aa3311');
                p.dot(W - x + Math.sin(t * 0.8 + k) * 5, a * 256, k % 4 ? 1 : 2, k % 4 ? 1 : 2, k % 3 ? '#aaddff' : '#ffffff');
            }
            const y = (s * 90) % 330 - 30; // energy runs down the crack
            for (let k = 0; k < 26; k++) { const q = y + k; if (q < 0 || q > 200) continue; const m = Math.floor(q), sx = mid + (((m % 52) < 26 ? m % 26 : 26 - m % 26) - 13) * 0.9 + (128 - m) * 0.12; p.dot(sx - 3, m, 7, 1, '#ffffff'); }
            if (y < 180) p.lamp(mid + (128 - y) * 0.12, y + 14, 30, 0xffeecc, 0.6);
        },
        creator(ctx, p, t, W, calm) {
            const bay = bayOf(W) + 1;
            for (const x of [bay - 36, bay + 40]) p.lamp(x, 19, 26, 0xffdd88, calm ? 0.35 : 0.35 + Math.sin(t * 1.1 + x) * 0.1);
            if (calm) return;
            for (let k = 0; k < 18; k++) { const x = bay + (hash(k, 1, 85) - 0.5) * 180 + Math.sin(t * 0.5 + k) * 8, y = 18 + wrap1(hash(k, 2, 85) + t * 0.012 * (1 + k % 3)) * 74; p.dot(x, y, 1, 1, k % 2 ? '#aa8866' : '#ddbb88'); }
        },
        finale(ctx, p, t, W, calm) {
            const mid = W >> 1;
            p.lamp(mid, 176, 80, 0xee7733, calm ? 0.2 : 0.2 + Math.sin(t * 0.8) * 0.12);
            if (calm) return;
            fireworks(p, W, t);
            for (let k = 0; k < 5; k++) { const x = (t * 9 + k * 11) % (W + 80) - 40, y = 118 + k * 5 % 13 + Math.sin(t + k) * 2, up = Math.sin(t * 5 + k) > 0 ? -1 : 1; p.dot(x, y, 1, 1, '#331122'); p.dot(x - 2, y + up, 2, 1, '#331122'); p.dot(x + 1, y + up, 2, 1, '#331122'); }
            for (let k = 0; k < W / 24; k++) { const x = k * 24 + 9; if (x < monument(W) + 142) continue; const y = 170 + hash(k, 1, 86) * 8, c = ['#ee3322', '#ffcc22', '#3377ee', '#eeeeee', '#33aa44'][k % 5]; p.dot(x, y, 1, 18, '#331122'); for (let i = 0; i < 9; i++) p.dot(x + 1 + i, y + Math.sin(t * 4 - i * 0.6 + k) * 1.3, 1, 5, c); }
        },
        podium(ctx, p, t, W, calm) {
            const mid = W >> 1, s = calm ? 0 : t;
            searchlight(ctx, mid - 90, 26, Math.sin(s * 0.5) * 0.7, 116, '#aaccff');
            searchlight(ctx, mid + 90, 26, Math.sin(s * 0.43 + 2) * 0.7, 116, '#aaccff');
        }
    };

    /** Moving parts of a scene, to be drawn right after its background. time in seconds. */
    art.animate = (name, ctx, time, width, opts) => {
        const room = /^garage(\d+)$/.exec(name), id = name === 'garage' ? 'garage3' : room ? 'garage' + room[1] % 10 : /^press/.test(name) && !pictures.has(name) ? 'results' : name;
        roomNow = id;
        calmNow = !!(opts && opts.reduced);
        if (pictures.has(id)) { enliven(id, ctx, Number(time) || 0, Math.max(160, Math.round(width || 320)), !!(opts && opts.reduced)); return; }
        const move = MOVES[name];
        if (!move || !BACKS[name]) return;
        const smooth = ctx.imageSmoothingEnabled;
        ctx.save();
        ctx.imageSmoothingEnabled = false;
        move(ctx, brush(ctx), Number(time) || 0, Math.max(160, Math.round(width || 320)), !!(opts && opts.reduced));
        ctx.restore();
        ctx.imageSmoothingEnabled = smooth;
    };

    // The logo gets a band of light that sweeps over the metal every few seconds.
    const stillLogo = art.logo;
    let shiny = null;
    const calmWish = root.matchMedia ? root.matchMedia('(prefers-reduced-motion: reduce)') : null;

    /** time in seconds (default: the clock); pass false for a still logo. The same canvas is reused every call. */
    art.logo = (time) => {
        const base = stillLogo();
        if (time === false || calmWish && calmWish.matches) return base;
        if (!shiny) shiny = makeCanvas(base.width, base.height);
        const ctx = shiny.getContext('2d'), t = (time === undefined ? performance.now() / 1000 : time) % 4.5, x = t * 230 - 60;
        ctx.globalCompositeOperation = 'copy';
        ctx.drawImage(base, 0, 0);
        if (x < base.width + 60) {
            ctx.globalCompositeOperation = 'source-atop';
            for (let y = 0; y < base.height; y++) {
                const sx = Math.round(x + (base.height - y) * 0.6);
                ctx.fillStyle = 'rgba(255,255,255,0.35)';
                ctx.fillRect(sx - 9, y, 20, 1);
                ctx.fillStyle = 'rgba(255,255,238,0.75)';
                ctx.fillRect(sx - 3, y, 8, 1);
            }
        }
        ctx.globalCompositeOperation = 'source-over';
        return shiny;
    };
    // ---- life in the painted garages ----
    //
    // A painted room fills the screen: 756 picture pixels are 256 logical ones, and the sides are cropped on narrow screens.
    // Everything in LIFE counts in picture pixels, so positions can be read straight off the original.

    // What to keep when a narrow screen cuts the sides off: 0 = the left edge, 1 = the right.
    const KEEP = { title: 0.577 };

    /** How a painted scene lies on a screen W wide: scale and top left corner in logical pixels. It always fills the screen. */
    function lie(name, W) {
        const { width: w, height: h } = pictures.get(name);
        if (h === 640 && /^(garage|kartbay)/.test(name)) { // the wheels stand at 176, and there the floor must be well under way; the desk hides what is below
            const k = Math.max(0.43, W / w);
            return { k, x: (W - w * k) * 0.3, y: 176 - (name === 'garage8' ? 484 : 508) * k };
        }
        const keep = KEEP[name] || 0.5, k = Math.max(256 / h, W / w);
        return { k, x: (W - w * k) * keep, y: (256 - h * k) / 2 };
    }

    // The best thing in each garage, as a share of the picture's width.
    const HEART = [0.5, 0.66, 0.44, 0.61, 0.68, 0.76, 0.7, 0.69, 0.8, 0.68];

    /** The garage of a class, upright and in the dark, to lie behind the touch controls. False without a picture. */
    art.bay = (classId, canvas) => {
        const kart = RTG.isKart(classId), name = kart ? 'kartbay' : 'garage' + classId, pic = pictures.get(name);
        if (!pic) return false;
        const { width: W, height: H } = canvas, ctx = canvas.getContext('2d'), k = Math.max(W / pic.width, H / pic.height);
        const x = Math.max(W - pic.width * k, Math.min(0, W / 2 - pic.width * k * (kart ? 0.62 : HEART[classId])));
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(pic, x, (H - pic.height * k) / 2, pic.width * k, pic.height * k);
        // A seam of shadow below the race, light in the middle, and dark where the buttons are.
        const shade = ctx.createLinearGradient(0, 0, 0, H);
        for (const [at, dark] of [[0, 0.95], [0.12, 0.3], [0.45, 0.18], [0.62, 0.5], [1, 0.72]]) shade.addColorStop(at, 'rgba(6,6,12,' + dark + ')');
        ctx.fillStyle = shade;
        ctx.fillRect(0, 0, W, H);
        return true;
    };

    /** Painted scene, or null when there is no picture of that name. */
    function painted(name, W) {
        if (!pictures.has(name)) return null;
        const { k, x, y } = lie(name, W);
        const img = cutOut(name, -x / k, -y / k, W / k, 256 / k, W, 256), end = Math.floor((y + pictures.get(name).height * k) * img.hd);
        if (end < img.height) { // floor below the picture: its own edge once more, upside down and nearly dark
            const ctx = img.getContext('2d'), n = img.height - end;
            ctx.save(); ctx.translate(0, 2 * end - 1); ctx.scale(1, -1); ctx.drawImage(img, 0, end - n - 1, img.width, n + 1, 0, end - n - 1, img.width, n + 1); ctx.restore();
            ctx.fillStyle = 'rgba(4,4,6,0.6)'; ctx.fillRect(0, end, img.width, n);
        }
        return img;
    }

    /** Soft round light, to be added on top. */
    const softLight = (color) => memo('soft' + color, () => {
        const c = makeCanvas(128, 128), ctx = c.getContext('2d'), g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
        g.addColorStop(0, color); g.addColorStop(0.35, color + '77'); g.addColorStop(1, color + '00');
        ctx.fillStyle = g; ctx.fillRect(0, 0, 128, 128);
        return c;
    });

    const mist = (x, y, s) => { const i = Math.floor(x), j = Math.floor(y), a = x - i, b = y - j, u = a * a * (3 - 2 * a), v = b * b * (3 - 2 * b); return (hash(i, j, s) * (1 - u) + hash(i + 1, j, s) * u) * (1 - v) + (hash(i, j + 1, s) * (1 - u) + hash(i + 1, j + 1, s) * u) * v; };

    /** One torn cloud, lit from above: eight shapes per colour. */
    const smokeBall = (color, seed) => memo('smoke' + color + seed, () => {
        const n = 112, c = makeCanvas(n, n), ctx = c.getContext('2d'), img = ctx.createImageData(n, n), d = img.data, v = hex(color), rgb = [v >> 16 & 255, v >> 8 & 255, v & 255], thick = new Float32Array(n * n);
        for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
            const curl = (mist(x / 26, y / 26, seed + 50) - 0.5) * 26, f = mist((x + curl) / 23, (y - curl) / 23, seed + 60) * 0.5 + mist((x + curl) / 10, (y + curl) / 10, seed + 61) * 0.3 + mist(x / 4.5, y / 4.5, seed + 62) * 0.2;
            const far = Math.hypot(x - n / 2, y - n / 2) / (n / 2);
            thick[y * n + x] = Math.max(0, Math.min(1, (f - 0.2 - far * far * 0.62) * 2.7)) * Math.max(0, Math.min(1, (1 - far) * 6));
        }
        for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
            const i = y * n + x, a = thick[i], up = y > 5 && x > 3 ? thick[i - 5 * n - 3] : 0, lit = Math.max(0.35, Math.min(1.7, 0.86 + (a - up) * 1.9));
            for (let k = 0; k < 3; k++) d[i * 4 + k] = Math.min(255, rgb[k] * lit);
            d[i * 4 + 3] = a * 235;
        }
        ctx.putImageData(img, 0, 0);
        return c;
    });

    /** The same cloud for small puffs, already small and soft: shrinking the big one on the fly makes grit. */
    const smokeWisp = (color, seed) => memo('wisp' + color + seed, () => {
        const c = makeCanvas(30, 30), ctx = c.getContext('2d');
        ctx.imageSmoothingQuality = 'high';
        ctx.globalAlpha = 0.42;
        for (const [x, y] of [[-1.5, 0], [1.5, 0], [0, -1.5], [0, 1.5], [0, 0]]) ctx.drawImage(smokeBall(color, seed), x, y, 30, 30);
        return c;
    });

    /** A puff of ragged smoke or steam around x, y. seed picks its shape; turn (radians) is optional and should change slowly. */
    art.smoke = (ctx, x, y, r, alpha, seed, color, turn) => {
        if (!(alpha > 0.01) || !(r > 0)) return;
        const before = ctx.globalAlpha;
        ctx.save();
        ctx.imageSmoothingEnabled = true;
        ctx.globalAlpha = before * Math.min(1, alpha);
        ctx.translate(x, y);
        if (turn) ctx.rotate(turn);
        const m = ctx.getTransform(), small = r * Math.hypot(m.a, m.b) < 34;
        ctx.drawImage((small ? smokeWisp : smokeBall)(color || '#6b6670', (seed | 0) & 7), -r, -r, 2 * r, 2 * r);
        ctx.restore();
    };

    /** The glowing part of a picture as its own sprite: alpha = keep(r, g, b), 0..1. paint = colour to use instead of its own. */
    const glowing = (name, [x, y, w, h], keep, paint) => memo('glowing' + name + x + '/' + y + (paint || ''), () => {
        const c = readable(w, h), ctx = c.getContext('2d');
        ctx.drawImage(pictures.get(name), x, y, w, h, 0, 0, w, h);
        const img = ctx.getImageData(0, 0, w, h), d = img.data;
        for (let i = 0; i < d.length; i += 4) { d[i + 3] = Math.max(0, Math.min(1, keep(d[i], d[i + 1], d[i + 2]))) * 255; if (paint) { d[i] = paint[0]; d[i + 1] = paint[1]; d[i + 2] = paint[2]; } }
        ctx.putImageData(img, 0, 0);
        return plain(c);
    });

    const ofFire = (r, g, b) => (r - 185) / 50 * (r - b > 60 && g > 80 ? 1 : 0), ofPink = (r, g, b) => (r - g - 60) / 70 + (r > 220 && b > 200 ? 1 : 0);

    const ofGreen = (r, g, b) => (g - r - 50) / 60 + (g > 220 && r < 200 ? 0.6 : 0);
    const NEON = { pink: [ofPink, [70, 38, 58], '#ff2a9a'], green: [ofGreen, [26, 52, 38], '#2aff6a'], cold: [(r, g, b) => (b - r - 70) / 70, [24, 44, 58], '#30c0ff'] };

    /** A spark in flight: a thin line that tapers off behind it. vx, vy = how far the tail reaches. */
    function streak(ctx, x, y, vx, vy, w, color) {
        const n = Math.hypot(vx, vy) || 1, px = -vy / n * w / 2, py = vx / n * w / 2;
        ctx.fillStyle = color;
        ctx.beginPath(); ctx.moveTo(x + px, y + py); ctx.lineTo(x + vx / n * w * 0.6, y + vy / n * w * 0.6); ctx.lineTo(x - px, y - py); ctx.lineTo(x - vx, y - vy); ctx.closePath(); ctx.fill();
    }

    /** A glowing flake: soft, never square. */
    const ember = (ctx, x, y, r, color, a) => { const old = ctx.globalAlpha; ctx.globalAlpha = Math.max(0, Math.min(1, a)); ctx.drawImage(softLight(color), x - r, y - r, 2 * r, 2 * r); ctx.globalAlpha = old; };

    /** Kinds of life. q: ctx in picture pixels, dot() on the fine grid, light(). a = the values from LIFE. */
    const ALIVE = {
        /** fire: [x, y, w, h] around the painted flames; they are redrawn in thin slices that sway and stretch. */
        fire(q, name, [x, y, w, h], t) {
            const s = glowing(name, [x, y, w, h], ofFire), n = 5, up = 1.06 + wobble(t * 1.5, 1) * 0.12;
            q.ctx.globalCompositeOperation = 'lighter';
            q.ctx.globalAlpha = 0.4;
            for (let j = 0; j < h; j += n) {
                const k = 1 - j / h, dx = Math.sin(t * 7 - j * 0.16) * k * 5 + Math.sin(t * 11.3 - j * 0.33) * k * 2.5;
                q.ctx.drawImage(s, 0, j, w, n, x + dx, y + h - (h - j) * up, w, n * up + 0.6);
            }
            q.ctx.globalAlpha = 1;
            q.light(x + w / 2, y + h * 0.7, 230, '#ff6a1a', 0.2 + wobble(t, 2) * 0.09);
            q.ctx.globalCompositeOperation = 'source-over';
            for (let k = 0; k < 26; k++) {
                const a = wrap1(t * (0.2 + hash(k, 1, 41) * 0.2) + hash(k, 2, 41)), px = x + w / 2 + (hash(k, 3, 41) - 0.5) * w * 0.7 + Math.sin(t * 1.4 + k * 2 + a * 5) * 26 * a, py = y + h * 0.5 - a * (190 + hash(k, 4, 41) * 170), color = a < 0.35 ? '#ffe28a' : a < 0.7 ? '#ff8a2a' : '#d2481c';
                q.ctx.globalCompositeOperation = 'lighter';
                ember(q.ctx, px, py, 7 - a * 3, color, 0.9 - a * 0.7); ember(q.ctx, px, py, 2.6 - a, '#fff0c0', 1 - a);
                q.ctx.globalCompositeOperation = 'source-over';
            }
        },
        /** sparks: [x, y, direction, floor]: a grinder left running; it bites for a few seconds, then rests. */
        sparks(q, name, [x, y, dir, floor], t) {
            const bite = t % 5.2 < 3.6 ? 0.75 + Math.sin(t * 31) * 0.25 : 0.12;
            q.ctx.globalCompositeOperation = 'lighter';
            q.light(x, y, 120, '#ff9a3a', bite * 0.5);
            for (let k = 0; k < 46 * bite; k++) {
                const a = wrap1(t * (1.3 + hash(k, 1, 42) * 0.9) + hash(k, 2, 42)), n = Math.floor(t * 1.3 + k), vx = dir * (60 + hash(k, n & 7, 43) * 230), vy = -90 * hash(k, 3, 42) + 30;
                const px = x + vx * a, py = y + vy * a + 190 * a * a, down = vy + 380 * a, c = a < 0.25 ? '#fff6d0' : a < 0.6 ? '#ffc24a' : '#e8641c';
                if (py > floor) continue;
                streak(q.ctx, px, py, vx * 0.06 * (1.1 - a), down * 0.06 * (1.1 - a), 2.6 - a * 1.4, c);
            }
            q.ctx.globalCompositeOperation = 'source-over';
        },
        /** neon: box round the tube. It hums, and now and then the transformer gives up for a moment. */
        neon(q, name, [x, y, w, h, tube, hum = 1], t) {
            const [own, dead, shine] = NEON[tube];
            const u = (t + x * 0.013) % 7.3, off = u > 5 && u < 5.09 || u > 5.3 && u < 5.55 || u > 5.63 && u < 5.68;
            if (off) {
                q.ctx.globalCompositeOperation = 'multiply';
                q.ctx.drawImage(memo('blackout', () => { const c = makeCanvas(128, 128), g = c.getContext('2d'), r = g.createRadialGradient(64, 64, 8, 64, 64, 64); r.addColorStop(0, '#5a5568'); r.addColorStop(1, '#ffffff'); g.fillStyle = r; g.fillRect(0, 0, 128, 128); return c; }), x + w / 2 - w * 1.8, y + h / 2 - h * 1.1, w * 3.6, h * 2.2);
                q.ctx.globalCompositeOperation = 'source-over';
                q.ctx.drawImage(glowing(name, [x, y, w, h], own, dead), x, y);
                return;
            }
            q.ctx.globalCompositeOperation = 'lighter';
            q.ctx.globalAlpha = (0.16 + Math.sin(t * 47) * 0.05 + Math.sin(t * 2.1) * 0.06) * hum;
            q.ctx.drawImage(glowing(name, [x, y, w, h], own), x, y);
            q.ctx.globalAlpha = 1;
            q.light(x + w / 2, y + h / 2, 260, shine, (0.1 + Math.sin(t * 2.1) * 0.05) * hum);
            q.ctx.globalCompositeOperation = 'source-over';
        },
        /** pool: [x, y, w, h] of wet floor whose reflections ripple. */
        pool(q, name, [x, y, w, h], t) {
            const img = pictures.get(name);
            for (let j = 0; j < h; j += 2) {
                const edge = Math.min(1, j / 16, (h - j) / 16);
                q.ctx.globalAlpha = 0.75 * edge;
                q.ctx.drawImage(img, x, y + j, w, 2, x + (Math.sin(t * 2.2 + j * 0.17) * 3 + Math.sin(t * 1.3 - j * 0.07) * 2) * edge, y + j, w, 2);
            }
            q.ctx.globalAlpha = 1;
        },
        /** flood: [x, y, number, size, halo, core]: stadium lamps. The second one has a loose contact. */
        flood(q, name, [x, y, n, size = 1, halo = '#8a62ff', core = '#e8dcff'], t) {
            const u = (t + n * 3.1) % 8.7, out = n === 1 && (u > 4 && u < 4.12 || u > 4.3 && u < 4.9 || u > 5 && u < 5.06), box = [x - 14 * size, y - 12 * size, 28 * size, 24 * size].map(Math.round);
            if (out) { q.ctx.globalAlpha = 0.6; q.ctx.drawImage(glowing(name, box, (r, g, b) => (r + g + b - 500) / 90, [58, 54, 72]), box[0], box[1]); q.ctx.globalAlpha = 1; return; }
            q.ctx.globalCompositeOperation = 'lighter';
            q.light(x, y, 95 * size, halo, 0.3 + wobble(t * 1.6, n) * 0.12);
            q.light(x, y, 26 * size, core, 0.4 + wobble(t * 4, n + 5) * 0.2);
            q.ctx.globalCompositeOperation = 'source-over';
        },
        /** flare: [x, y, reach, colour, smoke colour]: burns unevenly, drips sparks, smokes. */
        flare(q, name, [x, y, reach, color, soot], t) {
            for (let k = 0; soot && k < 8; k++) { const a = wrap1(t * 0.16 + k / 8); art.smoke(q.ctx, x + Math.sin(a * 5 + k * 2) * 12 * a + a * a * 26, y - 8 - a * 130, 9 + a * 38, Math.sin(Math.min(1, a * 1.3 + 0.08) * Math.PI) * 0.34, k, soot, k + t * 0.2); }
            const burn = 0.55 + wobble(t * 3.1, x) * 0.2 + hash(Math.floor(t * 14), x | 0, 52) * 0.2;
            q.ctx.globalCompositeOperation = 'lighter';
            q.light(x, y, reach, color, burn * 0.6); q.light(x, y, reach * 0.3, color, burn); q.light(x, y, 9, '#fff0d8', burn);
            q.ctx.globalCompositeOperation = 'source-over';
            for (let k = 0; k < 10; k++) { const a = wrap1(t * (0.8 + hash(k, 1, 53) * 0.5) + hash(k, 2, 53)); const vx = (hash(k, 3, 53) - 0.5) * 44, down = -26 + 160 * a; streak(q.ctx, x + vx * a, y - 26 * a + 80 * a * a, vx * 0.12, down * 0.12, 2, a < 0.4 ? '#ffe9c0' : color); }
        },
        /** tail: [x, y, reach, strength]: a rear lamp on a tired battery, pulsing with the engine. */
        tail(q, name, [x, y, r, force], t) {
            q.ctx.globalCompositeOperation = 'lighter';
            q.light(x, y, r, '#ff1a10', (0.34 + Math.sin(t * 2.4) * 0.24 + Math.sin(t * 19) * 0.03) * force);
            q.ctx.globalCompositeOperation = 'source-over';
        },
        /** ripple: [x, y, w, h, drops]: rings where the rain hits the puddles. They lie flat, so they are wide and low. */
        ripple(q, name, [x, y, w, h, drops], t) {
            const c = q.ctx;
            for (let k = 0; k < drops; k++) {
                const u = t * (0.7 + hash(k, 1, 48) * 0.5) + hash(k, 2, 48), n = Math.floor(u) & 63, a = u - Math.floor(u), near = hash(k, n, 50), px = x + hash(k, n, 49) * w, py = y + near * h, r = (3 + near * 6) * (0.3 + a * 1.5);
                c.globalAlpha = (1 - a) * (1 - a) * 0.42; c.strokeStyle = '#b9b2d6'; c.lineWidth = 0.9;
                c.beginPath(); c.ellipse(px, py, r, r * 0.32, 0, 0, TWO); c.stroke();
                if (a < 0.12) q.dot(px, py - 3, 1, 3, '#d8d4ee');
            }
            c.globalAlpha = 1;
        },
        /** lamp: [x, y, reach]: warm bulb that breathes. */
        lamp(q, name, [x, y, reach], t) {
            q.ctx.globalCompositeOperation = 'lighter';
            q.light(x, y, reach, '#ffe0a0', 0.13 + Math.sin(t * 1.3) * 0.04 + (Math.sin(t * 0.7) > 0.97 ? Math.sin(t * 60) * 0.06 : 0));
            q.ctx.globalCompositeOperation = 'source-over';
            for (let k = 0; k < 14; k++) { // dust in the light
                const a = wrap1(t * 0.03 * (1 + k % 3) + hash(k, 1, 44)), px = x + (hash(k, 2, 44) - 0.5) * (60 + a * 190) + Math.sin(t * 0.6 + k) * 12;
                q.ctx.globalAlpha = Math.sin(a * Math.PI) * 0.5; q.dot(px, y + 20 + a * 260, 2, 2, '#ffe9bb');
            }
            q.ctx.globalAlpha = 1;
        },
        /** drip: [x, y, floor]. */
        drip(q, name, [x, y, floor], t) {
            const u = wrap1(t * 0.42 + x * 0.013) * 2.4, fall = u * u * 900;
            if (y + fall < floor) { q.ctx.globalAlpha = 0.5; q.dot(x, y + fall, 1, 4 + u * 9, '#9fc4d6'); q.ctx.globalAlpha = 1; }
            else if (u < 1.15) { const k = (y + fall - floor) / 700; q.ctx.globalAlpha = Math.max(0, 0.7 - k); q.dot(x - 3 - k * 26, floor, 4 + k * 8, 2, '#a8d8ec'); q.dot(x + k * 26, floor, 4 + k * 8, 2, '#a8d8ec'); q.ctx.globalAlpha = 1; }
        },
        /** rain: [x, y, w, h, drops]. */
        rain(q, name, [x, y, w, h, drops], t) {
            for (let k = 0; k < drops; k++) { const a = wrap1(t * (1.1 + hash(k, 1, 45) * 0.7) + hash(k, 2, 45)); q.ctx.globalAlpha = 0.1 + hash(k, 3, 45) * 0.2; q.dot(x + hash(k, 4, 45) * w, y + a * (h - 26), 1, 12 + hash(k, 5, 45) * 14, '#b8b4d8'); }
            q.ctx.globalAlpha = 1;
        },
        /** smoke: [x, y, rise, size, colour, strength, lean]: a column that leans, tears and thins out. */
        smoke(q, name, [x, y, rise, size = 1, color = '#3a343c', force = 0.5, lean = 1], t) {
            for (let k = 0; k < 12; k++) { const a = wrap1(t * 0.07 + k / 12); art.smoke(q.ctx, x + Math.sin(a * 5 + k * 2) * 20 * a + a * a * 70 * size * lean, y - a * rise, (20 + a * 84) * size, Math.sin(Math.min(1, a * 1.25 + 0.06) * Math.PI) * force, k, color, k + t * 0.12 * (k & 1 ? 1 : -1)); }
        },
        /** steam: [x, y, dx, dy, colour]: a leak that hisses, stops for breath and hisses again. */
        steam(q, name, [x, y, dx, dy, color], t) {
            for (let k = 0; k < 11; k++) { const u = t * 0.55 + k / 11, a = wrap1(u), on = hash(Math.floor(u) >> 2, x | 0, 46) > 0.35 ? 1 : 0.25; art.smoke(q.ctx, x + dx * Math.sqrt(a) + Math.sin(k * 3 + t) * 7 * a, y + dy * Math.sqrt(a) - a * a * 46, 7 + a * 40, (1 - a) * Math.min(1, a * 8) * 0.42 * on, k, color, k); }
        },
        /** haze: [y, height, colour, strength]: what gathers under the ceiling and drifts through the room. */
        haze(q, name, [y, h, color, force], t) {
            for (let k = 0; k < 9; k++) { const a = wrap1(t * 0.006 * (1 + k % 3) + k / 9 + hash(k, 1, 47) * 0.1), r = 210 + hash(k, 2, 47) * 130; q.ctx.save(); q.ctx.translate(-r + a * (pictures.get(name).width + 2 * r), y + hash(k, 3, 47) * h); q.ctx.scale(1, 0.42); art.smoke(q.ctx, 0, 0, r, force * (0.7 + Math.sin(t * 0.3 + k * 2) * 0.3), k, color, k * 1.3); q.ctx.restore(); }
        },
        /** glow: [x, y, reach, colour, strength, rate]: light that swells and sinks: a furnace, a screen, a window. */
        glow(q, name, [x, y, r, color, force, rate = 1], t) {
            q.ctx.globalCompositeOperation = 'lighter';
            q.light(x, y, r, color, force * (0.55 + wobble(t * rate, x) * 0.6));
            q.ctx.globalCompositeOperation = 'source-over';
        },
        /** snow: [x, y, w, h, flakes]: slow, with a draught. dust: the same place seen through blown sand. */
        snow(q, name, [x, y, w, h, n], t) {
            for (let k = 0; k < n; k++) { const a = wrap1(t * (0.05 + hash(k, 1, 54) * 0.06) + hash(k, 2, 54)), far = hash(k, 3, 54); q.ctx.globalAlpha = Math.min(1, a * 8, (1 - a) * 8) * (0.25 + far * 0.5); q.dot(x + wrap1(hash(k, 4, 54) + Math.sin(t * 0.5 + k) * 0.02 - a * 0.1) * w, y + a * h, 1.5 + far * 2, 1.5 + far * 2, '#dfe6f0'); }
            q.ctx.globalAlpha = 1;
        },
        dust(q, name, [x, y, w, h, n, color], t) {
            for (let k = 0; k < n; k++) { const a = wrap1(t * (0.12 + hash(k, 1, 55) * 0.16) + hash(k, 2, 55)); q.ctx.globalAlpha = Math.sin(a * Math.PI) * (0.16 + hash(k, 3, 55) * 0.3); q.dot(x + w - a * w, y + hash(k, 4, 55) * h + Math.sin(t * 1.4 + k) * 5, 6 + hash(k, 5, 55) * 18, 1, color); }
            q.ctx.globalAlpha = 1;
            for (let k = 0; k < 5; k++) { const a = wrap1(t * 0.05 + k / 5); art.smoke(q.ctx, x + w - a * w, y + h * (0.7 + 0.2 * Math.sin(k * 3)), 30 + a * 50, Math.sin(a * Math.PI) * 0.2, k, color, k + t * 0.1); }
        },
        /** hang: [picture, x, y, px, py]: something heavy on a chain, turning and swaying a little under the hook at px, py. */
        hang(q, name, [pic, x, y, px, py], t) {
            const img = pictures.get(pic), c = q.ctx;
            if (!img) return;
            c.save(); c.translate(px, py); c.rotate(Math.sin(t * 0.9) * 0.009); c.scale(0.965 + Math.cos(t * 0.37) * 0.035, 1);
            c.drawImage(img, x - px, y - py); c.restore();
        },
        /** beam: [x, y, half width below, length, colour, strength]: smoke that shows only inside the lamp's cone. */
        beam(q, name, [x, y, w, h, color, force], t) {
            const b = memo('beam' + name, () => makeCanvas(128, 128)), g = b.getContext('2d');
            g.globalCompositeOperation = 'source-over'; g.clearRect(0, 0, 128, 128);
            for (let k = 0; k < 7; k++) { const a = wrap1(t * 0.03 + k / 7); art.smoke(g, 64 + Math.sin(k * 2.2 + t * 0.2) * 34, 140 - a * 150, 46, Math.sin(a * Math.PI) * 0.8, k, color, k); }
            g.globalCompositeOperation = 'destination-in';
            g.drawImage(memo('cone', () => { const c = makeCanvas(128, 128), m = c.getContext('2d'), i = m.createImageData(128, 128); for (let j = 0; j < 128; j++) for (let e = 0; e < 128; e++) { const wide = 0.2 + j / 128 * 0.8, v = Math.abs(e - 63.5) / 64 / wide; i.data[(j * 128 + e) * 4 + 3] = 255 * Math.max(0, 1 - v * v) * Math.min(1, j / 10) * Math.pow(1 - j / 128, 0.8); } m.putImageData(i, 0, 0); return c; }), 0, 0);
            q.ctx.globalCompositeOperation = 'lighter'; q.ctx.globalAlpha = force; q.ctx.drawImage(b, x - w, y, 2 * w, h); q.ctx.globalAlpha = 1; q.ctx.globalCompositeOperation = 'source-over';
        }
    };

    const LIFE = {
        title: {
            pool: [[395, 548, 120, 78], [560, 592, 330, 46]], flood: [[175, 245, 0], [293, 251, 1], [409, 257, 2]], tail: [[736, 465, 74, 0.8], [962, 463, 92, 1], [955, 628, 70, 0.6]],
            smoke: [[492, 520, 150, 0.8, '#6d6480', 0.34], [930, 500, 190, 0.9, '#5c5870', 0.3], [300, 445, 90, 0.6, '#6a5a8c', 0.3]], steam: [[748, 556, -46, 10, '#8a8094'], [1012, 408, -60, -44, '#77738a']],
            ripple: [[330, 480, 180, 140, 26], [540, 592, 420, 44, 22]], rain: [[0, 150, 1152, 490, 80]]
        },
        podium: {
            flood: [[304, 85, 0, 2.6, '#cfd6e8', '#ffffff'], [794, 88, 1, 2.6, '#cfd6e8', '#ffffff']], smoke: [[590, 395, 230, 1.1, '#6a6c74', 0.3]], flare: [[206, 326, 90, '#ff2430', '#6a3038'], [937, 314, 80, '#ff2430', '#6a3038'], [939, 396, 70, '#ff2430']],
            pool: [[760, 585, 120, 50], [270, 552, 130, 34], [500, 590, 90, 44]]
        },
        creator: {
            lamp: [[246, 104, 130]], smoke: [[300, 515, 150, 0.8, '#66666e', 0.24], [945, 515, 170, 0.9, '#66666e', 0.24]], pool: [[250, 582, 220, 52]], tail: [[898, 606, 54, 0.3]], drip: [[662, 150, 580], [896, 470, 590]]
        },
        finale: {
            smoke: [[498, 312, 210, 0.8, '#6e686c', 0.4, -2]], flare: [[502, 318, 70, '#ff7a20']], tail: [[70, 166, 60, 0.8]], pool: [[440, 508, 180, 84]]
        },
        versus: {
            pool: [[430, 520, 170, 110], [590, 560, 120, 76]], smoke: [[640, 500, 240, 1.1, '#7a828e', 0.34], [470, 490, 150, 0.8, '#6a6068', 0.24]], neon: [[672, 126, 36, 165, 'cold']], tail: [[444, 322, 46, 0.8]],
            sparks: [[1044, 604, -1, 634]], ripple: [[400, 500, 380, 130, 24]], drip: [[868, 240, 560], [298, 455, 520]]
        },
        lobby: {
            beam: [[505, 52, 120, 420, '#e6e2da', 0.3]], smoke: [[575, 535, 170, 0.9, '#8a868c', 0.32]], steam: [[470, 480, 90, 30, '#8d8990'], [980, 420, -50, -40, '#5c5868']], pool: [[630, 556, 64, 84], [826, 552, 140, 78]],
            neon: [[574, 256, 116, 52, 'green'], [836, 284, 150, 34, 'pink', 0.6]], ripple: [[330, 560, 640, 72, 26]], drip: [[660, 162, 590], [706, 284, 575], [862, 150, 600]]
        },
        results: {
            pool: [[470, 480, 110, 130], [830, 580, 70, 50]], smoke: [[590, 405, 210, 1, '#6a6670', 0.34]], steam: [[1000, 520, -70, -40, '#77717c']], lamp: [[94, 228, 110]], neon: [[1080, 212, 72, 240, 'pink', 0.6]],
            ripple: [[400, 480, 420, 140, 26]], rain: [[380, 90, 600, 400, 44]], drip: [[380, 96, 560], [478, 164, 540], [914, 104, 600]]
        },
        garage0: { pool: [[620, 555, 116, 72]], haze: [[70, 90, '#4a3f3c', 0.34], [430, 80, '#3a3234', 0.13]], smoke: [[672, 322, 290, 1.15, '#463c40', 0.8]], beam: [[330, 150, 190, 420, '#ffdca0', 0.3]], fire: [[638, 304, 72, 84]], sparks: [[1258, 372, -1, 560]], lamp: [[330, 146, 170]] },
        garage1: {
            haze: [[120, 70, '#3c3f48', 0.34], [400, 60, '#34353c', 0.16]], beam: [[252, 138, 150, 330, '#dfe6f0', 0.3]], rain: [[92, 110, 470, 330, 46]], smoke: [[470, 486, 150, 0.9, '#55555c', 0.4]], glow: [[436, 328, 74, '#ff5a1a', 0.7, 3], [880, 370, 150, '#ff8a3a', 0.16, 2]],
            steam: [[682, 482, -80, -34, '#77747a'], [800, 508, 60, -30, '#77747a']], neon: [[544, 340, 28, 58, 'green', 0.5]], lamp: [[966, 278, 120]], pool: [[420, 490, 210, 110], [800, 574, 190, 50]], drip: [[660, 104, 470], [150, 190, 600]]
        },
        garage4: {
            haze: [[130, 60, '#34363e', 0.32], [420, 60, '#38304a', 0.14]], beam: [[325, 142, 170, 360, '#eef0dc', 0.3]], smoke: [[790, 260, 190, 0.8, '#58406a', 0.45], [482, 424, 90, 0.5, '#5a5a62', 0.4]], flare: [[806, 386, 46, '#d9a0ff']], glow: [[830, 350, 190, '#9a30ff', 0.2, 1.4]],
            pool: [[690, 556, 260, 70], [170, 580, 220, 44]], lamp: [[1046, 238, 120]], drip: [[660, 130, 540], [575, 130, 470]]
        },
        garage5: { // a railway arch: rain on the street outside
            haze: [[130, 60, '#333a48', 0.2]], beam: [[532, 70, 150, 330, '#e8ecf0', 0.2]], rain: [[380, 236, 278, 200, 46]], lamp: [[868, 204, 150]], glow: [[430, 312, 40, '#ffb050', 0.5, 0.7], [551, 322, 26, '#ffb050', 0.45, 0.9], [868, 204, 120, '#ffb060', 0.2, 0.5]],
            pool: [[520, 500, 260, 90], [560, 580, 190, 44]], smoke: [[950, 380, 60, 0.4, '#77757a', 0.3]], drip: [[700, 150, 560], [330, 130, 520]]
        },
        garage6: { // service camp in the forest: fog between the trees, one lamp under the tent roof
            haze: [[250, 70, '#3c4c66', 0.3], [330, 60, '#33415a', 0.22]], beam: [[869, 246, 130, 260, '#ffd9a0', 0.24]], lamp: [[869, 236, 150]], glow: [[271, 291, 44, '#ffe0a0', 0.5, 0.6], [869, 236, 120, '#ffb060', 0.22, 0.5]],
            pool: [[330, 590, 120, 34], [830, 570, 200, 50]], smoke: [[300, 380, 170, 0.25, '#55637a', 0.24]]
        },
        garage7: {
            haze: [[140, 60, '#3a3c44', 0.3], [420, 60, '#3c3e46', 0.18]], beam: [[276, 134, 160, 320, '#f0f2e8', 0.3]], smoke: [[790, 150, 130, 0.9, '#77757a', 0.5]], steam: [[655, 478, -190, -70, '#8a888e'], [560, 420, -120, -90, '#77757a']], lamp: [[70, 210, 100], [1068, 230, 100]],
            glow: [[1002, 420, 70, '#ff2418', 0.6, 3], [829, 188, 40, '#ffc070', 0.3, 1]], pool: [[820, 552, 210, 74]], snow: [[100, 110, 780, 360, 44]], drip: [[661, 158, 560], [577, 146, 500]]
        },
        garage8: {
            haze: [[150, 60, '#2c3448', 0.24], [440, 60, '#38343a', 0.14]], beam: [[340, 134, 150, 290, '#eef2ff', 0.24]], smoke: [[690, 488, 170, 0.8, '#5c5552', 0.42]], lamp: [[928, 294, 110]], glow: [[1008, 350, 90, '#30ff80', 0.4, 5], [1113, 231, 60, '#ff2418', 0.7, 2.4], [648, 296, 34, '#ffe0b0', 0.4, 2]],
            snow: [[76, 110, 500, 290, 34]], pool: [[590, 558, 250, 74], [170, 520, 180, 60]], drip: [[1018, 210, 600]]
        },
        garage9: {
            haze: [[120, 60, '#40383a', 0.3], [420, 60, '#4a3634', 0.16]], beam: [[339, 138, 160, 320, '#ffe8c4', 0.3]], smoke: [[478, 336, 210, 0.8, '#4c4648', 0.45]], lamp: [[1081, 240, 100]], neon: [[50, 134, 32, 88, 'pink', 0.5]], glow: [[850, 350, 240, '#ff7a30', 0.2, 0.4], [520, 343, 24, '#ffd080', 0.4, 3], [556, 368, 20, '#ffd080', 0.4, 2]],
            dust: [[560, 390, 440, 80, 34, '#d08a58']], pool: [[640, 500, 300, 96], [540, 520, 60, 80]]
        },
        garage2: {
            haze: [[120, 60, '#34343e', 0.3], [420, 60, '#2e3c3c', 0.13]], beam: [[212, 158, 150, 310, '#ffe6c4', 0.28]], smoke: [[372, 440, 180, 0.8, '#5c6662', 0.45], [470, 446, 120, 0.6, '#505c58', 0.4]], hang: [['hang_engine', 596, 50, 661, 46]],
            pool: [[410, 500, 136, 106], [840, 548, 190, 70], [640, 536, 100, 70]], neon: [[408, 224, 134, 132, 'green', 0.6], [764, 64, 172, 70, 'pink', 0.5], [750, 112, 264, 88, 'cold', 0.4]], lamp: [[719, 288, 60], [94, 206, 40]],
            rain: [[790, 200, 256, 200, 40], [140, 0, 880, 520, 16]], ripple: [[800, 400, 230, 70, 10], [560, 520, 380, 90, 8]], drip: [[582, 150, 520], [380, 120, 540]]
        },
        garage3: { haze: [[66, 90, '#4c4250', 0.36], [440, 80, '#43304a', 0.13]], beam: [[330, 150, 190, 420, '#ffe0b0', 0.3]], steam: [[612, 176, 60, 34, '#8f8a98']], pool: [[748, 606, 108, 88], [560, 590, 160, 40]], neon: [[762, 118, 112, 190, 'pink']], sparks: [[1258, 372, -1, 560]], lamp: [[330, 146, 170]], drip: [[461, 104, 520], [683, 182, 540]] }
    };

    function enliven(name, ctx, t, W, calm) {
        const at0 = lie(name, W), s = at0.k * RTG.HD;
        ctx.save();
        ctx.translate(at0.x, at0.y);
        ctx.scale(at0.k, at0.k);
        ctx.imageSmoothingEnabled = true;
        const fine = (v) => Math.round(v * s) / s;
        const q = {
            ctx,
            dot(x, y, w, h, c) { ctx.fillStyle = c; ctx.fillRect(fine(x), fine(y), Math.max(1, Math.round(w * s)) / s, Math.max(1, Math.round(h * s)) / s); },
            light(x, y, r, c, a) { if (a <= 0) return; ctx.globalAlpha = Math.min(1, a); ctx.drawImage(softLight(c), x - r, y - r, 2 * r, 2 * r); ctx.globalAlpha = 1; }
        };
        for (const kind of Object.keys(LIFE[name] || {})) if (!calm || kind === 'hang') for (const at of LIFE[name][kind]) ALIVE[kind](q, name, at, calm ? 0 : t); // what hangs is there in calm pictures too
        ctx.restore();
    }


    // ------------------------------------------------------------------ handing out scenes

    // Full-screen pictures are large, so only the last few are kept.
    const scenes = new Map(), SCENES_MAX = 4;
    const FALLBACK = [[/^garage/, 'garage3'], [/^(lobby|finale|podium)/, 'podium'], [/^(versus|creator)/, 'results'], [/^map/, 'map'], [/^press/, 'results']];

    art.background = (name, width) => {
        const W = Math.max(160, Math.round(width || 320));
        const near = FALLBACK.find((f) => f[0].test(name)), known = BACKS[name] || pictures.has(name) ? name : near ? near[1] : 'results';
        const id = known === 'garage' ? 'garage3' : known, key = id + W + '/' + RTG.HD;
        let img = scenes.get(key);
        scenes.delete(key); // put back below as the most recent
        if (!img) img = painted(id, W);
        if (!img) {
            const b = new Buf(W, 256);
            b.d.fill(0);
            (BACKS[id] || BACKS.results)(b, W);
            img = b.canvas();
        }
        if (scenes.size >= SCENES_MAX) scenes.delete(scenes.keys().next().value);
        scenes.set(key, img);
        return img;
    };

    /** Nothing heavy: glyph tables now, everything else on first use. */
    art.init = () => {
        if (!glyphs.ready) buildGlyphs();
    };

    // ------------------------------------------------------------------ magazines and sponsors (data in press.js)

    /** Big letters straight into a pixel buffer. fill(row) gives the colour of each row, 0..10 at 1x. */
    function writeBig(b, str, x, y, fill, twice, ink) {
        const k = twice ? 2 : 1, t = new Buf(art.textWidth(str, { font: 'big' }) * k + 6, 20 * k);
        let px = 2;
        for (const ch of str) {
            if (ch === ' ') { px += SPACE.big * k; continue; }
            const small = glyphOf('big', ch), g = twice ? twiceAsBig(small) : small;
            g.rows.forEach((row, j) => row.forEach((on, i) => { if (on) t.set(px + i, 4 * k + g.top + j, fill((j + g.top) / k)); }));
            px += (small.w + GAP.big) * k;
        }
        if (ink >= 0) t.outline(ink, true);
        b.blit(t, x - 2, y - 4 * k);
    }

    /** Largest masthead that fits: double size, one line, two lines, small letters. Returns the height used. */
    function masthead(b, name, x, y, w, fill, ink = -1, align = 'center') {
        const wide = (s, k = 1) => art.textWidth(s, { font: 'big' }) * k, put = (s, py, k) => writeBig(b, s, Math.round(align === 'center' ? x + (w - wide(s, k)) / 2 : x), py, fill, k === 2, ink);
        if (wide(name, 2) <= w) { put(name, y, 2); return 22; }
        if (wide(name) <= w) { put(name, y + 3, 1); return 17; }
        const words = name.split(' ');
        for (let cut = Math.ceil(words.length / 2); cut > 0; cut--) {
            const a = words.slice(0, cut).join(' '), c = words.slice(cut).join(' ');
            if (c && wide(a) <= w && wide(c) <= w) { put(a, y, 1); put(c, y + 13, 1); return 25; }
        }
        // Long names: first word large, the rest small below it.
        if (words.length > 1 && wide(words[0]) <= w) {
            put(words[0], y, 1);
            write(b, clipped(words.slice(1).join(' '), w), x + (w >> 1), y + 15, fill(4), true);
            return 24;
        }
        write(b, clipped(name, w), x + (w >> 1), y + 6, fill(4), true);
        return 17;
    }

    /** Shortened to fit: at a sentence or comma if there is one, else at a whole word with dots. */
    function clipped(str, w) {
        const fits = (v) => art.textWidth(v) <= w;
        if (fits(str)) return str;
        for (let k = str.length - 1; k > 5; k--) if (/[.,!?:;]/.test(str[k]) && fits(str.slice(0, k + 1))) return str.slice(0, /[,:;]/.test(str[k]) ? k : k + 1);
        for (let k = str.lastIndexOf(' '); k > 0; k = str.lastIndexOf(' ', k - 1)) if (fits(str.slice(0, k) + '...')) return str.slice(0, k) + '...';
        while (str && !fits(str)) str = str.slice(0, -1);
        return str;
    }

    const byId = (list, id) => (Array.isArray(list) ? list : []).find((x) => x && x.id === id) || null;
    const seedOf = (id) => { let h = 7; for (const ch of String(id)) h = (h * 31 + ch.charCodeAt(0)) % 9973; return h; };
    const COVER_W = 120, COVER_H = 150;

    // Each paints paper, masthead and furniture and returns where photo and headline go.
    const COVERS = {
        newsletter(b, m, f) { // typed, copied, stapled
            b.plot(0, 0, COVER_W, COVER_H, (x, y) => pick(ramp('#887 #bba #ddc #eed #ffe'), 0.72 + fieldAt(f.big, x * 2, y * 2) * 0.3 - (x < 5 ? (5 - x) * 0.09 : 0) - (hash(x, y, 91) > 0.985 ? 0.5 : 0), x, y, 0.6));
            const ink = 0x333333;
            b.rect(8, 7, 104, 1, ink); b.rect(8, 9, 104, 1, ink);
            const h = masthead(b, m.name, 8, 13, 104, () => ink);
            write(b, clipped(m.tagline, 104), 60, 15 + h, 0x555555, true);
            b.rect(8, 25 + h, 104, 1, ink);
            for (const y of [36, 108]) { b.rect(1, y, 2, 10, 0x99aabb); b.rect(1, y, 1, 10, 0xeeeeff); b.rect(3, y + 1, 1, 10, 0x888877); } // staples
            for (let k = 0; k < 90; k++) { const a = k / 90 * TWO; if (hash(k, 2, 92) > 0.25) b.set(Math.round(100 + Math.cos(a) * 13), Math.round(139 + Math.sin(a) * 9), 0xbb9966); } // coffee was served
            return { photo: [14, 29 + h, 92, 104 - 29 - h], head: [8, 109, 104, 28], ink: '#222222', tint: ramp('#444 #777 #aaa #ccc'), foot: ['PLEASE RECYCLE', 0x666655] };
        },
        paper(b, m, f) { // local daily: columns, rules, weather
            b.plot(0, 0, COVER_W, COVER_H, (x, y) => pick(ramp('#998 #ccb #ddc #eed'), 0.7 + fieldAt(f.mid, x, y) * 0.2 - (Math.abs(y - 75) < 1 ? 0.25 : 0), x, y, 0.8));
            const h = masthead(b, m.name, 4, 4, 112, () => 0x111122);
            b.rect(4, 7 + h, 112, 1, INK); b.rect(4, 17 + h, 112, 1, INK);
            write(b, clipped(m.tagline, 108), 60, 9 + h, 0x444444, true);
            for (let col = 0; col < 4; col++) for (let k = 0; k < 5; k++) b.rect(5 + col * 28, 137 + k * 2, k === 4 ? 14 : 24, 1, 0x888877); // the rest of the news
            return { photo: [5, 21 + h, 110, 104 - 21 - h], head: [4, 107, 112, 28], ink: '#111122', tint: ramp('#334 #667 #99a #ccc') };
        },
        club(b, m, f) { // two inks on cheap paper
            const c = m.main;
            b.plot(0, 0, COVER_W, COVER_H, (x, y) => pick(ramp('#cb9 #edb #fec'), 0.7 + fieldAt(f.mid, x, y) * 0.3, x, y, 0.8));
            b.plot(0, 0, COVER_W, 32, (x, y) => (x + 2 * y) % 7 === 0 ? mix(c, 0xffeecc, 0.15) : c);
            masthead(b, m.name, 5, 4, 110, () => 0xffeecc, INK);
            for (let x = 0; x < COVER_W; x += 4) for (let k = 0; k < 2; k++) b.rect(x, 32 + k * 4, 4, 4, (x / 4 + k) & 1 ? INK : 0xffeecc);
            b.rect(0, 140, COVER_W, 10, INK); write(b, clipped(m.tagline, 112), 60, 142, 0xffeecc, true);
            return { photo: [6, 44, 108, 62], head: [6, 110, 108, 28], ink: '#111122', tint: [INK, mix(c, INK, 0.4), c, mix(c, 0xffeecc, 0.6)] };
        },
        tabloid(b, m) { // shouts
            const c = m.main, c2 = m.second;
            b.rect(0, 0, COVER_W, COVER_H, c2);
            b.plot(0, 0, COVER_W, COVER_H, (x, y) => Math.floor((Math.atan2(y - 75, x - 60) + 4) * 7) & 1 ? mix(c2, 0xffffff, 0.35) : -1);
            b.poly([[3, 5], [117, 2], [115, 31], [5, 34]], c);
            masthead(b, m.name, 8, 6, 104, () => 0xffffff, INK);
            b.rect(0, 139, COVER_W, 11, c); write(b, clipped(m.tagline, 112), 60, 141, 0xffffff, true);
            b.rect(5, 109, 110, 28, 0x111122);
            return { photo: [5, 37, 110, 70], head: [7, 110, 106, 27], ink: '#ffee66', tint: [mix(c, INK, 0.7), mix(c, INK, 0.3), c, c2], burst: [104, 97, c2, c, '$2'] };
        },
        tech(b, m) { // blueprint for people who own a torque wrench
            b.plot(0, 0, COVER_W, COVER_H, (x, y) => x % 20 === 10 || y % 20 === 10 ? 0x3366aa : x % 5 === 0 || y % 5 === 0 ? 0x224488 : 0x113377);
            b.rect(5, 5, 110, 28, 0x001133); masthead(b, m.name, 7, 7, 106, (j) => j < 5 ? 0xffffff : 0x99ddff);
            write(b, clipped(m.tagline, 110), 60, 36, 0x99ddff, true);
            for (const [x, y, r, n] of [[14, 140, 12, 9], [108, 143, 9, 7]]) b.plot(x - r, y - r, r * 2, r * 2, (i, j) => { const d = Math.hypot(i + 0.5 - x, j + 0.5 - y); return d < (Math.cos(Math.atan2(j - y, i - x) * n) > 0 ? r : r - 3) && d > r * 0.45 ? 0x4477bb : -1; });
            b.rect(5, 109, 110, 28, 0x001133);
            return { photo: [7, 46, 106, 60], head: [7, 110, 106, 27], ink: '#ffffff', tint: ramp('#013 #136 #25a #59d'), frame: 0x99ddff };
        },
        glossy(b, m, f) { // full-page picture with chrome letters
            const r = paintRamp(...shadesOf(m.main));
            b.plot(0, 0, COVER_W, COVER_H, (x, y) => pick(r, 0.62 - y / 230 + ((x + y * 2) % 150 < 26 ? 0.12 : 0) + fieldAt(f.big, x, y) * 0.12, x, y, 1));
            veil(b, 0, 98, COVER_W, 52, 0x000011, (x, y) => Math.min(0.85, (y - 98) / 18));
            const metal = ramp(FILLS.chrome);
            masthead(b, m.name, 5, 5, 110, (j) => metal[Math.max(0, Math.min(10, Math.round(j)))], 0x000011);
            write(b, clipped(m.tagline, 110), 61, 33, 0x000011, true); write(b, clipped(m.tagline, 110), 60, 32, 0xffffff, true);
            barcode(b, 95, 138);
            return { photo: [0, 43, 120, 64], head: [6, 109, 108, 28], ink: '#ffffff', tint: null };
        },
        world(b, m) { // black and gold, thick paper, sold by the kilo
            const gold = ramp(FILLS.gold);
            b.plot(0, 0, COVER_W, COVER_H, (x, y) => { const e = Math.min(x, y, 119 - x, 149 - y); return e < 2 ? pick(R.gold, 0.9 - (x + y) / 330 + ((x + y) % 60 < 9 ? 0.25 : 0), x, y, 0.6) : e === 3 ? 0x664411 : pick(ramp('#000 #001 #112 #223'), 0.35 + ((x - y + 300) % 170 < 40 ? 0.2 : 0), x, y, 1); });
            masthead(b, m.name, 6, 7, 108, (j) => gold[Math.max(0, Math.min(10, Math.round(j)))], 0x221100);
            b.rect(12, 34, 96, 1, 0xcc9933); write(b, clipped(m.tagline, 106), 60, 37, 0xffdd88, true);
            barcode(b, 94, 137);
            return { photo: [6, 47, 108, 60], head: [6, 109, 108, 27], ink: '#ffee99', tint: ramp('#101 #324 #757 #c98'), frame: 0xcc9933 };
        }
    };
    const COVER_WORDS = [['newsletter', /parish|newsletter|photocop|staple|typed|church/], ['paper', /paper|local|gazette|daily|print|broadsheet/], ['tabloid', /tabloid|loud|gossip|pop|comic|fan/],
        ['tech', /tech|blue|engineer|workshop|manual|grid/], ['world', /world|gold|black|luxury|premium|prestige|foil/], ['glossy', /gloss|photo|modern|chrome|shiny|sleek/], ['club', /club|zine|cheap|retro|dirt|two/]];
    const COVER_BY_CLASS = ['newsletter', 'paper', 'club', 'club', 'tabloid', 'tech', 'glossy', 'glossy', 'glossy', 'world'];

    function barcode(b, x, y) { b.rect(x, y, 20, 9, 0xffffff); for (let k = 1; k < 19; k++) if (hash(k, 3, 93) > 0.45) b.rect(x + k, y + 1, 1, 7, 0x000000); }

    const shadesOf = (c) => { const s = (v) => '#' + (v + 0x1000000).toString(16).slice(1); return [s(c), s(mix(c, 0x000011, 0.6)), s(mix(c, 0xffffff, 0.55))]; };

    /** Every colour-looking string found in a style or logo description, in order. */
    function colorsIn(o) {
        const out = [], look = (v) => {
            if (typeof v === 'string') { if (/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(v)) out.push(hex(v)); } else if (v && typeof v === 'object') Object.values(v).forEach(look);
        };
        look(o);
        return out;
    }

    /**
     * Magazine cover, 120x150. The canvas carries two extra fields for the caller: photo {x, y, w, h}, a toned backdrop to put a
     * face or car on, and headline {x, y, w, h, color}, room for three lines of small text.
     */
    art.magazine = (magazineId) => memo('magazine' + magazineId + (byId(RTG.MAGAZINES, magazineId) ? '' : '?'), () => {
        const m = byId(RTG.MAGAZINES, magazineId) || {}, seed = seedOf(magazineId), style = m.style, own = colorsIn(style);
        const words = (typeof style === 'string' ? style : style ? JSON.stringify(style) : '').toLowerCase();
        const named = style && [style, style.kind, style.type, style.look, style.layout, style.paper].find((k) => Object.keys(COVERS).includes(k));
        const hit = COVER_WORDS.find((w) => w[1].test(words));
        const kind = named || (hit ? hit[0] : m.id ? COVER_BY_CLASS[Math.max(0, Math.min(9, m.minClass | 0))] : 'club');
        const house = [0xcc2222, 0x2255bb, 0x228844, 0xdd6611, 0x772299, 0x117788][seed % 6];
        const vivid = own.filter((c) => Math.max(c >> 16, c >> 8 & 255, c & 255) - Math.min(c >> 16, c >> 8 & 255, c & 255) > 60);
        const b = new Buf(COVER_W, COVER_H), f = noiseFields();
        const spec = { name: String(m.name || 'RACE WEEKLY').toUpperCase(), tagline: String(m.tagline || 'NEWS FROM THE TRACK').toUpperCase(), main: vivid[0] === undefined ? house : vivid[0], second: vivid[1] === undefined ? 0xffcc22 : vivid[1] };
        const o = COVERS[kind](b, spec, f), [px, py, pw, ph] = o.photo;
        // Photo backdrop in the printing technique of the paper: an out-of-focus grandstand and track.
        if (o.tint) {
            b.plot(px, py, pw, ph, (x, y) => { const t = (y - py) / ph; return pick(o.tint, t > 0.72 ? 0.62 - (t - 0.72) + fieldAt(f.mid, x, y * 3) * 0.2 : t > 0.36 ? 0.3 + (hash(x / 3 | 0, y / 3 | 0, 94) - 0.5) * 0.3 : 0.85 - t * 0.7 + fieldAt(f.big, x, y * 2) * 0.3, x, y, 1); });
            const e = o.frame || INK;
            b.rect(px - 1, py - 1, pw + 2, 1, e); b.rect(px - 1, py + ph, pw + 2, 1, e); b.rect(px - 1, py, 1, ph, e); b.rect(px + pw, py, 1, ph, e);
        }
        if (o.burst) { const [x, y, fill, ink, label] = o.burst; b.plot(x - 12, y - 12, 24, 24, (i, j) => Math.hypot(i + 0.5 - x, j + 0.5 - y) < 9.6 + Math.sin(Math.atan2(j - y, i - x) * 11) * 1.6 ? fill : -1); write(b, label, x + 1, y - 3, ink, true); }
        if (o.foot) write(b, o.foot[0], 8, 140, o.foot[1]);
        for (let y = 0; y < COVER_H; y++) { b.set(119, y, mix(b.get(119, y), 0x000011, 0.5)); b.set(0, y, mix(b.get(0, y), 0xffffff, 0.3)); } // edge of the pages
        const c = b.canvas(), [hx, hy, hw, hh] = o.head;
        c.photo = { x: px, y: py, w: pw, h: ph };
        c.headline = { x: hx, y: hy, w: hw, h: hh, color: o.ink };
        return c;
    });

    // --- sponsors

    // Small marks, about 11x10: x = main colour, o = accent.
    const MARKS = {
        bun: [/bun|bak|bread|cake|pastr|dough|waffle|pancake/, ['...xxxxx...', '..xxxoxxx..', '.xxoxxxoxx.', 'xxxxxoxxxxx', 'xoxxoooxxox', 'xxoxxoxxoxx', '.xxxxxxxxx.', '..xxxxxxx..']],
        cup: [/coffee|cafe|tea|brew|drink|soda|juice|milk|cola|fizz/, ['..o..o.....', '...o..o....', '..o..o.....', 'xxxxxxxx...', 'xxxxxxxxxx.', 'xxxxxxxx.x.', 'xxxxxxxxxx.', '.xxxxxx....', 'oooooooo...']],
        drop: [/oil|fuel|petrol|lube|drop|water|wash|paint|gas/, ['....x.....', '....xx....', '...xxxx...', '..xxxxxx..', '.xoxxxxxx.', '.xoxxxxxx.', '.xooxxxxx.', '..xxxxxx..', '...xxxx...']],
        tyre: [/tyre|tire|wheel|rubber|grip|round|circle/, ['...xxxxx...', '.xxxxxxxxx.', '.xxx...xxx.', 'xxx.ooo.xxx', 'xx.ooooo.xx', 'xxx.ooo.xxx', '.xxx...xxx.', '.xxxxxxxxx.', '...xxxxx...']],
        // a spark plug, never a jagged bolt: that can be misread as a rune
        bolt: [/bolt|spark|electr|batter|volt|lightning|power|energy/, ['...xx...', '..xxxx..', '...xx...', '..xxxx..', 'xxxxxxxx', 'oooooooo', '..xxxx..', '...xx.x.', '....xxx.']],
        tool: [/tool|wrench|spanner|hardware|garage|repair|nut|screw|weld|gear|cog/, ['.x.....xx..', 'xx....xx...', 'xx...xxx..x', '.xxxxxxxxxx', '..xxxxxxxx.', '.xxxo......', 'xxxo.......', 'xxo........']],
        fish: [/fish|herring|salmon|sea|wave|boat|cod/, ['....xxxx...', 'x.xxxxxxxx.', 'xxxxxxxxoxx', 'xxxxxxxxxxx', 'xxxxxxxxxx.', 'x.xxxxxxx..', '....xxx....']],
        peak: [/mount|alp|peak|snow|ice|ski|summit|triangle|glacier|frost/, ['.....o.....', '....ooo....', '...oooo....', '...xxxxx.o.', '..xxxxxxooo', '.xxxxxxxxxx', 'xxxxxxxxxxx', 'xxxxxxxxxxx']],
        sun: [/sun|desert|solar|dune|travel|holiday|sand/, ['.....x.....', '.x...x...x.', '...xxxxx...', '..xxxxxxx..', 'xx.xxxxx.xx', 'ooooooooooo', '..ooooooo..', 'ooooooooooo']],
        leaf: [/farm|field|leaf|seed|feed|garden|tractor|hay|potato|green|egg/, ['......xxxx', '...xxxxxxx', '..xxxxxoxx', '.xxxxxoxxx', '.xxxxoxxx.', '.xxxoxxx..', '..xoxxx...', '.oo.......', 'oo........']],
        horn: [/moose|elk|antler|goat|cow|cheese|dairy|camel|bull/, ['x.x.....x.x', 'x.xx...xx.x', 'xxxx...xxxx', '.xxxxxxxxx.', '...xoxox...', '...xxxxx...', '....xxx....', '....ooo....']],
        star: [/star|glory|sport|champ/, ['....x....', '....x....', '...xxx...', 'xxxxxxxxx', '.xxxxxxx.', '..xxoxx..', '..xxxxx..', '.xx...xx.', '.x.....x.']],
        wave: [/bank|insur|phone|tele|radio|net|signal|audio|loan|money/, ['..........o', '.......xx.o', '.......xx.o', '....xx.xx.o', '....xx.xx.o', '.xx.xx.xx.o', '.xx.xx.xx.o', '.xx.xx.xx.o']],
        wing: [/wing|bird|air|jet|flight|aero|hawk|goose|duck/, ['xxxxxx.....', '.xxxxxxxx..', '..xxxxxxxxx', '....xxxxxxo', '......xxxoo', '....xxxxx..', '...xxx.....']]
    };
    const FACES = {
        box: () => true,
        pill: (x, y, w, h) => { const r = h / 2, dx = Math.max(r - x - 0.5, x + 0.5 - (w - r), 0); return Math.hypot(dx, y + 0.5 - r) <= r; },
        oval: (x, y, w, h) => Math.hypot((x + 0.5 - w / 2) / (w / 2), (y + 0.5 - h / 2) / (h / 2)) < 1.12,
        slant: (x, y, w, h) => x >= (h - 1 - y) * 0.35 && x < w - y * 0.35,
        shield: (x, y, w, h) => y < h * 0.6 || Math.abs(x + 0.5 - w / 2) < w / 2 - Math.pow(y - h * 0.6, 1.5) * 0.7,
        hex: (x, y, w, h) => Math.min(x, w - 1 - x) >= Math.abs(y + 0.5 - h / 2) - h * 0.2,
        flag: (x, y, w, h) => x < w - 1 - (h / 2 - Math.abs(y + 0.5 - h / 2)) * 0.5
    };
    const FACE_WORDS = [['pill', /pill|round|capsule|circle/], ['oval', /oval|ellipse/], ['slant', /slant|stripe|dash|speed|bolt|arrow|chevron/], ['shield', /shield|crest|badge/], ['hex', /hex|diamond|nut|octagon/], ['flag', /flag|banner|ribbon/], ['box', /box|square|rect|block|plate|bar/]];
    const light = (c) => (c >> 16) * 0.3 + (c >> 8 & 255) * 0.59 + (c & 255) * 0.11;

    /** Everything about how a sponsor looks, worked out once from loose data. */
    const brandOf = (id) => {
        const s = byId(RTG.SPONSORS, id) || {}, seed = seedOf(id), logo = s.logo || {}, own = colorsIn(logo.colors || logo), shape = String(logo.shape || '').toLowerCase();
        const about = (shape + ' ' + String(s.name || '') + ' ' + String(s.slogan || '')).toLowerCase(), kinds = Object.keys(MARKS);
        const given = String(logo.mark || '').toLowerCase(), mark = kinds.includes(given) ? given : kinds.find((k) => given && MARKS[k][0].test(given)) || kinds.includes(shape) ? shape : kinds.find((k) => MARKS[k][0].test(shape)) || kinds.find((k) => MARKS[k][0].test(String(s.name || '').toLowerCase())) || kinds.find((k) => MARKS[k][0].test(about)) || 'star';
        const names = Object.keys(FACES), said = names.includes(shape) ? [shape] : FACE_WORDS.find((w) => w[1].test(shape));
        const back = own[0] === undefined ? [0x224488, 0x883322, 0x226644, 0x664488][seed % 4] : own[0];
        // The lettering must stand off from its own plate, whatever colours were chosen.
        const far = (c) => c !== undefined && Math.abs(light(c) - light(back)) > 85;
        const ink = own.slice(1).find(far), front = ink === undefined ? light(back) > 130 ? INK : 0xffffff : ink;
        const third = own.slice(1).find((c) => c !== front && Math.abs(light(c) - light(back)) > 40);
        return { name: String(s.name || 'SPONSOR').toUpperCase(), mark, face: said ? said[0] : names[seed % names.length], back, front, accent: third === undefined ? front : third };
    };

    function drawBrand(k, w, h) {
        const b = new Buf(w, h), face = FACES[k.face], rows = MARKS[k.mark][1], mw = Math.max(...rows.map((r) => r.length)), rmp = [mix(k.back, 0x000011, 0.35), k.back, k.back, mix(k.back, 0xffffff, 0.28)];
        const W = w - 2, H = h - 2, inFace = (x, y) => x >= 0 && y >= 0 && x < W && y < H && face(x, y, W, H);
        b.plot(1, 1, W, H, (x, y) => {
            const i = x - 1, j = y - 1;
            if (!inFace(i, j)) return -1;
            // A pale rim keeps dark logos visible on dark panels; the ink line outside does the same on pale cars.
            return !inFace(i - 1, j) || !inFace(i + 1, j) || !inFace(i, j - 1) || !inFace(i, j + 1) ? mix(k.back, 0xffffff, 0.68) : pick(rmp, 0.95 - j / H * 0.8, i, j, 0.4);
        });
        b.outline(INK);
        // As much of the name as there is room for: its first word, else the mark alone. Never initials: two letters can mean something else.
        const pad = k.face === 'box' || k.face === 'flag' ? 4 : 6, room = w - pad * 2 - mw - 1, words = k.name.replace(/[^A-Z0-9\u00c5\u00c4\u00d6 ]/g, '').split(' ').filter((v) => v && !['THE', 'AND', 'OF'].includes(v));
        const label = words[0] && art.textWidth(words[0]) <= room ? words[0] : '';
        const total = mw + (label ? art.textWidth(label) + 2 : 0), x0 = Math.round((w - total) / 2), y0 = Math.round((h - rows.length) / 2);
        stamp(b, x0, y0, rows, { x: k.front, o: k.accent });
        if (label) write(b, label, x0 + mw + 2, (h - 7) >> 1, k.front);
        return b;
    }

    /** An old enamel sign: the plate in the sponsor's colour inside its own metal rim, a stencilled mark, the name by brush. */
    function enamel(k) {
        const names = ['box', 'pill', 'oval', 'slant', 'shield', 'hex', 'flag'], n = k.face === 'box' && k.name.length & 1 ? 7 : names.indexOf(k.face), at = [(n & 1) * 320, (n >> 1) * 128, 320, 128, 40, 16];
        const out = cutOut('i_signs', ...at), hd = out.hd, w = out.width, h = out.height, ctx = out.getContext('2d'), css = (c) => '#' + (c & 0xffffff).toString(16).padStart(6, '0'), rgb = (c) => [c >> 16 & 255, c >> 8 & 255, c & 255];
        const face = makeCanvas(w, h), f = face.getContext('2d'), rim = n === 6 ? 0.9 : 0.93;
        f.drawImage(out, 0, 0); // the coat of colour stops short of the rim
        f.globalCompositeOperation = 'multiply'; f.fillStyle = css(mix(k.back, 0xffffff, 0.1)); f.fillRect(0, 0, w, h);
        f.globalCompositeOperation = 'destination-in'; f.drawImage(cutOut('i_signs', ...at), w * (1 - rim) / 2, h * 0.1, w * rim, h * 0.8);
        ctx.drawImage(face, 0, 0);
        // The first word of the name, else the mark alone. Never initials: two letters can mean something else.
        const words = k.name.replace(/[^A-Z0-9 ]/g, '').split(' ').filter((v) => v && !['THE', 'AND', 'OF'].includes(v));
        const slim = ['slant', 'hex', 'oval', 'shield'].includes(k.face), high = h * (n === 4 ? 0.4 : 0.46), room = w * (slim ? 0.8 : 0.86) - h * 0.6 - hd * (n === 6 ? 3 : 1);
        const text = words[0] ? brushText(words[0], high, rgb(k.front), words[0].length * 3 + 1, 2) : null, tight = text ? room / text.width : 0, fits = tight >= 0.42, low = tight < 0.6 ? 0.8 : 1, mw = h * (fits ? 0.6 : 0.74); // long words get narrower, then lower
        const tw = fits ? Math.min(room, text.width) : 0, x0 = Math.max(hd, (w - mw - tw) / 2 + (n === 6 ? -hd : 0)), y0 = h * (n === 4 ? 0.44 : 0.5);
        const mark = cutOut('i_marks', Math.max(0, ['drop', 'tool', 'star', 'cup', 'wave', 'tyre', 'bolt', 'sun', 'wing'].indexOf(k.mark)) * 96, 0, 96, 96, mw / hd, mw / hd), m = mark.getContext('2d');
        m.globalCompositeOperation = 'source-in'; m.fillStyle = css(k.accent); m.fillRect(0, 0, mark.width, mark.height);
        ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(mark, x0, y0 - mw / 2, mw, mw);
        if (fits) ctx.drawImage(text, x0 + mw + hd * 0.4, y0 - (high / 2 + 2) * low, tw, text.height * low);
        return out;
    }

    /** Sponsor's logo, 40x16, with its own rim so that it reads on any background. */
    art.sponsorLogo = (sponsorId) => memo('sponsor' + sponsorId + (byId(RTG.SPONSORS, sponsorId) ? '' : '?') + RTG.HD, () => (pictures.has('i_signs') && pictures.has('i_marks') ? enamel : (k) => drawBrand(k, 40, 16).canvas())(brandOf(sponsorId)));

    /** Worn paper, 120 x 150, to print on. The canvas carries `hd`. Null without the picture. */
    art.paper = () => pictures.has('i_paper') ? memo('paper' + RTG.HD, () => cutOut('i_paper', 0, 0, 480, 600, 120, 150)) : null;

    /** The same logo as a sticker for the side of a car. */
    const decal = (sponsorId, w, h) => drawBrand(brandOf(sponsorId), w, h);

    // ------------------------------------------------------------------ made before anybody asks for it
    //
    // What the title draws first is made behind the loading bar, so that nothing is missing or late there. The rest follows
    // while the title is showing, in small steps. Whoever is faster than that gets the picture made on the spot, as ever.

    const titleWork = [], quietWork = [];
    let made = 0;

    /** Works through a list for about 20 ms at a time, with `gap` ms in between for the page. */
    const inSteps = (list, gap) => new Promise((resolve) => {
        const go = () => {
            const until = performance.now() + 20;
            while (list.length && performance.now() < until) {
                try { list.shift()(); } catch (e) { console.warn('Could not be made ahead: ' + e.message); } // the screen that needs it will try again
                made++;
            }
            if (list.length) root.setTimeout(go, gap); else resolve();
        };
        go();
    });

    /** Every cloud and light that a painted scene has moving in it. */
    function sceneWork(name) {
        if (!pictures.has(name)) return [];
        const life = LIFE[name] || {}, colors = new Set((life.smoke || []).concat(life.steam || []).map((a) => a[4]).filter(Boolean)), work = [];
        for (const color of colors) for (let k = 0; k < 8; k++) work.push(() => smokeBall(color, k), () => smokeWisp(color, k));
        const c = makeCanvas(8, 8), ctx = c.getContext('2d');
        ctx.scale(RTG.HD, RTG.HD);
        for (const kind of Object.keys(life)) work.push(() => { for (const at of life[kind]) for (const t of [0, 0.5]) { ctx.save(); ALIVE[kind]({ ctx, dot() {}, light(x, y, r, color) { softLight(color); } }, name, at, t); ctx.restore(); } });
        return work;
    }

    const later = (ms) => new Promise((resolve) => root.setTimeout(resolve, ms));

    /** Frames only come when the graphics card has done its work. A covered window gets none, so do not wait for long. */
    const caughtUp = () => new Promise((resolve) => {
        let n = 4;
        const next = () => { if (--n) root.requestAnimationFrame(next); else resolve(); };
        if (root.requestAnimationFrame) next();
        root.setTimeout(resolve, 900);
    });

    if (waiting.length && typeof document !== 'undefined' && typeof Image !== 'undefined') {
        // The size of the screen is known once game.js has started.
        const page = () => document.readyState !== 'loading' ? undefined : new Promise((resolve) => document.addEventListener('DOMContentLoaded', resolve, { once: true }));
        art.ready = unpacked.then(page).then(() => {
            const el = document.getElementById('game');
            const W = el ? el.width / RTG.HD : 456, dry = makeCanvas(W * RTG.HD, 256 * RTG.HD), ctx = dry.getContext('2d');
            ctx.scale(RTG.HD, RTG.HD);
            titleWork.push(() => art.background('title', W), ...sceneWork('title'));
            for (let k = 0; k < 8; k++) titleWork.push(() => smokeBall('#6f6a72', k), () => smokeWisp('#6f6a72', k)); // the steam of the valves in screens.js
            // Once in full size where nobody sees it: the graphics card takes in the large pictures now, not in the first frame of the title.
            titleWork.push(() => { ctx.drawImage(art.background('title', W), 0, 0, W, 256); }, () => art.animate('title', ctx, 0.5, W));
            return inSteps(titleWork, 0);
        }).then(caughtUp);
        /** Resolves when the quiet work is done; only tests wait for it. */
        art.warm = art.ready.then(() => later(1200)).then(() => {
            for (let id = 0; id < TOP_CAR.length; id++) quietWork.push(() => art.carTop(id));
            quietWork.push(...sceneWork('creator'), ...sceneWork('garage0'));
            return inSteps(quietWork, 50);
        });
    } else art.ready = unpacked;

    /** 0 to 1 for the loading bar: unpacking first, then what the title needs. */
    art.progress = () => waiting.length ? Math.min(1, loaded / waiting.length * 0.9 + (titleWork.length ? made / (made + titleWork.length) * 0.1 : made ? 0.1 : 0)) : 1;
})(typeof window !== 'undefined' ? window : globalThis);
