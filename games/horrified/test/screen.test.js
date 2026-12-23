import { describe, it, expect } from 'vitest';
import { isEarlyTap, monsterSummary, allyLines, actReason, useError } from '../public/js/screen.js';
import { createGameView } from '../public/js/game-view.js';
import { makeGame, give } from './helpers.js';

const line = (n, text, head = false) => ({ n, text, head });

describe('画面の決め方', () => {
    it('切り替わった直後の、指やマウスの押下だけを捨てる', () => {
        expect(isEarlyTap(1, 100, 450)).toBe(true);
        expect(isEarlyTap(0, 100, 450)).toBe(false);
        expect(isEarlyTap(1, 500, 450)).toBe(false);
    });

    it('怪物の番のまとめには、答えたあとの行も入る', () => {
        const logs = [line(1, '怪物の番（残り9枚）', true), line(2, '吸血鬼が襲います'), line(3, 'P1が防ぎました'), line(4, 'P2（学者）の手番', true)];
        expect(monsterSummary(logs, 2).map(l => l.n)).toEqual([1, 2, 3]);
        expect(monsterSummary(logs, 3)).toBeNull();
    });

    it('仲間の行動は、自分の最後の行動より後の分を出す', () => {
        const logs = [line(1, 'CPU1が古い手をしました'), line(2, 'あなたが拾いました'), line(3, 'CPU1が拾いました'), line(4, '恐怖 1/7'), line(5, 'CPU1が駆けつけました')];
        expect(allyLines(logs, ['あなた'], ['CPU1'])).toEqual(['CPU1が拾いました', 'CPU1が駆けつけました']);
    });

    it('押せない理由を返す', () => {
        expect(actReason('defeat', { mine: true, actionsLeft: 2, hasItems: true, taskDone: false })).toBe('先に怪物の目的を果たします');
        expect(actReason('pickup', { mine: true, actionsLeft: 0 })).toBe('アクションが残っていません');
        expect(actReason('pickup', { mine: false })).toBe('今はあなたの番ではありません');
    });

    it('ビューから、前進できない理由がルールと同じに分かる', () => {
        const game = makeGame(2);
        const view = createGameView(game, 0);
        expect(useError(view, 0, 'advance', 0, [])).toBe('アイテムを選んでください');
        const ids = give(game, 0, ['red', 1]);
        const after = createGameView(game, 0);
        expect(useError(after, 0, 'advance', 0, ids)).toBe(game.advanceError(0, 0, ids));
        expect(useError(after, 0, 'defeat', 0, ids)).toBe(game.defeatError(0, 0, ids));
    });
});
