import { describe, it, expect } from 'vitest';
import Game, { evaluate, mustStand, handName, multiplierOf, childWins, ROUND_COUNTS, MAX_PLAYERS, TIME_LIMITS, COMMAND_FIELDS } from '../public/js/game.js';
import { makeGame, rigged, playToEnd, snapshot } from './helpers.js';

const act = (game, seat, type) => game.applyCommand(seat, { type });

describe('手の判定', () => {
    it('数字を足した下1桁が強さ。0 はブタ、8 はオイチョ、9 はカブ', () => {
        expect(evaluate(['7S', '5H']).digit).toBe(2);
        expect(evaluate(['10S', '10H']).strength).toBe(0);
        expect(handName(['10S', '10H'])).toBe('ブタ');
        expect(handName(['3S', '5H'])).toBe('オイチョ');
        expect(handName(['4S', '5H'])).toBe('カブ');
        expect(handName(['2S', '3H'])).toBe('5');
    });

    it('ピンゾロは最初の2枚が 1・1、アラシは3枚とも同じ数字（1・1 は引けないので、1 のアラシは出ない）', () => {
        expect(evaluate(['1S', '1H'])).toMatchObject({ kind: 'pinzoro', strength: 10 });
        expect(evaluate(['4S', '4H', '4D'])).toMatchObject({ kind: 'arashi', strength: 11 });
        expect(handName(['1S', '1H'])).toBe('ピンゾロ');
        expect(handName(['9S', '9H', '9D'])).toBe('アラシ');
    });

    it('引けないのは、最初の2枚が 8・9・ピンゾロのときと、3枚のとき', () => {
        expect(mustStand(['3S', '5H'])).toBe(true);
        expect(mustStand(['4S', '5H'])).toBe(true);
        expect(mustStand(['1S', '1H'])).toBe(true);
        expect(mustStand(['3S', '4H'])).toBe(false);
        expect(mustStand(['10S', '10H'])).toBe(false);
        expect(mustStand(['2S', '3H', '4D'])).toBe(true);
    });

    it('同じ強さは親の勝ち。アラシ ＞ ピンゾロ ＞ 9。倍率はピンゾロ2・アラシ3', () => {
        expect(childWins(['4S', '5H'], ['2S', '2H', '5D'])).toBe(false); // 9 と 9
        expect(childWins(['4S', '5H'], ['3S', '4H'])).toBe(true);        // 9 と 7
        expect(childWins(['1S', '1H'], ['4S', '5H'])).toBe(true);
        expect(childWins(['2S', '2H', '2D'], ['1S', '1H'])).toBe(true);
        expect(childWins(['1S', '1H'], ['2S', '2H', '2D'])).toBe(false);
        expect([multiplierOf(9), multiplierOf(10), multiplierOf(11)]).toEqual([1, 2, 3]);
    });
});

describe('配る・進める', () => {
    it('人数は2〜6人。2枚ずつ配り、親は席の順に回る', () => {
        expect(() => makeGame(1, {}, 1)).toThrow();
        expect(() => makeGame(1, {}, MAX_PLAYERS + 1)).toThrow();
        const game = makeGame(1, {}, 4);
        expect(game.players.map(p => p.cards.length)).toEqual([2, 2, 2, 2]);
        expect(game.deck).toHaveLength(40 - 8);
        expect(game.parent).toBe(0);
        expect(game.round).toBe(1);
    });

    it('子は同時に選べる。親は、子が全部終えてから。断る操作は状態を変えない', () => {
        // 親＝席0：7・3 で 0。子：席1 は 2・3（5）、席2 は 2・2（4）
        const game = rigged(['7S', '2S', '2D', '3H', '3D', '2H', '9C']);
        const before = snapshot(game);
        expect(act(game, 0, 'hit')).toBe(false);
        expect(act(game, 0, 'stand')).toBe(false);
        expect(act(game, 9, 'stand')).toBe(false);
        expect(game.applyCommand(1, { type: 'bet' })).toBe(false);
        expect(game.applyCommand(1, null)).toBe(false);
        expect(snapshot(game)).toBe(before);
        expect(game.actors()).toEqual([1, 2]);
        expect(act(game, 2, 'stand')).toBe(true);
        expect(game.actors()).toEqual([1]);
        expect(act(game, 2, 'stand')).toBe(false); // もう終えた
        expect(act(game, 1, 'stand')).toBe(true);
        expect(game.parentTurn).toBe(true);
        expect(game.actors()).toEqual([0]);
    });

    it('8・9・ピンゾロは、配られた時点で勝負が決まり、引けない', () => {
        const game = rigged(['3S', '4S', '1S', '5H', '5D', '1H']);
        expect(game.players.map(p => p.done)).toEqual([true, true, true]);
        // 全員が終えているので、そのまま勝負が決まっている
        expect(game.phase).toBe('result');
        expect(game.revealed).toBe(true);
    });

    it('引けるのは3枚まで。3枚になったら終わる', () => {
        const game = rigged(['5S', '2S', '2D', '10H', '3D', '4H', '1D', '6C']);
        expect(act(game, 1, 'hit')).toBe(true);       // 2・3・1D
        expect(game.players[1].cards).toHaveLength(3);
        expect(game.players[1].done).toBe(true);
        expect(act(game, 1, 'hit')).toBe(false);
        expect(game.legalFor(1)).toEqual({ hit: false, stand: false, next: false });
    });

    it('3枚が同じ数字ならアラシ', () => {
        const game = rigged(['5S', '2S', '9D', '10H', '2D', '9H', '2C', '6C']);
        act(game, 1, 'hit');
        expect(evaluate(game.players[1].cards).kind).toBe('arashi');
    });
});

describe('勝負とポイント', () => {
    it('子が強ければ子の勝ち（+1）、同じか弱ければ親の勝ち。親は子全員との合計', () => {
        // 親＝席0：7・3 に 9 を引いて 19 → 9。席1：4・5 → 9（同じで親の勝ち）。席2：2・3 → 5（負け）
        const game = rigged(['7S', '4S', '2S', '3H', '5H', '3D', '9C']);
        act(game, 2, 'stand');
        expect(game.phase).toBe('play'); // 席1 は 9 で、すでに終えている
        expect(game.parentTurn).toBe(true);
        expect(act(game, 0, 'hit')).toBe(true);
        expect(game.phase).toBe('result');
        expect(game.players.map(p => p.delta)).toEqual([2, -1, -1]);
        expect(game.players.map(p => p.outcome)).toEqual(['win', 'lose', 'lose']);
        expect(game.players.map(p => p.total)).toEqual([2, -1, -1]);
    });

    it('ピンゾロで勝つと2倍、アラシで負けると3倍。ポイントの合計は0', () => {
        const game = rigged(['10S', '1S', '2S', '10H', '1H', '3H']);
        // 親：10・10 → ブタ。席1：ピンゾロ（2倍）。席2：2・3 → 5（ブタに勝つ）
        act(game, 2, 'stand');
        act(game, 0, 'stand');
        expect(game.players.map(p => p.delta)).toEqual([-3, 2, 1]);
        const arashi = rigged(['9S', '2S', '1S', '9H', '2H', '3H', '2D', '5C']);
        // 親：9・9 → 8（オイチョ、終了）。席1：2・2 に 2 を引いてアラシ。席2：1・3 → 4
        act(arashi, 1, 'hit');
        act(arashi, 2, 'stand');
        expect(arashi.players.map(p => p.delta)).toEqual([-2, 3, -1]);
        for (const g of [game, arashi]) expect(g.players.reduce((sum, p) => sum + p.delta, 0)).toBe(0);
    });

    it('勝負で全員の札が開く。開いた札は山札を切り直すまで覚えている', () => {
        const game = rigged(['7S', '2S', '2D', '3H', '3D', '2H', '9C']);
        expect(game.revealed).toBe(false);
        expect(game.seen).toEqual([]);
        act(game, 1, 'stand');
        act(game, 2, 'stand');
        act(game, 0, 'stand');
        expect(game.revealed).toBe(true);
        expect([...game.seen].sort()).toEqual([...game.players.flatMap(p => p.cards)].sort());
    });
});

describe('ラウンドと終わり', () => {
    it('結果を見て全員が次へ進むと、次のラウンド。親は次の席', () => {
        const game = rigged(['7S', '4S', '2S', '3H', '5H', '3D', '9C']);
        act(game, 2, 'stand');
        act(game, 0, 'hit');
        expect(game.phase).toBe('result');
        expect(game.actors()).toEqual([0, 1, 2]);
        expect(act(game, 0, 'next')).toBe(true);
        expect(act(game, 0, 'next')).toBe(false);
        expect(act(game, 1, 'hit')).toBe(false);
        act(game, 1, 'next');
        act(game, 2, 'next');
        expect(game.round).toBe(2);
        expect(game.parent).toBe(1);
        expect(game.phase).toBe('play');
        expect(game.players.every(p => p.cards.length === 2 && p.outcome === null && p.delta === 0)).toBe(true);
    });

    it('回数を終えたら、ポイントの合計が多い席が勝ち。同点は同じ順位', () => {
        for (const rounds of ROUND_COUNTS) {
            const game = playToEnd(makeGame(3, { rounds }, 3));
            expect(game.isOver()).toBe(true);
            expect(game.round).toBe(rounds);
            expect(game.players.reduce((sum, p) => sum + p.total, 0)).toBe(0);
            const best = Math.max(...game.players.map(p => p.total));
            expect(game.winners).toEqual(game.players.filter(p => p.total === best).map(p => p.id));
            expect(game.ranking()[0].rank).toBe(1);
        }
        const tie = makeGame(1, { rounds: 5 }, 3);
        tie.players.forEach(p => { p.total = 0; });
        tie.endGame();
        expect(tie.winners).toEqual([0, 1, 2]);
        expect(tie.ranking().map(r => r.rank)).toEqual([1, 1, 1]);
    });

    it('山札が配る枚数を下回ったら、次のラウンドの初めにシャッフルし直す（出た札の記録も消える）', () => {
        const game = makeGame(4, { rounds: 20 }, 6);
        let shuffles = 0;
        for (let i = 0; i < 4000 && !game.isOver(); i++) {
            const seat = game.actors()[0];
            const before = game.deck.length;
            act(game, seat, game.legalFor(seat).next ? 'next' : 'stand');
            if (game.deck.length > before) {
                shuffles++;
                expect(game.deck.length).toBeGreaterThanOrEqual(18);
                expect(game.seen).toEqual([]);
            }
        }
        expect(shuffles).toBeGreaterThan(0);
    });

    it('時間切れ：選んでいない席は勝負、次へを押していない席は次へ。サーバーだけが送れる', () => {
        const game = rigged(['7S', '2S', '2D', '3H', '3D', '2H', '9C']);
        expect(game.applyCommand(1, { type: 'timeup' })).toBe(false);
        expect(game.applyCommand(null, { type: 'timeup' }, 5000)).toBe(true);
        expect(game.players[1].done && game.players[2].done).toBe(true);
        expect(game.parentTurn).toBe(true);
        expect(game.phaseSince).toBe(5000);
        expect(game.applyCommand(null, { type: 'timeup' }, 6000)).toBe(true);
        expect(game.phase).toBe('result');
        expect(game.applyCommand(null, { type: 'timeup' }, 7000)).toBe(true);
        expect(game.round).toBe(2);
        expect(TIME_LIMITS.play).toBeGreaterThan(0);
        expect(Object.keys(COMMAND_FIELDS)).toEqual(['hit', 'stand', 'next', 'timeup']);
    });

    it('終わったゲームは操作を受け付けない', () => {
        const game = playToEnd(makeGame(5, { rounds: 5 }, 2));
        expect(game.applyCommand(0, { type: 'next' })).toBe(false);
        expect(game.actors()).toEqual([]);
        expect(game instanceof Game).toBe(true);
    });
});
