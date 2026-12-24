import { describe, it, expect } from 'vitest';
import Game, {
    DECK, RANKS, rankOf, isJack, captures, pishtiPoints, cardPoints, legalMoves, scoreRound, sortCards,
    HAND_SIZE, TABLE_START, HIDDEN_START, MAX_PLAYERS, TARGET_CHOICES, DEFAULT_TARGET, normalizeTarget, targetLabel, POINTS, MAX_ROUNDS
} from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { players, makeGame, setup, play, snapshot } from './helpers.js';

describe('札と点', () => {
    it('52枚で、ランクは A・2〜10・J・Q・K', () => {
        expect(DECK.length).toBe(52);
        expect(new Set(DECK).size).toBe(52);
        expect(RANKS.length).toBe(13);
        expect(isJack('JD')).toBe(true);
        expect(isJack('10D')).toBe(false);
    });

    it('札の点：A と J は1点、クラブの2は2点、ダイヤの10は3点、ほかは0点', () => {
        expect(['AS', 'AH', 'JC', 'JD'].map(cardPoints)).toEqual([1, 1, 1, 1]);
        expect(cardPoints('2C')).toBe(2);
        expect(cardPoints('10D')).toBe(3);
        expect(['2D', '10C', 'KS', '7H'].map(cardPoints)).toEqual([0, 0, 0, 0]);
        // ピシュティなしの札の点は、1ラウンドで 4 + 4 + 2 + 3 = 13 点。枚数の3点を足して 16 点
        expect(DECK.reduce((s, c) => s + cardPoints(c), 0)).toBe(13);
    });

    it('目標の点は 1ラウンド（0）・51・151（既定 51）', () => {
        expect(TARGET_CHOICES).toEqual([0, 51, 151]);
        expect(DEFAULT_TARGET).toBe(51);
        expect(normalizeTarget(151)).toBe(151);
        expect(normalizeTarget('0')).toBe(0);
        expect(normalizeTarget('7')).toBe(51);
        expect(normalizeTarget(undefined)).toBe(51);
        expect(targetLabel(0)).toBe('1ラウンド');
        expect(targetLabel(151)).toBe('151点');
    });

    it('取れるか：同じランクか J。場が空なら取れない', () => {
        expect(captures('7S', '7H')).toBe(true);
        expect(captures('7S', '8H')).toBe(false);
        expect(captures('JS', '8H')).toBe(true);
        expect(captures('JS', 'JD')).toBe(true);
        expect(captures('8S', 'JD')).toBe(false);
        expect(captures('JS', null)).toBe(false);
        expect(captures('7S', null)).toBe(false);
    });

    it('ピシュティの点：場が1枚のとき、同じランクで取ると10点（J どうしは20点）', () => {
        expect(pishtiPoints('7S', '7H', 1)).toBe(10);
        expect(pishtiPoints('JS', 'JH', 1)).toBe(20);
        expect(pishtiPoints('JS', '7H', 1)).toBe(0);
        expect(pishtiPoints('7S', '8H', 1)).toBe(0);
        expect(pishtiPoints('7S', '7H', 2)).toBe(0);
        expect(pishtiPoints('7S', '7H', 4)).toBe(0);
        expect(pishtiPoints('JS', null, 0)).toBe(0);
        expect(POINTS.pishti).toBe(10);
        expect(POINTS.jackPishti).toBe(20);
    });

    it('並び：ランクの小さい順、同じランクならスペード・ハート・ダイヤ・クラブ', () => {
        expect(sortCards(['KC', '2D', 'AH', '2S', 'JD', '10C'])).toEqual(['AH', '2S', '2D', '10C', 'JD', 'KC']);
    });
});

describe('配り', () => {
    it.each([2, 3, 4])('%i人：場に4枚（表は1枚だけ）・各自に4枚。手札を使い切るたびに配り直し、山札は割り切れる', (count) => {
        const game = makeGame(5, { count });
        expect(game.pile.length).toBe(TABLE_START);
        expect(game.hidden).toBe(HIDDEN_START);
        game.players.forEach(p => expect(p.hand.length).toBe(HAND_SIZE));
        expect(game.deck.length).toBe(52 - TABLE_START - HAND_SIZE * count);
        expect((52 - TABLE_START) % (HAND_SIZE * count)).toBe(0);
    });

    it('最初に表にする札は、J にならない（J なら配り直す）', () => {
        for (let seed = 1; seed <= 300; seed++) {
            expect(isJack(makeGame(seed, { count: 2 + seed % 3 }).top())).toBe(false);
        }
    });

    it('人数は2〜4人', () => {
        expect(() => new Game(players(1))).toThrow();
        expect(() => new Game(players(MAX_PLAYERS + 1))).toThrow();
    });

    it('場のうち見えているのは、いちばん上の1枚だけ', () => {
        const game = makeGame(2);
        const state = game.publicState();
        expect(state.pileCount).toBe(4);
        expect(state.top).toBe(game.pile[3]);
        expect(state.pileKnown).toEqual([game.pile[3]]);
        expect(state.played).toEqual([game.pile[3]]);
        expect(JSON.stringify(state)).not.toContain(game.pile[0]);
    });
});

describe('出す・取る', () => {
    it('同じランクなら、場の札を全部取る（出した札も自分の山へ）', () => {
        const game = makeGame(1);
        setup(game, { hands: [['5S', 'AD'], ['9C', '3D']], pile: ['KC', '2D', '5C'], hidden: 2, deck: 10 });
        expect(play(game, 0, '5S')).toBe(true);
        expect(game.pile).toEqual([]);
        expect(game.hidden).toBe(0);
        expect(game.players[0].captured).toEqual(['KC', '2D', '5C', '5S']);
        // 伏せていた札は、みんなには見えない
        expect(game.players[0].shown).toEqual(['5C', '5S']);
        expect(game.lastCapturer).toBe(0);
        expect(game.turn).toBe(1);
        const event = game.events.at(-1);
        expect(event).toMatchObject({ type: 'play', capture: true, taken: 3, count: 4, pishti: 0, before: '5C' });
    });

    it('違うランクなら、場に重なる', () => {
        const game = makeGame(1);
        setup(game, { hands: [['4S', 'AD'], ['9C']], pile: ['KC', '2D', '5C'], hidden: 2, deck: 10 });
        expect(play(game, 0, '4S')).toBe(true);
        expect(game.pile).toEqual(['KC', '2D', '5C', '4S']);
        expect(game.top()).toBe('4S');
        expect(game.players[0].captured).toEqual([]);
        expect(game.events.at(-1)).toMatchObject({ capture: false, pishti: 0 });
    });

    it('J は、どんな札の上でも場を取る。J の上には、J でないと取れない（同じランク）', () => {
        const game = makeGame(1);
        setup(game, { hands: [['JS', 'AD'], ['9C', 'JH']], pile: ['KC', '2D', '5C'], hidden: 2, deck: 10 });
        expect(play(game, 0, 'JS')).toBe(true);
        expect(game.pile).toEqual([]);
        expect(game.players[0].captured).toEqual(['KC', '2D', '5C', 'JS']);
        expect(play(game, 1, '9C')).toBe(true); // 場が空なので、そのまま出る
        expect(game.pile).toEqual(['9C']);
    });

    it('場が空のときに J を出しても、取るものがなく場に出る', () => {
        const game = makeGame(1);
        setup(game, { hands: [['JS', 'AD'], ['9C']], pile: [], deck: 10 });
        expect(play(game, 0, 'JS')).toBe(true);
        expect(game.pile).toEqual(['JS']);
        expect(game.players[0].captured).toEqual([]);
        expect(game.lastCapturer).toBe(null);
    });

    it('絵札（Q・K）は、J のようには取れない。同じランクだけ', () => {
        const game = makeGame(1);
        setup(game, { hands: [['KS', 'AD'], ['9C']], pile: ['QC', '2D', 'QH'], hidden: 2, deck: 10 });
        play(game, 0, 'KS');
        expect(game.pile.length).toBe(4);
    });

    it('持っていない札・自分の番でない人・知らない操作は断り、状態を変えない', () => {
        const game = makeGame(1);
        setup(game, { hands: [['5S', 'AD'], ['9C']], pile: ['KC', '2D', '5C'], hidden: 2, deck: 10 });
        const before = snapshot(game);
        expect(play(game, 0, '7D')).toBe(false);
        expect(play(game, 1, '9C')).toBe(false);
        expect(play(game, 5, '9C')).toBe(false);
        expect(game.applyCommand(0, { type: 'pass' })).toBe(false);
        expect(game.applyCommand(0, { type: 'play', card: 5 })).toBe(false);
        expect(game.applyCommand(0, null)).toBe(false);
        expect(game.lastError).toBeTruthy();
        expect(snapshot(game)).toBe(before);
    });

    it('打てる手は、手札のどの札でもよい', () => {
        expect(legalMoves(['5S', 'AD', 'JH'])).toEqual([{ card: '5S' }, { card: 'AD' }, { card: 'JH' }]);
        const game = makeGame(3);
        expect(game.legalFor(game.turn).length).toBe(HAND_SIZE);
        expect(game.legalFor((game.turn + 1) % 2)).toEqual([]);
    });
});

describe('ピシュティ', () => {
    it('場が1枚のときに、同じランクで取ると10点（回数を数える）', () => {
        const game = makeGame(1);
        setup(game, { hands: [['8S', 'AD'], ['8H', '3D']], pile: [], deck: 10 });
        play(game, 0, '8S');
        expect(play(game, 1, '8H')).toBe(true);
        expect(game.events.at(-1)).toMatchObject({ capture: true, pishti: 10, taken: 1, count: 2 });
        expect(game.players[1].pishti).toEqual({ normal: 1, jack: 0 });
        expect(game.publicState().players[1].pishti).toBe(1);
    });

    it('J 以外の1枚を J で取っても、ピシュティにはならない（場は取れる）', () => {
        const game = makeGame(1);
        setup(game, { hands: [['8S', 'AD'], ['JH', '3D']], pile: [], deck: 10 });
        play(game, 0, '8S');
        expect(play(game, 1, 'JH')).toBe(true);
        expect(game.events.at(-1)).toMatchObject({ capture: true, pishti: 0, count: 2 });
        expect(game.players[1].pishti).toEqual({ normal: 0, jack: 0 });
    });

    it('場の1枚が J で、J で取ると20点', () => {
        const game = makeGame(1);
        setup(game, { hands: [['JS', 'AD'], ['JH', '3D']], pile: [], deck: 10 });
        play(game, 0, 'JS');
        play(game, 1, 'JH');
        expect(game.events.at(-1)).toMatchObject({ pishti: 20 });
    });

    it('場が2枚以上のときは、ピシュティにならない', () => {
        const game = makeGame(1);
        setup(game, { hands: [['8S', 'AD'], ['8H', '3D']], pile: ['KC', '8D'], hidden: 1, deck: 10 });
        play(game, 0, '8S');
        expect(game.events.at(-1)).toMatchObject({ capture: true, pishti: 0, taken: 2 });
        expect(game.players[0].pishti).toEqual({ normal: 0, jack: 0 });
    });
});

describe('得点', () => {
    it('札の枚数が一番多い人に3点。同数ならだれにも入らない', () => {
        const a = ['2D', '3D', '4D', '5D'];
        const b = ['2S', '3S'];
        const d = scoreRound([a, b]);
        expect(d.cards).toEqual({ counts: [4, 2], winner: 0 });
        expect(d.points).toEqual([3, 0]);
        const tie = scoreRound([['2D', '3D'], ['2S', '3S']]);
        expect(tie.cards.winner).toBe(null);
        expect(tie.points).toEqual([0, 0]);
    });

    it('クラブの2が2点、ダイヤの10が3点、A と J は1枚1点、ピシュティが10点・J ピシュティが20点', () => {
        const d = scoreRound([['2C', 'AS', 'JH', '5D', '6D'], ['10D', 'AD', 'JC', 'JS']], [{ normal: 1, jack: 0 }, { normal: 0, jack: 1 }]);
        expect(d.twoClubs).toBe(0);
        expect(d.tenDiamonds).toBe(1);
        expect(d.aces.counts).toEqual([1, 1]);
        expect(d.jacks.counts).toEqual([1, 2]);
        expect(d.pishti).toEqual({ normal: [1, 0], jack: [0, 1], points: [10, 20] });
        // 0：枚数3 + クラブの2が2 + A1 + J1 + ピシュティ10 = 17、1：ダイヤの10が3 + A1 + J2 + J ピシュティ20 = 26
        expect(d.points).toEqual([3 + 2 + 1 + 1 + 10, 3 + 1 + 2 + 20]);
    });

    it('ピシュティなしの札の点は、1ラウンドで合わせて16点（枚数の3点を含む）', () => {
        const game = makeGame(4, { count: 2, target: 0 });
        while (!game.isOver()) {
            const seat = game.turn;
            expect(play(game, seat, game.players[seat].hand[0])).toBe(true);
        }
        const d = game.lastRound.details;
        const cards = d.points.reduce((s, v) => s + v, 0) - d.pishti.points.reduce((s, v) => s + v, 0);
        expect(cards).toBe(13 + (d.cards.winner === null ? 0 : 3));
    });
});

describe('ラウンドの終わり', () => {
    it('最後の手のあと、場に残った札は、最後に札を取った人のもの', () => {
        const game = makeGame(1, { target: 0 });
        setup(game, { hands: [['4S'], ['9C']], pile: ['KC', '2D'], hidden: 1, deck: 0, lastCapturer: 0, captured: [['AS'], ['JD']], turn: 0 });
        play(game, 0, '4S');
        play(game, 1, '9C');
        expect(game.isOver()).toBe(true);
        const sweep = game.events.find(e => e.type === 'sweep');
        expect(sweep).toMatchObject({ seat: 0, count: 4 });
        expect(game.players[0].captured).toEqual(['AS', 'KC', '2D', '4S', '9C']);
        expect(game.lastRound.details.points[0]).toBe(3 + 1); // 枚数3 + A1
    });

    it('目標の点に届いたら終わる。届いていなければ次のラウンド。同点の一番なら次のラウンドで決める', () => {
        const finish = (scores) => {
            const game = makeGame(1, { target: 51 });
            setup(game, { hands: [['4S'], ['9C']], pile: ['KC', '2D'], hidden: 1, deck: 0, lastCapturer: 0, turn: 0 });
            game.players.forEach((p, i) => { p.score = scores[i]; });
            play(game, 0, '4S');
            play(game, 1, '9C');
            return game;
        };
        const reached = finish([60, 10]);
        expect(reached.isOver()).toBe(true);
        expect(reached.winners).toEqual([0]);
        const next = finish([10, 10]);
        expect(next.isOver()).toBe(false);
        expect(next.round).toBe(2);
        expect(next.first).toBe(1);
        // 一番が同点なら終わらない
        const tie = finish([51 - 3, 51]); // このラウンドで、席0に札の枚数の3点が入る
        expect(tie.players.map(p => p.score)).toEqual([51, 51]);
        expect(tie.isOver()).toBe(false);
    });

    it('目標が「1ラウンド」のときは、1ラウンドで終わる', () => {
        const game = makeGame(6, { target: 0 });
        while (!game.isOver()) {
            const seat = game.turn;
            play(game, seat, game.players[seat].hand[0]);
        }
        expect(game.round).toBe(1);
        expect(game.history.length).toBe(1);
        expect(game.winners.length).toBeGreaterThan(0);
        expect(game.logs.at(-1)).toContain('勝ち');
    });

    it('どの人数・目標でも、ラウンドの上限までに終わる', () => {
        for (const [seed, count, target] of [[1, 2, 51], [2, 3, 151], [3, 4, 151], [4, 2, 151]]) {
            const game = makeGame(seed, { count, target });
            for (let i = 0; i < 5000 && !game.isOver(); i++) {
                const seat = game.turn;
                expect(play(game, seat, game.players[seat].hand[0]), game.lastError).toBe(true);
            }
            expect(game.isOver()).toBe(true);
            expect(game.round).toBeLessThanOrEqual(MAX_ROUNDS);
        }
    });

    it('ラウンドが変わると、最初に出す席が1つ進む', () => {
        const game = makeGame(2, { count: 3, target: 151 });
        expect(game.first).toBe(0);
        while (game.round === 1) play(game, game.turn, game.players[game.turn].hand[0]);
        expect(game.first).toBe(1);
        expect(game.turn).toBe(1);
    });
});

describe('記録からの再現', () => {
    it.each([[1, 2], [2, 3], [3, 4]])('同じ記録から、同じゲームを作り直せる（シード %i・%i人）', (seed, count) => {
        const game = makeGame(seed, { count, target: 151 });
        for (let i = 0; i < 5000 && !game.isOver(); i++) {
            const seat = game.turn;
            const hand = game.players[seat].hand;
            play(game, seat, hand[(i * 7) % hand.length]);
        }
        expect(game.isOver()).toBe(true);
        const saved = JSON.parse(JSON.stringify(game.persist()));
        const again = Game.replay(saved.players, saved.options, saved.commands);
        expect(snapshot(again)).toBe(snapshot(game));
    });

    it('記録に余計な項目は入らない', () => {
        const game = makeGame(1);
        game.applyCommand(0, { type: 'play', card: game.players[0].hand[0], extra: 'x'.repeat(100), take: ['KC'] });
        expect(Object.keys(game.commands[0].command)).toEqual(['type', 'card']);
    });
});

describe('ビュー（見えてよい情報）', () => {
    it('自分の手札と取った札だけが入り、ほかの人の手札・山札・場の伏せた札は入らない', () => {
        const game = makeGame(9, { count: 3 });
        const view = createGameView(game, 1);
        expect(view.hand).toEqual(game.players[1].hand);
        const json = JSON.stringify(view);
        expect(json).not.toContain('"deck"');
        expect(json).not.toContain('"hands"');
        [0, 2].forEach(seat => expect(view.players[seat]).not.toHaveProperty('hand'));
        // 場の伏せた札（下の3枚）は、ビューのどこにもない（ほかの札と重なる可能性を避けるため、場の札をほかの手札に入れ替えて確かめる）
        const hiddenCard = game.pile[0];
        const others = game.players.flatMap(p => p.hand);
        if (!others.includes(hiddenCard)) expect(json).not.toContain(`"${hiddenCard}"`);
        const spectator = createGameView(game, null);
        expect(spectator.hand).toEqual([]);
        expect(spectator.captured).toEqual([]);
    });
});
