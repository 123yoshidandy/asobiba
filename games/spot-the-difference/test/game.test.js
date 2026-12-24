import { describe, it, expect } from 'vitest';
import { generate, createGame, applyCommand, suggest, diffAt, boxOf, overlaps, colorsFor, restore, persist, replay, LEVELS, RULES, W, H, DIFF_TYPES } from '../public/js/game.js';
import { PARTS, KINDS, luma } from '../public/js/parts.js';

const seeds = Array.from({ length: 150 }, (_, i) => i * 104729 + 3);
const centre = (box) => ({ x: Math.max(0, Math.min(W, box.x + box.w / 2)), y: Math.max(0, Math.min(H, box.y + box.h / 2)) });
const tapDiff = (game, index) => applyCommand(game, { type: 'tap', ...centre(game.scene.diffs[index].regions[0]) });

describe('部品', () => {
    it('20種類以上あり、どれも描ける', () => {
        expect(KINDS.length).toBeGreaterThanOrEqual(20);
        for (const kind of KINDS) {
            const part = PARTS[kind];
            const svg = part.draw('#d8382f', part.count?.[1]);
            expect(svg).not.toMatch(/undefined|NaN/);
        }
    });
});

describe('絵の生成', () => {
    for (const [level, conf] of Object.entries(LEVELS)) {
        it(`${conf.name}：違いが ${conf.diffs} か所あり、部品は重ならず絵の中に収まる`, () => {
            for (const seed of seeds) {
                const scene = generate(seed, level);
                expect(scene.diffs).toHaveLength(conf.diffs);
                for (const list of [scene.a, scene.b]) {
                    list.forEach((item, i) => {
                        const box = boxOf(item);
                        expect(box.x >= 0 && box.y >= 0 && box.x + box.w <= W && box.y + box.h <= H).toBe(true);
                        for (const other of list.slice(i + 1)) expect(overlaps(box, boxOf(other), 0)).toBe(false);
                    });
                }
            }
        });
    }

    it('違いは、決めた大きさ以上で見て分かる', () => {
        const seen = new Set();
        for (const seed of seeds) {
            const { a, b, diffs } = generate(seed, 'hard');
            const rest = (list, other) => list.filter(item => !other.includes(item));
            // 片方にだけある部品の数は、違いの数（有無は1つ、それ以外は対で2つ）
            const only = [...rest(a, b), ...rest(b, a)];
            expect(only.length).toBe(diffs.reduce((n, d) => n + (d.type === 'presence' ? 1 : 2), 0));
            for (const before of rest(a, b)) {
                const after = rest(b, a).find(item => item.kind === before.kind && (item.color !== before.color || item.count !== before.count || item.flip !== before.flip || item.scale !== before.scale || item.x !== before.x || item.y !== before.y));
                if (!after) continue;
                if (after.color !== before.color) {
                    expect(Math.abs(luma(after.color) - luma(before.color))).toBeGreaterThanOrEqual(RULES.minLuma);
                    expect(colorsFor(PARTS[after.kind].zone)).toContain(after.color);
                } else if (after.scale !== before.scale) {
                    const delta = Math.max(Math.abs(boxOf(after).w - boxOf(before).w), Math.abs(boxOf(after).h - boxOf(before).h));
                    expect(delta).toBeGreaterThanOrEqual(RULES.minDelta - 0.01);
                } else if (after.x !== before.x || after.y !== before.y) {
                    expect(Math.hypot(after.x - before.x, after.y - before.y)).toBeGreaterThanOrEqual(RULES.minMove - 0.1);
                }
            }
            diffs.forEach(d => seen.add(d.type));
        }
        expect([...seen].sort()).toEqual([...DIFF_TYPES].sort());
    });

    it('同じ種と難しさからは、同じ絵になる', () => {
        expect(generate(42, 'normal')).toEqual(generate(42, 'normal'));
    });
});

describe('遊び', () => {
    it('違いを全部押すと終わる。見つけた所の押し直しは、はずれにしない', () => {
        const game = createGame(5, 'normal');
        game.scene.diffs.forEach((_, i) => {
            if (game.found.includes(i)) return;
            expect(tapDiff(game, i).type).toBe('found');
            if (game.phase === 'play') expect(tapDiff(game, i).type).not.toBe('miss');
        });
        expect(game.phase).toBe('clear');
        expect(game.misses).toBe(0);
    });

    it('違いのない所は、はずれを数える', () => {
        const game = createGame(5, 'easy');
        let point = null;
        for (let y = 0; y <= H && !point; y += 5) {
            for (let x = 0; x <= W && !point; x += 5) if (diffAt(game.scene, x, y) < 0) point = { x, y };
        }
        expect(applyCommand(game, { type: 'tap', ...point }).type).toBe('miss');
        expect(game.misses).toBe(1);
        expect(applyCommand(game, { type: 'tap', x: -1, y: 0 })).toBeNull();
    });
});

describe('記録からの再現', () => {
    it('途中の局面が同じになる', () => {
        const game = createGame(11, 'hard');
        applyCommand(game, { type: 'hint' });
        tapDiff(game, 0);
        applyCommand(game, { type: 'tap', x: 1, y: 1 });
        expect(replay(11, 'hard', game.log)).toEqual(game);
        expect(restore(persist(game))).toEqual(game);
        expect(restore({ seed: 1, level: 'x', log: [] })).toBeNull();
        expect(suggest(game)).not.toBeNull();
    });
});
