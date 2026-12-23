import { describe, it, expect } from 'vitest';
import Game, {
    DECK, ANTE, BET_UNITS, MAX_RAISES, START_CHIPS, HAND_NAMES, evaluate, splitPots, splitResult, normalizeHands, maxDraw
} from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { players, makeGame, setup, run, playToEnd, totalChips, TOTAL, snapshot } from './helpers.js';

const score = (text) => evaluate(text.split(' ')).score;
const category = (text) => evaluate(text.split(' ')).category;

describe('役の判定', () => {
    it('10種類の役を見分ける', () => {
        const samples = {
            'TS JS QS KS AS': 9, '5H 6H 7H 8H 9H': 8, '9S 9H 9D 9C KD': 7, 'QS QH QD 4C 4S': 6, '2D 7D 9D JD KD': 5,
            '5S 6D 7C 8H 9S': 4, '8S 8H 8D KC 3S': 3, 'JS JD 5C 5H AD': 2, 'TS TH 7D 4C 2S': 1, 'AS JD 8C 5H 3D': 0
        };
        Object.entries(samples).forEach(([hand, expected]) => {
            expect(category(hand), hand).toBe(expected);
            expect(evaluate(hand.split(' ')).name).toBe(HAND_NAMES[expected]);
        });
    });

    it('A-2-3-4-5 はストレート（5が最高）。A から K までは、ここにつながらない', () => {
        expect(category('AS 2D 3C 4H 5S')).toBe(4);
        expect(score('AS 2D 3C 4H 5S')).toBeLessThan(score('2S 3D 4C 5H 6S'));
        expect(category('QS KD AC 2H 3S')).toBe(0);
        expect(category('AH 2H 3H 4H 5H')).toBe(8); // ステップルフラッシュ（ロイヤルではない）
        expect(category('TH JH QH KH AH')).toBe(9);
    });

    it('強い役が、弱い役に必ず勝つ（上の役の最低が、下の役の最高より強い）', () => {
        const ladder = ['AS JD 8C 5H 3D', 'TS TH 7D 4C 2S', 'JS JD 5C 5H AD', '8S 8H 8D KC 3S', '5S 6D 7C 8H 9S', '2D 7D 9D JD KD', 'QS QH QD 4C 4S', '9S 9H 9D 9C KD', '5H 6H 7H 8H 9H', 'TS JS QS KS AS'];
        for (let i = 1; i < ladder.length; i++) expect(score(ladder[i])).toBeGreaterThan(score(ladder[i - 1]));
        // 弱い役の中でいちばん強い手（A 高のハイカード上位・フルの下など）も、上の役に負ける
        expect(score('AS KD QC JH 9S')).toBeLessThan(score('2S 2D 3C 4H 5S'.replace('3C 4H 5S', '3C 5H 6S')));
        expect(score('AS KS QS JS 9S')).toBeLessThan(score('2S 2D 2C 3H 3S'));
        expect(score('AS AD AC KH KS')).toBeLessThan(score('2S 2D 2C 2H 3S'));
    });

    it('同じ役は、役の決め手の数字・キッカーの順に比べる。スートは関係ない', () => {
        expect(score('KS KD 5C 4H 3S')).toBeGreaterThan(score('QS QD AC KH JS'));
        expect(score('KS KD 5C 4H 3S')).toBeGreaterThan(score('KH KC 5S 4D 2S'));
        expect(score('KS KD 5C 4H 3S')).toBe(score('KH KC 5S 4D 3H'));
        expect(score('AS AD KC KH 2S')).toBeGreaterThan(score('AH AC QS QD KS'));
        expect(score('AS AD KC KH 3S')).toBeGreaterThan(score('AH AC KS KD 2S'));
        expect(score('3S 3D 3C 2H 2S')).toBeGreaterThan(score('2S 2D 2C AH AS'));
        expect(score('AS 9S 7S 5S 3S')).toBeGreaterThan(score('KS QS JS 9S 7S'));
    });

    it('5枚でなければ投げる', () => {
        expect(() => evaluate(['AS', 'KS'])).toThrow();
    });
});

describe('ポットの分け方', () => {
    it('オールインの人がいると、出した額ごとにポットを分ける', () => {
        const pots = splitPots([
            { id: 0, total: 20, inHand: true }, { id: 1, total: 45, inHand: true }, { id: 2, total: 45, inHand: true }
        ]);
        expect(pots).toEqual([{ amount: 60, eligible: [0, 1, 2] }, { amount: 50, eligible: [1, 2] }]);
    });

    it('降りた人が出した分は、ポットに入る（取れるのは残った人だけ）', () => {
        const pots = splitPots([
            { id: 0, total: 25, inHand: false }, { id: 1, total: 25, inHand: true }, { id: 2, total: 10, inHand: true }
        ]);
        expect(pots.reduce((s, p) => s + p.amount, 0)).toBe(60);
        expect(pots[0]).toEqual({ amount: 30, eligible: [1, 2] });
        expect(pots[1]).toEqual({ amount: 30, eligible: [1] });
    });
});

describe('配る', () => {
    it('2〜5人。全員にアンテを取り、5枚ずつ配る。札は重ならない', () => {
        for (const count of [2, 3, 4, 5]) {
            const game = makeGame(5, {}, count);
            expect(game.players.every(p => p.hand.length === 5 && p.chips === START_CHIPS - ANTE)).toBe(true);
            expect(game.pot()).toBe(ANTE * count);
            const all = [...game.players.flatMap(p => p.hand), ...game.deck];
            expect(new Set(all).size).toBe(52);
            expect(new Set(all)).toEqual(new Set(DECK));
            expect(game.phase).toBe('bet1');
            expect(game.turn).toBe((game.dealer + 1) % count);
            expect(totalChips(game)).toBe(TOTAL(count));
        }
    });

    it('人数は2〜5人', () => {
        expect(() => new Game(players(1))).toThrow();
        expect(() => new Game(players(6))).toThrow();
    });

    it('同じシードなら同じ配り方になる', () => {
        expect(snapshot(makeGame(11))).toBe(snapshot(makeGame(11)));
        expect(snapshot(makeGame(11))).not.toBe(snapshot(makeGame(12)));
    });

    it('ハンド数は10・20・30。ほかの値は10', () => {
        expect([10, 20, 30, '20', 5, undefined, 'x'].map(normalizeHands)).toEqual([10, 20, 30, 20, 10, 10, 10]);
        expect(makeGame(1, { hands: 30 }).options.hands).toBe(30);
    });
});

describe('ベット', () => {
    it('はじめは、チェックかベット。コール・レイズ・フォールドはできない', () => {
        const game = setup(makeGame(3), { dealer: 3 });
        const legal = game.legalFor(0);
        expect(legal).toMatchObject({ check: true, bet: BET_UNITS[0], call: null, raise: null, fold: false });
        expect(game.legalFor(1)).toMatchObject({ check: false, bet: null, draw: null });
    });

    it('手番でない人・できない操作は断り、状態を変えない', () => {
        const game = setup(makeGame(3), { dealer: 3 });
        const before = snapshot(game);
        expect(game.applyCommand(1, { type: 'check' })).toBe(false);
        expect(game.applyCommand(0, { type: 'call' })).toBe(false);
        expect(game.applyCommand(0, { type: 'raise' })).toBe(false);
        expect(game.applyCommand(0, { type: 'fold' })).toBe(false); // チェックできるときは降りられない
        expect(game.applyCommand(0, { type: 'draw', cards: [] })).toBe(false);
        expect(game.applyCommand(0, { type: 'cheat' })).toBe(false);
        expect(game.applyCommand(9, { type: 'check' })).toBe(false);
        expect(snapshot(game)).toBe(before);
    });

    it('ベットされたら、コール・レイズ・フォールドができる。チェックはできない', () => {
        const game = setup(makeGame(3), { dealer: 3 });
        run(game, [[0, 'bet']]);
        expect(game.current).toBe(BET_UNITS[0]);
        expect(game.legalFor(1)).toMatchObject({ check: false, bet: null, call: BET_UNITS[0], raise: BET_UNITS[0] * 2, fold: true });
        expect(game.applyCommand(1, { type: 'check' })).toBe(false);
        expect(game.applyCommand(1, { type: 'bet' })).toBe(false);
    });

    it(`レイズは${MAX_RAISES}回まで`, () => {
        const game = setup(makeGame(3, {}, 4), { dealer: 3 });
        run(game, [[0, 'bet'], [1, 'raise'], [2, 'raise'], [3, 'raise']]);
        expect(game.raises).toBe(MAX_RAISES);
        expect(game.current).toBe(BET_UNITS[0] * 4);
        expect(game.legalFor(0).raise).toBe(null);
        expect(game.applyCommand(0, { type: 'raise' })).toBe(false);
        expect(game.lastError).toContain('3回');
        expect(game.legalFor(0).call).toBe(BET_UNITS[0] * 3);
    });

    it('全員がチェックすると、札の交換に進む。ベットにコールしても進む', () => {
        const game = setup(makeGame(3), { dealer: 3 });
        run(game, [[0, 'check'], [1, 'check'], [2, 'check'], [3, 'check']]);
        expect(game.phase).toBe('draw');
        const other = setup(makeGame(3), { dealer: 3 });
        run(other, [[0, 'bet'], [1, 'call'], [2, 'fold'], [3, 'call']]);
        expect(other.phase).toBe('draw');
        expect(other.pot()).toBe(ANTE * 4 + BET_UNITS[0] * 3);
    });

    it('ベットにレイズが返ったら、ベットした人にもう一度順番が回る', () => {
        const game = setup(makeGame(3), { dealer: 3 });
        run(game, [[0, 'bet'], [1, 'raise'], [2, 'call'], [3, 'call']]);
        expect(game.phase).toBe('bet1');
        expect(game.turn).toBe(0);
        expect(game.legalFor(0).call).toBe(BET_UNITS[0]);
        run(game, [[0, 'call']]);
        expect(game.phase).toBe('draw');
    });

    it('みんなが降りたら、残った1人がポットを取る。札は開かない', () => {
        const game = setup(makeGame(3), { dealer: 3 });
        run(game, [[0, 'bet'], [1, 'fold'], [2, 'fold'], [3, 'fold']]);
        // 次のハンドが始まっている
        expect(game.handNo).toBe(2);
        expect(game.events.some(e => e.type === 'showdown')).toBe(false);
        const win = game.events.find(e => e.type === 'win');
        expect(win).toMatchObject({ seat: 0, amount: ANTE * 4 + BET_UNITS[0] });
        expect(game.lastHand).toMatchObject({ no: 1, kind: 'win', winners: [0], shown: [] });
        expect(win.state.players[0].chips).toBe(START_CHIPS - ANTE - BET_UNITS[0] + ANTE * 4 + BET_UNITS[0]);
        expect(totalChips(game)).toBe(TOTAL(4));
    });
});

describe('札の交換', () => {
    const toDraw = (hands, count = 3) => {
        const game = setup(makeGame(3, {}, count), { hands, dealer: count - 1 });
        run(game, Array.from({ length: count }, (_, i) => [i, 'check']));
        return game;
    };

    it('親の左隣から順に。3枚まで（A があれば4枚）', () => {
        const game = toDraw([['AS', '9D', '7C', '5H', '2S'], ['KS', '9H', '7D', '5C', '2D'], ['QS', '9C', '7H', '5D', '2C']]);
        expect(game.phase).toBe('draw');
        expect(game.turn).toBe(0);
        expect(maxDraw(game.players[0].hand)).toBe(4);
        expect(game.legalFor(0).draw).toBe(4);
        expect(game.applyCommand(0, { type: 'draw', cards: ['AS', '9D', '7C', '5H', '2S'] })).toBe(false); // 5枚
        expect(game.applyCommand(0, { type: 'draw', cards: ['9D', '7C', '5H', '2S'] })).toBe(true);     // 4枚
        expect(game.legalFor(1).draw).toBe(3);
        expect(game.applyCommand(1, { type: 'draw', cards: ['9H', '7D', '5C', '2D'] })).toBe(false);   // A がないので3枚まで
        expect(game.lastError).toContain('3枚');
    });

    it('持っていない札・重なった札・おかしな値は断る。何も替えなくてもよい', () => {
        const game = toDraw([['AS', '9D', '7C', '5H', '2S'], ['KS', '9H', '7D', '5C', '2D'], ['QS', '9C', '7H', '5D', '2C']]);
        const before = snapshot(game);
        expect(game.applyCommand(0, { type: 'draw', cards: ['KS'] })).toBe(false);
        expect(game.applyCommand(0, { type: 'draw', cards: ['9D', '9D'] })).toBe(false);
        expect(game.applyCommand(0, { type: 'draw', cards: ['xx'] })).toBe(false);
        expect(game.applyCommand(0, { type: 'draw' })).toBe(false);
        expect(game.applyCommand(0, { type: 'check' })).toBe(false); // 交換の番にベットはできない
        expect(snapshot(game)).toBe(before);
        expect(game.applyCommand(0, { type: 'draw', cards: [] })).toBe(true);
        expect(game.players[0].hand).toEqual(['AS', '9D', '7C', '5H', '2S']);
        expect(game.players[0].drew).toBe(0);
    });

    it('捨てた枚数だけ山札から引く。山札は減り、捨てた札は戻らない。何枚替えたかは全員に見える', () => {
        const game = toDraw([['AS', '9D', '7C', '5H', '2S'], ['KS', '9H', '7D', '5C', '2D'], ['QS', '9C', '7H', '5D', '2C']]);
        const deck = game.deck.length;
        const top = game.deck.slice(0, 2);
        run(game, [[0, { type: 'draw', cards: ['9D', '7C'] }]]);
        expect(game.deck.length).toBe(deck - 2);
        expect(game.players[0].hand).toHaveLength(5);
        expect(top.every(c => game.players[0].hand.includes(c))).toBe(true);
        expect(game.deck).not.toContain('9D');
        const view = createGameView(game, 1);
        expect(view.players[0].drew).toBe(2);
        const event = view.events.at(-1);
        expect(event).toMatchObject({ type: 'draw', seat: 0, count: 2 });
        expect(event.drawn).toBeUndefined();                      // 引いた札は本人だけ
        expect(createGameView(game, 0).events.at(-1).drawn).toEqual(top);
    });

    it('全員が替えたら、2回目のベット（単位が大きい）', () => {
        const game = toDraw([['AS', '9D', '7C', '5H', '2S'], ['KS', '9H', '7D', '5C', '2D'], ['QS', '9C', '7H', '5D', '2C']]);
        run(game, [[0, { type: 'draw', cards: [] }], [1, { type: 'draw', cards: [] }], [2, { type: 'draw', cards: [] }]]);
        expect(game.phase).toBe('bet2');
        expect(game.unit).toBe(BET_UNITS[1]);
        expect(game.legalFor(0).bet).toBe(BET_UNITS[1]);
    });
});

describe('ショーダウン', () => {
    const toShowdown = (hands, count, bets = []) => {
        const game = setup(makeGame(3, {}, count), { hands, dealer: count - 1 });
        const seats = Array.from({ length: count }, (_, i) => i);
        run(game, seats.map(i => [i, 'check']));
        run(game, seats.map(i => [i, { type: 'draw', cards: [] }]));
        run(game, seats.map(i => [i, 'check']));
        return game;
    };
    const A = ['KS', 'KD', '4C', '4H', '9S'];   // ツーペア
    const B = ['QS', 'QD', 'QC', '7H', '2S'];   // スリーカード
    const C = ['AS', 'JD', '8C', '5H', '3D'];   // ハイカード

    it('いちばん強い役の人が、ポットを取る。残った人の札だけが開く', () => {
        const game = setup(makeGame(3, {}, 3), { hands: [A, B, C], dealer: 2 });
        run(game, [[0, 'bet'], [1, 'call'], [2, 'fold']]);
        run(game, [[0, { type: 'draw', cards: [] }], [1, { type: 'draw', cards: [] }]]);
        run(game, [[0, 'check'], [1, 'check']]);
        const show = game.events.find(e => e.type === 'showdown');
        expect(show.shown.map(s => s.seat)).toEqual([0, 1]);      // 降りた席2の札は開かない
        expect(show.shown[1].name).toBe('スリーカード');
        expect(show.payouts).toEqual({ 1: ANTE * 3 + BET_UNITS[0] * 2 });
        expect(show.state.players[1].chips).toBe(START_CHIPS - ANTE - BET_UNITS[0] + ANTE * 3 + BET_UNITS[0] * 2); // 次のハンドが始まる前
        expect(game.lastHand).toMatchObject({ kind: 'showdown', winners: [1] });
        expect(JSON.stringify(createGameView(game, 0).events.find(e => e.type === 'showdown'))).not.toContain('"AS"'); // 降りた人のカードは出てこない
        expect(totalChips(game)).toBe(TOTAL(3));
    });

    it('同点は分ける。余りは親の左隣に近い人へ', () => {
        const same1 = ['KS', 'KD', '8C', '5H', '2S'];
        const same2 = ['KH', 'KC', '8D', '5S', '2D'];
        const game = toShowdown([same1, same2, C], 3);
        const show = game.events.find(e => e.type === 'showdown');
        expect(Object.keys(show.payouts).sort()).toEqual(['0', '1']);
        const pot = ANTE * 3;
        expect(show.payouts[0] + show.payouts[1]).toBe(pot);
        expect(show.payouts[0]).toBe(8);   // 15 を2人で分ける：7 + 余り1（親の左隣の席0）
        expect(show.payouts[1]).toBe(7);
        expect(totalChips(game)).toBe(TOTAL(3));
    });

    it('オールインの人は、自分が出した分までのポットだけを取る（サイドポット）', () => {
        const game = setup(makeGame(3, {}, 3), { hands: [['TS', 'JS', 'QS', 'KS', 'AS'], B, C], dealer: 2, chips: [15, undefined, undefined] });
        const total = totalChips(game);
        run(game, [[0, 'bet'], [1, 'raise'], [2, 'call'], [0, 'call']]);   // 席0は残り5枚でコール（オールイン）
        expect(game.players[0]).toMatchObject({ chips: 0, allIn: true, total: ANTE + BET_UNITS[0] + 5 });
        run(game, [[0, { type: 'draw', cards: [] }], [1, { type: 'draw', cards: [] }], [2, { type: 'draw', cards: [] }]]);
        expect(game.phase).toBe('bet2');
        expect(game.turn).toBe(1);                                   // 動ける2人だけで、2回目のベット
        run(game, [[1, 'bet'], [2, 'call']]);
        const show = game.events.find(e => e.type === 'showdown');
        const mainPot = (ANTE + BET_UNITS[0] + 5) * 3;
        expect(show.pots[0]).toEqual({ amount: mainPot, winners: [0] });
        expect(show.pots[1].winners).toEqual([1]);
        expect(show.payouts[0]).toBe(mainPot);
        expect(totalChips(game)).toBe(total);
    });

    it('チップが尽きた人は外れる。1人だけ残ったら終わる', () => {
        const game = setup(makeGame(3, {}, 2), { hands: [['TS', 'JS', 'QS', 'KS', 'AS'], B], dealer: 1, chips: [undefined, 0] });
        game.players[1].allIn = true;
        game.startBetting(1);
        expect(game.phase).toBe('draw');                             // 動ける人が1人だけなので、ベットは飛ばす
        run(game, [[0, { type: 'draw', cards: [] }], [1, { type: 'draw', cards: [] }]]);
        expect(game.isOver()).toBe(true);
        expect(game.players[1].status).toBe('out');
        expect(game.result.standings.map(s => s.seat)).toEqual([0, 1]);
        expect(game.winners).toEqual([0]);
        expect(game.actors()).toEqual([]);
        expect(game.applyCommand(0, { type: 'check' })).toBe(false);
    });

    it('決めた回数で終わる。順位はチップの多い順で、同じなら同順位', () => {
        const game = playToEnd(makeGame(21, { hands: 10 }, 4));
        expect(game.isOver()).toBe(true);
        expect(game.handNo).toBe(10);
        expect(game.players.reduce((s, p) => s + p.chips, 0)).toBe(TOTAL(4));
        const ranking = game.ranking();
        ranking.slice(1).forEach((r, i) => expect(r.chips).toBeLessThanOrEqual(ranking[i].chips));
        expect(ranking[0].rank).toBe(1);
        expect(game.winners).toEqual(ranking.filter(r => r.rank === 1).map(r => r.seat));
        const tied = makeGame(1, {}, 3);
        tied.players.forEach(p => { p.chips = 500; });
        expect(tied.ranking().map(r => r.rank)).toEqual([1, 1, 1]);
        tied.players[2].chips = 0;
        tied.players[2].outAt = 3;
        tied.players[1].chips = 0;
        tied.players[1].outAt = 5;
        expect(tied.ranking().map(r => [r.seat, r.rank])).toEqual([[0, 1], [1, 2], [2, 3]]); // あとまで残った人が上
    });

    it('どの人数・回数でも、最後まで進み、チップの合計は変わらない', () => {
        for (const [count, hands] of [[2, 30], [3, 20], [5, 10]]) {
            for (let seed = 1; seed <= 3; seed++) {
                const game = playToEnd(makeGame(seed, { hands }, count));
                expect(game.isOver()).toBe(true);
                expect(game.players.reduce((s, p) => s + p.chips, 0)).toBe(TOTAL(count));
                expect(game.handNo).toBeLessThanOrEqual(hands);
            }
        }
    });
});

describe('ビュー', () => {
    it('手札は本人だけ。山札とシードは入れない。ほかの人の札は見えない', () => {
        const game = makeGame(9, { level: 'strong' }, 4);
        const view = createGameView(game, 1);
        expect(view.you).toBe(1);
        expect(view.hand).toEqual(game.players[1].hand);
        const text = JSON.stringify(view);
        for (const seat of [0, 2, 3]) {
            game.players[seat].hand.filter(c => !game.players[1].hand.includes(c)).forEach(card => expect(text, card).not.toContain(`"${card}"`));
        }
        game.deck.slice(0, 5).forEach(card => expect(text).not.toContain(`"${card}"`));
        expect(text).not.toContain('seed');
        expect(text).not.toContain('"hands"'); // 全員の手札のスナップショット（イベントの内部）は出さない
        expect(text).not.toContain('"deck"');
        expect(text).not.toContain('"level"');
        expect(createGameView(game, null).hand).toEqual([]);
    });

    it('ショーダウンで開いた札だけが、全員に見える。降りた人の札は、あとからも出ない', () => {
        const game = setup(makeGame(3, {}, 3), { hands: [['KS', 'KD', '4C', '4H', '9S'], ['QS', 'QD', 'QC', '7H', '2S'], ['AS', 'JD', '8C', '5H', '3D']], dealer: 2 });
        run(game, [[0, 'bet'], [1, 'call'], [2, 'fold']]);
        run(game, [[0, { type: 'draw', cards: [] }], [1, { type: 'draw', cards: [] }]]);
        run(game, [[0, 'check'], [1, 'check']]);
        const view = createGameView(game, 0);
        const shown = view.events.find(e => e.type === 'showdown').shown;
        expect(shown.map(s => s.seat)).toEqual([0, 1]);
        expect(view.lastHand.shown.map(s => s.seat)).toEqual([0, 1]);
        expect(JSON.stringify(view)).not.toContain('"JD"');
        expect(JSON.stringify(createGameView(game, null))).not.toContain('"JD"');
    });
});

describe('記録からの再現', () => {
    it('操作の記録から、同じ局面を再現できる', () => {
        const game = playToEnd(makeGame(41, { hands: 10 }, 4));
        const saved = game.persist();
        const again = Game.replay(saved.players, saved.options, saved.commands);
        expect(snapshot(again)).toBe(snapshot(game));
        expect(again.result).toEqual(game.result);
    });

    it('途中までの記録からも再現でき、続きを打てる', () => {
        const game = makeGame(42, { hands: 10 }, 3);
        game.players.forEach(p => { p.isCPU = true; });
        playToEnd(game);
        const half = game.persist();
        half.commands = half.commands.slice(0, 20);
        const partial = Game.replay(half.players, half.options, half.commands);
        expect(partial.isOver()).toBe(false);
        expect(partial.commands).toHaveLength(20);
        const next = game.commands[20];
        expect(partial.applyCommand(next.playerId, next.command)).toBe(true);
    });

    it('再現できない記録は投げる', () => {
        const saved = makeGame(43).persist();
        expect(() => Game.replay(saved.players, saved.options, [{ playerId: 3, command: { type: 'check' } }])).toThrow('再現できませんでした');
    });
});

describe('戻る分', () => {
    const players = [{ id: 0, total: 25 }, { id: 1, total: 35 }];

    it('受ける人のいない上のポットは、勝ちに数えない', () => {
        const split = splitResult({ pots: [{ amount: 50, winners: [0] }, { amount: 10, winners: [1] }], payouts: { 0: 50, 1: 10 } }, players);
        expect(split.winners).toEqual([0]);
        expect(split.won).toEqual({ 0: 50, 1: 0 });
        expect(split.refund).toEqual({ seat: 1, amount: 10 });
    });

    it('ポットを分けたときは、返す分にしない', () => {
        const split = splitResult({ pots: [{ amount: 60, winners: [0, 1] }], payouts: { 0: 30, 1: 30 } }, players);
        expect(split.winners).toEqual([0, 1]);
        expect(split.refund).toBeNull();
    });
});
