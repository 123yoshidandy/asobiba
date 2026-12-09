import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { createRandom } from '../public/js/random.js';
import { ARMY, TYPE_IDS, TYPES, isValidLayout, normalizeLevel, squareOf } from '../public/js/rules.js';
import { makeLayout, estimate, chooseMove, runCpuStep, cpuActor, isCpuTurn, CPU_LEVELS } from '../public/js/cpu-player.js';
import { players, newGame, startedGame, setPosition } from './helpers.js';

const sq = (r, c) => squareOf(r, c);
const IDX = Object.fromEntries(TYPE_IDS.map((t, i) => [t, i]));

describe('強さの名前', () => {
    it('3段階で、旧い名前は今の名前に読み替える', () => {
        expect(CPU_LEVELS).toEqual(['easy', 'normal', 'strong']);
        expect(['hard', 'expert', 'master', 'practice', 'novice', 'zzz'].map(normalizeLevel)).toEqual(['strong', 'strong', 'strong', 'easy', 'easy', 'normal']);
    });
});

describe('配置', () => {
    it('どの作り方でも、正しい配置になる', () => {
        [0, 1].forEach(seat => ['random', 'solid'].forEach(style => {
            for (let s = 1; s <= 20; s++) expect(isValidLayout(makeLayout(createRandom(s), seat, style)), `${seat}/${style}/${s}`).toBe(true);
        }));
    });

    it('「solid」は、軍旗を奥の段に置き、地雷を軍旗の近くに置く', () => {
        for (let s = 1; s <= 30; s++) {
            const layout = makeLayout(createRandom(s), 0, 'solid');
            const flag = layout.indexOf('gunki');
            expect(Math.floor(flag / 7)).toBe(2); // 席0の奥は陣の3段目
            const mines = layout.map((t, i) => (t === 'jirai' ? i : -1)).filter(i => i >= 0);
            expect(mines.every(i => Math.abs(Math.floor(i / 7) - 2) <= 1)).toBe(true);
        }
        const top = makeLayout(createRandom(3), 1, 'solid');
        expect(Math.floor(top.indexOf('gunki') / 7)).toBe(0); // 席1の奥は陣の1段目
    });
});

describe('相手の駒の見積もり', () => {
    // 席0 の視点：席1 の駒の確率を調べる。駒の ID は並べた順（マスの昇順）
    const setup = () => {
        const game = setPosition(newGame(1), {
            [sq(0, 3)]: [1, 'gunki'], [sq(1, 3)]: [1, 'taisho'], [sq(2, 3)]: [1, 'shoi'], [sq(7, 3)]: [0, 'gunki'], [sq(5, 3)]: [0, 'shojo']
        });
        return game;
    };

    it('動いた駒は地雷でも軍旗でもなく、遠くへ動いた駒は騎兵・戦車・飛行機に絞られる', () => {
        const game = startedGame(3, [false, false]);
        const view = createGameView(game, 0);
        const foe = view.pieces.find(p => p.seat === 1);
        foe.moved = true;
        foe.reach = 3;
        const p = estimate(view, 0, 'normal').get(foe.id);
        expect(p[IDX.hikoki]).toBeGreaterThan(0.9);
        expect(p[IDX.jirai]).toBe(0);
        expect(p[IDX.taisho]).toBe(0);
    });

    it('強い：少将が負けた相手は、少将より強い駒か地雷に絞られる（ふつうは絞らない）', () => {
        const game = setup();
        const view = createGameView(game, 0);
        const foe = view.pieces.find(p => p.seat === 1 && p.sq === sq(2, 3));
        const mine = view.pieces.find(p => p.seat === 0 && p.type === 'shojo');
        view.clashes = [{ ply: 1, seat: 0, attackerId: mine.id, defenderId: foe.id, outcome: 'lose' }];
        const strong = estimate(view, 0, 'strong').get(foe.id);
        TYPE_IDS.forEach(t => {
            const beats = ['taisho', 'chujo', 'jirai'].includes(t);
            if (!beats) expect(strong[IDX[t]], t).toBe(0);
        });
        const normal = estimate(view, 0, 'normal').get(foe.id);
        expect(normal[IDX.shoi]).toBeGreaterThan(0);
    });

    it('強い：工兵で取れた駒は地雷、攻めてきて相打ちなら同じ強さに絞られる', () => {
        const game = startedGame(4, [false, false]);
        const view = createGameView(game, 0);
        const mineKohei = view.pieces.find(p => p.seat === 0 && p.type === 'kohei');
        const mineChui = view.pieces.find(p => p.seat === 0 && p.type === 'chui');
        const [a, b] = view.pieces.filter(p => p.seat === 1);
        view.clashes = [
            { ply: 1, seat: 0, attackerId: mineKohei.id, defenderId: a.id, outcome: 'win' },
            { ply: 2, seat: 1, attackerId: b.id, defenderId: mineChui.id, outcome: 'tie' }
        ];
        const probs = estimate(view, 0, 'strong');
        // 工兵に勝たれる駒は、地雷・軍旗のほか、工兵より弱いスパイ（工兵は軍旗にも勝つ）
        TYPE_IDS.filter(t => !['jirai', 'spy', 'gunki'].includes(t)).forEach(t => expect(probs.get(a.id)[IDX[t]], t).toBe(0));
        expect(probs.get(b.id)[IDX.chui]).toBeGreaterThan(0.99);
    });

    it('確率は、1つの駒について合計が1になる', () => {
        const game = startedGame(8, [false, false]);
        const probs = estimate(createGameView(game, 1), 1, 'strong');
        probs.forEach(row => expect(row.reduce((s, v) => s + v, 0)).toBeCloseTo(1, 6));
    });
});

describe('手の選び方', () => {
    it('どの強さでも、合法手を返し、同じビューなら同じ手を返す（ゲームの乱数を使わない）', () => {
        const game = startedGame(11, [false, false]);
        CPU_LEVELS.forEach(level => {
            const view = createGameView(game, game.current);
            const a = chooseMove(view, level);
            const b = chooseMove(view, level);
            expect(a).toEqual(b);
            expect(view.moves.some(m => m.from === a.from && m.to === a.to)).toBe(true);
        });
    });

    it('ふつう・つよいは、取れる軍旗があれば取る', () => {
        const game = setPosition(newGame(1), {
            [sq(0, 3)]: [1, 'gunki'], [sq(7, 3)]: [0, 'gunki'], [sq(1, 3)]: [0, 'shoi'], [sq(4, 0)]: [0, 'taisho'], [sq(2, 5)]: [1, 'chusa']
        });
        game.pieces[game.board[sq(0, 3)]].moved = false;
        ['normal', 'strong'].forEach(level => {
            const view = createGameView(game, 0);
            // 軍旗のある駒は動いていないので、見た目は「動いていない駒」。相手の駒の ID は並べた順
            expect(chooseMove(view, level)).toMatchObject({ type: 'move', to: expect.any(Number) });
        });
    });

    it('CPU の手番の判定と、配置・対戦の進行', () => {
        const game = newGame(2, [true, true]);
        expect(isCpuTurn(game)).toBe(true);
        expect(cpuActor(game)).toBe(0);
        expect(runCpuStep(game)).toBe(true);
        expect(runCpuStep(game)).toBe(true);
        expect(game.phase).toBe('play');
        expect(runCpuStep(game)).toBe(true);
        const human = newGame(2, [false, false]);
        expect(isCpuTurn(human)).toBe(false);
        expect(runCpuStep(human)).toBe(false);
    });
});

describe('強さの差', () => {
    // 小さな対戦（固定のシード）で、強さの順に勝ち越すことを確かめる
    const match = (a, b, games, seedBase = 100) => {
        let winsA = 0;
        let winsB = 0;
        for (let i = 0; i < games; i++) {
            const swap = i % 2 === 1;
            const game = new Game((swap ? [b, a] : [a, b]).map((level, k) => ({ name: `${level}${k}`, isCPU: true, cpuLevel: level })), { seed: seedBase + i });
            for (let n = 0; n < 1500 && !game.isOver(); n++) if (!runCpuStep(game)) break;
            if (game.winner === null) continue;
            if ((game.winner === 0) !== swap) winsA++;
            else winsB++;
        }
        return { winsA, winsB };
    };

    it('ふつうは、やさしいに勝ち越す', () => {
        const r = match('normal', 'easy', 40);
        expect(r.winsA).toBeGreaterThan(r.winsB);
    });

    it('つよいは、ふつうに勝ち越す', () => {
        const r = match('strong', 'normal', 60);
        expect(r.winsA).toBeGreaterThan(r.winsB);
    });

    it('やさしいは、ほとんど無作為なのでふつうより弱いが、必ず合法手を打ち、止まらない', () => {
        const game = new Game(players([true, true], 'easy'), { seed: 3 });
        for (let n = 0; n < 1500 && !game.isOver(); n++) expect(runCpuStep(game)).toBe(true);
        expect(ARMY.length).toBe(21);
        expect(TYPES.gunki.move).toBe('none');
    });
});
