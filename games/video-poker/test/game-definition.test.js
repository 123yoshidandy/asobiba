import { describe, it, expect } from 'vitest';
import { GameError } from 'netplay-kit/server/room-service.js';
import definition from '../server/src/game-definition.js';
import adapter, { formatMeasure, quickHolds } from '../public/js/race-adapter.js';
import { createGame, applyCommand, handDeck, cardOf, START_CREDITS } from '../public/js/game.js';

const settings = { hands: 10, minutes: 3 };



describe('オンライン（同じ配札で競う）の定義', () => {
    it('ロビーの設定はハンド数・時間・CPU の強さ。知らない値は断る', () => {
        expect(definition.settings.defaults()).toEqual({ hands: 50, minutes: 5, wild: 0, cpuLevel: 'normal' });
        expect(definition.settings.validate({ hands: 50, minutes: 5 }, definition.settings.defaults())).toEqual({ hands: 50, minutes: 5, wild: 0, cpuLevel: 'normal' });
        expect(() => definition.settings.validate({ hands: 7 }, definition.settings.defaults())).toThrow(GameError);
        expect(() => definition.settings.validate({ minutes: 4 }, definition.settings.defaults())).toThrow(GameError);
    });

    it('山札はシードとハンドの番号で決まり、引き換えの札も記録の再生で同じになる', () => {
        expect(handDeck(77, 3)).toEqual(handDeck(77, 3));
        expect(handDeck(77, 3)).not.toEqual(handDeck(77, 4));
        const game = adapter.create({ seed: 77, settings });
        applyCommand(game, { type: 'deal', bet: 5 });
        applyCommand(game, { type: 'draw', holds: [0, 2] });
        expect(game.cards.slice(0, 1)).toEqual(handDeck(77, 0).slice(0, 1));
        expect(game.cards[1]).toBe(handDeck(77, 0)[5]); // 引き換えの札は、山札の6枚目から順に
        const again = adapter.replay({ seed: 77, settings, log: JSON.parse(JSON.stringify(adapter.logOf(game))) });
        expect(again.cards).toEqual(game.cards);
        expect(adapter.measure(again)).toEqual(adapter.measure(game));
        expect(adapter.measure(game).score).toBe(game.credits);
    });

    it('賭けは5枚固定。別の賭け・ダブルアップ・受け取り・余計な項目・知らない操作を含む記録は再生しない', () => {
        const ok = [{ type: 'deal', bet: 5 }, { type: 'draw', holds: [1] }];
        expect(adapter.replay({ seed: 5, settings, log: ok }).hand).toBe(1);
        const bad = (log) => expect(() => adapter.replay({ seed: 5, settings, log })).toThrow();
        bad([{ type: 'deal', bet: 1 }]);
        bad([...ok, { type: 'collect' }]);
        bad([{ type: 'deal', bet: 5 }, { type: 'draw', holds: [1], extra: 1 }]);
        bad([{ type: 'deal', bet: 5 }, { type: 'draw', holds: [9] }]);
        bad([{ type: 'deal', bet: 5 }, { type: 'double', pick: 0 }]);
        bad('draw');
    });

    it('決めたハンド数を終えると確定（done）。同じ配札で、残し方の違いが点に出る', () => {
        const game = adapter.create({ seed: 9, settings });
        for (let i = 0; i < settings.hands; i++) {
            expect(adapter.cpu.step(game, { level: 'normal', random: Math.random })).toBe(true);
            expect(adapter.cpu.step(game, { level: 'normal', random: Math.random })).toBe(true);
        }
        expect(adapter.measure(game)).toMatchObject({ done: true, hand: 10 });
        expect(adapter.cpu.step(game, { level: 'normal', random: Math.random })).toBe(false);
    });

    it('結果の文は、クレジットとハンド数', () => {
        expect(formatMeasure({ score: 1234, hand: 7 })).toBe('1,234クレジット・7回');
        expect(START_CREDITS).toBe(1000);
    });

    it('CPU の定石：役は残し、ペアは残し、4枚の絵柄は残し、役がなければ高い札だけ（なければ全部引き換え）', () => {
        const c = (suit, rank) => cardOf(suit, rank);
        expect(quickHolds([c(0, 3), c(1, 3), c(2, 3), c(0, 9), c(1, 9)]).length).toBe(5); // フルハウス
        expect(quickHolds([c(0, 3), c(1, 3), c(2, 8), c(0, 9), c(1, 11)]).sort()).toEqual([0, 1]); // ペア
        expect(quickHolds([c(2, 0), c(2, 4), c(2, 6), c(2, 10), c(1, 3)]).sort()).toEqual([0, 1, 2, 3]); // 4枚の絵柄
        expect(quickHolds([c(0, 0), c(1, 2), c(2, 4), c(3, 6), c(0, 12)])).toEqual([4]); // 高い札だけ
        expect(quickHolds([c(0, 0), c(1, 2), c(2, 4), c(3, 6), c(0, 7)])).toEqual([]);
    });

    it('CPU はつよいほど、同じ時間のクレジットが高い傾向（同じシードの平均。やさしい < つよい）', () => {
        const scoreOf = (cpuLevel) => {
            let total = 0;
            for (let seed = 1; seed <= 12; seed++) {
                let state = seed;
                const random = () => ((state = (state * 48271) % 2147483647) / 2147483647);
                const game = definition.create({ players: [{ name: 'CPU1', isCPU: true }, { name: 'あお' }], settings: { hands: 10, minutes: 10, cpuLevel }, random, now: 0 });
                total += game.players[0].plan.at(-1)?.measure.score ?? 0;
            }
            return total;
        };
        expect(scoreOf('strong')).toBeGreaterThan(scoreOf('easy'));
    });

    it('createGame は賭け固定で、配る前のクレジットは初めの1000', () => {
        const game = createGame({ seed: 1, rounds: 10, fixedBet: 5 });
        expect(game.credits).toBe(START_CREDITS);
    });
});
