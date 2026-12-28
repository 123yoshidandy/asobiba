import { describe, it, expect } from 'vitest';
import {
    COLS, GARBAGE, SPAWN_X, VISIBLE, applyCommand, createGame, findGroups, index, landing, nextGameOf, pairAt, resolve, restore, step
} from '../public/js/game.js';
import { drop, playing, setBoard, settleTurn } from './helpers.js';

const at = (match, x, y, p = 0) => match.players[p].board[index(x, y)];

describe('消えるきまり', () => {
    it('縦横に 4 個つながると消える。斜めと 3 個は残る', () => {
        const match = playing();
        setBoard(match, ['..1...', '111.2.', '222.2.']);
        expect(findGroups(match.players[0].board).map(g => [g.color, g.cells.length])).toEqual([[1, 4]]);
    });

    it('落ちてまた消えると連鎖になる', () => {
        const match = playing();
        setBoard(match, ['2.....', '1.....', '1.....', '1.....', '1222..']);
        expect(resolve(match.players[0].board)).toEqual({ chain: 2, score: 280, popped: 8 });
    });

    it('置いて消えると点が入り、盤が空なら全消しの点が加わる', () => {
        const match = playing();
        setBoard(match, ['11....']);
        drop(match, { a: 1, b: 1 });
        const events = settleTurn(match);
        expect(events.some(e => e.type === 'allclear')).toBe(true);
        expect(match.players[0].maxChain).toBe(1);
        expect(match.players[0].board.every(v => v === 0)).toBe(true);
    });

    it('消える玉のとなりのじゃま玉も消える', () => {
        const match = playing();
        setBoard(match, ['99....', '1119..', '3333..']);
        match.players[0].board[index(3, 0)] = 3;
        drop(match, { a: 1, b: 4, x: 3 });
        settleTurn(match);
        expect(match.players[0].board.filter(v => v === GARBAGE).length).toBe(0);
    });
});

describe('落ちる組', () => {
    it('2 人は同じ順の組を受け取る', () => {
        const match = playing(9, 'cpu');
        const [a, b] = match.players;
        expect([a.cur.a, a.cur.b]).toEqual([b.cur.a, b.cur.b]);
        expect(pairAt(9, 0)).toEqual({ a: a.cur.a, b: a.cur.b });
    });

    it('横向きで段差に置くと、ちぎれてそれぞれ下まで落ちる（影もその位置）', () => {
        const match = playing();
        setBoard(match, ['..3...', '..4...']);
        applyCommand(match, { type: 'rotate', dir: 1 });
        const cells = landing(match.players[0]).map(c => [c.x, c.y]).sort();
        expect(cells).toEqual([[2, 2], [3, 0]]);
        applyCommand(match, { type: 'hard' });
        expect(at(match, 3, 0)).not.toBe(0);
        expect(at(match, 2, 2)).not.toBe(0);
    });

    it('壁ぎわで回すと横へずれる', () => {
        const match = playing();
        while (applyCommand(match, { type: 'move', dir: 1 }));
        expect(match.players[0].cur.x).toBe(COLS - 1);
        expect(applyCommand(match, { type: 'rotate', dir: 1 })).toBe(true);
        expect(match.players[0].cur.x).toBe(COLS - 2);
    });

    it('両側がふさがったすき間では、上下が入れ替わる', () => {
        const match = playing();
        const column = Array.from({ length: VISIBLE }, (_, i) => `.${i % 2 ? 1 : 2}.${i % 2 ? 2 : 1}..`);
        setBoard(match, column);
        const cur = match.players[0].cur;
        cur.y = 3;
        expect(applyCommand(match, { type: 'rotate', dir: 1 })).toBe(true);
        expect(cur.rot).toBe(2);
    });

    it('出る所がふさがると終わる', () => {
        const match = playing();
        setBoard(match, Array.from({ length: VISIBLE - 1 }, (_, i) => `..${i % 2 ? 1 : 2}...`));
        drop(match, { a: 3, b: 4 });
        settleTurn(match);
        expect(match.phase).toBe('over');
        expect(match.players[0].board[index(SPAWN_X, VISIBLE - 1)]).not.toBe(0);
    });
});

describe('じゃま玉', () => {
    it('連鎖した分は相手の予告になり、何も消えない手のあとに降る', () => {
        const match = playing(2, 'cpu');
        setBoard(match, ['2.....', '1.....', '1.....', '1.....', '1222.9']);
        match.players[0].board[index(1, 1)] = 3;
        setBoard(match, ['2.....', '1.....', '1.....', '1.....', '1222..']);
        Object.assign(match.players[0].cur, { a: 3, b: 4 });
        applyCommand(match, { type: 'move', dir: 1 });
        applyCommand(match, { type: 'move', dir: 1 });
        applyCommand(match, { type: 'move', dir: 1 });
        applyCommand(match, { type: 'hard' });
        settleTurn(match);
        const foe = match.players[1];
        expect(foe.pending).toBeGreaterThan(0);
        const before = foe.pending;
        drop(match, { a: 3, b: 4, x: 0, p: 1 });
        settleTurn(match, 1);
        expect(foe.board.filter(v => v === GARBAGE).length).toBe(Math.min(before, 30));
    });

    it('自分への予告は、先に打ち消す', () => {
        const match = playing(2, 'cpu');
        match.players[0].pending = 100;
        setBoard(match, ['2.....', '1.....', '1.....', '1.....', '1222..']);
        drop(match, { a: 3, b: 4, x: 5 });
        settleTurn(match);
        expect(match.players[1].pending).toBe(0);
        expect(match.players[0].pending).toBeLessThan(100);
    });
});

describe('途中の保存', () => {
    it('保存して読み戻すと、同じように続く', () => {
        const match = playing(5);
        drop(match, { a: 1, b: 2, x: 0 });
        const back = restore(JSON.parse(JSON.stringify(match)));
        for (let i = 0; i < 200; i++) { step(match); step(back); }
        expect(back).toEqual(match);
    });

    it('壊れた保存は読まない', () => {
        for (const raw of [null, {}, { v: 1 }, { ...playing(), players: [] }]) expect(restore(raw)).toBeNull();
    });
});

describe('次の対局の形', () => {
    const settings = { mode: 'solo', level: 'easy' };
    it('対局中の「もう一度」は、タイトルの選びでなく、今の対局と同じ形', () => {
        expect(nextGameOf(createGame(1, 'cpu', 'strong'), settings)).toEqual(['cpu', 'strong']);
        expect(nextGameOf(createGame(1, 'solo'), { ...settings, mode: 'puzzle' })).toEqual(['solo', 'easy']);
        expect(nextGameOf(null, settings)).toEqual(['solo', 'easy']);
    });
});
