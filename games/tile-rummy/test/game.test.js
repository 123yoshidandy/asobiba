import { describe, it, expect } from 'vitest';
import Game, {
    TILES, HAND_SIZE, analyzeSet, arrangeSet, checkPlay, scoreGame, handPoints, tilePoints, sortTiles, kindOf, numberOf, isJoker
} from '../public/js/game.js';
import { makeGame, setup, send, snapshot, players } from './helpers.js';

describe('タイル', () => {
    it('106枚（4色×13×2組＋ジョーカー2枚）で、すべて違う', () => {
        expect(TILES.length).toBe(106);
        expect(new Set(TILES).size).toBe(106);
        expect(TILES.filter(isJoker).length).toBe(2);
        expect(numberOf('B12b')).toBe(12);
        expect(kindOf('B12b')).toBe('B12');
    });

    it('点は、数字のとおり。ジョーカーは30点', () => {
        expect(tilePoints('G7a')).toBe(7);
        expect(tilePoints('J1')).toBe(30);
        expect(handPoints(['R1a', 'O13b', 'J2'])).toBe(44);
    });

    it('手札の並びは、数字順と色順', () => {
        expect(sortTiles(['B5a', 'R7a', 'R5a', 'J1', 'O1a'], 'number')).toEqual(['O1a', 'R5a', 'B5a', 'R7a', 'J1']);
        expect(sortTiles(['B5a', 'R7a', 'R5a', 'J1', 'O1a'], 'color')).toEqual(['R5a', 'R7a', 'B5a', 'O1a', 'J1']);
    });
});

describe('組の形', () => {
    it('ラン：同じ色で数字が続く3枚以上。1と13はつながらない', () => {
        expect(analyzeSet(['R4a', 'R5a', 'R6a'])).toMatchObject({ type: 'run', points: 15 });
        expect(analyzeSet(['R1a', 'R2a', 'R3a', 'R4a'])).toMatchObject({ type: 'run' });
        expect(analyzeSet(['R4a', 'R5a'])).toBe(null);
        expect(analyzeSet(['R4a', 'B5a', 'R6a'])).toBe(null);
        expect(analyzeSet(['R12a', 'R13a', 'R1a'])).toBe(null);
        expect(analyzeSet(['R6a', 'R5a', 'R4a'])).toBe(null);     // 並べた順のまま（大きい順は組にならない。arrangeSet が並べ直す）
        expect(analyzeSet(Array.from({ length: 13 }, (_, i) => `R${i + 1}a`))).toMatchObject({ type: 'run' });
    });

    it('グループ：同じ数字で色が違う3〜4枚', () => {
        expect(analyzeSet(['R7a', 'B7a', 'G7a'])).toMatchObject({ type: 'group', points: 21 });
        expect(analyzeSet(['R7a', 'B7a', 'G7a', 'O7a'])).toMatchObject({ type: 'group', points: 28 });
        expect(analyzeSet(['R7a', 'R7b', 'G7a'])).toBe(null);
        expect(analyzeSet(['R7a', 'B7a'])).toBe(null);
        expect(analyzeSet(['R7a', 'B7a', 'G7a', 'O7a', 'J1'])).toBe(null);
    });

    it('同じタイルを2回は使えない', () => {
        expect(analyzeSet(['R7a', 'R7a', 'R7a'])).toBe(null);
        expect(arrangeSet(['R7a', 'B7a', 'B7a'])).toBe(null);
    });

    it('ジョーカー：ランでは並んだ位置の数字、グループでは同じ数字になる', () => {
        expect(analyzeSet(['R5a', 'J1', 'R7a']).values).toEqual([5, 6, 7]);
        expect(analyzeSet(['J1', 'R5a', 'R6a']).values).toEqual([4, 5, 6]);
        expect(analyzeSet(['R5a', 'R6a', 'J1']).points).toBe(18);
        expect(analyzeSet(['B9a', 'J2', 'O9a'])).toMatchObject({ type: 'group', values: [9, 9, 9] });
        expect(analyzeSet(['R13a', 'R12a', 'J1'])).toBe(null);
        expect(analyzeSet(['R12a', 'R13a', 'J1'])).toBe(null);    // 14 はない
        expect(analyzeSet(['J1', 'R1a', 'R2a'])).toBe(null);      // 0 はない
        expect(analyzeSet(['J1', 'J2', 'R9a']).values).toEqual([7, 8, 9]);
        expect(analyzeSet(['J1', 'J2', 'J1'])).toBe(null);
    });

    it('並べ直し：組になる並びに直す。すでに組になる並びなら、そのまま', () => {
        expect(arrangeSet(['R6a', 'R4a', 'R5a'])).toEqual(['R4a', 'R5a', 'R6a']);
        expect(arrangeSet(['O7a', 'R7a', 'B7a'])).toEqual(['O7a', 'R7a', 'B7a']);      // グループは、並びの決まりがないので、そのまま
        expect(arrangeSet(['R7a', 'J1', 'R5a'])).toEqual(['R5a', 'J1', 'R7a']);
        expect(arrangeSet(['J1', 'R5a', 'R6a'])).toEqual(['J1', 'R5a', 'R6a']);       // 並べた順で組になる
        expect(arrangeSet(['R12a', 'R13a', 'J1'])).toEqual(['J1', 'R12a', 'R13a']);   // 大きい側に入らなければ小さい側へ
        expect(arrangeSet(['R4a', 'B5a', 'R6a'])).toBe(null);
        expect(arrangeSet(['R4a', 'R6a', 'R9a'])).toBe(null);
        expect(arrangeSet(['R4a', 'R5a'])).toBe(null);
    });
});

describe('番の終わりの場の確かめ', () => {
    const hand = ['R10a', 'R11a', 'R12a', 'B2a', 'B3a', 'B4a', 'G1a', 'O9a'];

    it('最初の出し：手札だけで作った組の合計が30点以上', () => {
        const ok = checkPlay({ table: [], hand, melded: false, newTable: [['R10a', 'R11a', 'R12a']] });
        expect(ok).toMatchObject({ ok: true, initial: 33 });
        const low = checkPlay({ table: [], hand, melded: false, newTable: [['B2a', 'B3a', 'B4a']] });
        expect(low.ok).toBe(false);
        expect(low.error).toContain('30点');
        const two = checkPlay({ table: [], hand, melded: false, newTable: [['B2a', 'B3a', 'B4a'], ['R10a', 'R11a', 'R12a']] });
        expect(two.initial).toBe(42);
    });

    it('最初の出しでは、場の組は動かせず、場のタイルは使えない', () => {
        const table = [['O3b', 'O4b', 'O5b']];
        const moved = checkPlay({ table, hand, melded: false, newTable: [['O3b', 'O4b'], ['R10a', 'R11a', 'R12a']] });
        expect(moved.ok).toBe(false);
        const kept = checkPlay({ table, hand, melded: false, newTable: [['O3b', 'O4b', 'O5b'], ['R10a', 'R11a', 'R12a']] });
        expect(kept.ok).toBe(true);
        expect(kept.initial).toBe(33);
        const added = checkPlay({ table, hand: [...hand, 'O6a'], melded: false, newTable: [['O3b', 'O4b', 'O5b', 'O6a']] });
        expect(added.ok).toBe(false);
        const mixed = checkPlay({ table: [['R1b', 'R2b', 'R3b', 'R4b']], hand: ['R5a', 'R6a', 'R7a', 'R8a', 'R9a', 'R10a', 'R11a', 'R12a'], melded: false, newTable: [['R1b', 'R2b', 'R3b', 'R4b', 'R5a', 'R6a', 'R7a', 'R8a', 'R9a', 'R10a', 'R11a', 'R12a']] });
        expect(mixed.ok).toBe(false);
    });

    it('最初の出しのあとは、点数の決まりがなく、足したり組み替えたりできる', () => {
        const table = [['O3b', 'O4b', 'O5b']];
        const added = checkPlay({ table, hand: ['O6a', 'B1a'], melded: true, newTable: [['O3b', 'O4b', 'O5b', 'O6a']] });
        expect(added).toMatchObject({ ok: true, placed: ['O6a'], initial: null });
        // ランの端を外して、手札の同じ数字とグループにする
        const split = checkPlay({
            table: [['R3a', 'R4a', 'R5a', 'R6a']], hand: ['B6a', 'O6a'], melded: true, newTable: [['R3a', 'R4a', 'R5a'], ['R6a', 'B6a', 'O6a']]
        });
        expect(split.ok).toBe(true);
    });

    it('場のタイルを手札に戻したり、組でないものを残したりはできない', () => {
        const table = [['O3b', 'O4b', 'O5b', 'O6b']];
        expect(checkPlay({ table, hand: ['B1a'], melded: true, newTable: [['O3b', 'O4b', 'O5b']] }).error).toContain('手札に戻せません');
        expect(checkPlay({ table, hand: ['B1a'], melded: true, newTable: [['O3b', 'O4b', 'O5b', 'O6b']] }).error).toContain('1枚以上');
        expect(checkPlay({ table, hand: ['B1a', 'B9a'], melded: true, newTable: [['O3b', 'O4b', 'O5b', 'O6b'], ['B1a']] }).ok).toBe(false);
        expect(checkPlay({ table, hand: ['B1a'], melded: true, newTable: [['O3b', 'O4b', 'O5b', 'O6b'], ['G9a', 'G10a', 'G11a']] }).error).toContain('持っていない');
        expect(checkPlay({ table, hand: [], melded: true, newTable: 'x' }).ok).toBe(false);
    });

    it('場のジョーカーを手札のタイルと入れ替えて、別の組に使える（手札には戻せない）', () => {
        const table = [['R5a', 'J1', 'R7a']];
        const swap = checkPlay({ table, hand: ['R6a', 'B4a', 'G4a'], melded: true, newTable: [['R5a', 'R6a', 'R7a'], ['B4a', 'G4a', 'J1']] });
        expect(swap.ok).toBe(true);
        const back = checkPlay({ table, hand: ['R6a'], melded: true, newTable: [['R5a', 'R6a', 'R7a']] });
        expect(back.ok).toBe(false);
    });
});

describe('点', () => {
    it('上がった人は、ほかの人の残りをもらい、ほかの人は引かれる（合計は0）', () => {
        const { winners, deltas } = scoreGame([0, 17, 33], 0);
        expect(winners).toEqual([0]);
        expect(deltas).toEqual([50, -17, -33]);
    });

    it('山がなくなったら、残りがいちばん少ない人の勝ち。差を引かれる。同点は引き分け', () => {
        expect(scoreGame([10, 4, 20], null)).toEqual({ winners: [1], deltas: [-6, 22, -16] });
        expect(scoreGame([4, 4, 20], null)).toEqual({ winners: [0, 1], deltas: [0, 0, 0] });
    });
});

describe('ゲームの進行', () => {
    it('14枚ずつ配り、残りは山になる。同じシードなら同じ配り方', () => {
        const game = makeGame(4, { count: 3 });
        game.players.forEach(p => expect(p.hand.length).toBe(HAND_SIZE));
        expect(game.stock.length).toBe(106 - 3 * HAND_SIZE);
        expect(game.turn).toBe(0);
        expect(makeGame(4, { count: 3 }).players[1].hand).toEqual(game.players[1].hand);
        expect(makeGame(5, { count: 3 }).players[1].hand).not.toEqual(game.players[1].hand);
        expect(() => new Game(players(1))).toThrow();
        expect(() => new Game(players(5))).toThrow();
    });

    it('引くと手札が1枚増えて、番が移る', () => {
        const game = makeGame(1);
        const top = game.stock.at(-1);
        expect(send(game, 0, { type: 'draw' })).toBe(true);
        expect(game.players[0].hand.length).toBe(15);
        expect(game.players[0].hand).toContain(top);
        expect(game.turn).toBe(1);
        expect(game.lastMove).toMatchObject({ seat: 0, type: 'draw' });
    });

    it('番でない人の操作と、形の違う操作は断り、状態を変えない', () => {
        const game = makeGame(1);
        const before = snapshot(game);
        expect(send(game, 1, { type: 'draw' })).toBe(false);
        expect(send(game, 0, { type: 'discard' })).toBe(false);
        expect(send(game, 0, null)).toBe(false);
        expect(send(game, 9, { type: 'draw' })).toBe(false);
        expect(send(game, 0, { type: 'play', table: [['R1a']] })).toBe(false);
        expect(game.lastError).toBeTruthy();
        expect(snapshot(game)).toBe(before);
    });

    it('組んで出すと、手札が減り、場に組ができ、番が移る。最初の出しを終えた印が付く', () => {
        const game = makeGame(1);
        setup(game, { hands: [['R10a', 'R11a', 'R12a', 'B2a'], ['O1a', 'O5a', 'B8a']] });
        expect(send(game, 0, { type: 'play', table: [['R10a', 'R11a', 'R12a']] })).toBe(true);
        expect(game.players[0].hand).toEqual(['B2a']);
        expect(game.players[0].melded).toBe(true);
        expect(game.table).toEqual([['R10a', 'R11a', 'R12a']]);
        expect(game.turn).toBe(1);
        expect(game.lastMove).toMatchObject({ type: 'play', seat: 0, placed: ['R10a', 'R11a', 'R12a'] });
    });

    it('並びが違っても、組になるなら、並べ直して受け付ける', () => {
        const game = makeGame(1);
        setup(game, { hands: [['R12a', 'R10a', 'R11a', 'B2a'], ['O1a']] });
        expect(send(game, 0, { type: 'play', table: [['R12a', 'R10a', 'R11a']] })).toBe(true);
        expect(game.table[0]).toEqual(['R10a', 'R11a', 'R12a']);
    });

    it('手札をなくしたら上がり。点が動いて終わる', () => {
        const game = makeGame(1);
        setup(game, { hands: [['R10a', 'R11a', 'R12a'], ['O1a', 'O5a', 'J1']] });
        send(game, 0, { type: 'play', table: [['R10a', 'R11a', 'R12a']] });
        expect(game.isOver()).toBe(true);
        expect(game.winners).toEqual([0]);
        expect(game.deltas).toEqual([36, -36]);
        expect(game.players.map(p => p.score)).toEqual([36, -36]);
        expect(game.reveal[1].length).toBe(3);
        expect(send(game, 1, { type: 'draw' })).toBe(false);
    });

    it('山がなくなったら、引く代わりにパス。全員が続けてパスしたら終わり', () => {
        const game = makeGame(1, { count: 3 });
        setup(game, { hands: [['R1a', 'B9a'], ['G13a', 'O5a', 'J1'], ['O1a', 'O2a']], stock: [] });
        expect(send(game, 0, { type: 'draw' })).toBe(true);
        expect(game.lastMove.type).toBe('pass');
        expect(game.players[0].hand.length).toBe(2);
        expect(game.passes).toBe(1);
        send(game, 1, { type: 'draw' });
        expect(game.isOver()).toBe(false);
        send(game, 2, { type: 'draw' });
        expect(game.isOver()).toBe(true);
        // 残りの点：10、48、3 → 3 の人の勝ち
        expect(game.winners).toEqual([2]);
        expect(game.deltas).toEqual([-7, -45, 52]);
    });

    it('出せば、パスの数は数え直す', () => {
        const game = makeGame(1, { count: 2 });
        setup(game, { hands: [['R1a', 'B9a'], ['G13a', 'G12a', 'G11a', 'B1a']], stock: [], turn: 1 });
        send(game, 1, { type: 'draw' });
        expect(game.passes).toBe(1);
        send(game, 0, { type: 'play', table: [] });
        expect(game.passes).toBe(1);
    });
});

describe('記録からの再現', () => {
    it('操作の記録から、同じ状態になる', () => {
        const game = makeGame(11, { count: 3 });
        // CPU 同士で最後まで進めた記録を作る
        let steps = 0;
        while (!game.isOver() && steps++ < 600) {
            const seat = game.turn;
            const command = { type: 'draw' };
            expect(send(game, seat, command)).toBe(true);
        }
        const saved = JSON.parse(JSON.stringify(game.persist()));
        const again = Game.replay(saved.players, saved.options, saved.commands);
        expect(snapshot(again)).toBe(snapshot(game));
    });

    it('組んで出した操作も、記録から再現できる', () => {
        const game = makeGame(2);
        const hand = game.players[0].hand;
        // 組める手札になるまで、2人で引き続ける
        let moved = false;
        for (let i = 0; i < 60 && !moved; i++) {
            const seat = game.turn;
            const set = ['R10a', 'R11a', 'R12a'].every(t => game.players[seat].hand.includes(t)) ? ['R10a', 'R11a', 'R12a'] : null;
            if (set) moved = send(game, seat, { type: 'play', table: [set] });
            else send(game, seat, { type: 'draw' });
        }
        expect(hand.length).toBeGreaterThan(0);
        const saved = JSON.parse(JSON.stringify(game.persist()));
        const again = Game.replay(saved.players, saved.options, saved.commands);
        expect(snapshot(again)).toBe(snapshot(game));
    });

    it('再現できない記録は、投げる', () => {
        const game = makeGame(2);
        const saved = game.persist();
        expect(() => Game.replay(saved.players, saved.options, [{ playerId: 1, command: { type: 'draw' } }])).toThrow();
    });
});
