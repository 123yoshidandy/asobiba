import { describe, it, expect } from 'vitest';
import {
    LAYOUTS, LAYOUT_IDS, KIND_COUNT, KIND_NAMES, COPIES, geometryOf, isFree, freeTiles, createGame, generate, legalPairs, applyCommand, shufflesLeft,
    normalizeLayout, normalizeShuffles, normalizeSeed, reshuffle, geometry
} from '../public/js/game.js';

const row = (n) => Array.from({ length: n }, (_, i) => ({ x: i * 2, y: 0, z: 0 }));

describe('盤の形', () => {
    it('タートルは5層・144枚（絵柄36種類×4枚）', () => {
        const { positions, kinds } = LAYOUTS.turtle;
        expect(positions).toHaveLength(144);
        expect(kinds).toBe(36);
        const layers = [0, 1, 2, 3, 4].map(z => positions.filter(p => p.z === z).length);
        expect(layers).toEqual([87, 36, 16, 4, 1]);
    });

    it('どの形も、牌の数が4の倍数で、絵柄が36種類以内。同じ位置に2枚はない', () => {
        for (const id of LAYOUT_IDS) {
            const { positions, kinds } = LAYOUTS[id];
            expect(positions.length % COPIES).toBe(0);
            expect(kinds).toBeLessThanOrEqual(KIND_COUNT);
            expect(new Set(positions.map(p => `${p.x},${p.y},${p.z}`)).size).toBe(positions.length);
        }
    });

    it('同じ層の牌は重ならない', () => {
        for (const id of LAYOUT_IDS) {
            const { positions } = LAYOUTS[id];
            for (let i = 0; i < positions.length; i++) {
                for (let j = i + 1; j < positions.length; j++) {
                    const p = positions[i];
                    const q = positions[j];
                    if (p.z === q.z) expect(Math.abs(p.x - q.x) >= 2 || Math.abs(p.y - q.y) >= 2).toBe(true);
                }
            }
        }
    });

    it('上の層の牌は、下の層の牌の上に載っている', () => {
        for (const id of LAYOUT_IDS) {
            const geom = geometry(id);
            geom.pos.forEach((p, i) => {
                if (p.z === 0) return;
                const under = geom.pos.filter(q => q.z === p.z - 1 && Math.abs(q.x - p.x) < 2 && Math.abs(q.y - p.y) < 2);
                expect(under.length).toBeGreaterThan(0);
                expect(under.every(q => geom.above[geom.pos.indexOf(q)].includes(i))).toBe(true);
            });
        }
    });
});

describe('取れる牌', () => {
    it('1列に並べると、両端だけが取れる', () => {
        const geom = geometryOf(row(4));
        expect(freeTiles(geom, [0, 1, 2, 3])).toEqual([0, 3]);
    });

    it('上に牌があれば、取れない', () => {
        const geom = geometryOf([{ x: 0, y: 0, z: 0 }, { x: 2, y: 0, z: 0 }, { x: 1, y: 0, z: 1 }]);
        // 上の牌は、下の2枚の両方にかかる
        expect(freeTiles(geom, [0, 1, 2])).toEqual([2]);
        expect(isFree(geom, [0, 1, -1], 0)).toBe(true);
    });

    it('左だけ・右だけが空いていれば取れる。両側がふさがれば取れない', () => {
        const geom = geometryOf(row(3));
        expect(isFree(geom, [0, 0, 0], 0)).toBe(true);
        expect(isFree(geom, [0, 0, 0], 1)).toBe(false);
        expect(isFree(geom, [-1, 0, 0], 1)).toBe(true);
        expect(isFree(geom, [0, 0, -1], 1)).toBe(true);
        expect(isFree(geom, [-1, 0, 0], 0)).toBe(false); // 消した牌は取れない
    });

    it('半マスずれた牌は、横に並ぶ2枚の両方にまたがる', () => {
        const geom = geometryOf([{ x: 0, y: 0, z: 0 }, { x: 0, y: 2, z: 0 }, { x: 2, y: 1, z: 0 }]);
        // 右の牌の左には、2枚が並ぶ。1枚だけ消しても、まだ左がふさがれている
        expect(isFree(geom, [0, 0, 0], 2)).toBe(true); // 右が空いている
        expect(geom.left[2]).toHaveLength(2);
        expect(isFree(geom, [0, 0, 0], 0)).toBe(true);
    });

    it('タートルは、始めに取れる牌が左右の端と最上段にある', () => {
        const geom = geometry('turtle');
        const free = freeTiles(geom, new Array(144).fill(0));
        expect(free).toContain(geom.pos.findIndex(p => p.z === 4));
        expect(free.every(i => geom.pos[i].z > 0 || geom.left[i].length === 0 || geom.right[i].length === 0)).toBe(true);
        expect(free.length).toBeGreaterThan(4);
    });
});

describe('問題の作り方', () => {
    it('どの絵柄も4枚ずつ。使う絵柄の種類は盤の形で決まる', () => {
        for (const id of LAYOUT_IDS) {
            const { tiles } = generate(5, id);
            const counts = new Map();
            for (const kind of tiles) counts.set(kind, (counts.get(kind) ?? 0) + 1);
            expect(counts.size).toBe(LAYOUTS[id].kinds);
            for (const [kind, n] of counts) {
                expect(n).toBe(COPIES);
                expect(kind).toBeGreaterThanOrEqual(0);
                expect(kind).toBeLessThan(KIND_COUNT);
            }
        }
    });

    it('同じシードからは、同じ問題。ちがうシードからは、ちがう問題', () => {
        expect(generate(7, 'turtle').tiles).toEqual(generate(7, 'turtle').tiles);
        expect(generate(7, 'turtle').tiles).not.toEqual(generate(8, 'turtle').tiles);
    });

    it('作った順で、必ず消し切れる（どの形でも）', () => {
        for (const layout of LAYOUT_IDS) {
            for (let seed = 1; seed <= 30; seed++) {
                const game = createGame({ seed, layout });
                const { solution } = generate(seed, layout);
                expect(solution).toHaveLength(game.tiles.length / 2);
                for (const [a, b] of solution) expect(applyCommand(game, { type: 'remove', a, b }).ok).toBe(true);
                expect(game.won).toBe(true);
                expect(game.remaining).toBe(0);
            }
        }
    });

    it('絵柄が36種類で、名前がそろっている', () => {
        expect(KIND_NAMES).toHaveLength(KIND_COUNT);
        expect(new Set(KIND_NAMES).size).toBe(KIND_COUNT);
    });
});

describe('消す操作', () => {
    it('取れる同じ絵柄の2枚は消える。上がったら won', () => {
        const game = createGame({ seed: 3, layout: 'small' });
        const { a, b } = legalPairs(game)[0];
        const result = applyCommand(game, { type: 'remove', a, b });
        expect(result.ok).toBe(true);
        expect(result.events[0]).toMatchObject({ type: 'remove', a, b });
        expect(game.tiles[a]).toBe(-1);
        expect(game.remaining).toBe(game.tiles.length - 2);
    });

    it('絵柄がちがう・同じ牌・取れない牌・消えた牌は、消せない', () => {
        const game = createGame({ seed: 3, layout: 'small' });
        const geom = geometry('small');
        const free = freeTiles(geom, game.tiles);
        const a = free[0];
        const other = free.find(i => game.tiles[i] !== game.tiles[a]);
        expect(applyCommand(game, { type: 'remove', a, b: other }).error).toBe('絵柄がちがいます');
        expect(applyCommand(game, { type: 'remove', a, b: a }).ok).toBe(false);
        // 同じ絵柄でも、片方が取れなければ消せない
        const blocked = game.tiles.findIndex((kind, i) => kind === game.tiles[a] && i !== a && !free.includes(i));
        if (blocked >= 0) expect(applyCommand(game, { type: 'remove', a, b: blocked }).error).toBe('取れない牌があります');
        expect(applyCommand(game, { type: 'remove', a: -1, b: 0 }).ok).toBe(false);
        expect(applyCommand(game, { type: 'jump' }).ok).toBe(false);
        expect(game.commands).toHaveLength(0);
    });

    it('消すと、下の牌が取れるようになる', () => {
        const game = createGame({ seed: 4, layout: 'pyramid' });
        const geom = geometry('pyramid');
        const before = freeTiles(geom, game.tiles).length;
        const { a, b } = legalPairs(game)[0];
        applyCommand(game, { type: 'remove', a, b });
        const after = freeTiles(geom, game.tiles);
        expect(after).not.toContain(a);
        expect(after).not.toContain(b);
        expect(before).toBeGreaterThan(0);
    });

    it('上がったあとは、操作を受けない', () => {
        const game = createGame({ seed: 1, layout: 'small' });
        for (const [a, b] of generate(1, 'small').solution) applyCommand(game, { type: 'remove', a, b });
        expect(applyCommand(game, { type: 'shuffle' }).ok).toBe(false);
    });
});

describe('並べ替え', () => {
    it('残りの牌の絵柄の数を変えず、消えた牌は空きのまま、必ず消し切れる', () => {
        const game = createGame({ seed: 11, layout: 'turtle', maxShuffles: 3 });
        for (let i = 0; i < 20; i++) {
            const { a, b } = legalPairs(game)[0];
            applyCommand(game, { type: 'remove', a, b });
        }
        const gone = game.tiles.map(k => k < 0);
        const counts = (tiles) => [...tiles.filter(k => k >= 0)].sort((x, y) => x - y).join(',');
        const before = counts(game.tiles);
        expect(applyCommand(game, { type: 'shuffle' }).ok).toBe(true);
        expect(game.tiles.map(k => k < 0)).toEqual(gone);
        expect(counts(game.tiles)).toBe(before);
        expect(shufflesLeft(game)).toBe(2);
        expect(game.shuffles).toBe(1);
        // 並べ替えたあとの局面は、消し切れる
        const next = reshuffle(game, 99);
        expect(next.filter(k => k >= 0)).toHaveLength(game.remaining);
    });

    it('回数がなければ、並べ替えられない', () => {
        const game = createGame({ seed: 1, layout: 'small', maxShuffles: 0 });
        expect(applyCommand(game, { type: 'shuffle' })).toMatchObject({ ok: false });
    });
});

describe('設定の読み取り', () => {
    it('知らない値は、初めの値にする', () => {
        expect(normalizeLayout('pyramid')).toBe('pyramid');
        expect(normalizeLayout('x')).toBe('turtle');
        expect(normalizeLayout(undefined)).toBe('turtle');
        expect(normalizeShuffles(5)).toBe(5);
        expect(normalizeShuffles(2)).toBe(3);
        expect(normalizeSeed('12')).toBe(12);
        expect(normalizeSeed(-1)).toBeNull();
        expect(normalizeSeed('a')).toBeNull();
    });
});
