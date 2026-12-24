import { describe, it, expect } from 'vitest';
import { exorcismShortage } from '../public/js/game.js';
import { createGameView, actionReasons, exorciseNote } from '../public/js/game-view.js';
import { BLACK, FACING } from '../public/js/data.js';
import { makeGame, yangOf, put, tileOf, ghost } from './helpers.js';

describe('押せない行動の理由', () => {
    it('押せる行動は null、押せない行動は理由を返す', () => {
        const game = yangOf(makeGame());
        game.players[0].tile = tileOf(game, 'temple');
        game.temple = 0;
        const reasons = actionReasons(createGameView(game, 0), 0);
        expect(reasons.help).toBe('仏像が残っていません');
        expect(reasons.exorcise).toBe('このタイルの前に幽霊がいません');
        expect(reasons.buddha).toBe('仏像を持っていません');
        expect(reasons.pass).toBe(null);
    });

    it('呪われたタイルでは力を借りられない理由を返す', () => {
        const game = yangOf(makeGame());
        game.tiles[game.players[0].tile].haunted = true;
        expect(actionReasons(createGameView(game, 0), 0).help).toContain('呪われていて');
    });
});

describe('除霊の知らせ', () => {
    it('色ごとの不足は、出目と札を引いて、白を当てた残り', () => {
        expect(exorcismShortage([3, 2, 0, 0, 0], [0, 5], [1, 0, 0, 0, 0])).toEqual([0, 2, 0, 0, 0]);
        expect(exorcismShortage([0, 0, 0, 0, 1], [], [0, 0, 0, 0, 0])[BLACK]).toBe(1);
    });

    it('使う札か、足りない分を知らせる', () => {
        const game = yangOf(makeGame());
        const slot = FACING.findIndex(f => f.length === 1);
        game.players[0].tile = slot;
        const target = FACING[slot][0];
        const id = put(game, target, ghost('魔王の化身・千の顔'));
        game.phase = 'exorcise';
        game.dice = [];
        game.players[0].tao = [0, 0, 0, 0, 0];
        expect(id).toBeGreaterThanOrEqual(0);
        expect(exorciseNote(createGameView(game, 0), [])).toBe('祓えません：黒あと4');
        game.players[0].tao = [0, 0, 0, 0, 4];
        expect(exorciseNote(createGameView(game, 0), [target])).toBe('札を黒4使って祓います');
    });
});
