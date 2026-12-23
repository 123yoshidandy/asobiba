import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { decide, chooseMove, runCpuStep, normalizeLevel, CPU_LEVELS, LEVELS } from '../public/js/cpu-player.js';
import { analyze, evaluate, MATE } from '../public/js/engine.js';
import { Position, sqOf, KI } from '../public/js/rules.js';
import { runMatches } from '../scripts/cpu-match.mjs';
import { newGame, setPosition, move } from './helpers.js';

describe('CPU', () => {
    it('ふつう以上は、1手で詰ませる手を選ぶ（頭金）', () => {
        for (const level of CPU_LEVELS.filter(l => l !== 'easy')) {
            const game = setPosition(newGame([true, true]), '4k4/9/4P4/9/9/9/9/9/4K4 b G');
            expect(decide(game, level), level).toEqual({ type: 'drop', piece: KI, to: sqOf(5, 2) });
        }
    });

    it('つよいは、ただで取られる大駒をそのままにしない', () => {
        // 先手の飛 2五 が、後手の銀 3四 に取られる位置にいる
        for (const level of ['strong']) {
            const game = setPosition(newGame([true, true]), '4k4/9/9/6s2/7R1/9/9/9/4K4 b -');
            const command = decide(game, level);
            game.applyCommand(0, command);
            // 指したあと、後手が飛をただで取れない
            const after = analyze(game.pos, { depth: 1 });
            expect(after.scored[0].score, level).toBeLessThan(500);
        }
    });

    it('ふつうは、ときどき読まずに指す（見落とし）。1手の詰みは必ず指す', () => {
        const picks = new Set();
        for (let ply = 0; ply < 40; ply++) {
            const game = newGame([true, true]);
            game.ply = ply;
            picks.add(JSON.stringify(decide(game, 'normal')));
            const mate = setPosition(newGame([true, true]), '4k4/9/4P4/9/9/9/9/9/4K4 b G');
            mate.ply = ply;
            expect(decide(mate, 'normal'), `${ply}`).toEqual({ type: 'drop', piece: KI, to: sqOf(5, 2) });
        }
        expect(picks.size).toBeGreaterThan(8);
    });

    it('同じ局面なら同じ手を選ぶ', () => {
        const a = newGame([true, true]);
        const b = newGame([true, true]);
        for (let i = 0; i < 6; i++) {
            runCpuStep(a);
            runCpuStep(b);
        }
        expect(a.commands).toEqual(b.commands);
    });

    it('連続王手の千日手で負ける手は選ばず、相手の連続王手の千日手で勝てる手は選ぶ', () => {
        // 後手の番から：後手玉 1一・2一、先手の飛 1九・2九 の往復で、12手目に4回目
        const cycle = [move(sqOf(1, 1), sqOf(2, 1)), move(sqOf(1, 9), sqOf(2, 9)), move(sqOf(2, 1), sqOf(1, 1)), move(sqOf(2, 9), sqOf(1, 9))];
        const game = setPosition(newGame([true, true]), '8k/9/9/9/9/9/9/9/K7R w -');
        for (let i = 0; i < 11; i++) expect(game.applyCommand((i + 1) % 2, cycle[i % 4])).toBe(true);
        // 先手が 1九へ戻すと、連続王手の千日手で先手の負け。別の手を選ぶ
        const sente = decide(game, 'strong');
        expect(sente).not.toEqual(cycle[3]);
        // 先手の連続王手の千日手で、後手が勝てる局面
        const game2 = setPosition(newGame([true, true]), '8k/9/9/9/9/9/9/9/K6R1 b -');
        const cycle2 = [move(sqOf(2, 9), sqOf(1, 9)), move(sqOf(1, 1), sqOf(2, 1)), move(sqOf(1, 9), sqOf(2, 9)), move(sqOf(2, 1), sqOf(1, 1))];
        for (let i = 0; i < 11; i++) expect(game2.applyCommand(i % 2, cycle2[i % 4])).toBe(true);
        expect(decide(game2, 'normal')).toEqual(cycle2[3]);
    });

    it('局面の数で打ち切る（時間は使わない）', () => {
        const pos = Position.initial();
        const r = analyze(pos, { depth: 1, maxDepth: 8, nodeLimit: 5000 });
        expect(r.nodes).toBeLessThanOrEqual(5001);
        expect(r.depth).toBeGreaterThanOrEqual(1);
        expect(r.depth).toBeLessThan(8);
        expect(r.scored.length).toBe(30);
    });

    it('局面の点は手番の側から見る（先後を入れ替えると符号が逆になる）', () => {
        const a = Position.fromSfen('4k4/9/9/9/9/9/9/9/4K4 b R');
        const b = Position.fromSfen('4k4/9/9/9/9/9/9/9/4K4 w R');
        expect(evaluate(a)).toBeGreaterThan(500);
        expect(evaluate(b)).toBe(-evaluate(a));
    });

    it('旧い強さの id は、今の3段階に読み替える', () => {
        expect(CPU_LEVELS).toEqual(['easy', 'normal', 'strong']);
        expect(['expert', 'hard', 'strong'].map(normalizeLevel)).toEqual(['strong', 'strong', 'strong']);
        expect(['easy', 'normal', null, undefined, 'xyz', 'toString'].map(normalizeLevel)).toEqual(['easy', 'normal', 'normal', 'normal', 'normal', 'normal']);
        const game = setPosition(newGame([true, true]), '4k4/9/9/6s2/7R1/9/9/9/4K4 b -');
        expect(decide(game, 'expert')).toEqual(decide(game, 'strong'));
    });

    it('やさしいは、いつも合法手を返し、読まずにほとんど無作為に指す', () => {
        const game = newGame([true, true]);
        const picks = new Set();
        for (let i = 0; i < 20 && !game.isOver(); i++) {
            const command = decide(game, 'easy');
            picks.add(JSON.stringify(command));
            expect(game.applyCommand(game.current, command), JSON.stringify(command)).toBe(true);
        }
        expect(picks.size).toBe(20);
    });

    it('やさしい > ふつう >= つよい：同じ局面での、最善手との点の差（損）の合計が小さくなる', () => {
        // やさしいで進めた局面から、3手読みの全手の点を物差しにして、各強さが選んだ手の損を足す。局面の数で打ち切るので、マシンの速さによらない
        const game = newGame([true, true]);
        const loss = { easy: 0, normal: 0, strong: 0 };
        for (let i = 0; i < 10 && !game.isOver(); i++) {
            for (let k = 0; k < 4 && !game.isOver(); k++) runCpuStep(game);
            const { scored } = analyze(game.pos.clone(), { depth: 3, nodeLimit: 60000 });
            const best = Math.max(...scored.map(s => s.score));
            for (const level of CPU_LEVELS) {
                const picked = chooseMove(game, level);
                loss[level] += best - scored.find(s => s.move === picked).score;
            }
        }
        expect(loss.easy).toBeGreaterThan(loss.normal);
        expect(loss.normal).toBeGreaterThanOrEqual(loss.strong);
    });

    it('強さの設定がそろっている', () => {
        expect(CPU_LEVELS.every(level => LEVELS[level])).toBe(true);
        expect(MATE).toBeGreaterThan(10000);
    });

    // 時計のない試合では、読みは局面の数だけで打ち切る（maxMs を渡さない）ので、マシンの速さで結果は変わらない
    // 遅いマシンでは時間だけがかかるので、上限を長めにとる
    it('CPU どうしの試合が最後まで進み、ふつうがやさしいに勝ち越す', () => {
        const r = runMatches({ games: 4, a: 'normal', b: 'easy', maxPly: 300 });
        expect(r.stuck).toBe(0);
        expect(r.winsA).toBeGreaterThan(r.winsB);
    }, 240000);

    it('記録から再現できる（CPU の手も同じ入口を通る）', () => {
        const game = new Game([{ isCPU: true, cpuLevel: 'easy' }, { isCPU: true, cpuLevel: 'normal' }]);
        for (let i = 0; i < 20 && !game.isOver(); i++) runCpuStep(game);
        const replayed = Game.replay(game.players, game.options, game.commands);
        expect(replayed.pos.toSfen()).toBe(game.pos.toSfen());
    });
});
