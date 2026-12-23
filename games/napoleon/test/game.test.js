import { describe, it, expect } from 'vitest';
import Game, {
    DECK, JOKER, PLAYERS, HAND_SIZE, KITTY_SIZE, mightyOf, rightJackOf, leftJackOf, killerOf, trickWinner, legalCards, outranks, specialMark, judgeTrick,
    isFace, facesIn, normalizeRules, normalizeRounds
} from '../public/js/game.js';
import { makeGame, setupPlay, playCards, bidAll, snapshot, players } from './helpers.js';

// ナポレオン（席0）が、宣言の途中を飛ばして決まった状態にする
const toDiscard = (game, bids = [[0, 14, 'H'], [1, 'pass'], [2, 'pass'], [3, 'pass'], [4, 'pass']]) => {
    game.turn = 0;
    bidAll(game, bids);
    return game;
};

describe('配り方', () => {
    it('53枚を、5人に10枚ずつ・場に3枚に分ける。札は重ならない', () => {
        const game = makeGame(1);
        expect(DECK.length).toBe(53);
        expect(game.players.every(p => p.hand.length === HAND_SIZE)).toBe(true);
        expect(game.kitty.length).toBe(KITTY_SIZE);
        const all = [...game.players.flatMap(p => p.hand), ...game.kitty];
        expect(new Set(all).size).toBe(53);
        expect(all.length).toBe(53);
        expect(game.phase).toBe('bid');
    });

    it('同じシードなら同じ配り方、違うシードなら違う配り方', () => {
        expect(makeGame(5).players[0].hand).toEqual(makeGame(5).players[0].hand);
        expect(makeGame(5).players[0].hand).not.toEqual(makeGame(6).players[0].hand);
    });

    it('人数は5人だけ', () => {
        expect(() => new Game(players().slice(0, 4))).toThrow();
    });
});

describe('宣言', () => {
    it('前より強い宣言だけができる（枚数が多いか、同じ枚数で切り札なし）', () => {
        expect(outranks({ count: 14, suit: 'S' }, { count: 13, suit: 'N' })).toBe(true);
        expect(outranks({ count: 13, suit: 'N' }, { count: 13, suit: 'H' })).toBe(true);
        expect(outranks({ count: 13, suit: 'H' }, { count: 13, suit: 'S' })).toBe(false);
        expect(outranks({ count: 13, suit: 'N' }, { count: 13, suit: 'N' })).toBe(false);
        const game = makeGame(1);
        expect(game.applyCommand(0, { type: 'bid', count: 14, suit: 'H' })).toBe(true);
        expect(game.applyCommand(1, { type: 'bid', count: 14, suit: 'S' })).toBe(false);
        expect(game.lastError).toMatch('強く');
        expect(game.applyCommand(1, { type: 'bid', count: 14, suit: 'N' })).toBe(true);
        expect(game.highest).toEqual({ seat: 1, count: 14, suit: 'N' });
    });

    it('枚数は13〜20、切り札はマークか切り札なし', () => {
        const game = makeGame(1);
        [12, 21, 14.5, '15'].forEach(count => expect(game.applyCommand(0, { type: 'bid', count, suit: 'S' })).toBe(false));
        expect(game.applyCommand(0, { type: 'bid', count: 15, suit: 'X' })).toBe(false);
        expect(game.applyCommand(0, { type: 'bid', count: 15 })).toBe(false);
        expect(game.commands.length).toBe(0);
    });

    it('自分の番でなければ宣言もパスもできない', () => {
        const game = makeGame(1);
        expect(game.applyCommand(1, { type: 'pass' })).toBe(false);
        expect(game.applyCommand(2, { type: 'bid', count: 13, suit: 'S' })).toBe(false);
    });

    it('始める席は、配るたびに1つずつ回る', () => {
        const game = makeGame(1, { rounds: 5 });
        expect(game.turn).toBe(0);
        bidAll(game, [[0, 'pass'], [1, 'pass'], [2, 'pass'], [3, 'pass'], [4, 'pass']]); // 流れて、配り直し
        expect(game.dealNo).toBe(2);
        expect(game.turn).toBe(1);
    });

    it('宣言した人だけが残ったら、その人がナポレオンになる（パスした人は、もう宣言できない）', () => {
        const game = makeGame(1);
        bidAll(game, [[0, 13, 'S'], [1, 14, 'H'], [2, 'pass'], [3, 'pass'], [4, 'pass'], [0, 'pass']]);
        expect(game.contract).toEqual({ seat: 1, count: 14, suit: 'H' });
        expect(game.phase).toBe('discard');
    });

    it('パスした人は飛ばして、順に回る', () => {
        const game = makeGame(1);
        bidAll(game, [[0, 'pass'], [1, 13, 'S'], [2, 14, 'S']]);
        expect(game.turn).toBe(3);
        bidAll(game, [[3, 'pass'], [4, 'pass']]);
        expect(game.turn).toBe(1); // 0 はパス済み
    });

    it('全員がパスしたら配り直す（ラウンドには数えない）', () => {
        const game = makeGame(1);
        const first = game.players[0].hand;
        bidAll(game, [[0, 'pass'], [1, 'pass'], [2, 'pass'], [3, 'pass'], [4, 'pass']]);
        expect(game.phase).toBe('bid');
        expect(game.round).toBe(1);
        expect(game.redeals).toBe(1);
        expect(game.players[0].hand).not.toEqual(first);
        expect(game.events.some(e => e.type === 'noBid')).toBe(true);
    });

    it('最後に残った1人が、まだ宣言していなければ、宣言かパスを選ぶ', () => {
        const game = makeGame(1);
        bidAll(game, [[0, 'pass'], [1, 'pass'], [2, 'pass'], [3, 'pass']]);
        expect(game.turn).toBe(4);
        expect(game.phase).toBe('bid');
        expect(game.applyCommand(4, { type: 'bid', count: 13, suit: 'N' })).toBe(true);
        expect(game.contract.seat).toBe(4);
    });
});

describe('場の札と副官', () => {
    it('ナポレオンは場の3枚を取って、不要な3枚を捨てる（13枚 → 10枚）', () => {
        const game = toDiscard(makeGame(2));
        const kitty = [...game.kitty];
        expect(game.phase).toBe('discard');
        expect(game.players[0].hand.length).toBe(13);
        kitty.forEach(c => expect(game.players[0].hand).toContain(c));
        const out = game.players[0].hand.slice(0, 3);
        expect(game.applyCommand(0, { type: 'discard', cards: out })).toBe(true);
        expect(game.players[0].hand.length).toBe(10);
        expect(game.discards.sort()).toEqual([...out].sort());
        expect(game.phase).toBe('adjutant');
    });

    it('捨てる札は3枚で、持っている札だけ。ナポレオン以外は捨てられない', () => {
        const game = toDiscard(makeGame(2));
        const hand = game.players[0].hand;
        expect(game.applyCommand(1, { type: 'discard', cards: hand.slice(0, 3) })).toBe(false);
        expect(game.applyCommand(0, { type: 'discard', cards: hand.slice(0, 2) })).toBe(false);
        expect(game.applyCommand(0, { type: 'discard', cards: [hand[0], hand[0], hand[1]] })).toBe(false);
        const other = game.players[1].hand[0];
        expect(game.applyCommand(0, { type: 'discard', cards: [hand[0], hand[1], other] })).toBe(false);
        expect(game.players[0].hand.length).toBe(13);
    });

    const toAdjutant = (seed = 2) => {
        const game = toDiscard(makeGame(seed));
        game.applyCommand(0, { type: 'discard', cards: game.players[0].hand.slice(0, 3) });
        return game;
    };

    it('指名した札を持つ人が副官になる（まだ、ほかの人にはわからない）', () => {
        const game = toAdjutant();
        const card = game.players[3].hand[0];
        expect(game.applyCommand(0, { type: 'adjutant', card })).toBe(true);
        expect(game.adjutant).toBe(3);
        expect(game.revealed).toBe(false);
        expect(game.phase).toBe('play');
        expect(game.turn).toBe(0);
        expect(game.publicState().adjutant).toBeUndefined();
    });

    it('自分が持つ札・捨てた札・場の札を指名すると、副官はいない（ひとり）', () => {
        const own = toAdjutant();
        own.applyCommand(0, { type: 'adjutant', card: own.players[0].hand[0] });
        expect(own.adjutant).toBe(null);
        expect(own.alone).toBe(true);
        const dropped = toAdjutant();
        dropped.applyCommand(0, { type: 'adjutant', card: dropped.discards[0] });
        expect(dropped.adjutant).toBe(null);
    });

    it('先取り副官は、ルールがあるときだけ指名できる', () => {
        const off = toAdjutant();
        expect(off.applyCommand(0, { type: 'adjutant', first: true })).toBe(false);
        const on = makeGame(2, { rules: { firstTrick: true } });
        toDiscard(on);
        on.applyCommand(0, { type: 'discard', cards: on.players[0].hand.slice(0, 3) });
        expect(on.applyCommand(0, { type: 'adjutant', first: true })).toBe(true);
        expect(on.adjutantMode).toBe('first');
    });

    it('ない札や、ナポレオン以外の指名は断る', () => {
        const game = toAdjutant();
        expect(game.applyCommand(0, { type: 'adjutant', card: 'XX' })).toBe(false);
        expect(game.applyCommand(1, { type: 'adjutant', card: 'AH' })).toBe(false);
        expect(game.phase).toBe('adjutant');
    });
});

describe('札の強さ', () => {
    const ctx = (trump = 'H', rules = {}) => ({ trump, rules });
    const trick = (...cards) => cards.map((card, seat) => ({ seat, card }));

    it('マイティ（スペードのA）は、切り札のジャックも切り札も負かす', () => {
        expect(mightyOf('H')).toBe('AS');
        expect(trickWinner(trick('AS', 'JH', 'JD', JOKER, 'AH'), ctx('H'))).toBe(0);
        expect(trickWinner(trick('JH', 'AH', 'AS'), ctx('H'))).toBe(2);
    });

    it('切り札がスペードなら、マイティはハートのA', () => {
        expect(mightyOf('S')).toBe('AH');
        expect(trickWinner(trick('AS', 'JS', 'AH', '2S'), ctx('S'))).toBe(2);
        expect(trickWinner(trick('AH', 'JS'), ctx('S'))).toBe(0);
    });

    it('強い順：マイティ → 正ジャック → 裏ジャック → ジョーカー → 切り札 → 最初のマーク', () => {
        expect(rightJackOf('H')).toBe('JH');
        expect(leftJackOf('H')).toBe('JD');
        expect(leftJackOf('S')).toBe('JC');
        expect(trickWinner(trick('JD', JOKER, 'AH', 'KD'), ctx('H'))).toBe(0);
        expect(trickWinner(trick('JH', 'JD', JOKER), ctx('H'))).toBe(0);
        expect(trickWinner(trick(JOKER, 'AH', 'AD'), ctx('H'))).toBe(0);
        expect(trickWinner(trick('AD', '2H', 'KD'), ctx('H'))).toBe(1);
        expect(trickWinner(trick('9D', 'KD', 'AC', '2D'), ctx('H'))).toBe(1);
        expect(trickWinner(trick('9D', 'AC', 'KS'), ctx('H'))).toBe(0); // 持たないマークで捨てても、取れない
    });

    it('切り札のないときは、ジャックの特別な強さがない（マイティとジョーカーはある）', () => {
        expect(trickWinner(trick('9H', 'JH', 'JD'), ctx(null))).toBe(1);
        expect(trickWinner(trick('9H', JOKER, 'AH'), ctx(null))).toBe(1);
        expect(trickWinner(trick('9H', JOKER, 'AS'), ctx(null))).toBe(2);
    });

    it('ジョーカーで始めたら、決めたマークが最初のマークになる', () => {
        const t = [{ seat: 0, card: JOKER, suit: 'D' }, { seat: 1, card: 'KD' }, { seat: 2, card: 'AD' }];
        expect(trickWinner(t, ctx('H'))).toBe(0);
        expect(trickWinner([...t, { seat: 3, card: 'AS' }], ctx('H'))).toBe(3);
    });

    it('ジョーカー殺し：スペードの3がジョーカーに勝つ（切り札がスペードならクラブの3）。マイティと正ジャックには負ける', () => {
        const on = ctx('H', { jokerKiller: true });
        expect(killerOf('H')).toBe('3S');
        expect(killerOf('S')).toBe('3C');
        expect(trickWinner(trick(JOKER, '3S'), on)).toBe(1);
        expect(trickWinner(trick(JOKER, '3S'), ctx('H'))).toBe(0);
        expect(trickWinner(trick(JOKER, '3S', 'JH'), on)).toBe(2);
        expect(trickWinner(trick(JOKER, '3C'), ctx('S', { jokerKiller: true }))).toBe(1);
        expect(trickWinner(trick(JOKER, '3C'), on)).toBe(0);
    });

    it('セイムツー：同じ数字が2枚以上出たら、最後に出した札が勝つ（特別な札は除く）', () => {
        const on = ctx('H', { same2: true });
        expect(trickWinner(trick('7D', 'KD', '7C', '2D'), on)).toBe(2);
        expect(trickWinner(trick('7D', 'KD', '7C', '2D'), ctx('H'))).toBe(1);
        expect(trickWinner(trick('7D', '7C', '7S', 'KD'), on)).toBe(2);
        expect(trickWinner(trick('7D', 'KD', '7C', 'JH'), on)).toBe(3);
        expect(trickWinner(trick('7D', 'KD', '7C', 'AS'), on)).toBe(3);
        expect(trickWinner(trick('7D', 'KD', '9C'), on)).toBe(1);
    });

    it('絵札は10・J・Q・K・Aの20枚。ジョーカーは絵札ではない', () => {
        expect(DECK.filter(isFace).length).toBe(20);
        expect(isFace(JOKER)).toBe(false);
        expect(facesIn(['TH', '9H', 'AS', JOKER])).toBe(2);
    });
});

describe('出す', () => {
    const hands = () => [
        ['AD', '3D', '2S', 'KC'],
        ['KD', '9H', 'QS', 'TC'],
        ['4H', '5H', JOKER, '6C'],
        ['JC', '7C', '8C', '2C'],
        ['3H', '4D', '5D', '6D']
    ];

    it('最初のマークを持っていれば、それを出す。持たなければ何でもよい。ジョーカーはいつでも出せる', () => {
        const trick = [{ seat: 0, card: 'AD' }];
        expect(legalCards(['KD', '9H', 'QS'], trick)).toEqual(['KD']);
        expect(legalCards(['4H', JOKER, '6C'], trick)).toEqual(['4H', JOKER, '6C']);
        expect(legalCards(['KD', JOKER, '9H'], trick).sort()).toEqual(['KD', JOKER].sort());
        expect(legalCards(['KD', '9H'], [])).toEqual(['KD', '9H']);
        expect(legalCards(['KD', 'QS'], [{ seat: 0, card: JOKER, suit: 'S' }])).toEqual(['QS']);
    });

    it('持っているマークを出さなかったら断る。状態は変わらない', () => {
        const game = makeGame(1);
        setupPlay(game, { hands: hands(), turn: 0, trump: 'H', adjutant: { card: 'AH', seat: 1 } });
        playCards(game, ['AD']);
        const before = snapshot(game);
        expect(game.applyCommand(1, { type: 'play', card: '9H' })).toBe(false);
        expect(game.lastError).toMatch('ダイヤ');
        expect(game.applyCommand(2, { type: 'play', card: '4H' })).toBe(false); // 自分の番ではない
        expect(game.applyCommand(1, { type: 'play', card: 'AS' })).toBe(false); // 持っていない札
        expect(snapshot(game)).toBe(before);
    });

    it('ジョーカーで始めるときは、出させるマークを決める', () => {
        const game = makeGame(1);
        setupPlay(game, { hands: hands(), turn: 2, trump: 'H', napoleon: 2, adjutant: { card: 'AH', seat: 1 } });
        expect(game.applyCommand(2, { type: 'play', card: JOKER })).toBe(false);
        expect(game.applyCommand(2, { type: 'play', card: JOKER, suit: 'X' })).toBe(false);
        expect(game.applyCommand(2, { type: 'play', card: JOKER, suit: 'C' })).toBe(true);
        expect(game.legalFor(3)).toEqual(['JC', '7C', '8C', '2C'].sort((a, b) => game.players[3].hand.indexOf(a) - game.players[3].hand.indexOf(b)));
        expect(game.applyCommand(3, { type: 'play', card: '2C' })).toBe(true);
    });

    it('ジョーカー以外では、suit は記録しない', () => {
        const game = makeGame(1);
        setupPlay(game, { hands: hands(), turn: 0, adjutant: { card: 'AH', seat: 1 } });
        game.applyCommand(0, { type: 'play', card: 'AD', suit: 'S' });
        expect(game.commands.at(-1).command).toEqual({ type: 'play', card: 'AD' });
    });

    it('5枚そろったら、強い札を出した人が取って、次を始める。絵札を数える', () => {
        const game = makeGame(1);
        setupPlay(game, { hands: hands(), turn: 0, trump: 'H', adjutant: { card: 'AH', seat: 1 } });
        playCards(game, ['AD', 'KD', '4H', '7C', '4D']);
        // 最初のマークはダイヤ。ダイヤを持たない 2 が、切り札のハート（4H）で取る
        expect(game.history.at(-1).winner).toBe(2);
        expect(game.turn).toBe(2);
        expect(game.players[2].faces).toBe(2); // AD と KD
        expect(game.players[2].taken.length).toBe(5);
        expect(game.trickNo).toBe(3);
    });

    it('副官の札が出たら、副官がわかる（ナポレオンの札なら、ひとり）', () => {
        const game = makeGame(1);
        setupPlay(game, { hands: hands(), turn: 0, trump: 'H', adjutant: { card: '9H', seat: 1 } });
        expect(game.publicState().adjutant).toBeUndefined();
        playCards(game, ['AD', 'KD']);
        expect(game.revealed).toBe(false);
        const other = makeGame(1);
        setupPlay(other, { hands: [['AD', '9H', 'KC'], ['KD', '3D'], ['4H', '5H'], ['JC', '7C'], ['3H', '4D']], turn: 0, adjutant: { card: 'AD', seat: null } });
        playCards(other, ['AD']);
        expect(other.revealed).toBe(true);
        expect(other.publicState().adjutant).toBe(null);
        expect(other.events.at(-1).type).toBe('reveal');
    });

    it('指名の札が出たとき、持っていた副官がわかる。ほかの人に知らせる', () => {
        const game = makeGame(1);
        setupPlay(game, { hands: hands(), turn: 0, trump: 'H', adjutant: { card: 'KD', seat: 1 } });
        playCards(game, ['AD', 'KD']);
        expect(game.revealed).toBe(true);
        expect(game.publicState().adjutant).toBe(1);
        expect(game.events.some(e => e.type === 'reveal' && e.adjutant === 1)).toBe(true);
    });

    it('先取り副官：最初のトリックを取った人が副官（ナポレオン本人が取ったら、ひとり）', () => {
        const make = (hands, cards) => {
            const game = makeGame(1, { rules: { firstTrick: true } });
            setupPlay(game, { hands, turn: 0, trickNo: 1, adjutant: { card: null, seat: null } });
            game.adjutantMode = 'first';
            game.adjutantCard = null;
            game.adjutantSet = false;
            playCards(game, cards);
            return game;
        };
        const won = make([['AD', '3D'], ['KD', '3H'], ['4H', '5H'], ['JC', '7C'], ['4D', '3S']], ['AD', 'KD', '4H', '7C', '4D']);
        expect(won.adjutant).toBe(2);
        expect(won.revealed).toBe(true);
        expect(won.publicState().adjutant).toBe(2);
        const alone = make([['AD', '3D'], ['KD', '3H'], ['5D', '5H'], ['JC', '7C'], ['4D', '3S']], ['AD', 'KD', '5D', '7C', '4D']);
        expect(alone.adjutant).toBe(null);
        expect(alone.revealed).toBe(true);
        expect(alone.alone).toBe(true);
    });
});

describe('点', () => {
    // 10回のトリックを省いて、ラウンドの終わりに入る
    const finish = (game, { faces, count = 14, suit = 'H', adjutant = 1, rounds }) => {
        game.contract = { seat: 0, count, suit };
        game.adjutant = adjutant;
        game.adjutantMode = 'card';
        game.adjutantSet = true;
        game.players.forEach((p, i) => { p.faces = faces[i]; });
        game.finishRound();
        return game.events.filter(e => e.type === 'roundEnd').at(-1);
    };

    it('勝つ：取った絵札−12 が1単位。ナポレオン2単位・副官1単位・守る3人が1単位ずつ。合計は0', () => {
        const e = finish(makeGame(1, { rounds: 3 }), { faces: [8, 6, 2, 2, 2] }); // 14枚で勝ち、単位は2
        expect(e.win).toBe(true);
        expect(e.side).toBe(14);
        expect(e.unit).toBe(2);
        expect(e.added).toEqual([4, 2, -2, -2, -2]);
        expect(e.added.reduce((s, v) => s + v, 0)).toBe(0);
    });

    it('負ける：宣言−取った枚数 が1単位。ナポレオンが払い、守る側が受け取る', () => {
        const e = finish(makeGame(1, { rounds: 3 }), { faces: [6, 4, 4, 3, 3], count: 15 });
        expect(e.win).toBe(false);
        expect(e.unit).toBe(5);
        expect(e.added).toEqual([-10, -5, 5, 5, 5]);
    });

    it('ちょうど宣言した枚数なら勝ち。切り札なしは2倍', () => {
        const e = finish(makeGame(1, { rounds: 3 }), { faces: [7, 6, 3, 2, 2], count: 13, suit: 'N' });
        expect(e.win).toBe(true);
        expect(e.unit).toBe(2);
        expect(e.added).toEqual([4, 2, -2, -2, -2]);
    });

    it('副官がいないときは、ナポレオンが4単位、守る4人が1単位ずつ', () => {
        const e = finish(makeGame(1, { rounds: 3 }), { faces: [14, 0, 2, 2, 2], adjutant: null });
        expect(e.added).toEqual([8, -2, -2, -2, -2]);
        const lose = finish(makeGame(1, { rounds: 3 }), { faces: [10, 0, 4, 3, 3], adjutant: null });
        expect(lose.added).toEqual([-16, 4, 4, 4, 4]);
    });

    it('ラウンドが終わると、次のラウンドを配る。決めた回数で終わる（点の合計が一番多い人の勝ち）', () => {
        const game = makeGame(1, { rounds: 1 });
        finish(game, { faces: [8, 6, 2, 2, 2] });
        expect(game.isOver()).toBe(true);
        expect(game.winners).toEqual([0]);
        const more = makeGame(1, { rounds: 3 });
        finish(more, { faces: [8, 6, 2, 2, 2] });
        expect(more.isOver()).toBe(false);
        expect(more.round).toBe(2);
        expect(more.phase).toBe('bid');
        expect(more.players.map(p => p.score)).toEqual([4, 2, -2, -2, -2]);
    });

    it('点が並んだら、全員が勝ち', () => {
        const game = makeGame(1, { rounds: 1 });
        finish(game, { faces: [3, 3, 8, 3, 3], count: 13 }); // 6枚で負け：単位7
        expect(game.winners).toEqual([2, 3, 4]);
    });

});

describe('ゲームの終わりまで', () => {
    it('宣言・捨てる・指名・出すを通して、最後まで進む（1ラウンド）', () => {
        const game = makeGame(7, { rounds: 1 });
        bidAll(game, [[0, 13, 'S'], [1, 'pass'], [2, 'pass'], [3, 'pass'], [4, 'pass']]);
        game.applyCommand(0, { type: 'discard', cards: game.players[0].hand.slice(0, 3) });
        game.applyCommand(0, { type: 'adjutant', card: 'AH' });
        let guard = 0;
        while (game.phase === 'play' && guard++ < 100) {
            const seat = game.turn;
            const card = game.legalFor(seat)[0];
            expect(game.applyCommand(seat, card === JOKER && game.trick.length === 0 ? { type: 'play', card, suit: 'S' } : { type: 'play', card })).toBe(true);
        }
        expect(game.isOver()).toBe(true);
        expect(game.players.reduce((s, p) => s + p.score, 0)).toBe(0);
        expect(game.players.reduce((s, p) => s + p.faces, 0)).toBeLessThanOrEqual(20);
        expect(game.applyCommand(0, { type: 'pass' })).toBe(false);
    });
});

describe('記録からの再現', () => {
    it('操作の記録から、同じゲームを作り直せる', () => {
        const game = makeGame(11, { rounds: 3, rules: { jokerKiller: true, same2: true, firstTrick: true } });
        let steps = 0;
        while (!game.isOver() && steps++ < 4000) {
            const seat = game.actors()[0];
            let ok;
            if (game.phase === 'bid') ok = game.applyCommand(seat, game.highest ? { type: 'pass' } : { type: 'bid', count: 13, suit: 'H' });
            else if (game.phase === 'discard') ok = game.applyCommand(seat, { type: 'discard', cards: game.players[seat].hand.slice(0, 3) });
            else if (game.phase === 'adjutant') ok = game.applyCommand(seat, steps % 2 ? { type: 'adjutant', first: true } : { type: 'adjutant', card: 'AH' });
            else {
                const card = game.legalFor(seat)[0];
                ok = game.applyCommand(seat, card === JOKER && game.trick.length === 0 ? { type: 'play', card, suit: 'D' } : { type: 'play', card });
            }
            expect(ok, game.lastError).toBe(true);
        }
        expect(game.isOver()).toBe(true);
        const saved = JSON.parse(JSON.stringify(game.persist()));
        const again = Game.replay(saved.players, saved.options, saved.commands);
        expect(snapshot(again)).toBe(snapshot(game));
    });

    it('記録した操作は、決まった項目だけ', () => {
        const game = makeGame(1);
        game.applyCommand(0, { type: 'bid', count: 15, suit: 'N', extra: 'x'.repeat(100) });
        expect(game.commands.at(-1).command).toEqual({ type: 'bid', count: 15, suit: 'N' });
    });

    it('断られた操作は、記録にも状態にも残らない', () => {
        const game = makeGame(1);
        const before = snapshot(game);
        [[0, { type: 'play', card: 'AS' }], [0, { type: 'bid', count: 99, suit: 'S' }], [0, null], [0, 'bid'], [9, { type: 'pass' }], [0, { type: 'proxy' }]].forEach(([seat, command]) => {
            expect(game.applyCommand(seat, command)).toBe(false);
        });
        expect(snapshot(game)).toBe(before);
    });

    it('設定の読み替え', () => {
        expect(normalizeRounds(5)).toBe(5);
        expect(normalizeRounds('3')).toBe(3);
        expect(normalizeRounds(2)).toBe(3);
        expect(normalizeRules({ same2: 'on', jokerKiller: false })).toEqual({ jokerKiller: false, same2: true, firstTrick: false });
        expect(normalizeRules()).toEqual({ jokerKiller: false, same2: false, firstTrick: false });
    });
});

describe('特別な札の印と、取った理由', () => {
    const ctx = { trump: 'H', rules: { jokerKiller: true, same2: true } };
    const trick = (...cards) => cards.map((card, seat) => ({ seat, card }));

    it('切り札に合わせて印が変わる', () => {
        expect(['AS', 'JH', 'JD', '3S', '2C'].map(c => specialMark(c, ctx))).toEqual(['マ', '正', '裏', '殺', null]);
        expect(specialMark('AH', { trump: 'S' })).toBe('マ');
        expect(specialMark('3S', { trump: 'H' })).toBeNull();
    });

    it('特別な決まりで取ったときだけ、理由が付く', () => {
        expect(judgeTrick(trick('JO', '3S'), ctx)).toEqual({ winner: 1, reason: 'killer' });
        expect(judgeTrick(trick('9C', '2D', '9D'), ctx)).toEqual({ winner: 2, reason: 'same2' });
        expect(judgeTrick(trick('AS', 'JO', '3S'), ctx)).toEqual({ winner: 0, reason: null });
    });

    it('トリックは、出した順に記録する', () => {
        const game = makeGame(1);
        setupPlay(game, { hands: [['KS', '2C'], ['QS', '3C'], ['4S', '4C'], ['5S', '5C'], ['6S', '6C']] });
        playCards(game, ['KS', 'QS', '4S', '5S', '6S']);
        expect(game.logs.at(-1)).toBe('2回目：P1 ♠K、P2 ♠Q、P3 ♠4、P4 ♠5、P5 ♠6 → P1が取る（絵札2）');
    });
});
