import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView, cellCommands, isBigNews, lastSpreadLogs } from '../public/js/game-view.js';
import { makeGame, setup, clearBoard, C } from './helpers.js';

const commandsAt = (game, cell) => {
    const v = createGameView(game, 0);
    return cellCommands(v, Game.fromView(v), cell);
};

describe('押したマスでできる手', () => {
    it('AP が足りない手は、理由を付けて残す', () => {
        const game = setup(makeGame(2), [C(3, 0), C(3, 0)]);
        clearBoard(game);
        game.players[0].cell = C(3, 3);
        game.players[0].ap = 0;
        game.players[0].mv = 0;
        game.players[0].ext = 0;
        game.fire[C(3, 3)] = 2;
        const [out] = commandsAt(game, C(3, 3));
        expect(out.reason).toBe('AP が足りません');
    });

    it('関係のない手は出さない', () => {
        const game = setup(makeGame(2), [C(3, 0), C(3, 0)]);
        clearBoard(game);
        expect(commandsAt(game, game.players[0].cell)).toEqual([]);
    });
});

describe('見逃すと困る出来事', () => {
    it('爆発・犠牲・倒れた・救出の記録を拾う', () => {
        ['爆発！ 台所', '要救助者が炎に包まれました（1人目）', 'P1が倒れ、救急車へ運ばれました', 'P1が要救助者を助け出しました（1人）']
            .forEach(text => expect(isBigNews(text)).toBe(true));
        expect(isBigNews('延焼：台所に煙')).toBe(false);
        expect(isBigNews('火に包まれた印は誤報でした')).toBe(false);
    });

    it('結果には、最後の延焼のまわりの記録だけを添える', () => {
        const logs = ['延焼：台所に煙', 'P1が扉を開けました', '爆発！ 台所', '敗北…… 建物が崩れました'].map(text => ({ text }));
        expect(lastSpreadLogs(logs).map(l => l.text)).toEqual(['延焼：台所に煙', '爆発！ 台所']);
    });
});
