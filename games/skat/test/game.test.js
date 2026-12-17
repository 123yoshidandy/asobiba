import { describe, it, expect } from 'vitest';
import Game, {
    DECK, BID_VALUES, BASE, GAME_TYPES, nextBid, pointsOf, sumPoints, strength, isTrump, effSuit, trickWinner, legalCards, sortHand,
    spitzen, gameValueOf, minGameValue, scoreDeal
} from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { players, makeGame, setupPlay, playCards, snapshot } from './helpers.js';

// 配った直後（ビッド）から、決まった手順で宣言者を決める：seat のビッドを通して、declarer を宣言者にする
function bidUntil(game, declarer, value = 18) {
    let steps = 0;
    while (game.phase === 'bid' && steps++ < 20) {
        const b = game.bid;
        const seat = game.turn;
        if (b.expect === 'call') {
            if (seat === declarer && b.standing < value) game.applyCommand(seat, { type: 'bid', value });
            else game.applyCommand(seat, { type: 'pass' });
        } else if (b.expect === 'answer') {
            game.applyCommand(seat, seat === declarer ? { type: 'bid' } : { type: 'pass' });
        } else {
            game.applyCommand(seat, seat === declarer ? { type: 'bid' } : { type: 'pass' });
        }
    }
}

describe('札と強さ', () => {
    it('32枚で、点は全部で120点', () => {
        expect(DECK.length).toBe(32);
        expect(sumPoints(DECK)).toBe(120);
        expect(['AS', 'TS', 'KS', 'QS', 'JS', '9S'].map(pointsOf)).toEqual([11, 10, 4, 3, 2, 0]);
    });

    it('ビッドの値の並び', () => {
        expect(BID_VALUES.slice(0, 12)).toEqual([18, 20, 22, 23, 24, 27, 30, 33, 35, 36, 40, 44]);
        expect(nextBid(0)).toBe(18);
        expect(nextBid(24)).toBe(27);
        expect(nextBid(264)).toBe(null);
    });

    it('ジャックは、どのゲームでも（ヌルを除く）切り札で、クラブ → スペード → ハート → ダイヤの順に強い', () => {
        for (const g of ['C', 'S', 'H', 'D', 'G']) {
            expect(isTrump('JD', g)).toBe(true);
            expect(['JC', 'JS', 'JH', 'JD'].map(c => strength(c, g))).toEqual([23, 22, 21, 20]);
        }
        expect(isTrump('JC', 'N')).toBe(false);
        expect(effSuit('JD', 'H')).toBe('T');
        expect(effSuit('AH', 'G')).toBe('H');
    });

    it('スートのゲームは、そのスートの A 10 K Q 9 8 7 がジャックの下の切り札。ほかのスートは A 10 K Q 9 8 7、ヌルは A K Q J 10 9 8 7', () => {
        const order = (g, suit, ranks) => [...ranks].map(r => strength(r + suit, g));
        expect(order('H', 'H', 'ATKQ987')).toEqual([17, 16, 15, 14, 13, 12, 11]);
        expect(order('H', 'C', 'ATKQ987')).toEqual([7, 6, 5, 4, 3, 2, 1]);
        expect(order('N', 'C', 'AKQJT987')).toEqual([8, 7, 6, 5, 4, 3, 2, 1]);
    });

    it('手札の並び：ゲームが決まる前はジャックが先頭、決まったら切り札が先頭', () => {
        const hand = ['7C', 'AH', 'JD', 'TS', 'JC'];
        expect(sortHand(hand)).toEqual(['JC', 'JD', '7C', 'TS', 'AH']);
        expect(sortHand(hand, 'H')).toEqual(['JC', 'JD', 'AH', '7C', 'TS']);
        expect(sortHand(['7C', 'AC', 'KC', 'JC'], 'N')).toEqual(['AC', 'KC', 'JC', '7C']);
    });
});

describe('トリックと出せる札', () => {
    const t = (...cards) => cards.map((card, i) => ({ seat: i, card }));

    it('切り札があれば一番強い切り札、なければ最初のスートの一番強い札が取る', () => {
        expect(trickWinner(t('TC', 'KC', 'AC'), 'H')).toBe(2);
        expect(trickWinner(t('AC', 'KC', '7H'), 'H')).toBe(2);
        expect(trickWinner(t('AC', 'AS', 'KC'), 'H')).toBe(0);
        expect(trickWinner(t('AH', 'JD', 'KH'), 'H')).toBe(1);
        expect(trickWinner(t('JD', 'JC', 'JS'), 'G')).toBe(1);
        expect(trickWinner(t('AC', 'JC', 'KC'), 'N')).toBe(0);
        expect(trickWinner(t('9H', 'AS', 'KH'), 'N')).toBe(2);
    });

    it('出されたスートに従う。ジャックは切り札なので、スートには数えない', () => {
        expect(legalCards(['JC', '7C', 'AS'], t('KC'), 'H')).toEqual(['7C']);
        expect(legalCards(['JC', 'AS'], t('KC'), 'H')).toEqual(['JC', 'AS']);   // クラブがなければ何でもよい
        expect(legalCards(['JC', '7H', 'AS'], t('AH'), 'H')).toEqual(['JC', '7H']); // 切り札が出たら、切り札（ジャックも）に従う
        expect(legalCards(['JC', 'AS'], t('JD'), 'G')).toEqual(['JC']);
        expect(legalCards(['JC', '7C', 'AS'], t('KC'), 'N')).toEqual(['JC', '7C'].filter(c => c[1] === 'C'));
        expect(legalCards(['JC', 'AS'], [], 'H')).toEqual(['JC', 'AS']);
    });

    it('出した札は断られても状態を変えない', () => {
        const game = makeGame(2);
        setupPlay(game, { hands: [['AC', '7C', 'AS'], ['KC', '8C', 'AD'], ['TC', '9C', 'KD']], skat: ['QH', '8D'], leader: 0 });
        const before = snapshot(game);
        expect(game.applyCommand(0, { type: 'play', card: 'AH' })).toBe(false);          // 持っていない
        expect(game.applyCommand(1, { type: 'play', card: 'KC' })).toBe(false);          // 自分の番ではない
        playCards(game, ['AC']);
        const mid = snapshot(game);
        expect(game.applyCommand(1, { type: 'play', card: 'AD' })).toBe(false);          // クラブを持っている
        expect(game.lastError).toMatch('スート');
        expect(snapshot(game)).toBe(mid);
        expect(before).not.toBe(mid);
    });
});

describe('ゲームの値と点の計算', () => {
    it('ミット／オーネ：上のジャックが続く数', () => {
        expect(spitzen(['JC', 'JS', 'AH'])).toEqual({ with: true, count: 2 });
        expect(spitzen(['JC', 'JH', 'AH'])).toEqual({ with: true, count: 1 });
        expect(spitzen(['JS', 'JH', 'JD'])).toEqual({ with: false, count: 1 });
        expect(spitzen(['JC', 'JS', 'JH', 'JD'])).toEqual({ with: true, count: 4 });
        expect(spitzen(['AH'])).toEqual({ with: false, count: 4 });
        expect(spitzen(['JD', 'JC', 'JS'])).toEqual({ with: true, count: 2 });
    });

    it('値＝基本の点×（ミット・オーネの数＋1＋ハンド＋シュナイダー＋シュヴァルツ）。ヌルは固定', () => {
        expect(gameValueOf('H', { spitzenCount: 2 })).toBe(30);
        expect(gameValueOf('C', { spitzenCount: 1, hand: true })).toBe(36);
        expect(gameValueOf('G', { spitzenCount: 4, hand: true, schneider: true, schwarz: true })).toBe(24 * 8);
        expect(gameValueOf('N', {})).toBe(23);
        expect(gameValueOf('N', { hand: true })).toBe(35);
        expect(minGameValue('D', ['JC', 'JS', 'JH', 'AH'], false)).toBe(9 * 4);
        expect(Object.keys(BASE).sort()).toEqual([...GAME_TYPES].sort());
    });

    it('勝てば値、負ければ値の2倍をマイナス', () => {
        const win = scoreDeal({ game: 'H', hand: false, bid: 18, spitzenCount: 1, points: 70, tricks: 6 });
        expect(win).toMatchObject({ won: true, value: 20, delta: 20, schneider: false, schwarz: false, overbid: false });
        const lose = scoreDeal({ game: 'H', hand: false, bid: 18, spitzenCount: 1, points: 55, tricks: 5 });
        expect(lose).toMatchObject({ won: false, delta: -40 });
        expect(scoreDeal({ game: 'H', hand: false, bid: 18, spitzenCount: 1, points: 60, tricks: 5 }).won).toBe(false);
        expect(scoreDeal({ game: 'H', hand: false, bid: 18, spitzenCount: 1, points: 61, tricks: 5 }).won).toBe(true);
    });

    it('シュナイダー（勝ちで90点以上・負けで30点以下）とシュヴァルツ（全部取る・1つも取れない）で倍率が増える', () => {
        expect(scoreDeal({ game: 'S', hand: false, bid: 18, spitzenCount: 1, points: 90, tricks: 8 })).toMatchObject({ schneider: true, schwarz: false, value: 33, delta: 33 });
        expect(scoreDeal({ game: 'S', hand: false, bid: 18, spitzenCount: 1, points: 120, tricks: 10 })).toMatchObject({ schneider: true, schwarz: true, value: 44, delta: 44 });
        expect(scoreDeal({ game: 'S', hand: false, bid: 18, spitzenCount: 1, points: 30, tricks: 2 })).toMatchObject({ won: false, schneider: true, value: 33, delta: -66 });
        expect(scoreDeal({ game: 'S', hand: false, bid: 18, spitzenCount: 1, points: 12, tricks: 0 })).toMatchObject({ schneider: true, schwarz: true, delta: -88 });
    });

    it('ビッドに値が届かないと、点が足りていても負け（ビッド以上で最小の基本の点の倍数の2倍を引く）', () => {
        const r = scoreDeal({ game: 'H', hand: false, bid: 36, spitzenCount: 2, points: 75, tricks: 7 });
        expect(r).toMatchObject({ won: false, overbid: true, value: 30, delta: -80 });
    });

    it('ヌル：1回も取らなければ勝ち（23、ハンドは35）。取れば値の2倍を引かれる', () => {
        expect(scoreDeal({ game: 'N', hand: false, bid: 18, spitzenCount: 0, points: 0, tricks: 0 })).toMatchObject({ won: true, delta: 23 });
        expect(scoreDeal({ game: 'N', hand: true, bid: 35, spitzenCount: 0, points: 0, tricks: 0 })).toMatchObject({ won: true, delta: 35 });
        expect(scoreDeal({ game: 'N', hand: false, bid: 18, spitzenCount: 0, points: 0, tricks: 1 })).toMatchObject({ won: false, delta: -46 });
        expect(scoreDeal({ game: 'N', hand: false, bid: 24, spitzenCount: 0, points: 0, tricks: 0 })).toMatchObject({ won: false, overbid: true });
    });
});

describe('配りとビッド', () => {
    it('3人に10枚ずつ配り、2枚を伏せる。1ゲーム目は席2が配り、席0が先手', () => {
        const game = makeGame(3);
        expect(game.players.every(p => p.hand.length === 10)).toBe(true);
        expect(game.skat.length).toBe(2);
        expect([...game.players.flatMap(p => p.hand), ...game.skat].sort()).toEqual([...DECK].sort());
        expect(game.phase).toBe('bid');
        expect(game.dealer).toBe(2);
        expect(game.forehand()).toBe(0);
        expect(game.turn).toBe(1);   // 中手が先に言う
        expect(() => new Game(players().slice(0, 2))).toThrow();
    });

    it('中手が言い、先手が「はい」か「パス」。降りたら、勝った人と後手の2段目になる。最後に残った人が宣言者', () => {
        const game = makeGame(3);
        expect(game.applyCommand(1, { type: 'bid', value: 18 })).toBe(true);
        expect(game.turn).toBe(0);
        expect(game.applyCommand(0, { type: 'bid' })).toBe(true);       // はい
        expect(game.applyCommand(1, { type: 'bid', value: 20 })).toBe(true);
        expect(game.applyCommand(0, { type: 'pass' })).toBe(true);
        expect(game.bid).toMatchObject({ stage: 2, caller: 2, listener: 1, standing: 20, expect: 'call' });
        expect(game.turn).toBe(2);
        expect(game.applyCommand(2, { type: 'bid', value: 22 })).toBe(true);
        expect(game.applyCommand(1, { type: 'pass' })).toBe(true);
        expect(game.phase).toBe('skat');
        expect(game.declarer).toBe(2);
        expect(game.bidValue).toBe(22);
        expect(game.actors()).toEqual([2]);
    });

    it('値は並びの中で、今より大きいものだけ。答える側は値を言えない', () => {
        const game = makeGame(3);
        expect(game.applyCommand(1, { type: 'bid', value: 19 })).toBe(false);
        expect(game.applyCommand(1, { type: 'bid' })).toBe(false);
        expect(game.applyCommand(1, { type: 'bid', value: 20 })).toBe(true);
        expect(game.applyCommand(1, { type: 'bid', value: 22 })).toBe(false);   // 自分の番ではない
        expect(game.applyCommand(0, { type: 'bid' })).toBe(true);
        expect(game.applyCommand(1, { type: 'bid', value: 20 })).toBe(false);
        expect(game.lastError).toMatch('20');
    });

    it('2人が続けてパスしたら先手が、18でやるか流すか決める。やれば先手が宣言者', () => {
        const game = makeGame(3);
        expect(game.applyCommand(1, { type: 'pass' })).toBe(true);
        expect(game.bid).toMatchObject({ stage: 2, caller: 2, listener: 0 });
        expect(game.applyCommand(2, { type: 'pass' })).toBe(true);
        expect(game.bid.expect).toBe('decide');
        expect(game.actors()).toEqual([0]);
        expect(game.applyCommand(0, { type: 'bid' })).toBe(true);
        expect(game.declarer).toBe(0);
        expect(game.bidValue).toBe(18);
    });

    it('全員パスなら、そのゲームは0点で流れ、次のゲームを配る。決めた数で終わる', () => {
        const game = makeGame(3, { rounds: 6 });
        const deals = [game.players.map(p => [...p.hand])];
        for (let i = 0; i < 6; i++) {
            expect(game.round).toBe(i + 1);
            game.applyCommand(game.turn, { type: 'pass' });
            game.applyCommand(game.turn, { type: 'pass' });
            expect(game.applyCommand(game.turn, { type: 'pass' })).toBe(true);
            if (i < 5) deals.push(game.players.map(p => [...p.hand]));
        }
        expect(game.isOver()).toBe(true);
        expect(game.players.map(p => p.score)).toEqual([0, 0, 0]);
        expect(game.winners).toEqual([0, 1, 2]);
        expect(new Set(deals.map(d => JSON.stringify(d))).size).toBe(6);
        expect(game.events.some(e => e.type === 'allPass')).toBe(true);
    });

    it('配る人は1ゲームごとに交代する', () => {
        const game = makeGame(3, { rounds: 12 });
        const dealers = [];
        for (let i = 0; i < 4; i++) {
            dealers.push(game.dealer);
            game.applyCommand(game.turn, { type: 'pass' });
            game.applyCommand(game.turn, { type: 'pass' });
            game.applyCommand(game.turn, { type: 'pass' });
        }
        expect(dealers).toEqual([2, 0, 1, 2]);
    });
});

describe('スカートとゲームの決定', () => {
    const decided = (seed = 4, declarer = 1) => {
        const game = makeGame(seed);
        bidUntil(game, declarer, 18);
        expect(game.phase).toBe('skat');
        expect(game.declarer).toBe(declarer);
        return game;
    };

    it('宣言者だけが操作できる。スカートを拾うと12枚になる', () => {
        const game = decided();
        expect(game.applyCommand(0, { type: 'take' })).toBe(false);
        const skat = [...game.skat];
        expect(game.applyCommand(1, { type: 'take' })).toBe(true);
        expect(game.phase).toBe('discard');
        expect(game.players[1].hand.length).toBe(12);
        skat.forEach(c => expect(game.players[1].hand).toContain(c));
    });

    it('2枚を捨ててゲームを決める。持っていない札・2枚でない・知らないゲームは断る', () => {
        const game = decided();
        game.applyCommand(1, { type: 'take' });
        const [a, b, c] = game.players[1].hand;
        const before = snapshot(game);
        expect(game.applyCommand(1, { type: 'discard', cards: [a], game: 'H' })).toBe(false);
        expect(game.applyCommand(1, { type: 'discard', cards: [a, a], game: 'H' })).toBe(false);
        expect(game.applyCommand(1, { type: 'discard', cards: [a, game.players[0].hand[0]], game: 'H' })).toBe(false);
        expect(game.applyCommand(1, { type: 'discard', cards: [a, b], game: 'X' })).toBe(false);
        expect(snapshot(game)).toBe(before);
        expect(game.applyCommand(1, { type: 'discard', cards: [a, b], game: 'H' })).toBe(true);
        expect(game.phase).toBe('play');
        expect(game.gameType).toBe('H');
        expect(game.players[1].hand.length).toBe(10);
        expect(game.players[1].hand).toContain(c);
        expect(game.discarded.sort()).toEqual([a, b].sort());
        expect(game.turn).toBe(game.forehand());
    });

    it('拾わずに遊ぶ（ハンド）：スカートは伏せたまま、倍率が1つ増える', () => {
        const game = decided();
        const skat = [...game.skat];
        expect(game.applyCommand(1, { type: 'hand', game: 'G' })).toBe(true);
        expect(game.isHand).toBe(true);
        expect(game.players[1].hand.length).toBe(10);
        expect(game.discarded.sort()).toEqual(skat.sort());
        expect(game.phase).toBe('play');
    });
});

describe('プレイと点の数え方', () => {
    it('10回のトリックで終わり、宣言者の点（取った札＋捨てた2枚）と守りの点を合わせて120点。点は宣言者にだけ入る', () => {
        const game = makeGame(5, { rounds: 6 });
        bidUntil(game, 1);
        game.applyCommand(1, { type: 'take' });
        const [a, b] = game.players[1].hand;
        expect(game.applyCommand(1, { type: 'discard', cards: [a, b], game: 'G' })).toBe(true);
        let steps = 0;
        while (game.round === 1 && !game.isOver() && steps++ < 40) {
            const seat = game.turn;
            expect(game.applyCommand(seat, { type: 'play', card: game.legalFor(seat)[0] })).toBe(true);
        }
        expect(steps).toBe(30);
        expect(game.round).toBe(2);
        const end = game.events.find(e => e.type === 'roundEnd');
        expect(end.declarer).toBe(1);
        expect(end.skat.sort()).toEqual([a, b].sort());
        expect(end.result.points + end.result.defenderPoints).toBe(120);
        expect(end.result.points).toBeGreaterThanOrEqual(sumPoints([a, b]));
        expect(end.deltas.filter(d => d !== 0).length).toBeLessThanOrEqual(1);
        expect(end.deltas[0]).toBe(0);
        expect(end.deltas[2]).toBe(0);
        expect(game.players[1].score).toBe(end.result.delta);
    });

    it('ヌルは、宣言者が1回でも取ったらそこで終わり（負け）', () => {
        const game = makeGame(6, { rounds: 6 });
        setupPlay(game, {
            declarer: 0, bid: 23, game: 'N', skat: ['7H', '8H'],
            hands: [['AC', '7S', '8S'], ['KC', '7D', '8D'], ['QC', '9D', '9S']]
        });
        game.turn = 0;
        playCards(game, ['AC', 'KC', 'QC']);
        const end = game.events.filter(e => e.type === 'roundEnd').at(-1);
        expect(end.result).toMatchObject({ won: false, tricks: 1, delta: -46 });
        expect(game.players[0].score).toBe(-46);
        expect(game.round).toBe(2);
    });

    it('ヌルで宣言者が1回も取らなければ勝ち。点は23', () => {
        const game = makeGame(6, { rounds: 6 });
        setupPlay(game, {
            declarer: 0, bid: 18, game: 'N', skat: ['7H', '8H'],
            hands: [['7C', '7S'], ['KC', 'KS'], ['QC', 'QS']]
        });
        game.turn = 0;
        playCards(game, ['7C', 'KC', 'QC']);
        expect(game.phase).toBe('play');
        expect(game.turn).toBe(1);
        playCards(game, ['KS', 'QS', '7S']);
        const end = game.events.filter(e => e.type === 'roundEnd').at(-1);
        expect(end.result).toMatchObject({ won: true, tricks: 0, delta: 23 });
        expect(game.players[0].score).toBe(23);
    });

    it('ジャックを持つ宣言者でも、取った点が61に届かなければ負け（値の2倍を引く）', () => {
        const game = makeGame(6, { rounds: 6 });
        setupPlay(game, {
            declarer: 0, bid: 18, game: 'H', skat: ['7D', '8D'],
            hands: [['JC', 'JS'], ['AC', 'TC'], ['AS', 'TS']]
        });
        game.turn = 0;
        playCards(game, ['JC', 'AC', 'AS', 'JS', 'TC', 'TS']);
        const end = game.events.filter(e => e.type === 'roundEnd').at(-1);
        expect(end.result).toMatchObject({ won: false, schneider: false, tricks: 2, value: 30, delta: -60 });
        expect(end.result.points).toBe(11 + 11 + 10 + 10 + 2 + 2);
    });
});

describe('ビュー', () => {
    it('自分の手札だけが見える。スカートは拾った宣言者だけ。ほかの人には、拾ったことしか分からない', () => {
        const game = makeGame(4);
        bidUntil(game, 1);
        game.applyCommand(1, { type: 'take' });
        const skat = [...game.skat];
        const mine = createGameView(game, 1);
        expect(mine.skat.sort()).toEqual(skat.sort());
        const other = createGameView(game, 0);
        expect(other.skat).toEqual([]);
        const text = JSON.stringify(other);
        game.players[1].hand.forEach(c => expect(text.includes(`"${c}"`)).toBe(false));
        skat.forEach(c => expect(text.includes(`"${c}"`)).toBe(false));
        expect(createGameView(game, null).hand).toEqual([]);
    });

    it('ハンドでは、宣言者もスカートを見ない', () => {
        const game = makeGame(4);
        bidUntil(game, 1);
        game.applyCommand(1, { type: 'hand', game: 'G' });
        const view = createGameView(game, 1);
        expect(view.skat).toEqual([]);
        expect(view.discarded).toEqual([]);
        expect(JSON.stringify(view)).not.toContain(game.skat[0]);
    });
});
