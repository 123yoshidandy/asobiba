import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { normalizeLevel, LEVELS, PROFILES, decide, chooseCpuCommand, cpuActors, runCpuStep } from '../public/js/cpu-player.js';
import { createRandom } from '../public/js/random.js';
import { runMatches } from '../scripts/cpu-match.mjs';
import { players, makeGame, setup, snapshot } from './helpers.js';

const viewFor = (state, seat = 0) => {
    const game = makeGame(1);
    setup(game, { turn: seat, ...state });
    return createGameView(game, seat, { events: false });
};
const base = { hands: [['9S', '9H', '9D', '9C', 'TS'], ['9S', '9H', '9D', '9C', 'TS']], builds: [[], [], [], []] };

describe('強さ', () => {
    it('3段階で、古い名前は読み替える', () => {
        expect(Object.keys(LEVELS)).toEqual(['easy', 'normal', 'strong']);
        expect(Object.values(LEVELS)).toEqual(['やさしい', 'ふつう', 'つよい']);
        expect(['easy', 'practice', 'normal', 'hard', 'expert', 'strong', 'x', undefined].map(normalizeLevel))
            .toEqual(['easy', 'easy', 'normal', 'strong', 'strong', 'strong', 'normal', 'normal']);
    });

    it('やさしい < ふつう < つよい（シード付きの対戦で、勝ちの割合を比べる）', () => {
        const games = 400;
        const rate = (r) => r.wins[0] / r.finished;
        const strongVsNormal = runMatches({ games, profiles: ['strong', 'normal'] });
        const normalVsEasy = runMatches({ games, profiles: ['normal', 'easy'] });
        expect(strongVsNormal.stuck + normalVsEasy.stuck).toBe(0);
        expect(rate(strongVsNormal)).toBeGreaterThan(0.65);
        expect(rate(normalVsEasy)).toBeGreaterThan(0.65);
    });
});

describe('CPU の決め方', () => {
    it('同じ局面では同じ手を選び、ゲームの状態を変えない', () => {
        const game = new Game(players(true), { seed: 9 });
        const before = snapshot(game);
        const a = chooseCpuCommand(game, game.turn, PROFILES.strong);
        const b = chooseCpuCommand(game, game.turn, PROFILES.strong);
        expect(a).toEqual(b);
        expect(snapshot(game)).toBe(before);
    });

    it('どの強さでも、通る手だけを選ぶ（最後まで一度も断られない）', () => {
        ['easy', 'normal', 'strong', 'random'].forEach(level => {
            for (let seed = 1; seed <= 15; seed++) {
                const game = new Game(players(true), { seed, stock: 10 });
                for (let i = 0; i < 3000 && !game.isOver(); i++) {
                    const seat = cpuActors(game)[0];
                    const command = chooseCpuCommand(game, seat, PROFILES[level]);
                    expect(game.applyCommand(seat, command), `${level} シード ${seed}：${game.lastError}`).toBe(true);
                }
            }
        });
    });

    it('個人の山札を出せるときは、必ず出す（ふつう・つよい）', () => {
        const view = viewFor({ ...base, stocks: [['3S', 'AD'], ['3D', '4H']] });
        ['normal', 'strong'].forEach(level => {
            expect(decide(view, createRandom(1), PROFILES[level])).toMatchObject({ type: 'play', from: 'stock' });
        });
    });

    it('つよいは、K を温存する（個人の山札を出す助けにならないとき）', () => {
        const view = viewFor({ hands: [['KS', 'AS', '9H', '9D', '9C'], ['9S', '9H', '9D', '9C', 'TS']], stocks: [['QS', '5D'], ['3D', '4H']], builds: [[], [], [], []] });
        expect(decide(view, createRandom(1), PROFILES.strong)).toMatchObject({ type: 'play', card: 'AS' });
    });

    it('つよいは、個人の山札を出せる高さまで山を進める', () => {
        // 個人の山札の一番上は 4：山が 3 の高さになれば出せる。3 を出して届かせる
        const view = viewFor({ hands: [['3S', '9H', '9D', '9C', 'TS'], ['9S', '9H', '9D', '9C', 'TS']], stocks: [['QS', '4D'], ['3D', '4H']], builds: [['AC', '2C'], ['AH'], [], []] });
        expect(decide(view, createRandom(1), PROFILES.strong)).toMatchObject({ type: 'play', card: '3S', to: 0 });
    });

    it('出せる札がなければ捨てる。K は捨てない（つよい）。手札がなければパス', () => {
        const view = viewFor({ hands: [['KS', '9H', '9D', '9C', 'TS'], ['9S', '9H', '9D', '9C', 'TS']], stocks: [['QS', '5D'], ['3D', '4H']], builds: [['AC', '2C', '3C', '4C', '5C', '6C', '7C', '8C', '9C', 'TC', 'JC'], ['AH', '2H', '3H', '4H', '5H', '6H', '7H', '8H', '9H', 'TH', 'JH'], ['AD', '2D'], ['AS', '2S']] });
        // K は出せるので、ここは出す手になる。手札から K を抜いて確かめる
        const noPlay = viewFor({ hands: [['9H', '9D', '9C', 'TS', 'JS'], ['9S', '9H', '9D', '9C', 'TS']], stocks: [['QS', '5D'], ['3D', '4H']], builds: [['AC'], ['AH'], ['AD'], ['AS']] });
        expect(view.plays.length).toBeGreaterThan(0);
        const command = decide(noPlay, createRandom(1), PROFILES.strong);
        expect(command.type).toBe('discard');
        expect(command.card).not.toBe('KS');
        const none = viewFor({ hands: [[], ['9S', '9H', '9D', '9C', 'TS']], stocks: [['QS', '5D'], ['3D', '4H']], builds: [['AC'], ['AH'], ['AD'], ['AS']] });
        expect(decide(none, createRandom(1), PROFILES.strong)).toEqual({ type: 'pass' });
    });

    it('捨てるときは、大きい札の上に小さい札を重ねる（つよい）', () => {
        const view = viewFor({
            hands: [['4H', '9H', 'JD', 'QC', 'QD'], ['9S', '9H', '9D', '9C', 'TS']], stocks: [['QS', '5D'], ['3D', '4H']],
            discards: [[['TS'], ['2S'], ['5S', '5C'], ['8S']], []], builds: [['AC', '2C'], ['AH', '2H', '3H', '4H', '5H', '6H', '7H', '8H', '9H', 'TH', 'JH'], ['AD', '2D', '3D', '4D', '5D', '6D', '7D', '8D', '9D'], []]
        });
        view.plays = [];
        const command = decide(view, createRandom(1), PROFILES.strong);
        expect(command.type).toBe('discard');
        const me = view.players[0];
        const top = me.discards[command.to].at(-1);
        // 重ねる先の一番上は、捨てる札より大きいか、空の山
        const rank = (c) => 'A23456789TJQ'.indexOf(c[0]);
        expect(top === undefined || rank(top) >= rank(command.card)).toBe(true);
    });

    it('決められなかったときも、通る手を打つ', () => {
        const game = new Game(players(true), { seed: 3 });
        const ok = runCpuStep(game, game.turn, { kind: 'strong', broken: true });
        expect(ok).toBe(true);
    });

    it('相手の番には打たない', () => {
        const game = new Game(players(true), { seed: 3 });
        expect(runCpuStep(game, 1 - game.turn)).toBe(false);
    });
});
