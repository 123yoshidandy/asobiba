import { describe, it, expect } from 'vitest';
import Game, { bidRank, counts } from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';

const players = (n = 3) => Array.from({ length: n }, (_, i) => ({ name: `P${i}`, isCPU: i > 0 }));
const snapshot = (g) => JSON.stringify({ players: g.players, phase: g.phase, current: g.current, bid: g.bid, bids: g.bids, commands: g.commands });

// 最初の人が席0になるシードで作る
function newGame(n = 3, options = {}) {
    for (let seed = 1; ; seed++) {
        const g = new Game(players(n), { seed, ...options });
        if (g.start === 0) return g;
    }
}
// 席ごとのサイコロを決めて、中身を確かめられるようにする
const setDice = (g, hands) => hands.forEach((dice, s) => { g.players[s].dice = dice; g.players[s].count = dice.length; });
const bid = (g, seat, count, face) => g.applyCommand(seat, { type: 'bid', count, face });
const doubt = (g, seat) => g.applyCommand(seat, { type: 'doubt' });

describe('ラウンドの始め', () => {
    it('全員が5個のサイコロを振り、最初の人から宣言する', () => {
        const g = newGame(4);
        expect(g.players.map(p => p.dice.length)).toEqual([5, 5, 5, 5]);
        g.players.forEach(p => {
            expect(p.dice.every(d => d >= 1 && d <= 6)).toBe(true);
            expect(p.dice).toEqual([...p.dice].sort((a, b) => a - b));
        });
        expect(g.round).toBe(1);
        expect(g.actors()).toEqual([0]);
        expect(g.totalDice()).toBe(20);
        expect(g.bid).toBe(null);
    });

    it('人数は2〜5人', () => {
        expect(() => new Game(players(1), { seed: 1 })).toThrow();
        expect(() => new Game(players(6), { seed: 1 })).toThrow();
        [2, 3, 4, 5].forEach(n => expect(new Game(players(n), { seed: 1 }).players.length).toBe(n));
    });

    it('1の目はワイルドが既定。options.wild で変えられる', () => {
        expect(new Game(players(2), { seed: 1 }).wild).toBe(true);
        expect(new Game(players(2), { seed: 1, wild: false }).wild).toBe(false);
    });
});

describe('宣言', () => {
    it('個数を増やすか、同じ個数で大きい目なら上げられる。次の人の手番になる', () => {
        const g = newGame(3);
        expect(bid(g, 0, 3, 4)).toBe(true);
        expect(g.current).toBe(1);
        expect(bid(g, 1, 3, 5)).toBe(true); // 同じ個数で大きい目
        expect(bid(g, 2, 4, 2)).toBe(true); // 個数を増やす（目は小さくてよい）
        expect(g.current).toBe(0);
        expect(g.bids.map(b => [b.count, b.face])).toEqual([[3, 4], [3, 5], [4, 2]]);
    });

    it('同じ宣言・小さい宣言・場のサイコロより多い個数・0個・目が1〜6でないものは通らない', () => {
        const g = newGame(3);
        bid(g, 0, 3, 4);
        const before = snapshot(g);
        [[3, 4], [3, 3], [2, 6], [16, 1], [0, 5], [4, 7], [4, 0], [1.5, 3], ['3', 4]].forEach(([c, f]) => {
            expect(bid(g, 1, c, f), `${c}×${f}`).toBe(false);
            expect(g.lastError).toBeTruthy();
        });
        expect(snapshot(g)).toBe(before);
        expect(bidRank({ count: 3, face: 5 })).toBeGreaterThan(bidRank({ count: 3, face: 4 }));
    });

    it('最初の人は疑えない', () => {
        const g = newGame(3);
        expect(doubt(g, 0)).toBe(false);
        expect(g.lastError).toContain('最初');
    });

    it('自分の番でない人は操作できない', () => {
        const g = newGame(3);
        expect(bid(g, 1, 1, 1)).toBe(false);
        expect(g.applyCommand(0, { type: 'bid', count: 1, face: 1, extra: 'x' })).toBe(true);
        expect(g.commands.at(-1).command).toEqual({ type: 'bid', count: 1, face: 1 });
        expect(g.applyCommand(1, { type: 'steal' })).toBe(false);
        expect(g.applyCommand(9, { type: 'doubt' })).toBe(false);
    });
});

describe('疑う', () => {
    it('宣言の個数以上あれば本当：疑った人が1個失い、次のラウンドはその人から', () => {
        const g = newGame(3, { wild: false });
        setDice(g, [[1, 4, 4, 5, 6], [2, 4, 6, 6, 6], [3, 3, 5, 5, 6]]);
        bid(g, 0, 3, 4); // 4は3個
        expect(doubt(g, 1)).toBe(true);
        const e = g.events.findLast(x => x.type === 'reveal');
        expect(e).toMatchObject({ challenger: 1, bidder: 0, count: 3, face: 4, total: 3, bidTrue: true, loser: 1 });
        expect(e.matches).toEqual([2, 1, 0]);
        expect(g.players[1].count).toBe(4);
        expect(g.players[0].count).toBe(5);
        expect(g.round).toBe(2);
        expect(g.current).toBe(1);
        expect(g.bid).toBe(null);
        expect(g.players.map(p => p.dice.length)).toEqual([5, 4, 5]);
    });

    it('足りなければウソ：宣言した人が1個失い、次のラウンドはその人から', () => {
        const g = newGame(3, { wild: false });
        setDice(g, [[1, 4, 4, 5, 6], [2, 4, 6, 6, 6], [3, 3, 5, 5, 6]]);
        bid(g, 0, 4, 4); // 実際は3個
        bid(g, 1, 4, 6);
        expect(doubt(g, 2)).toBe(true); // 6は4個で、宣言は本当
        expect(g.players[2].count).toBe(4);
        expect(g.current).toBe(2);
        const h = newGame(3, { wild: false });
        setDice(h, [[1, 4, 4, 5, 6], [2, 4, 6, 6, 6], [3, 3, 5, 5, 6]]);
        bid(h, 0, 4, 4);
        doubt(h, 1);
        expect(h.events.findLast(x => x.type === 'reveal')).toMatchObject({ total: 3, bidTrue: false, loser: 0 });
        expect(h.players[0].count).toBe(4);
        expect(h.current).toBe(0);
    });

    it('宣言とちょうど同じ個数なら、宣言は本当', () => {
        const g = newGame(2, { wild: false });
        setDice(g, [[2, 2, 3, 4, 5], [2, 6, 6, 6, 6]]);
        bid(g, 0, 3, 2);
        doubt(g, 1);
        expect(g.events.findLast(x => x.type === 'reveal')).toMatchObject({ total: 3, bidTrue: true, loser: 1 });
    });

    it('疑ったあとの出来事に全員の目が入り、ビューの events から見える', () => {
        const g = newGame(3);
        setDice(g, [[1, 2, 3, 4, 5], [6, 6, 6, 6, 6], [1, 1, 1, 1, 1]]);
        bid(g, 0, 1, 2);
        doubt(g, 1);
        const reveal = createGameView(g, 1).events.find(e => e.type === 'reveal');
        expect(reveal.dice).toEqual([[1, 2, 3, 4, 5], [6, 6, 6, 6, 6], [1, 1, 1, 1, 1]]);
    });
});

describe('1の目のワイルド', () => {
    it('ワイルドなら、1は1以外の宣言の目として数える。1の宣言は1だけ', () => {
        expect(counts(1, 4, true)).toBe(true);
        expect(counts(1, 4, false)).toBe(false);
        expect(counts(1, 1, true)).toBe(true);
        expect(counts(3, 4, true)).toBe(false);
        const g = newGame(2, { wild: true });
        setDice(g, [[1, 1, 4, 5, 6], [2, 4, 6, 6, 3]]);
        bid(g, 0, 4, 4); // 4が2個＋ワイルドの1が2個
        doubt(g, 1);
        expect(g.events.findLast(x => x.type === 'reveal')).toMatchObject({ total: 4, bidTrue: true, wild: true });
        const h = newGame(2, { wild: true });
        setDice(h, [[1, 1, 4, 5, 6], [2, 4, 6, 6, 3]]);
        bid(h, 0, 3, 1); // 1だけを数えるので2個
        doubt(h, 1);
        expect(h.events.findLast(x => x.type === 'reveal')).toMatchObject({ total: 2, bidTrue: false });
    });

    it('ワイルドでなければ、1はふつうの目', () => {
        const g = newGame(2, { wild: false });
        setDice(g, [[1, 1, 4, 5, 6], [2, 4, 6, 6, 3]]);
        bid(g, 0, 4, 4);
        doubt(g, 1);
        expect(g.events.findLast(x => x.type === 'reveal')).toMatchObject({ total: 2, bidTrue: false, wild: false });
    });
});

describe('脱落と勝ち', () => {
    it('サイコロがなくなった人は脱落し、次のラウンドはその次の人から。以後は飛ばされる', () => {
        const g = newGame(3, { wild: false });
        setDice(g, [[2, 3, 4, 5, 6], [1, 1, 1, 1, 1], [3]]);
        bid(g, 0, 1, 1);
        bid(g, 1, 2, 1);
        bid(g, 2, 6, 1);
        expect(doubt(g, 0)).toBe(true); // 1は5個しかない。宣言した席2が最後の1個を失う
        expect(g.players[2].out).toBe(true);
        expect(g.players[2].dice).toEqual([]);
        expect(g.events.some(e => e.type === 'out' && e.seat === 2)).toBe(true);
        expect(g.phase).toBe('bid');
        expect(g.current).toBe(0); // 席2の次の人
        bid(g, 0, 1, 2);
        expect(g.current).toBe(1); // 席2を飛ばす
        expect(g.activeSeats()).toEqual([0, 1]);
    });

    it('最後の1人になったら勝ち。操作は受け付けない', () => {
        const g = newGame(2, { wild: false });
        g.players[1].count = 1;
        setDice(g, [[2, 3, 4, 5, 6], [5]]);
        bid(g, 0, 1, 5);
        doubt(g, 1); // 5は2個あり、宣言は本当。疑った席1が最後の1個を失う
        expect(g.isOver()).toBe(true);
        expect(g.winner).toBe(0);
        expect(g.actors()).toEqual([]);
        expect(bid(g, 0, 1, 1)).toBe(false);
        expect(g.events.at(-1)).toMatchObject({ type: 'end', winner: 0 });
    });
});

describe('記録・見え方', () => {
    it('記録から同じゲームを作り直せる（ワイルドの設定も）', () => {
        for (const wild of [true, false]) {
            const g = new Game(players(4), { seed: 77, wild });
            for (let step = 0; step < 200 && !g.isOver(); step++) {
                const seat = g.current;
                const lowest = { count: g.bid ? g.bid.count + 1 : 1, face: g.bid ? g.bid.face : 3 };
                // 3手に1回は疑う
                if (g.bid && step % 3 === 2) doubt(g, seat);
                else if (!bid(g, seat, lowest.count, lowest.face)) doubt(g, seat);
            }
            const saved = JSON.parse(JSON.stringify(g.persist()));
            expect(saved.options.wild).toBe(wild);
            const again = Game.replay(saved.players, saved.options, saved.commands);
            expect(snapshot(again)).toBe(snapshot(g));
            expect(again.logs).toEqual(g.logs);
        }
    });

    it('再現できない記録は、どの操作かを示して失敗する', () => {
        expect(() => Game.replay(players(3), { seed: 1 }, [{ playerId: 1, command: { type: 'doubt' } }])).toThrow('操作 0');
    });

    it('ほかの人のサイコロの目は見えない。自分の目と、持っている数は見える', () => {
        const g = newGame(3);
        const view = createGameView(g, 1);
        expect(view.myDice).toEqual(g.players[1].dice);
        expect(view.players.map(p => p.count)).toEqual([5, 5, 5]);
        expect(JSON.stringify(view.players)).not.toContain('dice');
        expect(createGameView(g, null).myDice).toBe(null);
        expect(JSON.stringify(view)).not.toContain(String(g.options.seed));
        expect(view.events.some(e => e.type === 'reveal')).toBe(false);
    });
});

describe('脱落したラウンド', () => {
    it('脱落した人だけに、脱落した回が入る（ビューにも出る）', () => {
        const g = new Game(players(3), { seed: 1 });
        g.players[1].count = 1;
        const round = g.round;
        g.loseDie(1);
        expect(g.players.map(p => p.outRound)).toEqual([null, round, null]);
        expect(createGameView(g, 0).players[1].outRound).toBe(round);
    });
});
