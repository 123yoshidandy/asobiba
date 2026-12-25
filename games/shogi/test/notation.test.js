import { describe, it, expect } from 'vitest';
import { Position, sqOf, makeMove, makeDrop, KA, GI } from '../public/js/rules.js';
import { moveText, kifText } from '../public/js/notation.js';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';

const text = (sfen, m, prevTo = null) => moveText(Position.fromSfen(sfen), m, prevTo);

describe('棋譜の表記', () => {
    it('初手からの手：同・成・打（盤の同じ駒が行けないときは打を付けない）', () => {
        const pos = Position.initial();
        const play = (m, prevTo = null) => {
            const t = moveText(pos, m, prevTo);
            pos.make(m);
            return t;
        };
        expect(play(makeMove(sqOf(7, 7), sqOf(7, 6)))).toBe('▲７六歩');
        expect(play(makeMove(sqOf(3, 3), sqOf(3, 4)))).toBe('△３四歩');
        expect(play(makeMove(sqOf(8, 8), sqOf(2, 2), true))).toBe('▲２二角成');
        expect(play(makeMove(sqOf(3, 1), sqOf(2, 2)), sqOf(2, 2))).toBe('△同　銀');
        expect(play(makeDrop(KA, sqOf(4, 5)))).toBe('▲４五角');
    });

    it('成・不成', () => {
        const sfen = '4k4/9/9/6S2/9/9/9/9/4K4 b -';
        expect(text(sfen, makeMove(sqOf(3, 4), sqOf(3, 3), true))).toBe('▲３三銀成');
        expect(text(sfen, makeMove(sqOf(3, 4), sqOf(3, 3), false))).toBe('▲３三銀不成');
    });

    it('打：盤の同じ駒もその升へ行けるとき', () => {
        const sfen = '4k4/9/9/9/9/9/9/5S3/4K4 b S';
        expect(text(sfen, makeDrop(GI, sqOf(5, 7)))).toBe('▲５七銀打');
        expect(text(sfen, makeMove(sqOf(4, 8), sqOf(5, 7)))).toBe('▲５七銀');
    });

    it('右・左', () => {
        const sfen = '4k4/9/9/9/9/9/9/9/3GKG3 b -';
        expect(text(sfen, makeMove(sqOf(4, 9), sqOf(5, 8)))).toBe('▲５八金右');
        expect(text(sfen, makeMove(sqOf(6, 9), sqOf(5, 8)))).toBe('▲５八金左');
        // 後手は向きが逆（後手から見た右は、筋の大きい方）
        const gote = '3gkg3/9/9/9/9/9/9/9/4K4 w -';
        expect(text(gote, makeMove(sqOf(6, 1), sqOf(5, 2)))).toBe('△５二金右');
        expect(text(gote, makeMove(sqOf(4, 1), sqOf(5, 2)))).toBe('△５二金左');
    });

    it('直・寄・上・引', () => {
        const gold = '4k4/9/9/9/9/9/9/5G3/K3G4 b -';
        expect(text(gold, makeMove(sqOf(5, 9), sqOf(5, 8)))).toBe('▲５八金直');
        expect(text(gold, makeMove(sqOf(4, 8), sqOf(5, 8)))).toBe('▲５八金寄');
        const silver = '4k4/9/9/9/9/9/5S3/9/K2S5 b -';
        expect(text(silver, makeMove(sqOf(4, 7), sqOf(5, 8)))).toBe('▲５八銀引');
        expect(text(silver, makeMove(sqOf(6, 9), sqOf(5, 8)))).toBe('▲５八銀上');
    });
});

describe('KIF 形式', () => {
    const PLAYERS = [{ name: 'なまえ', isCPU: false }, { name: 'CPU', isCPU: true }];
    const move = (from, to, promote = false) => ({ type: 'move', from, to, promote });
    const play = (commands, options = {}) => {
        const game = new Game(PLAYERS, options);
        for (const command of commands) {
            if (!game.applyCommand(game.current, command)) throw new Error(game.lastError);
        }
        return createGameView(game, 0);
    };

    it('同・成・打・成らない手（不成は書かない）・投了', () => {
        const view = play([
            move(sqOf(7, 7), sqOf(7, 6)), move(sqOf(3, 3), sqOf(3, 4)), move(sqOf(8, 8), sqOf(2, 2), true), move(sqOf(3, 1), sqOf(2, 2)),
            { type: 'drop', piece: KA, to: sqOf(4, 5) }, move(sqOf(8, 3), sqOf(8, 4)), move(sqOf(4, 5), sqOf(6, 3)), { type: 'resign' }
        ]);
        expect(kifText(view, { level: 'normal' })).toBe(`手合割：平手
先手：プレイヤー
後手：CPU（ふつう）
手数----指手---------消費時間--
   1 ７六歩(77)
   2 ３四歩(33)
   3 ２二角成(88)
   4 同　銀(31)
   5 ４五角打
   6 ８四歩(83)
   7 ６三角(45)
   8 投了
まで7手で先手の勝ち
`);
    });

    it('駒落ち：上手の席がどちらでも、上手を向こう側に書く', () => {
        const expected = (lower, upper) => `手合割：角落ち
下手：${lower}
上手：${upper}
手数----指手---------消費時間--
   1 ３四歩(33)
   2 ７六歩(77)
   3 投了
まで2手で下手の勝ち
`;
        const moves = (at) => [move(at(sqOf(3, 3)), at(sqOf(3, 4))), move(at(sqOf(7, 7)), at(sqOf(7, 6))), { type: 'resign' }];
        expect(kifText(play(moves(sq => sq), { handicap: 'bishop', upper: 1 }))).toBe(expected('プレイヤー', 'CPU'));
        expect(kifText(play(moves(sq => 80 - sq), { handicap: 'bishop', upper: 0 }))).toBe(expected('CPU', 'プレイヤー'));
    });

    it('対局の途中と、標準の形で書けない遊び方は出さない', () => {
        const first = [move(sqOf(7, 7), sqOf(7, 6))];
        expect(kifText(play(first))).toBeNull();
        for (const options of [{ fog: true }, { noHand: true }, { annan: true }, { goal: 'check' }, { layout: 'random', layoutSeed: 1 }]) {
            const view = play([{ type: 'resign' }], options);
            expect(kifText(view)).toBeNull();
        }
    });
});

describe('手順がそろわない対局', () => {
    it('オンラインで途中からの手順しかないとき、手に戻せない文字があるときは、棋譜を出さない（落ちない）', () => {
        const game = new Game([{ name: 'A' }, { name: 'B' }]);
        game.applyCommand(0, { type: 'move', from: sqOf(7, 7), to: sqOf(7, 6) });
        game.applyCommand(1, { type: 'move', from: sqOf(3, 3), to: sqOf(3, 4) });
        game.applyCommand(0, { type: 'resign' });
        const view = createGameView(game, 0);
        expect(kifText(view)).toContain('７六歩(77)');
        expect(kifText({ ...view, logs: view.logs.slice(1) })).toBeNull();
        expect(kifText({ ...view, logs: ['？', view.logs[1]] })).toBeNull();
    });
});
