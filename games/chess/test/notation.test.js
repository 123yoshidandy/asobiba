import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { pgnText } from '../public/js/notation.js';

const PLAYERS = [{ name: 'なまえ', isCPU: false }, { name: 'CPU', isCPU: true, cpuLevel: 'strong' }];
// 'e2e4'・'g7h8q' の並びを指して、最後に手番の側が投了する（resign を省くとそのまま）
const play = (moves, options = {}, resign = true) => {
    const game = new Game(PLAYERS, options);
    for (const uci of moves.split(' ')) {
        const ok = game.applyCommand(game.current, { type: 'move', from: uci.slice(0, 2), to: uci.slice(2, 4), ...(uci[4] ? { promo: uci[4] } : {}) });
        if (!ok) throw new Error(`${uci}: ${game.lastError}`);
    }
    if (resign) game.applyCommand(game.current, { type: 'resign' });
    return createGameView(game, 0);
};
const header = (result, extra = '') => `[Event "?"]
[Site "?"]
[Date "????.??.??"]
[Round "?"]
[White "Player"]
[Black "CPU (strong)"]
[Result "${result}"]
${extra}`;

describe('PGN', () => {
    it('アンパッサン・成り・取り・キャスリング・同じ駒の区別・王手', () => {
        const view = play('e2e4 d7d5 e4e5 f7f5 e5f6 b8c6 f6g7 g8f6 g7h8q c8e6 g1f3 d8d7 f1b5 e8c8 e1g1 a7a6 d2d4 a6a5 b1d2 c6d4 h8f8 d4b5 f8d8');
        expect(pgnText(view)).toBe(`${header('1-0')}
1. e4 d5 2. e5 f5 3. exf6 Nc6 4. fxg7 Nf6 5. gxh8=Q Be6 6. Nf3 Qd7 7. Bb5 O-O-O
8. O-O a6 9. d4 a5 10. Nbd2 Nxd4 11. Qxf8 Nxb5 12. Qxd8+ 1-0
`);
    });

    it('詰み', () => {
        const view = play('f2f3 e7e5 g2g4 d8h4', {}, false);
        expect(pgnText(view)).toBe(`${header('0-1')}\n1. f3 e5 2. g4 Qh4# 0-1\n`);
    });

    it('段で区別する手と、途中の局面の SetUp・FEN', () => {
        const fen = '4k3/8/8/R7/8/8/8/R3K3 w - - 0 1';
        const view = play('a1a3', { fen });
        expect(pgnText(view)).toBe(`${header('1-0', `[SetUp "1"]\n[FEN "${fen}"]\n`)}\n1. R1a3 1-0\n`);
    });

    it('チェス960 は Variant と開始の局面を書く', () => {
        const view = play('e2e4', { variant: 'chess960', startPos: 518 });
        expect(pgnText(view)).toContain('[Variant "Chess960"]\n[SetUp "1"]\n[FEN "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"]');
    });

    it('対局の途中・霧・持ち駒・ほかの勝ち方は出さない', () => {
        expect(pgnText(play('e2e4', {}, false))).toBeNull();
        for (const options of [{ fog: true }, { drops: true }, { goal: 'hill' }, { variant: 'gardner' }]) {
            const move = options.variant ? 'b2b3' : 'e2e4';
            expect(pgnText(play(move, options))).toBeNull();
        }
    });
});
