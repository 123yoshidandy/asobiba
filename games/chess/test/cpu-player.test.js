import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import Game from '../public/js/game.js';
import { decide, runCpuStep, think, wantsDraw, normalizeLevel, CPU_LEVELS, LEVELS } from '../public/js/cpu-player.js';
import { createGameView } from '../public/js/game-view.js';
import { search, evaluate, MATE } from '../public/js/engine.js';
import { Position } from '../public/js/rules.js';
import { runMatches } from '../scripts/cpu-match.mjs';
import { newGame, play } from './helpers.js';
import { duckChoices } from '../public/js/duck-cpu.js';
import { createHash } from 'node:crypto';

const viewOf = (fen, seat = null) => {
    const game = newGame([false, false], { fen });
    return createGameView(game, seat ?? game.current);
};
const uci = (command) => command.from + command.to + (command.promo ?? '');

describe('CPU の手', () => {
    it('ふつう以上は、1手でメイトできるならメイトする', () => {
        const view = viewOf('6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1');
        CPU_LEVELS.filter(l => l !== 'easy').forEach(level => expect(uci(decide(view, level)), level).toBe('a1a8'));
    });

    it('ふつう以上は、ただで取れるクイーンは取る', () => {
        const view = viewOf('rnb1kbnr/pppp1ppp/8/4p3/3qP3/2N2N2/PPPP1PPP/R1BQKB1R w KQkq - 0 1');
        CPU_LEVELS.filter(l => l !== 'easy').forEach(level => expect(uci(decide(view, level, { slip: false })), level).toBe('f3d4'));
    });

    it('つよいは、2手でメイトする手順を見つける', () => {
        const view = viewOf('r2qkb1r/pp2nppp/3p4/2pNN1B1/2BnP3/3P4/PPP2PPP/R2bK2R w KQkq - 1 1');
        expect(uci(decide(view, 'strong'))).toBe('d5f6');
    });

    it('ふつう以上は、取られるクイーンを逃がす', () => {
        // 白のクイーンが d4 でポーンに当たっている
        const view = viewOf('rnbqkbnr/pp3ppp/4p3/2pp4/3Q4/4P3/PPPP1PPP/RNB1KBNR w KQkq - 0 4');
        ['normal', 'strong'].forEach(level => {
            const command = decide(view, level, { slip: false });
            expect(command.from, level).toBe('d4');
        });
    });

    it('昇格の手は、成る駒を付けて返す（今成らないと、黒のキングにポーンを取られる）', () => {
        const command = decide(viewOf('8/P7/2k5/8/8/8/8/K7 w - - 0 1'), 'normal', { slip: false });
        expect(command).toEqual({ type: 'move', from: 'a7', to: 'a8', promo: 'q' });
    });

    it('ふつうは、ときどき読まずに指す（見落とし）。1手のメイトは必ず指す', () => {
        const queen = viewOf('rnb1kbnr/pppp1ppp/8/4p3/3qP3/2N2N2/PPPP1PPP/R1BQKB1R w KQkq - 0 1');
        const mate = viewOf('6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1');
        let missed = 0;
        for (let ply = 0; ply < 40; ply++) {
            if (uci(decide({ ...queen, ply }, 'normal')) !== 'f3d4') missed++;
            expect(uci(decide({ ...mate, ply }, 'normal')), `${ply}`).toBe('a1a8');
        }
        expect(missed).toBeGreaterThan(8);
        expect(missed).toBeLessThan(35);
    });

    it('同じ局面なら同じ手を返す（ゲームの乱数を使わない）', () => {
        const game = play(newGame(), 'e2e4 e7e5 g1f3');
        const view = createGameView(game, 1);
        CPU_LEVELS.forEach(level => expect(decide(view, level), level).toEqual(decide(structuredClone(view), level)));
    });

    it('やさしいは、いつも合法手を返し、読まずに無作為に指す（局面が変われば手も変わる）', () => {
        const game = newGame();
        const picks = new Set();
        for (const line of ['', 'e2e4', 'e2e4 e7e5', 'd2d4', 'd2d4 d7d5', 'c2c4', 'g1f3', 'g1f3 g8f6']) {
            const view = createGameView(play(newGame(), line), line.split(' ').filter(Boolean).length % 2);
            const command = decide(view, 'easy');
            expect(view.moves.some(m => m.from === command.from && m.to === command.to), line).toBe(true);
            picks.add(uci(command));
        }
        expect(picks.size).toBeGreaterThan(4);
        expect(game.ply).toBe(0);
    });

    it('旧い強さの id は、今の3段階に読み替える', () => {
        expect(CPU_LEVELS).toEqual(['easy', 'normal', 'strong']);
        expect(['expert', 'hard', 'strong'].map(normalizeLevel)).toEqual(['strong', 'strong', 'strong']);
        expect(['easy', 'normal', null, undefined, 'xyz', 'toString'].map(normalizeLevel)).toEqual(['easy', 'normal', 'normal', 'normal', 'normal', 'normal']);
        const view = viewOf('r2qkb1r/pp2nppp/3p4/2pNN1B1/2BnP3/3P4/PPP2PPP/R2bK2R w KQkq - 1 1');
        expect(decide(view, 'expert')).toEqual(decide(view, 'strong'));
    });

    it('やさしい < ふつう < つよい：同じ問題（ただで取れる駒・メイト）で、解ける割合が増える', () => {
        // 局面の数で打ち切るので、時計を止めても同じ結果（マシンの速さによらない）
        // 前の3つは3手読めば解ける（ふつうも解く）。後ろの4つは5手読まないと解けない3手メイト（つよいだけが解く）
        const puzzles = [
            ['rnb1kbnr/pppp1ppp/8/4p3/3qP3/2N2N2/PPPP1PPP/R1BQKB1R w KQkq - 0 1', 'f3d4'],
            ['6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1', 'a1a8'],
            ['r2qkb1r/pp2nppp/3p4/2pNN1B1/2BnP3/3P4/PPP2PPP/R2bK2R w KQkq - 1 1', 'd5f6'],
            ['r1b2b2/4k2N/n2pp2n/8/pP2P2p/P3KPrP/8/RN5q b - - 2 44', 'h1f3'],
            ['r1b4Q/pp1B4/n3N1pr/4P2k/3P2pb/B1P1P3/R1P5/1N3K1R w - - 1 39', 'h8h6'],
            ['8/3bb3/kp4P1/2q5/r7/R1P5/3K4/8 b - - 3 60', 'c5f2'],
            ['4R1rr/7p/5pq1/2p1Pk1P/pp2bPn1/P2B1pP1/4RB2/K6R w - - 5 47', 'd3e4']
        ];
        // 手数（ply）を変えて乱数の種を替え、10回ずつ引いた正解の割合（問題の数だけ足す）
        const solved = (level) => puzzles.reduce((sum, [fen, best]) => {
            let hits = 0;
            for (let ply = 0; ply < 10; ply++) if (uci(decide({ ...viewOf(fen), ply }, level, { slip: false })) === best) hits++;
            return sum + hits / 10;
        }, 0);
        const [easy, normal, strong] = ['easy', 'normal', 'strong'].map(solved);
        expect(easy).toBeLessThan(normal);
        expect(normal).toBeLessThan(strong);
        expect(easy).toBeLessThan(1.5);
        expect(strong).toBeGreaterThan(6.5);
    });

    it('手番でないとき・終わったあとは何もしない', () => {
        const game = newGame();
        expect(decide(createGameView(game, 1), 'normal')).toBe(null);
        play(game, 'f2f3 e7e5 g2g4 d8h4');
        expect(decide(createGameView(game, 0), 'normal')).toBe(null);
    });

    it('勝っている側は、同じ局面を繰り返して引き分けにしない', () => {
        // 白はクイーン得。黒のキングを追い回すうちに、同じ局面を3回にしない
        const game = new Game([{ name: 'A', isCPU: true, cpuLevel: 'strong' }, { name: 'B', isCPU: true, cpuLevel: 'strong' }], { fen: '4k3/8/8/8/8/8/8/3QK3 w - - 0 1' });
        for (let i = 0; i < 120 && !game.isOver(); i++) runCpuStep(game);
        expect(game.result).toEqual({ winner: 0, reason: 'checkmate' });
    });
});

describe('読み', () => {
    it('局面の数で打ち切る（時間ではない）。打ち切っても局面は元に戻る', () => {
        const fen = 'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1';
        const pos = new Position(fen);
        const a = search(pos, { maxDepth: 30, nodeLimit: 30000 });
        const b = search(pos, { maxDepth: 30, nodeLimit: 30000 });
        expect(a.nodes).toBeLessThanOrEqual(30010);
        expect([a.move, a.score, a.depth]).toEqual([b.move, b.score, b.depth]);
        expect(pos.fen()).toBe(fen);
    });

    it('メイトされた側・ステイルメイトの局面は、手がない', () => {
        expect(search(new Position('k7/8/1Q6/8/8/8/8/7K b - - 0 1')).move).toBe(0);
    });

    it('点は手番の側から見る。駒が多い側が高い', () => {
        const pos = new Position('4k3/8/8/8/8/8/8/3QK3 w - - 0 1');
        expect(evaluate(pos)).toBeGreaterThan(500);
        expect(evaluate(new Position('4k3/8/8/8/8/8/8/3QK3 b - - 0 1'))).toBeLessThan(-500);
    });

    it('メイトの点は、近いメイトほど高い', () => {
        const r = search(new Position('6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1'), { maxDepth: 4 });
        expect(r.score).toBe(MATE - 1);
    });

    it('どの強さも、局面の数に上限がある（スマホで1手が数秒以内に収まるように）', () => {
        CPU_LEVELS.forEach(level => expect(LEVELS[level].nodeLimit, level).toBeLessThanOrEqual(150000));
        const view = createGameView(play(newGame(), 'e2e4 e7e5 g1f3 b8c6 f1b5 a7a6'), 0);
        expect(think(view, 'strong').nodes).toBeLessThanOrEqual(150010);
    });
});

describe('引き分けの提案への答え', () => {
    it('負けている CPU は受け、勝っている CPU は断る', () => {
        // 白（人）が提案し、黒（CPU）が答える
        const losing = newGame([false, true], { fen: '4k3/8/8/8/8/8/8/3QK3 w - - 0 1' });
        losing.applyCommand(0, { type: 'offerDraw' });
        expect(wantsDraw(createGameView(losing, 1), 'normal')).toBe(true);
        const winning = newGame([false, true], { fen: '3qk3/8/8/8/8/8/8/4K3 w - - 0 1' });
        winning.applyCommand(0, { type: 'offerDraw' });
        expect(wantsDraw(createGameView(winning, 1), 'normal')).toBe(false);
        expect(decide(createGameView(winning, 1), 'normal')).toEqual({ type: 'declineDraw' });
    });

    it('序盤の互角の局面では、やさしい以外は断る', () => {
        const game = play(newGame([false, true]), 'e2e4 e7e5');
        game.applyCommand(0, { type: 'offerDraw' });
        const view = createGameView(game, 1);
        ['normal', 'strong'].forEach(level => expect(wantsDraw(view, level), level).toBe(false));
    });

    it('runCpuStep は提案に答える', () => {
        const game = newGame([false, true], { fen: '4k3/8/8/8/8/8/8/3QK3 w - - 0 1' });
        game.applyCommand(0, { type: 'offerDraw' });
        expect(runCpuStep(game)).toBe(true);
        expect(game.result).toEqual({ winner: null, reason: 'agreement' });
    });
});

describe('CPU どうしの対戦', () => {
    // 読みは局面の数で打ち切るが、時間（8秒）の安全弁もある。遅いマシンでは安全弁で読みが浅くなり、結果が変わりうる
    // 対戦の間は Date.now を止めて安全弁を働かせず、局面の数だけで打ち切る（マシンの速さで手が変わらない）
    // 遅いマシンでは時間だけがかかるので、上限を長めにとる
    beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); });
    afterEach(() => { vi.useRealTimers(); });
    const MATCH_TIMEOUT = 240000;

    it('最後まで進み、強いほど勝ち越す（ふつう 対 やさしい）', () => {
        const r = runMatches({ games: 6, a: 'normal', b: 'easy' });
        expect(r.stuck).toBe(0);
        expect(r.winsA).toBeGreaterThan(r.winsB);
    }, MATCH_TIMEOUT);

    // つよい 対 ふつう は時間がかかるので、scripts/cpu-match.mjs で測る（README に結果を書く）
    it('つよい 対 やさしい も最後まで進み、つよいが全部勝つ', () => {
        const r = runMatches({ games: 2, a: 'strong', b: 'easy' });
        expect(r.stuck).toBe(0);
        expect(r.winsA).toBe(2);
    }, MATCH_TIMEOUT);
});

describe('手の並び・評価・アヒルの候補の固定', () => {
    it('決まった局面の手の並び・評価・アヒルの候補が変わらない（計算を速くしても同じ）', () => {
        const hash = createHash('sha1');
        for (const options of [{}, { drops: true }, { ducks: true }, { double: true }]) {
            const pos = new Position(undefined, options);
            for (let ply = 0; ply < 80; ply++) {
                const moves = pos.generate([]);
                hash.update(JSON.stringify([moves, pos.generate([], true), evaluate(pos)]));
                if (options.ducks) hash.update(JSON.stringify([duckChoices(pos, pos.duck, 1), duckChoices(pos, pos.duck, 4)]));
                const legal = options.ducks ? moves : moves.filter((m) => {
                    if (!pos.make(m)) return false;
                    pos.unmake();
                    return true;
                });
                if (!legal.length || pos.kings.some((k, c) => !(pos.board[k] && pos.board[k] >> 3 === c))) break;
                pos.makeUnchecked(legal[(ply * 7) % legal.length]);
                if (options.ducks) pos.duck = duckChoices(pos, pos.duck, 1)[0];
            }
        }
        expect(hash.digest('hex')).toBe('0470416ec9003dbbe7d1341711814a21ba25459a');
    });
});
