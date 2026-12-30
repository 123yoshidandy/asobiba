import { describe, it, expect } from 'vitest';
import Game, { DECK, canAttack, canUse, canDrive } from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep, SEARCH } from '../public/js/cpu-player.js';

// 対局を進めるだけなので、つよいの試し打ちは少なくする
SEARCH.rollouts = 60;

const players = (n) => Array.from({ length: n }, (_, i) => ({ name: `P${i + 1}`, isCPU: true }));
const car = (extra = {}) => ({ km: 0, long: 0, green: true, battle: null, limited: false, safeties: [], ...extra });
const autoPlay = (game, level = 'normal') => {
    for (let i = 0; i < 2000 && !game.isOver(); i++) expect(runCpuStep(game, game.actors()[0], level), game.lastError).toBe(true);
    return game;
};
// 手番の席の手札と、相手の車を決める
const rig = (hand, other = car(), mine = car()) => {
    const game = new Game(players(2), { seed: 1 });
    const seat = game.turn;
    const to = 1 - seat;
    game.hands[seat] = [...hand];
    game.hands[to] = ['d25'];
    game.cars[seat] = mine;
    game.cars[to] = other;
    return { game, seat, to };
};

describe('札を使える条件', () => {
    it('青信号がないと走れず、目標を超える距離と、制限中の75km以上は出せない', () => {
        expect(canUse('d100', car({ green: false }), 700)).toBe(false);
        expect(canUse('d100', car({ km: 650 }), 700)).toBe(false);
        expect(canUse('d50', car({ km: 650 }), 700)).toBe(true);
        expect(canUse('d75', car({ limited: true }), 700)).toBe(false);
        expect(canUse('d200', car({ long: 2 }), 700)).toBe(false);
        expect(canUse('d25', car({ green: false, safeties: ['sSiren'] }), 700)).toBe(true);
    });

    it('じゃまは走っている相手にだけ。守る札を出した相手には出せない', () => {
        expect(canAttack('hGas', car())).toBe(true);
        expect(canAttack('hGas', car({ green: false }))).toBe(false);
        expect(canAttack('hGas', car({ safeties: ['sTank'] }))).toBe(false);
        expect(canAttack('hLimit', car({ green: false }))).toBe(true);
        expect(canAttack('hStop', car({ safeties: ['sSiren'] }))).toBe(false);
    });

    it('事故は、直したあと青信号で走り出す', () => {
        const { game, seat, to } = rig(['hCrash']);
        expect(game.applyCommand(seat, { type: 'play', index: 0, target: to })).toBe(true);
        expect(game.cars[to].battle).toBe('hCrash');
        game.hands[to] = ['rRepair', 'rGo'];
        expect(game.applyCommand(to, { type: 'play', index: 0 })).toBe(true);
        expect(canDrive(game.cars[to])).toBe(false);
    });

    it('守る札を持っている相手は、自動で防いで番をもらう', () => {
        const { game, seat, to } = rig(['hTire', 'd25']);
        game.hands[to] = ['sTire'];
        expect(game.applyCommand(seat, { type: 'play', index: 0, target: to })).toBe(true);
        expect(game.cars[to].safeties).toContain('sTire');
        expect(game.cars[to].battle).toBe(null);
        expect(game.turn).toBe(to);
    });

    it('守る札を出すともう一度自分の番。ちょうど着いたら勝ち', () => {
        const { game, seat } = rig(['sDriver', 'd50'], car(), car({ km: 650 }));
        expect(game.applyCommand(seat, { type: 'play', index: 0 })).toBe(true);
        expect(game.turn).toBe(seat);
        expect(game.applyCommand(seat, { type: 'play', index: game.hands[seat].indexOf('d50') })).toBe(true);
        expect(game.isOver()).toBe(true);
        expect(game.winners).toEqual([seat]);
    });
});

describe('進行', () => {
    it.each([[2, '700'], [3, '700'], [4, '1000']])('%i人・%skm の CPU だけの対局が終わる', (n, target) => {
        for (let seed = 1; seed <= 5; seed++) {
            const game = autoPlay(new Game(players(n), { seed, target }), seed % 2 ? 'strong' : 'easy');
            expect(game.isOver()).toBe(true);
            expect(game.winners.length).toBeGreaterThan(0);
        }
        expect(DECK.length).toBe(106);
    });

    it('ほかの人の手札・山札・シードはビューに入らない', () => {
        const game = new Game(players(3), { seed: 2 });
        const view = createGameView(game, 0);
        expect(view.hand).toEqual(game.hands[0]);
        expect(view.players.map(p => p.count)).toEqual(game.hands.map(h => h.length));
        expect(view).not.toHaveProperty('deck');
        expect(view).not.toHaveProperty('hands');
        expect(JSON.stringify(view)).not.toContain('seed');
    });

    it('記録からの再現', () => {
        const game = autoPlay(new Game(players(3), { seed: 7, target: '1000' }));
        const saved = JSON.parse(JSON.stringify(game.persist()));
        const again = Game.replay(saved.players, saved.options, saved.commands);
        expect(again.cars).toEqual(game.cars);
        expect(again.winners).toEqual(game.winners);
    });
});
