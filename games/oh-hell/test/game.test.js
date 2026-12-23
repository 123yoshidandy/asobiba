import { describe, it, expect } from 'vitest';
import Game, { DECK, legalCards, trickWinner, beats, roundSizes, maxHand, roundPoints, sortCards, normalizeRounds } from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { players, makeGame, setup, playCards, bidAll, snapshot } from './helpers.js';

// 手番の人が、出せる札の先頭と、宣言できる数の先頭を選んで進める
const autoPlay = (game, steps = 100000) => {
    for (let i = 0; i < steps && !game.isOver(); i++) {
        const seat = game.turn;
        const ok = game.phase === 'bid'
            ? game.applyCommand(seat, { type: 'bid', bid: game.legalBids(seat)[0] })
            : game.applyCommand(seat, { type: 'play', card: game.legalFor(seat)[0] });
        expect(ok, game.lastError).toBe(true);
    }
};

describe('ラウンドの枚数', () => {
    it('最大の枚数は人数で決まる（めくる1枚が残る。13枚まで）', () => {
        expect([3, 4, 5].map(maxHand)).toEqual([13, 12, 10]);
    });

    it('通常は1枚ずつ増えて最大になり、また1枚まで減る', () => {
        const sizes = roundSizes(5);
        expect(sizes).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1]);
        expect(roundSizes(4).length).toBe(23);
        expect(roundSizes(3).length).toBe(25);
    });

    it('短縮は2枚ずつ増減し、最大の枚数にも届く', () => {
        expect(roundSizes(5, 'short')).toEqual([1, 3, 5, 7, 9, 10, 9, 7, 5, 3, 1]);
        expect(roundSizes(4, 'short')).toEqual([1, 3, 5, 7, 9, 11, 12, 11, 9, 7, 5, 3, 1]);
        expect(roundSizes(3, 'short')).toEqual([1, 3, 5, 7, 9, 11, 13, 11, 9, 7, 5, 3, 1]);
        [3, 4, 5].forEach(n => expect(roundSizes(n, 'short').length).toBeLessThan(roundSizes(n).length / 1.7));
    });

    it('設定は通常・短縮のどちらか（それ以外は通常）', () => {
        expect(normalizeRounds('short')).toBe('short');
        expect(normalizeRounds('x')).toBe('full');
        expect(makeGame(1, 4, { rounds: 'short' }).rounds).toBe(13);
        expect(makeGame(1, 4).rounds).toBe(23);
    });
});

describe('配り', () => {
    it('最初のラウンドは1枚。山札の一番上をめくった札が切り札になる', () => {
        const game = makeGame(3);
        expect(game.round).toBe(1);
        expect(game.handSize).toBe(1);
        expect(game.players.every(p => p.hand.length === 1)).toBe(true);
        expect(game.trump).toBe(game.trumpCard[1]);
        expect(game.players.flatMap(p => p.hand)).not.toContain(game.trumpCard);
        expect(game.phase).toBe('bid');
    });

    it('最大の枚数のラウンドでも、全員に配れて切り札が残る（3〜5人）', () => {
        [3, 4, 5].forEach(n => {
            const game = makeGame(2, n, { rounds: 'short' });
            while (game.handSize !== maxHand(n)) autoPlayRound(game);
            const dealt = game.players.flatMap(p => p.hand);
            expect(dealt.length).toBe(n * maxHand(n));
            expect(new Set([...dealt, game.trumpCard]).size).toBe(dealt.length + 1);
            expect(DECK.length).toBeGreaterThan(dealt.length + 1);
        });
    });

    it('人数は3〜5人', () => {
        expect(() => new Game(players(2))).toThrow();
        expect(() => new Game(players(6))).toThrow();
        [3, 4, 5].forEach(n => expect(makeGame(1, n).players.length).toBe(n));
    });

    it('宣言も最初のトリックも、親の左隣から。親は席の順に回る', () => {
        const game = makeGame(1, 4);
        expect(game.dealer()).toBe(0);
        expect(game.turn).toBe(1);
        autoPlayRound(game);
        expect(game.round).toBe(2);
        expect(game.dealer()).toBe(1);
        expect(game.turn).toBe(2);
    });
});

function autoPlayRound(game) {
    const round = game.round;
    for (let i = 0; i < 100000 && game.round === round && !game.isOver(); i++) {
        const seat = game.turn;
        if (game.phase === 'bid') game.applyCommand(seat, { type: 'bid', bid: game.legalBids(seat)[0] });
        else game.applyCommand(seat, { type: 'play', card: game.legalFor(seat)[0] });
    }
}

describe('宣言', () => {
    it('親の左隣から時計回りに宣言し、全員が宣言したら親の左隣から出す', () => {
        const game = makeGame(1, 4);
        setup(game, { hands: [['2C'], ['3C'], ['4C'], ['5C']], trump: '9H' });
        bidAll(game, [0, 0, 0, 0]);
        expect(game.phase).toBe('play');
        expect(game.turn).toBe(1);
        expect(game.events.at(-1).type).toBe('lead');
    });

    it('親は、宣言の合計が手札の枚数になる数を宣言できない（状態は変わらない）', () => {
        const game = makeGame(1, 4);
        setup(game, { hands: [['2C', '3C', '4C'], ['5C', '6C', '7C'], ['8C', '9C', 'TC'], ['JC', 'QC', 'KC']], trump: '9H' });
        bidAll(game, [1, 0, 1]); // 席1・2・3。親は席0
        expect(game.turn).toBe(0);
        expect(game.forbiddenBid()).toBe(1);
        expect(game.legalBids(0)).toEqual([0, 2, 3]);
        const before = snapshot(game);
        expect(game.applyCommand(0, { type: 'bid', bid: 1 })).toBe(false);
        expect(game.lastError).toContain('宣言できません');
        expect(snapshot(game)).toBe(before);
        expect(game.applyCommand(0, { type: 'bid', bid: 2 })).toBe(true);
        expect(game.phase).toBe('play');
    });

    it('合計が手札の枚数を超える宣言のあとは、親に制限はない', () => {
        const game = makeGame(1, 3);
        setup(game, { hands: [['2C', '3C'], ['5C', '6C'], ['8C', '9C']], trump: '9H' });
        game.round = 3; // 親は席2、宣言は席0 → 席1 → 席2
        game.turn = 0;
        bidAll(game, [2, 2]);
        expect(game.forbiddenBid()).toBe(null);
        expect(game.legalBids(2)).toEqual([0, 1, 2]);
    });

    it('手札が1枚のラウンドでも、親は合計が1になる数を宣言できない', () => {
        const game = makeGame(1, 3);
        bidAll(game, [0, 0]); // 席1・2。親は席0
        expect(game.legalBids(0)).toEqual([0]);
        const other = makeGame(1, 3);
        bidAll(other, [1, 0]);
        expect(other.legalBids(0)).toEqual([1]);
    });

    it('手番でない人・範囲外・整数でない宣言は断る', () => {
        const game = makeGame(1, 4);
        const before = snapshot(game);
        expect(game.applyCommand(0, { type: 'bid', bid: 0 })).toBe(false);
        [-1, 2, 0.5, '1', null].forEach(bid => expect(game.applyCommand(1, { type: 'bid', bid })).toBe(false));
        expect(game.applyCommand(1, { type: 'play', card: game.players[1].hand[0] })).toBe(false);
        expect(snapshot(game)).toBe(before);
    });
});

describe('出せる札と取る札', () => {
    it('最初の1枚は何でも出せる。同じスートがあれば、それを出す', () => {
        expect(legalCards(['2C', '9H', 'KS'], [])).toEqual(['2C', '9H', 'KS']);
        const trick = [{ seat: 0, card: '7C' }];
        expect(legalCards(['2C', '9H', 'KC'], trick)).toEqual(['2C', 'KC']);
        expect(legalCards(['9H', 'KD'], trick)).toEqual(['9H', 'KD']);
    });

    it('切り札が出ていれば一番高い切り札、なければ最初のスートの一番高い札', () => {
        const trick = [{ seat: 0, card: '7C' }, { seat: 1, card: 'AD' }, { seat: 2, card: '9C' }, { seat: 3, card: 'KC' }];
        expect(trickWinner(trick, 'H')).toBe(3);
        expect(trickWinner([...trick.slice(0, 2), { seat: 2, card: '2H' }, { seat: 3, card: '3H' }], 'H')).toBe(3);
        expect(trickWinner([{ seat: 0, card: '7H' }, { seat: 1, card: 'AC' }], 'H')).toBe(0);
        expect(trickWinner([{ seat: 0, card: '7C' }, { seat: 1, card: '3H' }, { seat: 2, card: '2S' }], 'H')).toBe(1);
    });

    it('最初のスートでも切り札でもない札は、取れない', () => {
        expect(beats('AD', '2C', 'C', 'H')).toBe(false);
        expect(beats('2H', 'AC', 'C', 'H')).toBe(true);
        expect(beats('AC', '2H', 'C', 'H')).toBe(false);
    });

    it('同じスートがあるのに、別のスートは出せない（状態は変わらない）', () => {
        const game = makeGame(1, 4);
        setup(game, { hands: [['7C', '2D'], ['3C', '9H'], ['4C', '5D'], ['6C', '8D']], trump: '2S', bids: [0, 0, 0, 0], turn: 0 });
        playCards(game, ['7C']);
        const before = snapshot(game);
        expect(game.applyCommand(1, { type: 'play', card: '9H' })).toBe(false);
        expect(game.lastError).toBeTruthy();
        expect(game.applyCommand(1, { type: 'play', card: '2D' })).toBe(false); // 持っていない札
        expect(snapshot(game)).toBe(before);
        expect(game.applyCommand(1, { type: 'play', card: '3C' })).toBe(true);
    });

    it('宣言の段階では出せず、出す段階では宣言できない', () => {
        const game = makeGame(1, 4);
        expect(game.applyCommand(1, { type: 'play', card: game.players[1].hand[0] })).toBe(false);
        bidAll(game, [0, 0, 0, 0]);
        expect(game.applyCommand(1, { type: 'bid', bid: 0 })).toBe(false);
    });

    it('手札の並びはクラブ・ダイヤ・スペード・ハート、小さい順', () => {
        expect(sortCards(['AH', '2S', 'KC', '3C', '9D'])).toEqual(['3C', 'KC', '9D', '2S', 'AH']);
    });
});

describe('トリックとラウンドの終わり', () => {
    it('取った人が次を始め、取ったトリックを数える', () => {
        const game = makeGame(1, 3);
        setup(game, { hands: [['9C', '2D'], ['KC', '3D'], ['4C', '5D']], trump: '8H', bids: [1, 1, 0], turn: 0 });
        playCards(game, ['9C', 'KC', '4C']);
        expect(game.players[1].tricks).toBe(1);
        expect(game.turn).toBe(1);
        expect(game.trickNo).toBe(2);
        expect(game.events.find(e => e.type === 'trick').winner).toBe(1);
    });

    it('ぴったりなら 10点＋取った数、外れたら 0点（0 を宣言して0トリックなら10点）', () => {
        expect(roundPoints(2, 2)).toBe(12);
        expect(roundPoints(0, 0)).toBe(10);
        expect(roundPoints(1, 0)).toBe(0);
        expect(roundPoints(1, 2)).toBe(0);
        expect(roundPoints(5, 5)).toBe(15);
    });

    it('ラウンドが終わると点を足し、次のラウンドを配る', () => {
        const game = makeGame(1, 3);
        setup(game, { hands: [['9C', '2D'], ['KC', '3D'], ['4C', '5D']], trump: '8H', bids: [0, 1, 1], turn: 0 });
        game.round = 5; // handSize を 2 にしたラウンド。次は handSize 3 になるよう、sizes を使わず 5 を指す
        playCards(game, ['9C', 'KC', '4C']); // 席1が取る
        playCards(game, ['3D', '5D', '2D']); // 席1が始める。ダイヤは 5D が一番高い → 席2
        const end = game.events.findLast(e => e.type === 'roundEnd');
        expect(end.tricks).toEqual([0, 1, 1]);
        expect(end.added).toEqual([10, 11, 11]);
        expect(end.scores).toEqual([10, 11, 11]);
        expect(game.round).toBe(6);
        expect(game.phase).toBe('bid');
    });

    it('最後のラウンドが終わると、合計点が一番高い人の勝ち（同じならその全員）', () => {
        const game = makeGame(1, 3, { rounds: 'short' });
        while (!game.isOver()) autoPlayRound(game);
        const best = Math.max(...game.players.map(p => p.score));
        expect(game.winners).toEqual(game.players.filter(p => p.score === best).map(p => p.id));
        expect(game.round).toBe(game.rounds);
        expect(game.actors()).toEqual([]);
        expect(game.applyCommand(0, { type: 'bid', bid: 0 })).toBe(false);
    });

    it('どの人数・設定でも、最後まで進み、トリックの数の合計は手札の枚数になる', () => {
        for (const n of [3, 4, 5]) {
            const game = makeGame(7, n, { rounds: 'short' });
            autoPlay(game);
            expect(game.isOver()).toBe(true);
            game.events.filter(e => e.type === 'roundEnd').forEach(e => {
                expect(e.tricks.reduce((s, t) => s + t, 0)).toBe(e.state.handSize);
            });
        }
    });
});

describe('記録からの再現', () => {
    it('操作の記録から、同じゲームを再現できる', () => {
        const game = makeGame(11, 4, { rounds: 'short' });
        autoPlay(game, 150);
        const saved = JSON.parse(JSON.stringify(game.persist()));
        const copy = Game.replay(saved.players, saved.options, saved.commands);
        expect(snapshot(copy)).toBe(snapshot(game));
        autoPlay(game);
        autoPlay(copy);
        expect(snapshot(copy)).toBe(snapshot(game));
    });

    it('余計な項目は記録しない', () => {
        const game = makeGame(1, 4);
        game.applyCommand(1, { type: 'bid', bid: 0, extra: 'x'.repeat(100) });
        expect(game.commands.at(-1)).toEqual({ playerId: 1, command: { type: 'bid', bid: 0 } });
    });

    it('記録が合わなければ、投げる', () => {
        expect(() => Game.replay(players(4), { seed: 1 }, [{ playerId: 0, command: { type: 'bid', bid: 0 } }])).toThrow();
    });
});

describe('ビュー', () => {
    it('自分の手札だけが見え、宣言・切り札・点は全員に見える', () => {
        const game = makeGame(3, 4);
        bidAll(game, [0]);
        const view = createGameView(game, 2);
        expect(view.hand).toEqual(game.players[2].hand);
        const text = JSON.stringify(view);
        [0, 1, 3].forEach(s => game.players[s].hand.forEach(c => { if (!game.players[2].hand.includes(c) && c !== game.trumpCard) expect(text.includes(`"${c}"`)).toBe(false); }));
        expect(view.trumpCard).toBe(game.trumpCard);
        expect(view.players[1].bid).toBe(0);
        expect(JSON.stringify(view)).not.toContain('"hands"');
        expect(createGameView(game, null).hand).toEqual([]);
    });

    it('宣言の番の人には、宣言できる数が届く', () => {
        const game = makeGame(3, 4);
        expect(createGameView(game, 1).legalBids).toEqual([0, 1]);
        expect(createGameView(game, 2).legalBids).toEqual([]);
    });
});

describe('トリックの記録と、ぴったりの回数', () => {
    it('過ぎたトリックを履歴に残し、当てた回数を数える', () => {
        const game = new Game([{ name: 'A' }, { name: 'B' }, { name: 'C' }], { seed: 1 });
        while (game.round === 1) {
            const seat = game.turn;
            game.applyCommand(seat, game.phase === 'bid' ? { type: 'bid', bid: game.legalBids(seat)[0] } : { type: 'play', card: game.legalFor(seat)[0] });
        }
        expect(game.logs.filter(line => line.startsWith('1回目：'))).toHaveLength(1);
        const end = game.events.findLast(e => e.type === 'roundEnd');
        expect(game.players.map(p => p.exact)).toEqual(end.added.map(n => (n > 0 ? 1 : 0)));
    });
});
