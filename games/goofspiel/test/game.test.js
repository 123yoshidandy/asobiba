import { describe, it, expect } from 'vitest';
import Game, { CARDS, ROUNDS, labelOf, suitOfSeat } from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep, cpuActors, PROFILES } from '../public/js/cpu-player.js';
import { makeGame, prizes, bid, round, snapshot, players } from './helpers.js';

const playOut = (game, profile = PROFILES.normal, limit = 5000) => {
    for (let i = 0; i < limit && !game.isOver(); i++) {
        const seat = cpuActors(game)[0];
        if (seat === undefined) break;
        runCpuStep(game, seat, profile);
    }
    return game;
};

describe('配り方と札', () => {
    it('賞品は1〜13を切った13枚。全員が自分のスートの 1〜13 を持つ', () => {
        const game = makeGame(3, 3);
        expect([...game.prizes].sort((a, b) => a - b)).toEqual(CARDS);
        game.players.forEach(p => expect(p.hand).toEqual(CARDS));
        expect(ROUNDS).toBe(13);
        expect([0, 1, 2, 3].map(suitOfSeat)).toEqual(['S', 'H', 'D', 'C']);
        expect([1, 10, 11, 12, 13].map(labelOf)).toEqual(['A', '10', 'J', 'Q', 'K']);
    });

    it('同じシードなら同じ並び、違うシードなら違う並び', () => {
        expect(makeGame(5).prizes).toEqual(makeGame(5).prizes);
        expect(makeGame(5).prizes).not.toEqual(makeGame(6).prizes);
    });

    it('人数は2〜4人', () => {
        expect(() => new Game(players(1))).toThrow();
        expect(() => new Game(players(5))).toThrow();
        [2, 3, 4].forEach(n => expect(new Game(players(n)).players).toHaveLength(n));
    });
});

describe('札を出す・開く', () => {
    it('全員が出すまでは開かない。出した札は、全員が出し終えるまで手札から外れない', () => {
        const game = makeGame(1, 3);
        prizes(game, [7]);
        expect(bid(game, 0, 9)).toBe(true);
        expect(game.history).toHaveLength(0);
        expect(game.players[0].hand).toContain(9);
        expect(game.actors()).toEqual([1, 2]);
        bid(game, 1, 4);
        expect(game.history).toHaveLength(0);
        bid(game, 2, 6);
        expect(game.history).toHaveLength(1);
        expect(game.players[0].hand).not.toContain(9);
        expect(game.round).toBe(1);
    });

    it('いちばん大きい札を出した人が、賞品の点を得る（出した札の数は点に関係しない）', () => {
        const game = makeGame(1, 3);
        prizes(game, [7]);
        round(game, [9, 4, 13]);
        expect(game.history[0]).toMatchObject({ prize: 7, stake: 7, bids: [9, 4, 13], winner: 2, gained: 7 });
        expect(game.players.map(p => p.score)).toEqual([0, 0, 7]);
        expect(game.players[2].wins).toBe(1);
    });

    it('いちばん大きい札が重なったら、だれも得ず、賞品は持ち越す', () => {
        const game = makeGame(1, 3);
        prizes(game, [7, 5]);
        round(game, [9, 9, 3]);
        expect(game.history[0]).toMatchObject({ winner: null, gained: 0, stake: 7 });
        expect(game.pot).toBe(7);
        expect(game.carried).toBe(1);
        expect(game.stake()).toBe(12);
        expect(game.players.map(p => p.score)).toEqual([0, 0, 0]);
    });

    it('持ち越した賞品は、次に勝った人がまとめてもらう。持ち越しは空になる', () => {
        const game = makeGame(1, 2);
        prizes(game, [7, 5, 2]);
        round(game, [9, 9]);
        round(game, [3, 8]);
        expect(game.history[1]).toMatchObject({ winner: 1, gained: 12, stake: 12 });
        expect(game.players.map(p => p.score)).toEqual([0, 12]);
        expect(game.pot).toBe(0);
        expect(game.carried).toBe(0);
        expect(game.stake()).toBe(2);
    });

    it('2回続けて重なれば、3つ分がまとまる', () => {
        const game = makeGame(1, 2);
        prizes(game, [4, 6, 9]);
        round(game, [1, 1]);
        round(game, [2, 2]);
        expect(game.stake()).toBe(19);
        round(game, [4, 3]);
        expect(game.players[0].score).toBe(19);
    });

    it('重なるのは、いちばん大きい札だけ（ほかの札が同じでも勝敗に関係しない）', () => {
        const game = makeGame(1, 4);
        prizes(game, [6]);
        round(game, [2, 2, 11, 5]);
        expect(game.history[0].winner).toBe(2);
        const another = makeGame(1, 4);
        prizes(another, [6]);
        round(another, [8, 8, 8, 5]);
        expect(another.history[0].winner).toBe(null);
    });
});

describe('断る操作', () => {
    it('持っていない札・出し終えた人・終わったあと・知らない操作は断り、状態を変えない', () => {
        const game = makeGame(1, 2);
        prizes(game, [3, 8]);
        round(game, [5, 6]);
        const before = snapshot(game);
        expect(bid(game, 0, 5)).toBe(false);     // もう使った札
        expect(game.lastError).toBeTruthy();
        expect(bid(game, 0, 14)).toBe(false);
        expect(bid(game, 0, 0)).toBe(false);
        expect(bid(game, 0, '7')).toBe(false);
        expect(game.applyCommand(0, { type: 'pass' })).toBe(false);
        expect(game.applyCommand(0, null)).toBe(false);
        expect(game.applyCommand(5, { type: 'bid', card: 2 })).toBe(false);
        expect(snapshot(game)).toBe(before);
        bid(game, 0, 2);
        const mid = snapshot(game);
        expect(bid(game, 0, 3)).toBe(false);     // 同じラウンドに2回は出せない
        expect(snapshot(game)).toBe(mid);
    });
});

describe('終わり方', () => {
    it('13回で全員の手札がなくなり、合計の高い人が勝つ', () => {
        const game = makeGame(2, 2);
        for (let r = 0; r < ROUNDS; r++) round(game, [r + 1, ROUNDS - r]);
        expect(game.isOver()).toBe(true);
        game.players.forEach(p => expect(p.hand).toEqual([]));
        const total = game.players[0].score + game.players[1].score + game.pot;
        expect(total).toBe(91);
        const top = Math.max(...game.players.map(p => p.score));
        expect(game.winners).toEqual(game.players.filter(p => p.score === top).map(p => p.id));
        expect(bid(game, 0, 1)).toBe(false);
    });

    it('最後まで持ち越したぶんは、だれにも入らない', () => {
        const game = makeGame(1, 2);
        for (let r = 0; r < ROUNDS; r++) round(game, [r + 1, r + 1]);   // 毎回重なる
        expect(game.isOver()).toBe(true);
        expect(game.players.map(p => p.score)).toEqual([0, 0]);
        expect(game.pot).toBe(91);
        expect(game.winners).toEqual([0, 1]);
        expect(game.logs.at(-1)).toContain('引き分け');
    });

    it('同点は引き分け（勝者が複数）。順位は同じ順位になる', () => {
        const game = makeGame(1, 3);
        game.players[0].score = 40;
        game.players[1].score = 40;
        game.players[2].score = 11;
        game.endGame();
        expect(game.winners).toEqual([0, 1]);
        expect(game.ranking().map(r => r.place)).toEqual([1, 1, 3]);
    });

    it('CPU どうしで最後まで進む（2〜4人）', () => {
        [2, 3, 4].forEach(n => {
            const game = playOut(makeGame(7, n, true));
            expect(game.isOver(), `${n}人`).toBe(true);
            expect(game.commands).toHaveLength(ROUNDS * n);
        });
    });
});

describe('ビュー', () => {
    it('賞品の並び・シード・操作の記録は入らない。ほかの人が伏せた札も入らない', () => {
        const game = makeGame(4, 3);
        prizes(game, [5, 9]);
        bid(game, 0, 10);
        bid(game, 1, 12);
        const mine = createGameView(game, 0);
        const text = JSON.stringify(mine);
        expect(text).not.toContain('seed');
        expect(text).not.toContain('commands');
        expect(text).not.toContain('"prizes"');
        expect(mine.prize).toBe(5);
        expect(mine.yourBid).toBe(10);
        expect(mine.players.map(p => p.decided)).toEqual([true, true, false]);
        // 席 2 には、ほかの人の札は見えない（出したかどうかだけ）
        const other = createGameView(game, 2);
        expect(other.yourBid).toBe(null);
        expect(JSON.stringify(other)).not.toContain('"bid"');
        expect(other.players[0].hand).toContain(10);   // 伏せた札も、手札にあるものとして見える
        const spectator = createGameView(game, null);
        expect(spectator.you).toBe(null);
        expect(spectator.yourBid).toBe(null);
    });

    it('まだ出ていない賞品の値は入るが、並びは分からない（大きい順）。開いたあとは、その賞品が外れる', () => {
        const game = makeGame(4, 2);
        prizes(game, [5, 9]);
        expect(createGameView(game, 0).unseen).toEqual([13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1]);
        round(game, [3, 4]);
        const view = createGameView(game, 0);
        expect(view.unseen).not.toContain(5);
        expect(view.history[0]).toMatchObject({ prize: 5, bids: [3, 4], winner: 1 });
        expect(view.prize).toBe(9);
    });

    it('ログは since より後だけを返す', () => {
        const game = makeGame(4, 2);
        round(game, [3, 4]);
        const all = createGameView(game, 0);
        expect(createGameView(game, 0, { since: all.logCount }).logs).toEqual([]);
        expect(createGameView(game, 0, { since: all.logCount - 1 }).logs).toHaveLength(1);
    });
});

describe('記録からの再現', () => {
    it('操作の記録から、同じゲームを作り直せる', () => {
        const game = playOut(makeGame(11, 3, true));
        const saved = JSON.parse(JSON.stringify(game.persist()));
        const copy = Game.replay(saved.players, saved.options, saved.commands);
        expect(snapshot(copy)).toBe(snapshot(game));
    });

    it('途中までの記録（伏せた札がある状態）も再現できる', () => {
        const game = makeGame(12, 3);
        round(game, [3, 8, 5]);
        bid(game, 0, 9);
        bid(game, 2, 1);
        const saved = game.persist();
        const copy = Game.replay(saved.players, saved.options, saved.commands);
        expect(snapshot(copy)).toBe(snapshot(game));
        expect(copy.actors()).toEqual([1]);
        expect(copy.players[0].bid).toBe(9);
    });

    it('再現できない記録は、理由つきで失敗する', () => {
        const game = makeGame(12, 2);
        round(game, [3, 8]);
        const saved = game.persist();
        saved.commands.push({ playerId: 0, command: { type: 'bid', card: 3 } });
        expect(() => Game.replay(saved.players, saved.options, saved.commands)).toThrow(/再現できませんでした/);
    });
});
