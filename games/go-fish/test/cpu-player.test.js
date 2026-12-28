import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { normalizeLevel, LEVELS, PROFILES, chooseCpuCommand, decideCommand, inferKnowledge, holdChance, cpuActors, runCpuStep } from '../public/js/cpu-player.js';
import { createRandom } from '../public/js/random.js';
import { runMatches } from '../scripts/cpu-match.mjs';
import { players, makeGame, setup } from './helpers.js';

const viewFor = (game, seat) => createGameView(game, seat, { since: game.logs.length, events: false });

// 席1が 7 をたずねて外し（席1は 7 を持っている）、そのあと席0の番になった局面
function knownSeven() {
    const game = makeGame(1, 3);
    setup(game, { hands: [['3S', '7S', 'KC'], ['7H', '2S'], ['AS', '4C']], pond: ['5C', '6C', '8C', '9C'], turn: 1 });
    game.applyCommand(1, { type: 'ask', target: 2, rank: '7' });   // 席2は持っていない → 山札から引いて、席2へ
    game.applyCommand(2, { type: 'ask', target: 1, rank: 'A' });   // 席1は持っていない → 席0へ
    return game;
}

describe('強さ', () => {
    it('3段階で、古い名前は読み替える', () => {
        expect(Object.keys(LEVELS)).toEqual(['easy', 'normal', 'strong']);
        expect(Object.values(LEVELS)).toEqual(['やさしい', 'ふつう', 'つよい']);
        expect(['easy', 'practice', 'normal', 'hard', 'expert', 'strong', 'x', undefined].map(normalizeLevel))
            .toEqual(['easy', 'easy', 'normal', 'strong', 'strong', 'strong', 'normal', 'normal']);
    });

    it('やさしい < ふつう < つよい（勝ちの割合で比べる）', () => {
        const strong4 = runMatches({ games: 800, profiles: ['strong', 'normal', 'normal', 'normal'] });
        const normal4 = runMatches({ games: 800, profiles: ['normal', 'easy', 'easy', 'easy'] });
        const strong2 = runMatches({ games: 2000, profiles: ['strong', 'normal'] });
        const normal2 = runMatches({ games: 2000, profiles: ['normal', 'easy'] });
        expect(strong4.stuck + normal4.stuck + strong2.stuck + normal2.stuck).toBe(0);
        // 4人で公平なら 25%（同じ数なら、みんな勝ちなので少し上がる）。強い順に、はっきり勝ち越す
        expect(strong4.wins[0] / 800).toBeGreaterThan(0.6); // 約67%。800局の誤差の幅（約3）より下
        expect(normal4.wins[0] / 800).toBeGreaterThan(0.4);
        // 2人は、運が大きい。それでも、強いほうが勝ち越す
        expect(strong2.wins[0] / 2000).toBeGreaterThan(0.53); // 約56%。2000局の誤差の幅（約2）より下
        expect(normal2.wins[0] / 2000).toBeGreaterThan(0.51);
    });
});

describe('たずねた記録からの推論', () => {
    it('たずねた人はその数字を持っている。持っていないと答えた人は持っていない', () => {
        const game = knownSeven();
        const know = inferKnowledge(viewFor(game, 0));
        expect(know.holds[1].has('7')).toBe(true);
        expect(know.lacks[2].has('7')).toBe(true);
        expect(know.lacks[1].has('A')).toBe(true);
        expect(know.holds[2].has('A')).toBe(true);
    });

    it('渡した人は、その数字を持っていない。ブックになった数字は外す', () => {
        const game = makeGame(1, 2);
        setup(game, { hands: [['7S', '7H', '7D', '3S'], ['7C', 'KC']], pond: ['2C'], turn: 0 });
        game.applyCommand(0, { type: 'ask', target: 1, rank: '7' });
        const know = inferKnowledge(viewFor(game, 1));
        expect(know.holds[1].size).toBe(0);
        expect(know.holds[0].has('7')).toBe(false);   // ブックになった
    });

    it('持っていると分かる相手は、見込みが高い。持っていないと答えた相手は、見込みが低い', () => {
        const view = viewFor(knownSeven(), 0);
        const know = inferKnowledge(view);
        expect(holdChance(view, know, 1, '7')).toBeGreaterThan(0.9);
        expect(holdChance(view, know, 2, '7')).toBeLessThan(0.2);
    });
});

describe('CPU の決め方', () => {
    it('つよい：持っていると分かる相手に、その数字をたずねる', () => {
        const view = viewFor(knownSeven(), 0);
        for (let seed = 1; seed <= 20; seed++) expect(decideCommand(view, createRandom(seed), PROFILES.strong)).toEqual({ type: 'ask', target: 1, rank: '7' });
    });

    it('つよい：同じ見込みなら、多く持つ数字を選び、3枚持っていればブックを狙う', () => {
        const game = makeGame(1, 2);
        setup(game, { hands: [['3S', '3H', '9D', '9C', '9S', 'KC'], ['2S', '4D', '5D']], pond: ['5C', '6C'], turn: 0 });
        const view = viewFor(game, 0);
        for (let seed = 1; seed <= 20; seed++) expect(decideCommand(view, createRandom(seed), PROFILES.strong).rank).toBe('9');
    });

    it('同じ局面では同じ手を選び、ゲームの状態を変えない', () => {
        const game = new Game(players(4, true), { seed: 9 });
        const before = JSON.stringify(game.persist());
        const a = chooseCpuCommand(game, game.turn, PROFILES.strong);
        const b = chooseCpuCommand(game, game.turn, PROFILES.strong);
        expect(a).toEqual(b);
        expect(JSON.stringify(game.persist())).toBe(before);
    });

    it('どの強さでも、いつも合法な手（持っている数字・手札のある相手）を選ぶ', () => {
        ['easy', 'normal', 'strong', 'random'].forEach(level => {
            const game = new Game(players(4, true), { seed: 3 });
            for (let i = 0; i < 60 && !game.isOver(); i++) {
                const seat = game.turn;
                const command = chooseCpuCommand(game, seat, PROFILES[level]);
                expect(game.players[seat].hand.some(c => c[0] === command.rank), `${level}: ${JSON.stringify(command)}`).toBe(true);
                expect(game.targets(seat)).toContain(command.target);
                expect(game.applyCommand(seat, command), game.lastError).toBe(true);
            }
        });
    });

    it('手番の CPU を動かし、全員 CPU なら、どの強さでも最後まで進む', () => {
        ['easy', 'normal', 'strong', 'random'].forEach((level, i) => {
            const game = new Game(players(4, true), { seed: 20 + i });
            let steps = 0;
            while (!game.isOver() && steps++ < 3000) {
                const seat = cpuActors(game)[0];
                expect(seat).toBe(game.turn);
                expect(runCpuStep(game, seat, PROFILES[level])).toBe(true);
            }
            expect(game.isOver()).toBe(true);
        });
    });

    it('人の番は動かさない', () => {
        const game = new Game([{ name: 'A', isCPU: false }, { name: 'B', isCPU: true }], { seed: 1 });
        expect(cpuActors(game)).toEqual([]);
        expect(runCpuStep(game, 1)).toBe(false);
    });

    it('CPU に見えるのは、自分の手札と全員のたずねた記録だけ（相手の手札・山札は入らない）', () => {
        const game = knownSeven();
        const view = viewFor(game, 0);
        expect(view.hand).toEqual(game.players[0].hand);
        expect(view.pond).toBeUndefined();
        view.players.forEach(p => expect(p.hand).toBeUndefined());
        expect(JSON.stringify(view)).not.toContain('4C');   // 席2の手札
    });
});
