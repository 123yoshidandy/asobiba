import { describe, it, expect } from 'vitest';
import Game, {
    breakdownText,
    DECK, dealSize, normalizeTarget, sortCards, cardValue, pegPoints, scoreHand
} from '../public/js/game.js';
import { players, makeGame, setupPlay, startPlaying, send, snapshot } from './helpers.js';

const kinds = (result) => result.items.map(i => i.kind);
const total = (cards, starter, opts) => scoreHand(cards, starter, opts).total;

describe('札の点と並び', () => {
    it('A=1・2〜10はその数・J Q K=10', () => {
        expect(['AS', '2S', '9S', 'TS', 'JS', 'QS', 'KS'].map(cardValue)).toEqual([1, 2, 9, 10, 10, 10, 10]);
    });

    it('並びは数字順（同じ数字はマーク順）', () => {
        expect(sortCards(['KS', 'AH', '5D', '5S'])).toEqual(['AH', '5S', '5D', 'KS']);
    });
});

describe('ショウ（数え合わせ）の点', () => {
    it('最高の29点：5 5 5 J と、ジャックのマークのスターター 5', () => {
        expect(total(['5H', '5S', '5D', 'JC'], '5C')).toBe(29);
    });

    it('15：合わせて15になる札の組み合わせ1つにつき2点', () => {
        const result = scoreHand(['5H', 'TS', '3D', '8C'], 'KS');     // 5+10 と 5+K
        expect(result.items.filter(i => i.kind === 'fifteen').length).toBe(2);
        expect(result.total).toBe(4);
    });

    it('ペア：同じ数字の組み合わせ1つにつき2点（3枚なら3組で6点）', () => {
        expect(total(['7H', '7S', '2D', 'KC'], '4S')).toBe(2);
        expect(total(['7H', '7S', '7D', 'KC'], '4S')).toBe(6);
    });

    it('ラン：3枚以上の連続。同じ数字が重なれば、組み合わせの数だけ（ダブルラン）', () => {
        expect(kinds(scoreHand(['3H', '4S', '5D', '9C'], 'KS'))).toEqual(['fifteen', 'run']);   // 5+K で15、3-4-5 でラン
        const double = scoreHand(['3H', '4S', '4D', '5C'], 'KS');
        expect(double.items.filter(i => i.kind === 'run').map(i => i.points)).toEqual([3, 3]);
        expect(double.items.filter(i => i.kind === 'pair').length).toBe(1);
    });

    it('ラン：4枚の連続は、3枚のランを重ねて数えない', () => {
        const result = scoreHand(['3H', '4S', '5D', '6C'], 'KS');
        expect(result.items.filter(i => i.kind === 'run')).toEqual([{ kind: 'run', cards: ['3H', '4S', '5D', '6C'], points: 4 }]);
    });

    it('フラッシュ：手札4枚が同じマークで4点、スターターも同じなら5点。クリブは5枚そろったときだけ', () => {
        expect(total(['2H', '4H', '8H', 'KH'], 'QS')).toBe(4);
        expect(total(['2H', '4H', '8H', 'KH'], 'QH')).toBe(5);
        expect(total(['2H', '4H', '8H', 'KH'], 'QS', { crib: true })).toBe(0);
        expect(total(['2H', '4H', '8H', 'KH'], 'QH', { crib: true })).toBe(5);
    });

    it('ジャック：手札のジャックが、スターターと同じマークなら1点（スターターのジャックは数えない）', () => {
        expect(total(['JH', '2S', '4D', '8C'], 'KH')).toBe(1);
        expect(total(['JS', '2S', '4D', '8C'], 'KH')).toBe(0);
        expect(total(['2H', '4S', '8D', 'QC'], 'JH')).toBe(0);
    });

    it('スターターなしでは、手札4枚だけで数える（フラッシュは4点・ジャックは数えない）', () => {
        expect(total(['2H', '4H', '6H', 'JH'], null)).toBe(4);
        expect(scoreHand(['5H', '5S', '5D', 'JC'], null).total).toBe(14);   // 15 が4つ（5+5+5 と J+5 が3つ）と、ペア3つ
    });

    it('0点の手もある', () => {
        expect(total(['2H', '4S', '8D', 'QC'], 'KS')).toBe(0);
    });
});

describe('ペギングの点', () => {
    it('合計15で2点・31で2点', () => {
        expect(pegPoints(['8S', '7H'])).toMatchObject({ count: 15, total: 2, items: [{ kind: 'fifteen' }] });
        expect(pegPoints(['KS', 'QH', 'JD', 'AC'])).toMatchObject({ count: 31, total: 2, items: [{ kind: 'thirty-one' }] });
    });

    it('ペア2点・スリーカード6点・フォーカード12点（直前の札と続けて同じ数字）', () => {
        expect(pegPoints(['3S', '8H', '8D']).total).toBe(2);
        expect(pegPoints(['3S', '8H', '8D', '8C']).total).toBe(6);
        expect(pegPoints(['8S', '8H', '8D', '8C']).total).toBe(12);
        expect(pegPoints(['8S', '3H', '8D']).total).toBe(0);
    });

    it('ラン：直前の3枚以上が、順不同で連続していれば、その枚数の点', () => {
        expect(pegPoints(['KS', '5H', '3D', '4C']).items).toEqual([{ kind: 'run', points: 3, n: 3 }]);
        expect(pegPoints(['9S', '6H', '8D', '5C', '7C']).items.at(-1)).toEqual({ kind: 'run', points: 5, n: 5 });
        expect(pegPoints(['3S', '4H', '6D']).total).toBe(0);
        expect(pegPoints(['3S', '4H', '4D', '5C']).total).toBe(0); // 間に同じ数字が入ると連続にならない
    });

    it('15 と ペア と ラン が重なれば、足す', () => {
        expect(pegPoints(['4S', '5H', '6D']).total).toBe(5);     // 15 + ラン3
        expect(pegPoints(['5S', '5H', '5D']).total).toBe(8);     // 15 + スリーカード6
    });
});

describe('はじめの配り方とクリブ', () => {
    it('6枚ずつ配り、残り40枚。まず、クリブに2枚出す', () => {
        const game = makeGame(1);
        expect(game.phase).toBe('crib');
        expect(game.players.map(p => p.hand.length)).toEqual([dealSize(2), dealSize(2)]);
        expect(game.deck.length).toBe(52 - 12);
        expect(new Set([...game.players[0].hand, ...game.players[1].hand, ...game.deck]).size).toBe(52);
        expect(game.actors().sort()).toEqual([0, 1]);
    });

    it('2枚以外・同じ札2つ・持っていない札・出し直しは断る（状態を変えない）', () => {
        const game = makeGame(1);
        const [a, b, c] = game.players[0].hand;
        const before = snapshot(game);
        const other = game.players[1].hand.find(card => !game.players[0].hand.includes(card));
        [[0, { type: 'crib', cards: [a] }], [0, { type: 'crib', cards: [a, a] }], [0, { type: 'crib', cards: [a, b, c] }], [0, { type: 'crib', cards: [a, other] }],
            [0, { type: 'crib', cards: 'AS' }], [0, { type: 'play', card: a }], [0, { type: 'next' }], [5, { type: 'crib', cards: [a, b] }]].forEach(([seat, command]) => {
            expect(send(game, seat, command)).toBe(false);
        });
        expect(snapshot(game)).toBe(before);
        expect(send(game, 0, { type: 'crib', cards: [a, b] })).toBe(true);
        expect(send(game, 0, { type: 'crib', cards: [c, game.players[0].hand[3]] })).toBe(false);
    });

    it('2人ともクリブに出したら、スターターをめくって、親でない人からペギングを始める', () => {
        const game = makeGame(2);
        startPlaying(game);
        expect(game.phase).toBe('play');
        expect(game.crib.length).toBe(4);
        expect(game.players.map(p => p.hand.length)).toEqual([4, 4]);
        expect(game.starter).not.toBe(null);
        expect(game.turn).toBe(1 - game.dealer);
        // スターターは、クリブにも手札にもない
        expect([...game.crib, ...game.players.flatMap(p => p.hand)]).not.toContain(game.starter);
    });

    it('スターターがジャックなら、親が2点（ヒールズ）', () => {
        let found = null;
        for (let seed = 1; seed < 300 && !found; seed++) {
            const game = makeGame(seed);
            startPlaying(game);
            if (game.starter[0] === 'J') found = game;
        }
        expect(found).not.toBe(null);
        expect(found.players[found.dealer].score).toBe(2);
        expect(found.players[1 - found.dealer].score).toBe(0);
    });

    it('親は1ハンドごとに交代する', () => {
        const game = makeGame(3);
        const first = game.dealer;
        game.deal();
        expect(game.dealer).toBe(1 - first);
        expect(game.round).toBe(2);
    });
});

describe('ペギング', () => {
    const start = (hands, opts = {}) => {
        const game = makeGame(1);
        setupPlay(game, { hands, ...opts });
        return game;
    };

    it('合計が31を超える札は出せない。持っていない札も断る', () => {
        const game = start([['KC', 'AH', '2H', '3H'], ['TS', 'JS', 'KS', 'QS']], { sequence: [[1, 'TH'], [0, 'TD'], [1, '5D']], turn: 0 });
        expect(game.count).toBe(25);
        expect(send(game, 0, { type: 'play', card: 'KC' })).toBe(false);
        expect(game.lastError).toContain('31');
        expect(send(game, 0, { type: 'play', card: '7C' })).toBe(false);
        expect(send(game, 0, { type: 'play', card: 'AH' })).toBe(true);
    });

    it('点が入ったら足す：15 で2点、ペアで2点', () => {
        const game = start([['5S', '9S', 'KS', 'QS'], ['5H', '2H', '3H', '4H']], { dealer: 1 });
        expect(game.turn).toBe(0);
        send(game, 0, { type: 'play', card: 'KS' });
        send(game, 1, { type: 'play', card: '5H' });          // 合計15
        expect(game.players[1].score).toBe(2);
        send(game, 0, { type: 'play', card: '5S' });          // ペア（合計20）
        expect(game.players[0].score).toBe(2);
        expect(game.count).toBe(20);
    });

    it('出せない人は飛ばされる（ゴー）。出せる人が続けて出し、2人とも出せなければ最後の人が1点', () => {
        const game = start([['KS', 'QS', 'JS', 'TS'], ['AH', '2H', '9H', 'TH']], { dealer: 1 });
        send(game, 0, { type: 'play', card: 'KS' });          // 10
        send(game, 1, { type: 'play', card: 'TH' });          // 20
        send(game, 0, { type: 'play', card: 'QS' });          // 30 → 相手は A も出せない…A は出せる（31）
        expect(game.count).toBe(30);
        expect(game.turn).toBe(1);
        send(game, 1, { type: 'play', card: 'AH' });          // 31 で2点。場が流れる
        expect(game.players[1].score).toBe(2);
        expect(game.count).toBe(0);
        expect(game.sequence).toEqual([]);
        expect(game.turn).toBe(0);                            // 31 を出した人の相手から始める
    });

    it('出せる人が1人だけのときは、その人が続けて出す。2人とも出せなければ、最後に出した人が1点', () => {
        const game = start([['9S', 'QS', '2S', '3S'], ['8H', '9H', 'TH', 'KH']], { dealer: 1 });
        send(game, 0, { type: 'play', card: 'QS' });          // 10
        send(game, 1, { type: 'play', card: 'KH' });          // 20
        send(game, 0, { type: 'play', card: '9S' });          // 29。相手は出せない（8H 以上）→ 自分が続ける（2S は出せない…合計31超）
        expect(game.count).toBe(29);
        expect(game.players[1].hand.length).toBe(3);
        // 29 + 2 = 31
        expect(game.turn).toBe(0);
        send(game, 0, { type: 'play', card: '2S' });
        expect(game.players[0].score).toBe(2);               // 31 で2点
        expect(game.count).toBe(0);
        expect(game.turn).toBe(1);
    });

    it('2人とも出せないとき、最後に出した人が1点（ゴー）。場を流して、相手から続ける', () => {
        const game = start([['9S', 'QS', 'TS', 'JS'], ['8H', '9H', 'TH', 'KH']], { dealer: 1 });
        send(game, 0, { type: 'play', card: 'QS' });          // 10
        send(game, 1, { type: 'play', card: 'KH' });          // 20
        send(game, 0, { type: 'play', card: '9S' });          // 29：2人とも出せない
        expect(game.players[0].score).toBe(1);
        expect(game.count).toBe(0);
        expect(game.turn).toBe(1);
        expect(game.logs.at(-1)).toContain('ゴー');
    });

    it('最後の札を出した人は1点（ラスト）。出し切ったら、ショウに進む', () => {
        const game = start([['3S'], ['4H']], { dealer: 1, scores: [0, 0] });
        send(game, 0, { type: 'play', card: '3S' });
        send(game, 1, { type: 'play', card: '4H' });          // 合計7。ラスト1点
        expect(game.players[1].score).toBe(1 + 0);
        expect(game.phase).toBe('show');
        expect(game.show).toMatchObject({ step: 0, owner: 0, kind: 'hand' });
    });

    it('31ちょうどで出し切ったときは、ラストを足さない（31の2点だけ）', () => {
        const game = start([['KS'], ['QH']], { dealer: 1, sequence: [[1, 'TH'], [0, 'TD']], turn: 0, scores: [0, 0] });
        game.sequence.push({ seat: 1, card: 'AH' });
        game.count = 21;
        game.players[0].hand = ['KS'];
        game.players[0].kept = ['KS'];
        game.players[1].hand = [];
        send(game, 0, { type: 'play', card: 'KS' });
        const play = game.events.findLast(e => e.type === 'play');
        expect(play).toMatchObject({ count: 31, points: 2 });
        expect(play.state.players[0].score).toBe(2);
        expect(game.events.some(e => e.type === 'point')).toBe(false);   // ラストの1点は足さない
        expect(game.phase).toBe('show');
    });

    it('ペアで目標に着いたら、勝って終わる。点は目標でとどまる', () => {
        const game = start([['5S', '9S'], ['5H', '2H']], { dealer: 1, scores: [0, 120] , turn: 0 });
        send(game, 0, { type: 'play', card: '5S' });
        send(game, 1, { type: 'play', card: '5H' });          // ペア2点 → 122 だが 121 でとどまる
        expect(game.isOver()).toBe(true);
        expect(game.winners).toEqual([1]);
        expect(game.players[1].score).toBe(121);
        expect(send(game, 0, { type: 'play', card: '9S' })).toBe(false);
    });
});

describe('ショウ（数え合わせ）', () => {
    it('親でない人の手札 → 親の手札 → クリブの順に数える。「次へ」で進み、最後に次のハンドを配る', () => {
        const game = makeGame(1);
        setupPlay(game, { hands: [['3S', '3H', '8D', 'KC'], ['2S', '7H', '9D', 'QC']], dealer: 1, starter: '4D', crib: ['5S', '5H', '5C', 'TS'] });
        game.startShow();
        expect(game.phase).toBe('show');
        const a = scoreHand(['3S', '3H', '8D', 'KC'], '4D').total;
        expect(game.show).toMatchObject({ step: 0, owner: 0, kind: 'hand', total: a });
        expect(game.players[0].score).toBe(a);
        expect(game.waiting()).toEqual([0]);                          // 数えた本人（人）が進める
        expect(game.actors()).toEqual([0, 1]);                        // ルールでは、どちらの席でも進められる
        expect(send(game, 0, { type: 'next' })).toBe(true);
        expect(game.show).toMatchObject({ step: 1, owner: 1, kind: 'hand' });
        expect(send(game, 1, { type: 'next' })).toBe(true);
        expect(game.show).toMatchObject({ step: 2, owner: 1, kind: 'crib', total: scoreHand(['5S', '5H', '5C', 'TS'], '4D', { crib: true }).total });
        expect(game.waiting()).toEqual([1]);
        const round = game.round;
        send(game, 1, { type: 'next' });
        expect(game.round).toBe(round + 1);
        expect(game.phase).toBe('crib');
        expect(game.dealer).toBe(0);
    });

    it('数えるのは手札4枚（ペギングで出した札を戻した形）。点は足される', () => {
        const game = makeGame(1);
        setupPlay(game, { hands: [['5S', '5H', '5D', 'JC'], ['2S', '7H', '9D', 'QC']], dealer: 1, starter: '5C', crib: ['AS', 'AH', '2C', '3C'], scores: [0, 0] });
        game.startShow();
        expect(game.show.cards).toEqual(['5S', '5H', '5D', 'JC']);
        expect(game.show.total).toBe(29);
        expect(breakdownText(game.show.items)).toBe('15が8組で16点・ペアが6組で12点・ジャックで1点');
        expect(game.logs.at(-1)).toContain('29点（15が8組で16点');
        expect(game.players[0].score).toBe(29);
        expect(game.players[0].back).toBe(0);
    });

    it('親でない人が先に数えるので、同時に目標に着くなら、先に数えた人の勝ち', () => {
        const game = makeGame(1);
        setupPlay(game, { hands: [['5S', '5H', '5D', 'JC'], ['TS', 'JS', 'QS', 'KS']], dealer: 1, starter: '9S', crib: ['AS', 'AH', '2C', '3C'], scores: [118, 118] });
        game.startShow();
        expect(game.isOver()).toBe(true);
        expect(game.winners).toEqual([0]);
        expect(game.players[0].score).toBe(121);
    });

    it('相手が人でなくて CPU なら、数えたあとは人が「次へ」を押す', () => {
        const game = new Game([{ name: 'A', isCPU: false }, { name: 'B', isCPU: true }], { seed: 1 });
        setupPlay(game, { hands: [['3S', '3H', '8D', 'KC'], ['2S', '7H', '9D', 'QC']], dealer: 0, starter: '4D' });
        game.startShow();
        expect(game.show.owner).toBe(1);
        expect(game.waiting()).toEqual([0]);
    });
});

describe('終わり方と点', () => {
    it('目標の点は 61・121（知らない値は121）', () => {
        expect([61, 121, 100, '61', undefined].map(normalizeTarget)).toEqual([61, 121, 121, 61, 121]);
        expect(new Game(players(), { seed: 1, target: 61 }).options.target).toBe(61);
    });

    it('目標に着いたら、勝ち。負けた人が目標の75%未満ならスキンク・50%未満ならダブルスキンクの印を付ける', () => {
        const skunkOf = (loser) => {
            const game = makeGame(1);
            setupPlay(game, { hands: [['5S', '5H', '5D', 'JC'], ['2S', '7H', '9D', 'QC']], dealer: 1, starter: '5C', scores: [118, loser] });
            game.startShow();
            expect(game.winners).toEqual([0]);
            return game.events.findLast(e => e.type === 'end').skunk;
        };
        expect([skunkOf(40), skunkOf(80), skunkOf(100)]).toEqual([2, 1, 0]);
    });
});

describe('記録からの再現', () => {
    const cpuPlay = (game, steps) => {
        for (let i = 0; i < steps && !game.isOver(); i++) {
            const seat = game.actors()[0];
            const hand = game.players[seat].hand;
            if (game.phase === 'crib') send(game, seat, { type: 'crib', cards: hand.slice(0, 2) });
            else if (game.phase === 'play') send(game, seat, { type: 'play', card: hand.find(c => game.count + cardValue(c) <= 31) });
            else send(game, seat, { type: 'next' });
        }
    };

    it('操作の記録から、同じゲームを作り直せる', () => {
        const game = makeGame(11);
        cpuPlay(game, 200);
        const saved = game.persist();
        const again = Game.replay(saved.players, saved.options, saved.commands);
        expect(snapshot(again)).toBe(snapshot(game));
    });

    it('同じシードなら同じ配り、シードが違えば違う配り', () => {
        expect(makeGame(5).players[0].hand).toEqual(makeGame(5).players[0].hand);
        expect(makeGame(5).players[0].hand).not.toEqual(makeGame(6).players[0].hand);
    });

    it('記録に余計な項目を残さない。断った操作は記録しない', () => {
        const game = makeGame(3);
        const [a, b] = game.players[0].hand;
        send(game, 0, { type: 'crib', cards: [a, b], extra: 'x' });
        send(game, 0, { type: 'crib', cards: [a, b] });
        expect(game.commands).toEqual([{ playerId: 0, command: { type: 'crib', cards: [a, b] } }]);
    });
});

describe('山札', () => {
    it('札はちょうど52枚で、重ならない', () => {
        expect(new Set(DECK).size).toBe(52);
    });
});
