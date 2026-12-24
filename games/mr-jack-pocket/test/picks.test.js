import { describe, it, expect } from 'vitest';
import { jokerTap, tapRefusal, opponentMarks, actionText, witnessText } from '../public/js/picks.js';
import { createGameView } from '../public/js/game-view.js';
import { SUSPECTS } from '../public/js/data.js';
import { newGame, setFaces } from './helpers.js';

describe('ジョーカーの盤の押し方', () => {
    const detectives = { holmes: 0, watson: 5, toby: 1 };

    it('1マス先に別の刑事がいても、行き先にできる', () => {
        expect(jokerTap(detectives, { who: 'holmes' }, 1)).toEqual({ who: 'holmes', steps: 1 });
    });

    it('ほかのマスの刑事を押すと選び直す', () => {
        expect(jokerTap(detectives, { who: 'holmes', steps: 1 }, 5)).toEqual({ who: 'watson', steps: undefined });
        expect(jokerTap(detectives, {}, 1)).toEqual({ who: 'toby', steps: undefined });
    });

    it('同じマスの刑事は、押すたびに順に選ぶ', () => {
        const same = { holmes: 3, watson: 3, toby: 8 };
        expect(jokerTap(same, {}, 3).who).toBe('holmes');
        expect(jokerTap(same, { who: 'holmes' }, 3).who).toBe('watson');
        expect(jokerTap(same, { who: 'watson' }, 3).who).toBe('holmes');
    });
});

describe('盤を押せないときの理由', () => {
    const view = { detectives: { holmes: 0, watson: 5, toby: 8 }, rotated: [4] };

    it('届かないマス・回したタイル・行動タイルを選ぶ前は、理由を返す', () => {
        expect(tapRefusal(view, null, 0, null)).toContain('行動タイル');
        expect(tapRefusal(view, { action: 'holmes' }, null, 3)).toContain('1〜2マス');
        expect(tapRefusal(view, { action: 'rotate' }, 4, null)).toBe('このラウンドに回したタイルです');
        expect(tapRefusal(view, { action: 'joker' }, null, 2)).toContain('刑事');
    });

    it('押せる所は null', () => {
        expect(tapRefusal(view, { action: 'holmes' }, null, 2)).toBe(null);
        expect(tapRefusal(view, { action: 'rotate' }, 3, null)).toBe(null);
        expect(tapRefusal(view, { action: 'joker', who: 'holmes' }, null, 1)).toBe(null);
        expect(tapRefusal(view, { action: 'joker' }, null, 5)).toBe(null);
    });
});

describe('相手の直前の手の枠', () => {
    const tiles = ['lestrade', 'bert', 'gull'].map(suspect => ({ suspect }));
    const events = [
        { type: 'move', seat: 1, who: 'toby', steps: 1 },
        { type: 'move', seat: 0, who: 'holmes', steps: 1 },
        { type: 'rotate', seat: 1, tile: 0, suspect: 'gull' },
        { type: 'move', seat: 1, who: 'watson', steps: 2 }
    ];

    it('前の自分の手番より後の相手の手だけを、タイルの今の場所で返す', () => {
        expect(opponentMarks({ you: 0, tiles, events }, true)).toEqual({ tiles: [2], detectives: ['watson'] });
    });

    it('自分の番の途中の手は飛ばし、手番を終えたあとは出さない', () => {
        const mine = [...events, { type: 'alibi', seat: 0 }];
        expect(opponentMarks({ you: 0, tiles, events: mine }, true).detectives).toEqual(['watson']);
        expect(opponentMarks({ you: 0, tiles, events: mine }, false)).toEqual({ tiles: [], detectives: [] });
    });

    it('容疑者の名前がない古い知らせは、記録した場所を使う', () => {
        const old = [{ type: 'exchange', seat: 1, a: 0, b: 1 }];
        expect(opponentMarks({ you: 0, tiles, events: old }, true).tiles).toEqual([0, 1]);
        expect(actionText(old[0], '相手')).toBe('相手：タイルを入れ替え');
    });
});

describe('記録と知らせに、隠した情報を出さない', () => {
    it('ジャック側が引いたアリバイの名前は、刑事側の記録と知らせに出ない', () => {
        const game = newGame(3);
        setFaces(game, ['alibi', 'watson', 'rotate', 'joker']);
        game.pick = 1; // 1ラウンドの2枚目はジャック側
        const card = game.deck[0];
        expect(game.applyCommand(0, { type: 'alibi' })).toBe(true);
        const view = createGameView(game, 1);
        expect(view.logs.at(-1)).toBe('J：アリバイカードを引きました');
        const event = view.events.at(-1);
        expect(event.card).toBeUndefined();
        expect(actionText(event, '相手')).toBe('相手がアリバイカードを引きました');
        expect(view.jack).toBe(null);
        expect(view.jackCards).toBe(null);
        expect(game.jackCards).toEqual([card]);
    });

    it('回したタイルと目撃は、容疑者の名前を記録に残す', () => {
        const game = newGame(3);
        setFaces(game, ['holmes', 'watson', 'rotate', 'joker']);
        const name = SUSPECTS.find(s => s.key === game.tiles[4].suspect).name;
        game.applyCommand(1, { type: 'rotate', tile: 4, rot: (game.tiles[4].rot + 1) % 4 });
        expect(game.logs.at(-1)).toContain(`${name}のタイルを回しました`);
        expect(witnessText({ jackSeen: false, visible: ['bert', 'gull'] })).toBe('なし（見えた：バート・ガル）');
    });
});
