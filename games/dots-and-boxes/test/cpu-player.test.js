import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { runCpuStep, PROFILES, normalizeLevel, CPU_LEVELS, isCpuTurn } from '../public/js/cpu-player.js';
import { createState, geometry, applyAction, gives, capturingEdges } from '../public/js/rules.js';
import { runMatches } from '../scripts/cpu-match.mjs';

const cpuGame = (n, seed, size = 4) => new Game(Array.from({ length: n }, (_, i) => ({ name: `C${i}`, isCPU: true })), { seed, size });

// 引いた線の一覧から、盤の状態を作る（引いた人は誰でもよい。4辺そろったマスは席1 のもの）
function build(size, edges, { current = 0, players = 2 } = {}) {
    const s = createState({ size, players, first: current });
    const g = geometry(size);
    for (const e of edges) {
        s.edges[e] = 0;
        g.edgeBoxes[e].forEach(b => { s.sides[b]++; });
    }
    s.drawn = edges.length;
    s.sides.forEach((n, b) => {
        if (n === 4) {
            s.boxes[b] = 1;
            s.scores[1]++;
        }
    });
    return s;
}

// 3×3 の盤で、上の列と下の列が、3つのチェーン2本になった終盤。上のチェーンの左端が開けられたところ
//   横線 0〜11 と、中の列の縦線 16〜19 が引かれ、上の列の左端の縦線 12 も引かれている（マス0 が3辺）
//   残りは、上の列の縦線 13・14・15 と、下の列の縦線 20〜23
const TWO_CHAINS = [...Array.from({ length: 12 }, (_, i) => i), 16, 17, 18, 19, 12];

describe('CPU の強さ', () => {
    it('強さは3つ。古い id と知らない値は読み替える（既定はふつう）', () => {
        expect(CPU_LEVELS).toEqual(['easy', 'normal', 'strong']);
        for (const id of CPU_LEVELS) expect(normalizeLevel(id)).toBe(id);
        expect(normalizeLevel('hard')).toBe('strong');
        expect(normalizeLevel('expert')).toBe('strong');
        expect(normalizeLevel('practice')).toBe('easy');
        expect(normalizeLevel('???')).toBe('normal');
        expect(normalizeLevel(undefined)).toBe('normal');
    });

    it('2〜4人・3つの大きさ・どの強さでも、最後まで進む（止まらない・長引かない）', () => {
        for (const [profiles, size] of [[['normal', 'easy'], 3], [['strong', 'normal'], 4], [['easy', 'normal', 'strong'], 3], [['strong', 'easy', 'easy', 'normal'], 4], [['normal', 'random'], 5]]) {
            const r = runMatches({ games: profiles.length === 2 ? 4 : 3, profiles, size });
            expect(r.long + r.stuck).toBe(0);
        }
    });

    it('選ぶ線は必ず引ける線。やさしい・ふつう・つよいのどれでも', () => {
        const game = cpuGame(3, 11, 3);
        for (let i = 0; !game.isOver(); i++) {
            const seat = game.current;
            expect(isCpuTurn(game)).toBe(true);
            expect(runCpuStep(game, seat, PROFILES[CPU_LEVELS[i % 3]])).toBe(true);
        }
        expect(game.isOver()).toBe(true);
    });

    it('手番でないとき・終わったあとは何もしない', () => {
        const game = cpuGame(2, 1, 3);
        expect(runCpuStep(game, 1 - game.current, PROFILES.normal)).toBe(false);
        while (!game.isOver()) runCpuStep(game, game.current, PROFILES.normal);
        expect(runCpuStep(game, 0, PROFILES.normal)).toBe(false);
    });
});

// 見落としをしない「ふつう」（打ち方の決まりを確かめる）
const CAREFUL = { ...PROFILES.normal, slip: 0 };

describe('ふつう', () => {
    it('取れる四角があれば取る', () => {
        for (let seed = 1; seed <= 8; seed++) {
            const game = cpuGame(2, seed, 3);
            game.state = build(3, [0, 3, 12]); // マス0 が3辺
            expect(capturingEdges(game.state)).toEqual([13]);
            runCpuStep(game, game.current, PROFILES.normal);
            expect(game.state.edges[13]).toBeGreaterThanOrEqual(0);
            expect(game.state.boxes[0]).toBeGreaterThanOrEqual(0);
        }
    });

    it('安全な線があるあいだは、3辺目を作らない', () => {
        for (let seed = 1; seed <= 30; seed++) {
            const game = cpuGame(3, seed, 4);
            while (!game.isOver()) {
                const safe = game.legalActions().some(a => gives(game.state, a.e) === 0) && capturingEdges(game.state).length === 0;
                const before = game.state;
                runCpuStep(game, game.current, CAREFUL);
                if (safe) {
                    const drawn = game.commands.at(-1).command.e;
                    expect(gives(before, drawn)).toBe(0);
                }
            }
        }
    });

    it('安全な線がなければ、相手に取られる数がいちばん少ない線を選ぶ', () => {
        // 3×3：左上のマス0 は、外周の2辺（上 0・左 12）だけが残った1マスのチェーン。下の列は、3マスのチェーン（縦線 20〜23）
        const open = new Set([0, 12, 20, 21, 22, 23]);
        const edges = Array.from({ length: 24 }, (_, i) => i).filter(e => !open.has(e));
        for (let seed = 1; seed <= 6; seed++) {
            const game = cpuGame(2, seed, 3);
            game.state = build(3, edges);
            expect(game.legalActions().every(a => gives(game.state, a.e) > 0)).toBe(true);
            runCpuStep(game, game.current, CAREFUL);
            expect([0, 12]).toContain(game.commands.at(-1).command.e); // 1マスを渡す（3マスのチェーンは開けない）
        }
    });
});

describe('つよい', () => {
    it('3つのチェーンを取るとき、最後の2つは取らずに渡して、手番を相手に押しつける（ふつうは全部取る）', () => {
        const game = cpuGame(2, 5, 3);
        game.state = build(3, TWO_CHAINS, { current: 0 });
        // 取れるのはマス0（縦線13）。取ったあと、続けて、残りの2つ（マス1・2）を取らずに、縦線15（右端）を引いて渡す
        expect(runCpuStep(game, 0, PROFILES.strong)).toBe(true);
        expect(game.state.edges[13]).toBe(0);
        expect(game.state.current).toBe(0); // 取ったので続けて引く
        expect(runCpuStep(game, 0, PROFILES.strong)).toBe(true);
        expect(game.state.edges[15]).toBe(0);
        expect(game.state.edges[14]).toBe(-1); // 縦線14（残りの2つの間）は引かない
        expect(game.state.scores[0]).toBe(1);
        expect(game.state.current).toBe(1);

        const greedy = cpuGame(2, 5, 3);
        greedy.state = build(3, TWO_CHAINS, { current: 0 });
        while (greedy.state.current === 0 && !greedy.isOver()) runCpuStep(greedy, 0, PROFILES.normal);
        expect(greedy.state.scores[0]).toBe(3);
    });

    it('同じ局面からは同じ手（時計を使わない）', () => {
        const pick = () => {
            const game = cpuGame(2, 9, 4);
            for (let i = 0; i < 28; i++) runCpuStep(game, game.current, PROFILES.strong);
            return JSON.stringify(game.commands);
        };
        expect(pick()).toBe(pick());
    });
});

describe('強さの差（シード付きの小さな対戦）', () => {
    // 3×3 は速く、差がはっきり出る。席は試合ごとに回る
    it('ふつうは、やさしいに勝ち越す', () => {
        const r = runMatches({ games: 24, profiles: ['normal', 'easy'], size: 3 });
        expect(r.wins[0]).toBeGreaterThanOrEqual(16); // ふつうは見落としがあるので、全勝に近くはならない
    });

    it('つよいは、ふつうに勝ち越す', () => {
        const r = runMatches({ games: 12, profiles: ['strong', 'normal'], size: 3 });
        expect(r.wins[0]).toBeGreaterThanOrEqual(10);
    });
});

describe('局面の読み', () => {
    it('applyAction の結果は元の状態を変えない（読みの土台）', () => {
        const s = build(3, TWO_CHAINS);
        const before = JSON.stringify(s);
        applyAction(s, { type: 'line', e: 13 });
        expect(JSON.stringify(s)).toBe(before);
    });
});

describe('3人戦のつよい', () => {
    it('ふつう2人に勝ち越す（4×4 と 5×5、決まったシード）', () => {
        const wins = [4, 5].map(size => runMatches({ games: 60, profiles: ['strong', 'normal', 'normal'], size }).wins[0]);
        expect(wins[0] + wins[1]).toBeGreaterThan(40); // 公平なら 120 局で 40 勝
    }, 60000);
});
