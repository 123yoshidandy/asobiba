import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { normalizeLevel, LEVELS, PROFILES, decide, chooseCpuCommand, maxChain, cpuActors, runCpuStep } from '../public/js/cpu-player.js';
import { createRandom } from '../public/js/random.js';
import { runMatches } from '../scripts/cpu-match.mjs';
import { players, makeGame, setup, snapshot } from './helpers.js';

describe('強さ', () => {
    it('3段階で、古い名前は読み替える', () => {
        expect(Object.keys(LEVELS)).toEqual(['easy', 'normal', 'strong']);
        expect(Object.values(LEVELS)).toEqual(['やさしい', 'ふつう', 'つよい']);
        expect(['easy', 'practice', 'normal', 'hard', 'expert', 'strong', 'x', undefined].map(normalizeLevel))
            .toEqual(['easy', 'easy', 'normal', 'strong', 'strong', 'strong', 'normal', 'normal']);
    });

    it('やさしい < ふつう < つよい（2人で対戦して、勝ちの割合で比べる）', () => {
        const games = 1500;
        const rate = (r) => r.wins[0] / r.finished;
        // つよいは1手が重いので、打ってみる回数を減らし、試合数も少なくする
        const full = PROFILES.strong.rollouts;
        PROFILES.strong.rollouts = 300;
        const strongVsNormal = runMatches({ games: 400, profiles: ['strong', 'normal'] });
        PROFILES.strong.rollouts = full;
        const normalVsEasy = runMatches({ games, profiles: ['normal', 'easy'] });
        expect(strongVsNormal.stuck + normalVsEasy.stuck).toBe(0);
        expect(rate(strongVsNormal)).toBeGreaterThan(0.5);
        expect(rate(strongVsNormal)).toBeGreaterThan(strongVsNormal.wins[1] / strongVsNormal.finished + 0.05);
        expect(rate(normalVsEasy)).toBeGreaterThan(0.55);
    });
});

describe('続けて出せる枚数', () => {
    it('列ごとに1枚まで。山の上が変わっても数える', () => {
        expect(maxChain(['4S', '3D', null, null, null], ['5C', '9H'])).toBe(2);
        expect(maxChain(['4S', '6D', null, null, null], ['5C', '9H'])).toBe(1);
        expect(maxChain(['4S', '6D', null, null, null], ['5C', '5H'])).toBe(2);
        expect(maxChain(['TS', 'JD', null, null, null], ['5C', '9H'])).toBe(2);
        expect(maxChain(['2S', '8D', null, null, null], ['5C', '5H'])).toBe(0);
        expect(maxChain([null, null, null, null, null], ['5C', '5H'])).toBe(0);
    });
});

describe('CPU の決め方', () => {
    it('つよいは、伏せた札をのぞかない（中身が違っても、同じ手になる）', () => {
        const game = new Game(players(true), { seed: 11 });
        const seat = game.turn;
        const a = chooseCpuCommand(game, seat, PROFILES.strong);
        // 伏せた札（列の下と山札）を、席をまたいで入れ替える
        const [me, opp] = [game.players[seat], game.players[1 - seat]];
        [me.draw, opp.draw] = [opp.draw, me.draw];
        const [top, other] = [me.cols[4].at(-1), opp.cols[4].at(-1)];
        [me.cols[4], opp.cols[4]] = [[...opp.cols[4].slice(0, -1), top], [...me.cols[4].slice(0, -1), other]];
        expect(chooseCpuCommand(game, seat, PROFILES.strong)).toEqual(a);
    });

    it('同じ局面では同じ手を選び、ゲームの状態を変えない', () => {
        const game = new Game(players(true), { seed: 9 });
        const before = snapshot(game);
        const a = chooseCpuCommand(game, game.turn, PROFILES.strong);
        const b = chooseCpuCommand(game, game.turn, PROFILES.strong);
        expect(a).toEqual(b);
        expect(snapshot(game)).toBe(before);
    });

    it('どの強さでも、出せる手だけを選ぶ（出せる札がなければパス）', () => {
        ['easy', 'normal', 'strong', 'random'].forEach(level => {
            for (let seed = 1; seed <= 20; seed++) {
                const game = new Game(players(true), { seed });
                for (let i = 0; i < 400 && !game.isOver(); i++) {
                    const seat = cpuActors(game)[0];
                    const command = chooseCpuCommand(game, seat, PROFILES[level]);
                    if (game.playable(seat).length === 0) expect(command.type).toBe('pass');
                    expect(game.applyCommand(seat, command), `${level} ${game.lastError}`).toBe(true);
                }
            }
        });
    });

    it('列を出し切れる手があれば、つよいは必ずそれを選ぶ', () => {
        const game = makeGame(1);
        setup(game, { cols: [[['4S'], ['5D'], [], [], []], [['9C'], ['9D'], [], [], []]], piles: [['3C'], ['KD']], turn: 0 });
        // 5D は 4S の上に重ねられないので出せない。4S だけが出せるが、列は残る
        const command = chooseCpuCommand(game, 0, PROFILES.strong);
        expect(command).toMatchObject({ type: 'play', col: 0 });
        setup(game, { cols: [[['4S'], [], [], [], []], [['9C'], ['9D'], [], [], []]], piles: [['3C'], ['KD']], turn: 0 });
        expect(chooseCpuCommand(game, 0, PROFILES.strong)).toEqual({ type: 'play', col: 0, pile: 0 });
    });

    it('つよいは、相手が出せなくなる形で止めることがある', () => {
        const game = makeGame(1);
        // 席0：5S は 4C にも 6D にも出せる。出すと山の上が 5 になり、相手の 4H・6H がどちらも出せるようになる
        setup(game, { cols: [[['5S'], ['9H'], [], [], []], [['6H'], ['4H'], [], [], []]], piles: [['4C'], ['QD']], turn: 0 });
        const view = createGameView(game, 0, { events: false });
        const command = decide(view, createRandom(1), PROFILES.strong);
        expect(command.type).toBe('play');
    });
});
