import { describe, expect, it } from 'vitest';
import { createReview, paintReviewButtons, replayViews, reviewButtonHtml, reviewLabel, reviewStepOf } from '../src/review-kit.js';

const view = (ply, over = false, extra = {}) => ({ ply, over, board: `b${ply}`, name: 'x', ...extra });
const played = (from, to) => {
    const review = createReview({ fields: ['board', 'ply'] });
    for (let ply = from; ply <= to; ply++) review.record(view(ply, ply === to));
    return review;
};

describe('手順の見返し', () => {
    it('終局のあとに前後へ動き、最後に戻ると今の表示になる', () => {
        const review = played(0, 3);
        const last = view(3, true, { name: 'now' });
        expect(review.status(last)).toEqual({ ply: 3, total: 3, reviewing: false, canBack: true, canForward: false });
        expect(review.apply(last)).toBe(last);
        review.step(-1);
        review.step(-1);
        expect(review.apply(last)).toEqual({ ...last, ply: 1, board: 'b1' });
        expect(reviewLabel(review.status(last))).toBe('1 / 3手');
        review.step(-9);
        expect(review.status(last)).toMatchObject({ ply: 0, canBack: false, canForward: true });
        review.step(9);
        expect(review.apply(last)).toBe(last);
    });

    it('対局中は出さない。待ったと別の対局では、古い局面を捨てる', () => {
        const review = played(0, 3);
        expect(review.status(view(3))).toBeNull();
        review.step(-1);
        review.record(view(1));        // 待った
        review.record(view(2, true));
        expect(review.status(view(2, true))).toMatchObject({ ply: 2, total: 2, reviewing: false });
        review.record(view(0));        // 別の対局
        expect(review.status(view(0, true))).toBeNull();
        review.reset();
        expect(review.status(view(0, true))).toBeNull();
    });

    it('同じ手数のビュー（投了・数え直し）は置き換え、見返している所は動かない', () => {
        const review = played(0, 2);
        review.step(-1);
        review.record(view(2, true, { board: 'end' }));
        expect(review.status(view(2, true))).toMatchObject({ ply: 1, total: 2 });
        review.step(1);
        review.step(-1);
        review.step(1);
        expect(review.apply(view(2, true))).toEqual(view(2, true));
    });

    it('途中から届いた対局は、fill で1回だけはじめから埋める。埋められなければ届いた所から', () => {
        const review = played(5, 6);
        let calls = 0;
        const fill = () => { calls++; return [view(0), view(1), view(1, false, { board: 'b1 の後' }), view(5), view(6)]; };
        const last = view(6, true);
        review.step(-1, fill);
        review.step(-1, fill);
        expect(review.apply(last).board).toBe('b1 の後');
        review.step(-1, fill);
        expect(review.apply(last).board).toBe('b0');
        expect(calls).toBe(1);

        const online = played(5, 6);
        online.step(-9);
        expect(online.status(last)).toMatchObject({ ply: 5, canBack: false });

        const resigned = createReview({ fields: ['board'] });
        resigned.record(view(4, true));
        expect(resigned.status(view(4, true))).toBeNull();
        expect(resigned.status(view(4, true), true)).toMatchObject({ canBack: true });
    });

    it('replayViews は、記録を1手ずつ進めてビューを作る', () => {
        const Game = {
            replay: () => ({
                moves: [],
                applyCommand(playerId, command) { this.moves.push(command.type); return true; },
                timeout() { this.moves.push('timeout'); return true; }
            })
        };
        const commands = [{ playerId: 0, command: { type: 'move' } }, { playerId: 1, command: { type: 'timeout' }, ms: 9 }];
        expect(replayViews(Game, { players: [], commands }, game => game.moves.length)).toEqual([0, 1, 2]);
    });

    it('ボタン：押せない向きは disabled にし、見返せないときは隠す', () => {
        expect(reviewButtonHtml(-1, { canBack: true })).not.toContain('disabled');
        expect(reviewButtonHtml(1, { canForward: false })).toContain('disabled');
        const buttons = [{ dataset: { review: '-1' } }, { dataset: { review: '1' } }];
        const root = { querySelectorAll: () => buttons };
        paintReviewButtons(root, { canBack: true, canForward: false });
        expect(buttons.map(b => [b.hidden, b.disabled])).toEqual([[false, false], [false, true]]);
        paintReviewButtons(root, null);
        expect(buttons.map(b => b.hidden)).toEqual([true, true]);
        expect(reviewStepOf({ target: { closest: () => buttons[0] } })).toBe(-1);
        expect(reviewStepOf({ target: { closest: () => null } })).toBe(0);
    });
});
