import { describe, it, expect } from 'vitest';
import { createGame, applyCommand, mixSeed } from '../public/js/game.js';
import { bestHolds, holdValues, holdText } from '../public/js/hint.js';
import { cards } from './helpers.js';

describe('ヒント（最適なホールド）', () => {
    it('A K Q J が同じスートで 10 が足りない：4枚を残す。期待値は手で数えた 322/47', () => {
        // 見えていない47枚のうち、10 が1枚（ロイヤル250）・同じスートの別の札8枚（フラッシュ6）・A K Q J の別スート12枚（ジャックス1）・
        // 別スートの 10 が3枚（ストレート4）。ほかは0
        const hand = cards('SA SK SQ SJ H3');
        const table = holdValues(hand, 1, '9/6');
        expect(table[0].holds).toEqual([0, 1, 2, 3]);
        expect(table[0].ev).toBeCloseTo((250 + 8 * 6 + 12 * 1 + 3 * 4) / 47, 10);
    });

    it('5枚賭けでは、ロイヤルの配当が4000なので、期待値が大きくなる', () => {
        const hand = cards('SA SK SQ SJ H3');
        expect(holdValues(hand, 5, '9/6')[0].ev).toBeCloseTo((4000 + 8 * 30 + 12 * 5 + 3 * 20) / 47, 10);
    });

    it('32通りすべてを、期待値の高い順に返す', () => {
        const table = holdValues(cards('S2 H5 D9 CJ SK'), 1, '9/6');
        expect(table).toHaveLength(32);
        expect(new Set(table.map(row => row.holds.join())).size).toBe(32);
        for (let i = 1; i < table.length; i++) expect(table[i - 1].ev).toBeGreaterThanOrEqual(table[i].ev);
    });

    it('すでにできている強い役は、そのまま残す（フルハウス・フラッシュ・ストレートなど）', () => {
        expect(holdValues(cards('SQ HQ DQ C4 S4'), 1, '9/6')[0].holds).toEqual([0, 1, 2, 3, 4]);
        expect(holdValues(cards('D2 D6 D9 DJ DK'), 1, '9/6')[0].holds).toEqual([0, 1, 2, 3, 4]);
        expect(holdValues(cards('C5 H6 D7 S8 C9'), 1, '9/6')[0].holds).toEqual([0, 1, 2, 3, 4]);
    });

    it('ジャックス・オア・ベターの定石：ハイペアは残し、10 以下のペアも残し、役のない5枚は引き換える', () => {
        expect(holdValues(cards('SK DK H3 C8 S5'), 1, '9/6')[0].holds).toEqual([0, 1]);
        expect(holdValues(cards('S4 D4 H9 CJ SK'), 1, '9/6')[0].holds).toEqual([0, 1]);
        // 何もそろっていない（低い札だけ・色もばらばら）：高い札1枚（J 以上）を残す手より、全部引き換える方がよい
        expect(holdValues(cards('S2 H5 D7 C9 S3'), 1, '9/6')[0].holds).toEqual([]);
    });

    it('3枚のロイヤルは、フラッシュ4枚の無駄札より優先する（10 J Q 同スートと、別スートの 2 つ）', () => {
        const [best] = holdValues(cards('S10 SJ SQ H2 D7'), 1, '9/6');
        expect(best.holds).toEqual([0, 1, 2]);
    });

    it('同じ手札・賭けなら、いつも同じ答え（乱数を使わない）', () => {
        const hand = cards('S3 H3 D8 CK S10');
        expect(holdValues(hand, 2, '8/5')).toEqual(holdValues(hand, 2, '8/5'));
    });

    it('配当表で答えが変わりうる：9/6 より 7/5 は、フルハウスの配当が少ない分の差が期待値に出る', () => {
        const hand = cards('S9 H9 D9 C4 S4'); // フルハウスができている：そのまま受け取る期待値は配当そのもの
        const full = holdValues(hand, 1, '9/6')[0];
        expect(full.holds).toEqual([0, 1, 2, 3, 4]);
        expect(full.ev).toBe(9);
        expect(holdValues(hand, 1, '7/5')[0].ev).toBe(7);
    });

    it('bestHolds：局面から答えを出す。配ったあとだけ', () => {
        const game = createGame({ seed: 2 });
        expect(bestHolds(game).holds).toEqual([]);
        applyCommand(game, { type: 'deal', bet: 3 });
        const hint = bestHolds(game);
        expect(hint.table).toHaveLength(32);
        expect(hint.ev).toBe(hint.table[0].ev);
        expect(hint.holds).toEqual(hint.table[0].holds);
    });

    it('ヒントの手を打つと、全部引き換えるより、合計の配当が大きい（30ハンド）', () => {
        // 30 ハンドぶんを、ヒントどおりに進めて、全部引き換える手と比べる（ヒントの方がよい）
        let hinted = 0;
        let blind = 0;
        for (let i = 0; i < 30; i++) {
            const seed = mixSeed(99, i);
            const a = createGame({ seed });
            applyCommand(a, { type: 'deal', bet: 1 });
            applyCommand(a, { type: 'draw', holds: bestHolds(a).holds });
            hinted += a.result.payout;
            const b = createGame({ seed });
            applyCommand(b, { type: 'deal', bet: 1 });
            applyCommand(b, { type: 'draw', holds: [] });
            blind += b.result.payout;
        }
        expect(hinted).toBeGreaterThanOrEqual(blind);
    });

    it('残し方の説明', () => {
        const name = (i) => `札${i}`;
        expect(holdText([], name)).toBe('5枚とも引き換える');
        expect(holdText([0, 1, 2, 3, 4], name)).toBe('5枚とも残す');
        expect(holdText([0, 2], name)).toBe('札0・札2を残す');
    });
});
