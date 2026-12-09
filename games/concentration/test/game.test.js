import { describe, it, expect } from 'vitest';
import Game, { COUNTS, deckFor, rankOf, sameRank, normalizeCount, isJoker } from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep, PROFILES } from '../public/js/cpu-player.js';
import { players, makeGame, findPair, findMiss, flipTwo, snapshot } from './helpers.js';

describe('山', () => {
    it.each(COUNTS)('%i枚の山は、どの数字も偶数枚で、重なりがない', (count) => {
        const deck = deckFor(count);
        expect(deck.length).toBe(count);
        expect(new Set(deck).size).toBe(count);
        const byRank = new Map();
        deck.forEach(card => byRank.set(rankOf(card), (byRank.get(rankOf(card)) ?? 0) + 1));
        [...byRank.values()].forEach(n => expect(n % 2).toBe(0));
    });

    it('24枚は A〜6、40枚は A〜10、54枚だけジョーカーが入る', () => {
        expect(new Set(deckFor(24).map(rankOf))).toEqual(new Set(['A', '2', '3', '4', '5', '6']));
        expect(deckFor(40).some(card => 'JQK'.includes(rankOf(card)))).toBe(false);
        expect(deckFor(52).some(isJoker)).toBe(false);
        expect(deckFor(54).filter(isJoker).length).toBe(2);
    });

    it('知らない枚数は52枚にする', () => {
        expect(normalizeCount(30)).toBe(52);
        expect(normalizeCount('40')).toBe(40);
        expect(new Game(players(2), { seed: 1, count: 7 }).cards.length).toBe(52);
    });

    it('同じシードなら同じ並び、違うシードなら違う並び', () => {
        expect(makeGame(5).cards).toEqual(makeGame(5).cards);
        expect(makeGame(5).cards).not.toEqual(makeGame(6).cards);
    });

    it('人数は1〜4人', () => {
        expect(() => new Game([], {})).toThrow();
        expect(() => new Game(players(5), {})).toThrow();
        expect(new Game(players(1), { seed: 1 }).players.length).toBe(1);
    });
});

describe('めくる', () => {
    it('同じ数字の2枚をめくると取って、同じ人がもう1回めくる', () => {
        const game = makeGame(1);
        const seat = game.turn;
        const pair = findPair(game);
        flipTwo(game, pair);
        expect(pair.map(i => game.taken[i])).toEqual([seat, seat]);
        expect(game.players[seat].pairs).toBe(1);
        expect(game.players[seat].cards.length).toBe(2);
        expect(game.turn).toBe(seat);
        expect(game.open).toEqual([]);
        expect(game.turns).toBe(1);
        expect(game.events.map(e => e.type)).toEqual(['flip', 'flip', 'match']);
    });

    it('違う数字なら伏せて、次の人の番になる', () => {
        const game = makeGame(1);
        const seat = game.turn;
        const miss = findMiss(game);
        flipTwo(game, miss);
        expect(miss.map(i => game.taken[i])).toEqual([null, null]);
        expect(game.players[seat].pairs).toBe(0);
        expect(game.turn).toBe((seat + 1) % 2);
        expect(game.open).toEqual([]);
        expect(game.events.at(-1)).toMatchObject({ type: 'miss', seat, indexes: miss, next: game.turn });
    });

    it('スートと色が違っても、数字が同じならそろう。ジョーカーはジョーカーどうし', () => {
        expect(sameRank('7S', '7H')).toBe(true);
        expect(sameRank('7S', '8S')).toBe(false);
        expect(sameRank('X1', 'X2')).toBe(true);
        expect(sameRank('X1', 'AS')).toBe(false);
    });

    it('1枚目をめくった時点では、めくった札が見え、手番は変わらない', () => {
        const game = makeGame(2);
        const seat = game.turn;
        expect(game.applyCommand(seat, { type: 'flip', index: 3 })).toBe(true);
        expect(game.publicState().open).toEqual([{ index: 3, card: game.cards[3] }]);
        expect(game.turn).toBe(seat);
        expect(game.turns).toBe(0);
    });

    it('できない操作は断り、状態を変えない', () => {
        const game = makeGame(3);
        const seat = game.turn;
        const other = (seat + 1) % 2;
        flipTwo(game, findPair(game));
        const taken = game.taken.findIndex(by => by !== null);
        const free = game.legalFor(seat)[0];
        expect(game.applyCommand(seat, { type: 'flip', index: free })).toBe(true);
        const before = snapshot(game);
        [[other, { type: 'flip', index: game.legalFor(seat)[0] }], [seat, { type: 'flip', index: free }], [seat, { type: 'flip', index: taken }],
            [seat, { type: 'flip', index: -1 }], [seat, { type: 'flip', index: 52 }], [seat, { type: 'flip', index: 1.5 }], [seat, { type: 'flip', index: '3' }],
            [seat, { type: 'peek', index: 0 }], [seat, null], [9, { type: 'flip', index: 0 }]].forEach(([who, command]) => {
            expect(game.applyCommand(who, command)).toBe(false);
            expect(game.lastError).toBeTruthy();
        });
        expect(snapshot(game)).toBe(before);
    });

    it('全部取られたら終わり。組が一番多い人の勝ち（同数は全員）', () => {
        const game = makeGame(4, { count: 24 });
        while (!game.isOver()) flipTwo(game, findPair(game));
        expect(game.players[game.winners[0]].pairs).toBe(12);
        expect(game.winners.length).toBe(1);
        expect(game.applyCommand(game.turn, { type: 'flip', index: 0 })).toBe(false);

        // 半分ずつ取ると、2人とも勝ち
        const tie = makeGame(4, { count: 24 });
        for (let i = 0; !tie.isOver(); i++) {
            if (tie.players[tie.turn].pairs >= 6) flipTwo(tie, findMiss(tie));
            else flipTwo(tie, findPair(tie));
            if (i > 200) throw new Error('終わらない');
        }
        expect(tie.winners).toEqual([0, 1]);
    });

    it('1人でも遊べる。手数は2枚めくった回数', () => {
        const game = makeGame(5, { count: 24, size: 1 });
        flipTwo(game, findMiss(game));
        expect(game.turn).toBe(0);
        while (!game.isOver()) flipTwo(game, findPair(game));
        expect(game.turns).toBe(13);
        expect(game.winners).toEqual([0]);
    });
});

describe('ビュー', () => {
    it('伏せた札の中身は入らない。めくった札と取った札だけが入る', () => {
        const game = makeGame(6);
        const text = JSON.stringify(createGameView(game, 0));
        game.cards.forEach(card => expect(text.includes(`"${card}"`), card).toBe(false));
        expect(text).not.toContain('seed');

        const seat = game.turn;
        const pair = findPair(game);
        flipTwo(game, pair);
        game.applyCommand(seat, { type: 'flip', index: game.legalFor(seat)[0] });
        const shown = new Set([...pair, game.open[0]].map(i => game.cards[i]));
        const after = JSON.stringify(createGameView(game, 1));
        game.cards.forEach(card => expect(after.includes(`"${card}"`), card).toBe(shown.has(card)));
    });

    it('前にめくられた札は、出来事が古くなるとビューから消える', () => {
        const game = makeGame(7);
        const miss = findMiss(game);
        flipTwo(game, miss);
        const first = game.cards[miss[0]];
        // 別の場所で、はずれをくり返す
        const others = game.cards.flatMap((card, index) => (miss.includes(index) ? [] : [index]));
        for (let i = 0; i < 8; i++) {
            const a = others[i * 2];
            const b = others.find(index => index !== a && !sameRank(game.cards[index], game.cards[a]));
            flipTwo(game, [a, b]);
        }
        const text = JSON.stringify(createGameView(game, 0));
        const stillShown = game.events.some(e => (e.cards ?? [e.card]).includes(first));
        expect(stillShown).toBe(false);
        expect(text.includes(`"${first}"`)).toBe(false);
    });
});

describe('記録からの再現', () => {
    it.each([[1, 52, 2], [2, 54, 4], [3, 24, 1], [4, 40, 3]])('CPU 同士で最後まで進め、記録から同じ状態になる（シード %i・%i枚・%i人）', (seed, count, size) => {
        const game = new Game(players(size, true), { seed, count });
        const levels = ['strong', 'normal', 'easy', 'normal'];
        for (let i = 0; i < 20000 && !game.isOver(); i++) runCpuStep(game, game.turn, PROFILES[levels[game.turn]]);
        expect(game.isOver()).toBe(true);
        expect(game.players.reduce((sum, p) => sum + p.pairs, 0)).toBe(count / 2);
        const saved = JSON.parse(JSON.stringify(game.persist()));
        expect(Object.keys(saved.commands[0].command)).toEqual(['type', 'index']);
        expect(snapshot(Game.replay(saved.players, saved.options, saved.commands))).toBe(snapshot(game));
    });

    it('途中の記録からも、同じ状態になる', () => {
        const game = new Game(players(2, true), { seed: 9, count: 40 });
        for (let i = 0; i < 31; i++) runCpuStep(game, game.turn, PROFILES.normal);
        const saved = JSON.parse(JSON.stringify(game.persist()));
        const copy = Game.replay(saved.players, saved.options, saved.commands);
        expect(snapshot(copy)).toBe(snapshot(game));
        expect(copy.open.length).toBe(game.open.length);
    });

    it('通らない記録は、再現をやめる', () => {
        const game = makeGame(1);
        expect(() => Game.replay(players(2), game.options, [{ playerId: (game.turn + 1) % 2, command: { type: 'flip', index: 0 } }])).toThrow();
    });
});
