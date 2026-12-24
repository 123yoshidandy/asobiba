import { describe, it, expect } from 'vitest';
import { createGame, applyCommand, replay, cardOf, evaluateHand, payout } from '../public/js/game.js';
import { bestHolds } from '../public/js/hint.js';
import adapter, { quickHolds } from '../public/js/race-adapter.js';
import { normalizeStats, recordGame } from '../public/js/stats.js';

// 'S2'・'HA'・'CT' の形（スート＋ランク）
const c = (name) => cardOf('SHDC'.indexOf(name[0]), '23456789TJQKA'.indexOf(name[1]));
const hand = (text) => text.split(' ').map(c);
const of = (text) => evaluateHand(hand(text), 'deuces');

describe('デュースワイルド', () => {
    it('役の判定（2はどの札にもなる。最低の役はスリーカード）', () => {
        expect(of('ST SJ SQ SK SA')).toBe('royal');
        expect(of('S2 H2 D2 C2 S9')).toBe('fourDeuces');
        expect(of('S2 ST SJ SQ SA')).toBe('wildRoyal');
        expect(of('S2 H2 D9 C9 S9')).toBe('fiveKind');
        expect(of('S2 H3 H4 H5 HA')).toBe('straightFlush');
        expect(of('S2 H9 D9 C9 S4')).toBe('four');
        expect(of('S2 H9 D9 C4 S4')).toBe('fullHouse');
        expect(of('S2 H4 H9 HJ HA')).toBe('flush');
        expect(of('S2 H3 D4 C5 SA')).toBe('straight');
        expect(of('S2 H9 D9 C4 S5')).toBe('three');
        expect(of('SA HA D9 C4 S5')).toBe('none');
        expect(evaluateHand(hand('SA HA D9 C4 S5'))).toBe('jacks'); // ふつうの台は変わらない
    });

    it('配当は専用の表。2を使わないロイヤルは5枚賭けで4000', () => {
        expect(payout('royal', 5, 'deuces')).toBe(4000);
        expect(payout('fourDeuces', 5, 'deuces')).toBe(1000);
        expect(payout('three', 1, 'deuces')).toBe(1);
    });

    it('ヒントも定石も、2を残す', () => {
        const game = createGame({ seed: 1, paytable: 'deuces' });
        applyCommand(game, { type: 'deal', bet: 5 });
        game.cards = hand('S2 H9 D4 C7 SK');
        expect(bestHolds(game).holds).toContain(0);
        expect(quickHolds(game.cards, 'deuces')).toContain(0);
    });

    it('記録からの再現と、成績の行を分ける', () => {
        const settings = adapter.settings.validate({ hands: 10, minutes: 3, wild: 1 });
        const game = adapter.create({ seed: 3, settings });
        while (adapter.cpu.step(game, { level: 'normal', random: () => 0.9 }) !== false) { /* 最後まで */ }
        expect(game.phase).toBe('over');
        expect(game.paytable).toBe('deuces');
        expect(replay({ seed: 3, rounds: 10, paytable: 'deuces', fixedBet: 5, commands: game.commands }).credits).toBe(game.credits);
        const stats = normalizeStats(null);
        recordGame(stats, 100, { won: true, credits: 1100, wild: true });
        expect(stats.free[100].played).toBe(0);
        expect(normalizeStats(JSON.parse(JSON.stringify(stats))).free.w100.won).toBe(1);
    });
});
