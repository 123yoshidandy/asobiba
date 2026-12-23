import { describe, it, expect } from 'vitest';
import { createGameView } from '../public/js/game-view.js';
import { ownEffectText, recentLogs, stopReason, mealReason, donationText, tieText } from '../public/js/notes.js';
import { startTravel, place } from './helpers.js';

describe('画面の知らせ', () => {
    it('受けた効果は、自分の席の出来事だけを出す', () => {
        const events = [
            { type: 'encounter', seat: 0, card: 'samurai:1' },
            { type: 'spring', seat: 1, card: '3:1' },
            { type: 'coins', seat: 0, amount: 3 }
        ];
        expect(ownEffectText(events, 0, 'kinko')).toBe('侍に出会った：3点／畑：＋3文');
        expect(ownEffectText(events, null, 'kinko')).toBe('');
    });

    it('自分の最後の操作より後の記録を出す', () => {
        const logs = ['CPU10が畑へ', 'CPU1が寺へ', 'CPU10が海へ', 'CPU10は何も買わなかった'];
        expect(recentLogs(logs, 'CPU1', 3)).toEqual(['CPU10が海へ', 'CPU10は何も買わなかった']);
        expect(recentLogs(logs, 'P9', 2)).toEqual(['CPU10が海へ', 'CPU10は何も買わなかった']);
    });

    it('進めないマスの理由', () => {
        const game = startTravel(3);
        place(game, [2, 20, 21]);
        const view = createGameView(game, 0);
        expect(stopReason(view, 1)).toBe('道は前にしか進めません');
        expect(stopReason(view, 15)).toBe('宿場は追い越せません');
    });

    it('食事を選べない理由', () => {
        expect(mealReason({ meals: ['dango:1'], coins: 9, traveler: 'kinko' }, 'dango:2', 1)).toBe('この料理はもう食べました');
        expect(mealReason({ meals: [], coins: 0, traveler: 'kinko' }, 'dango:2', 1)).toBe('お金が足りません（1文）');
    });

    it('寄付の文数と、同点の決め手', () => {
        const players = [{ name: 'A', donations: 3, score: 40, achievements: ['x', 'y'] }, { name: 'B', donations: 0, score: 40, achievements: ['z'] }];
        expect(donationText(players, 2)).toBe('寺の寄付：A 3文・B 0文・中立 2文');
        expect(donationText(players, undefined)).toBe('寺の寄付：A 3文・B 0文');
        expect(tieText(players, [0])).toBe('40点で並んだため、称号の数で決定（2対1）');
        expect(tieText(players, [0, 1])).toBe('40点で並び、称号の数も同じ');
    });
});
