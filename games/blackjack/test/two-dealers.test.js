import { describe, it, expect } from 'vitest';
import Game, { handNet, START_CHIPS } from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep, cpuActors, PROFILES } from '../public/js/cpu-player.js';
import { players, dealWith } from './helpers.js';

const make = (seed, options = {}, count = 1) => new Game(players(count), { seed, dealers: 2, ...options });
// 親が2人のときの配る順は、席・親1・親2、席・親1・親2
const deal = (game, cards, amount = 100, amount2 = 50) => {
    game.shoe.push(...[...cards].reverse());
    game.applyCommand(0, { type: 'bet', amount, amount2 });
};

describe('親が2人', () => {
    it.each([false, true])('CPU だけで最後まで進み、記録から再現できて、チップの出入りが合う（2枚見せる=%s）', (exposed) => {
        for (let seed = 1; seed <= 8; seed++) {
            const game = make(seed, { exposed, rounds: 30 }, 4);
            game.players.forEach(p => { p.isCPU = true; });
            const paid = game.players.map(() => 0);
            for (let i = 0; i < 20000 && !game.isOver(); i++) {
                const before = game.events.at(-1)?.seq ?? 0;
                const seat = cpuActors(game)[0];
                expect(runCpuStep(game, seat, PROFILES[['easy', 'normal', 'strong', 'random'][seat]])).toBe(true);
                for (const e of game.events.filter(e => e.seq > before && e.type === 'settle')) {
                    e.state.players.forEach(p => { paid[p.id] += p.hands.reduce((s, h) => s + handNet(h), 0); });
                }
            }
            expect(game.isOver()).toBe(true);
            game.players.forEach((p, i) => expect(p.chips).toBe(START_CHIPS + paid[i]));
            const saved = JSON.parse(JSON.stringify(game.persist()));
            expect(Game.replay(saved.players, saved.options, saved.commands).players).toEqual(game.players);
        }
    });

    it('賭けは親ごと。合計が手持ちを超える賭けは断る', () => {
        const game = make(1);
        expect(game.applyCommand(0, { type: 'bet', amount: 100 })).toBe(false);
        game.players[0].chips = 100;
        expect(game.applyCommand(0, { type: 'bet', amount: 60, amount2: 50 })).toBe(false);
        expect(game.applyCommand(0, { type: 'bet', amount: 60, amount2: 40 })).toBe(true);
    });

    it('伏せ札は開くまでビューに入らない', () => {
        const game = make(2);
        deal(game, ['9S', '7H', '6H', '7C', 'TD', 'TC']);
        const view = createGameView(game, 0);
        expect(view.dealer.cards[1]).toBe(null);
        expect(view.dealer2.cards[1]).toBe(null);
        expect(JSON.stringify(view)).not.toContain('TD');
    });

    it('ダブルは両方の賭けを倍にし、親ごとに払う', () => {
        const game = make(3);
        // 自分 6+5、親1は 10+7、親2は 6+10 で引いてバスト
        deal(game, ['6S', 'TH', '6H', '5C', '7D', 'TC', '9S', 'KD']);
        expect(game.applyCommand(0, { type: 'double' })).toBe(true);
        const [hand] = game.players[0].hands;
        expect([hand.bet, hand.bet2]).toEqual([200, 100]);
        expect([hand.outcome, hand.outcome2]).toEqual(['win', 'win']);
        expect(game.players[0].chips).toBe(START_CHIPS + 300);
    });

    it('ブラックジャックだった親の賭けは、ダブル・スプリットしても増えない', () => {
        const game = make(4);
        // 自分 8+8、親1はブラックジャック、親2は 6+T
        deal(game, ['8S', 'AH', '6H', '8C', 'KD', 'TC', '3S', '2S', '9D', '9H', '9C']);
        expect(createGameView(game, 0).dealer.hidden).toBe(false);
        expect(game.applyCommand(0, { type: 'split' })).toBe(true);
        expect(game.players[0].chips).toBe(START_CHIPS - 100 - 50 - 50);
        expect(game.players[0].hands.map(h => [h.bet, h.bet2])).toEqual([[100, 50], [0, 50]]);
    });

    it('親が1人の記録には amount2 を入れない', () => {
        const game = new Game(players(1), { seed: 5 });
        dealWith(game, []);
        expect(game.persist().commands[0].command).toEqual({ type: 'bet', amount: 100 });
        expect(game.options.dealers).toBeUndefined();
    });
});
