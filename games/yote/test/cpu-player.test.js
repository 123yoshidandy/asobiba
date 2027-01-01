import { describe, it, expect } from 'vitest';
import { createHash } from 'node:crypto';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { decide, think, runCpuStep, normalizeLevel, CPU_LEVELS, LEVELS, positionOf } from '../public/js/cpu-player.js';
import { analyze, generate, apply, undo, evaluate, WIN, decode, NONE, HAND } from '../public/js/engine.js';
import { ptOf, CELLS } from '../public/js/rules.js';
import { playMatch, runMatches } from '../scripts/cpu-match.mjs';
import { newGame, setPosition, players, boardOf } from './helpers.js';

describe('強さの名前', () => {
    it('3段階で、古い id と知らない id は読み替える', () => {
        expect(CPU_LEVELS).toEqual(['easy', 'normal', 'strong']);
        expect(Object.keys(LEVELS)).toEqual(CPU_LEVELS);
        ['easy', 'normal', 'strong'].forEach(id => expect(normalizeLevel(id)).toBe(id));
        ['expert', 'hard', 'master'].forEach(id => expect(normalizeLevel(id)).toBe('strong'));
        [undefined, null, 'practice', 'とてもつよい', 'toString'].forEach(id => expect(normalizeLevel(id)).toBe('normal'));
    });
});

describe('読みの部品', () => {
    it('手を作って戻すと、盤と手持ちがもとに戻る（置く・歩く・跳ぶ・ボーナスで取るも）', () => {
        const b = Int8Array.from(boardOf({ c3: 1, d3: 2, a1: 2, f3: 2, e5: 2, b1: 1 }));
        const h = Int8Array.from([0, 2, 3]);
        const before = [...b, ...h].join();
        const out = new Int32Array(4096);
        const n = generate(b, h, 1, out);
        // 置く手（空き 24）・歩く手・跳ぶ手（c3→e3 で、ボーナスの取る駒が3通り）
        expect(n).toBeGreaterThan(30);
        for (let i = 0; i < n; i++) {
            apply(b, h, 1, out[i]);
            undo(b, h, 1, out[i]);
        }
        expect([...b, ...h].join()).toBe(before);
        // 跳ぶ手が先頭に並ぶ
        const first = decode(out[0]);
        expect(first.from).toBe(ptOf('c3'));
        expect(first.to).toBe(ptOf('e3'));
    });

    it('跳ぶと、跳び越した駒とボーナスの駒が消える。盤の上に残りがなければ相手の手持ちから取る', () => {
        const b = Int8Array.from(boardOf({ c3: 1, d3: 2 }));
        const h = Int8Array.from([0, 0, 2]);
        const out = new Int32Array(4096);
        const n = generate(b, h, 1, out);
        const jumps = [];
        for (let i = 0; i < n; i++) if (decode(out[i]).to === ptOf('e3')) jumps.push(out[i]);
        expect(jumps).toHaveLength(1);
        expect(decode(jumps[0]).rem).toBe(HAND);
        apply(b, h, 1, jumps[0]);
        expect([b[ptOf('d3')], b[ptOf('e3')], h[2]]).toEqual([0, 1, 1]);
        undo(b, h, 1, jumps[0]);
        expect([b[ptOf('d3')], b[ptOf('e3')], h[2]]).toEqual([2, 0, 2]);
        // 手持ちもなければ、取らない
        const empty = Int8Array.from([0, 0, 0]);
        const m = generate(b, empty, 1, out);
        const j = [];
        for (let i = 0; i < m; i++) if (decode(out[i]).to === ptOf('e3')) j.push(decode(out[i]).rem);
        expect(j).toEqual([NONE]);
    });

    it('手持ちがなければ、置く手は出ない', () => {
        const b = Int8Array.from(boardOf({ c3: 1 }));
        const out = new Int32Array(4096);
        expect(generate(b, Int8Array.from([0, 0, 0]), 1, out)).toBe(4);
        expect(generate(b, Int8Array.from([0, 1, 0]), 1, out)).toBe(4 + CELLS - 1);
    });

    it('駒の数の差が点になり、勝ちは WIN の大きさ', () => {
        const b = Int8Array.from(boardOf({ a5: 1, d4: 1, f3: 1, a1: 2, f1: 2 }));
        expect(evaluate(b, Int8Array.from([0, 0, 0]), 1)).toBeGreaterThan(0);
        expect(evaluate(b, Int8Array.from([0, 0, 0]), 2)).toBeLessThan(0);
        expect(WIN).toBeGreaterThan(10000);
    });
});

describe('跳ぶ・取る', () => {
    const jumpPosition = () => setPosition(newGame([true, false]), { c3: 1, d3: 2, a1: 2, e5: 2, f3: 2 }, { hand: [0, 0] });

    // 跳べる手があれば、跳ぶ（つよいは、もっとよい手を読むことがあるので、ここでは数えない）
    it('やさしい・ふつうは、跳べる手があれば跳ぶ', () => {
        ['easy', 'normal'].forEach(level => {
            for (let ply = 1; ply <= 6; ply++) {
                const game = jumpPosition();
                game.players[0].cpuLevel = level;
                game.ply = ply * 7;
                const command = decide(createGameView(game, 0), level);
                expect(command, `${level} ${ply}`).toEqual({ type: 'move', from: ptOf('c3'), to: ptOf('e3') });
            }
        });
    });

    it('跳んだら、ボーナスで取る駒を1つ選ぶ（相手の盤の上の駒のどれか）', () => {
        const game = jumpPosition();
        game.applyCommand(0, { type: 'move', from: ptOf('c3'), to: ptOf('e3') });
        CPU_LEVELS.forEach(level => {
            game.players[0].cpuLevel = level;
            const command = decide(createGameView(game, 0), level);
            expect(command.type).toBe('remove');
            expect(game.legal().remove).toContain(command.pt);
        });
    });

    it('取れば勝てる手を選ぶ（相手の駒がなくなる。ふつう・つよい）', () => {
        const game = setPosition(newGame([true, false]), { c3: 1, d3: 2, a1: 2 }, { hand: [0, 0] });
        const view = createGameView(game, 0);
        const { scored } = think(view, 'normal');
        const best = scored.reduce((x, y) => (y.score > x.score ? y : x));
        expect(best.score).toBeGreaterThan(WIN / 2);
        ['normal', 'strong'].forEach(level => expect(decide(view, level)).toEqual({ type: 'move', from: ptOf('c3'), to: ptOf('e3') }));
    });

    it('跳べば相手の駒をなくせる手を、先に選ぶ（ふつう・つよい）：黒の番で、黒 d3 が白 c3 を跳び越して b3 へ', () => {
        const game = setPosition(newGame([false, true]), { c3: 1, d3: 2, f5: 2 }, { hand: [0, 0], current: 1 });
        const view = createGameView(game, 1);
        ['normal', 'strong'].forEach(level => expect(decide(view, level)).toEqual({ type: 'move', from: ptOf('d3'), to: ptOf('b3') }));
    });
});

describe('どの局面でも合法手を返す', () => {
    // 1局ずつ分ける（まとめると、遅いマシンで時間の上限を超える）
    it.each([
        ...Array.from({ length: 4 }, (_, i) => ['easy', 'easy', i]),
        ...Array.from({ length: 3 }, (_, i) => ['normal', 'normal', i]),
        ['strong', 'easy', 1], ['easy', 'strong', 2]
    ])('%s 対 %s（種 %i）でも、最後まで止まらずに終わる（引き分けを含む）', (first, second, seed) => {
        const { game } = playMatch({ levels: [first, second], seed });
        expect(game.isOver()).toBe(true);
    });

    it('読みが答えを出さなくても、runCpuStep は合法手を打つ。人の番や終局では打たない', () => {
        const game = new Game(players([true, true], 'strong'));
        expect(runCpuStep(game)).toBe(true);
        expect(game.commands).toHaveLength(1);
        const human = newGame([false, true]);
        expect(runCpuStep(human)).toBe(false);
        // 黒は2つ。白が跳んで、ボーナスで1つ取れば、黒は残り0になって終わる
        const over = setPosition(newGame([true, true]), { c3: 1, d3: 2, a1: 2 }, { hand: [0, 0] });
        over.applyCommand(0, { type: 'move', from: ptOf('c3'), to: ptOf('e3') });
        runCpuStep(over);
        expect(over.isOver()).toBe(true);
        expect(runCpuStep(over)).toBe(false);
    });

    it('同じ局面なら同じ手を打つ（乱数はビューから作る）', () => {
        const game = newGame([true, true]);
        const a = decide(createGameView(game, 0), 'easy');
        const b = decide(createGameView(game, 0), 'easy');
        expect(a).toEqual(b);
        expect(positionOf(createGameView(game, 0))).toMatchObject({ hand: [12, 12], color: 1, pending: false });
    });

    it('読む局面の数を、強さごとに上限で打ち切る（時間は使わない）', () => {
        const view = createGameView(setPosition(newGame([true, true]), { a5: 1, d4: 2, f1: 1, b4: 2 }, { hand: [10, 10] }), 0);
        const r = analyze(positionOf(view), { depth: 2, maxDepth: 6, nodeLimit: 3000 });
        expect(r.depth).toBeGreaterThanOrEqual(2);
        expect(r.depth).toBeLessThanOrEqual(6);
        expect(r.scored.length).toBeGreaterThan(0);
    });
});

describe('同じ局面に戻る手', () => {
    it('つよいは、3回目になる（引き分けになる）手を避ける。ふつうは気にしない', () => {
        const game = setPosition(newGame([true, false]), { a5: 1, f1: 2 }, { hand: [0, 0] });
        const view = createGameView(game, 0);
        const base = decide(view, 'strong');
        // 今選ぶ手のあとの局面が、すでに2回出ていることにする
        const after = new Game(players([true, false]));
        setPosition(after, { a5: 1, f1: 2 }, { hand: [0, 0] });
        after.applyCommand(0, base);
        view.seen = [[after.positionKey(1), 2]];
        const avoided = decide(view, 'strong');
        expect(avoided).not.toEqual(base);
        expect(game.legal().moves.some(m => m.from === avoided.from && m.to === avoided.to)).toBe(true);
    });
});

describe('ふつうの見落とし', () => {
    it('ふつうは、ときどき読みが指さない手を指す（見落とし）', () => {
        const view = createGameView(newGame([true, false]), 0);
        const picks = () => Array.from({ length: 200 }, (_, n) => JSON.stringify(decide({ ...view, ply: n }, 'normal')));
        const { slip } = LEVELS.normal;
        let read;
        try {
            LEVELS.normal.slip = 0;
            read = new Set(picks());
        } finally {
            LEVELS.normal.slip = slip;
        }
        const missed = picks().filter(c => !read.has(c)).length;
        expect(missed).toBeGreaterThan(0);
        expect(missed).toBeLessThan(100);
    });
});

describe('読みの結果の固定', () => {
    it('決まった局面の手の点・深さ・局面の数が変わらない（計算を速くしても同じ）', () => {
        const hash = createHash('sha1');
        let seed = 11;
        const rnd = (k) => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return (seed >>> 8) % k; };
        for (let t = 0; t < 40; t++) {
            const board = Array(30).fill(0);
            for (let i = rnd(20); i > 0; i--) board[rnd(30)] = 1 + rnd(2);
            const position = { board, hand: [rnd(6), rnd(6)], color: 1 + (t % 2), pending: false, seen: new Map() };
            hash.update(JSON.stringify(analyze(position, { depth: 3, maxDepth: 6, nodeLimit: 3000, avoidRepeat: true, rich: t % 4 !== 0 })));
        }
        expect(hash.digest('hex')).toBe('14eb02269d871ae4caf40e5629b586aebb3fee22');
    });
});
