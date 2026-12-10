import { describe, it, expect } from 'vitest';
import Game, {
    DECK, effSuit, cardPower, legalCards, trickWinner, handScore, sortCards, normalizeTarget, TARGETS
} from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { players, makeGame, setup, playCards, snapshot } from './helpers.js';

const pass = (game, times = 1) => { for (let i = 0; i < times; i++) expect(game.applyCommand(game.turn, { type: 'pass' }), game.lastError).toBe(true); };

describe('配りと宣言', () => {
    it('24枚から5枚ずつ配り、1枚を表向きにする。親の左隣から宣言する', () => {
        const game = makeGame(3);
        expect(DECK.length).toBe(24);
        expect(game.players.every(p => p.hand.length === 5)).toBe(true);
        const all = [...game.players.flatMap(p => p.hand), game.upcard, ...game.kitty];
        expect(all.sort()).toEqual([...DECK].sort());
        expect(game.phase).toBe('bid1');
        expect(game.upState).toBe('up');
        expect(game.turn).toBe((game.dealer + 1) % 4);
        expect(() => new Game(players().slice(0, 3))).toThrow();
    });

    it('親は配りごとに時計回りに替わる', () => {
        const game = makeGame(2);
        const dealers = [game.dealer];
        for (let i = 0; i < 3; i++) {
            game.phase = 'bid2';
            pass(game, 4);
            dealers.push(game.dealer);
        }
        expect(dealers).toEqual([3, 0, 1, 2]);
    });

    it('1周目に全員がパスしたら2周目。表向きだった札のスートは選べない', () => {
        const game = makeGame(4);
        pass(game, 4);
        expect(game.phase).toBe('bid2');
        expect(game.upState).toBe('down');
        const first = game.turn;
        expect(first).toBe((game.dealer + 1) % 4);
        const up = game.upcard[1];
        expect(game.applyCommand(first, { type: 'call', suit: up })).toBe(false);
        expect(game.applyCommand(first, { type: 'call', suit: 'X' })).toBe(false);
        expect(game.applyCommand(first, { type: 'order' })).toBe(false); // 2周目は order できない
        const suit = ['C', 'D', 'S', 'H'].find(s => s !== up);
        expect(game.applyCommand(first, { type: 'call', suit, alone: true })).toBe(true);
        expect(game.phase).toBe('play');
        expect(game.trump).toBe(suit);
        expect(game.maker).toBe(first);
        expect(game.sitOut).toBe((first + 2) % 4);
    });

    it('2周目も全員パスなら、点を動かさずに親を替えて配り直す', () => {
        const game = makeGame(5);
        const dealer = game.dealer;
        pass(game, 8);
        expect(game.round).toBe(2);
        expect(game.dealer).toBe((dealer + 1) % 4);
        expect(game.phase).toBe('bid1');
        expect(game.scores).toEqual([0, 0]);
    });

    it('順番でない人の宣言は断る', () => {
        const game = makeGame(6);
        const other = (game.turn + 1) % 4;
        expect(game.applyCommand(other, { type: 'pass' })).toBe(false);
        expect(game.bids.length).toBe(0);
    });

    it('1周目にオーダーされたら、親が表向きの札を取って1枚捨てる。そのあと親の左隣から始まる', () => {
        const game = makeGame(7);
        const up = game.upcard;
        const dealer = game.dealer;
        pass(game, 1);
        expect(game.applyCommand(game.turn, { type: 'order' })).toBe(true);
        expect(game.trump).toBe(up[1]);
        expect(game.phase).toBe('discard');
        expect(game.actors()).toEqual([dealer]);
        expect(game.players[dealer].hand.length).toBe(6);
        expect(game.players[dealer].hand).toContain(up);
        expect(game.applyCommand((dealer + 1) % 4, { type: 'discard', card: game.players[(dealer + 1) % 4].hand[0] })).toBe(false);
        expect(game.applyCommand(dealer, { type: 'discard', card: 'XX' })).toBe(false);
        const out = game.players[dealer].hand[5];
        expect(game.applyCommand(dealer, { type: 'discard', card: out })).toBe(true);
        expect(game.players[dealer].hand.length).toBe(5);
        expect(game.phase).toBe('play');
        expect(game.turn).toBe((dealer + 1) % 4);
    });

    it('ひとりでオーダーすると、味方は降りる。親が降りるときは、表向きの札を取らず、捨てもしない', () => {
        // 親の味方（席 dealer+2）が、ひとりでオーダー
        const game = makeGame(8);
        const dealer = game.dealer;
        const maker = (dealer + 2) % 4;
        while (game.turn !== maker) pass(game);
        expect(game.applyCommand(maker, { type: 'order', alone: true })).toBe(true);
        expect(game.sitOut).toBe(dealer);
        expect(game.phase).toBe('play');
        expect(game.players[dealer].hand).toEqual([]);
        expect(game.upState).toBe('down');
        expect(game.turn).toBe((dealer + 1) % 4);
        // 親の相手がひとりでオーダーすると、親は札を取る
        const other = makeGame(8);
        const maker2 = other.turn;
        expect(other.applyCommand(maker2, { type: 'order', alone: true })).toBe(true);
        expect(other.phase).toBe('discard');
        expect(other.sitOut).toBe((maker2 + 2) % 4);
    });

    it('alone が真偽値でなければ断る。記録は決めた項目だけ', () => {
        const game = makeGame(9);
        expect(game.applyCommand(game.turn, { type: 'order', alone: 'yes' })).toBe(false);
        expect(game.applyCommand(game.turn, { type: 'order', alone: true, extra: 'x' })).toBe(true);
        expect(Object.keys(game.commands.at(-1).command)).toEqual(['type', 'alone']);
    });
});

describe('札の強さ', () => {
    it('切り札のジャックが一番強く、同じ色のジャックが2番目。左ジャックは切り札', () => {
        expect(effSuit('JD', 'H')).toBe('H');
        expect(effSuit('JD', 'S')).toBe('D');
        expect(effSuit('JC', 'S')).toBe('S');
        const trick = [{ seat: 0, card: 'AH' }, { seat: 1, card: 'JD' }, { seat: 2, card: 'JH' }, { seat: 3, card: 'KH' }];
        expect(trickWinner(trick, 'H')).toBe(2);
        expect(trickWinner(trick.filter(t => t.seat !== 2), 'H')).toBe(1);
        expect(cardPower('JH', 'H', 'S')).toBeGreaterThan(cardPower('JD', 'H', 'S'));
        expect(cardPower('JD', 'H', 'S')).toBeGreaterThan(cardPower('AH', 'H', 'S'));
        expect(cardPower('9H', 'H', 'S')).toBeGreaterThan(cardPower('AS', 'H', 'S'));
    });

    it('切り札が出なければ、最初のスートの一番高い札。別のスートは勝てない', () => {
        const trick = [{ seat: 0, card: 'TS' }, { seat: 1, card: 'AD' }, { seat: 2, card: 'KS' }, { seat: 3, card: 'JS' }];
        expect(trickWinner(trick, 'H')).toBe(2);
    });

    it('最初のスートを持っていれば出す。左ジャックは切り札として数える', () => {
        // 切り札ハートで、ダイヤの J は切り札。ダイヤが出されても、ダイヤの J ではついていけない
        expect(legalCards(['JD', 'TD', '9S'], [{ seat: 0, card: 'AD' }], 'H')).toEqual(['TD']);
        // 切り札が出されたら、左ジャックでついていく
        expect(legalCards(['JD', 'TD', '9S'], [{ seat: 0, card: '9H' }], 'H')).toEqual(['JD']);
        // 持っていなければ何でもよい
        expect(legalCards(['TD', '9S'], [{ seat: 0, card: '9H' }], 'H')).toEqual(['TD', '9S']);
        expect(legalCards(['TD', '9S'], [], 'H')).toEqual(['TD', '9S']);
    });

    it('手札は、切り札を左に強い順に並べる', () => {
        expect(sortCards(['9S', 'JD', 'AH', 'JH', 'KS'], 'H')).toEqual(['JH', 'JD', 'AH', 'KS', '9S']);
    });
});

describe('トリックと得点', () => {
    it('出せない札は断り、状態を変えない', () => {
        const game = makeGame(1);
        setup(game, { hands: [['AS', 'KD', '9H'], ['TS', '9S', 'QC'], ['QS', 'KC', 'AC'], ['9C', 'TC', 'JC']], turn: 0 });
        playCards(game, ['AS']);
        const before = snapshot(game);
        expect(game.applyCommand(1, { type: 'play', card: 'QC' })).toBe(false); // スペードを持っている
        expect(game.applyCommand(1, { type: 'play', card: 'AC' })).toBe(false); // 持っていない札
        expect(game.applyCommand(2, { type: 'play', card: 'QS' })).toBe(false); // 順番ではない
        expect(snapshot(game)).toBe(before);
    });

    it('4枚そろったら、取った人が次を始める', () => {
        const game = makeGame(1);
        setup(game, { hands: [['AS', '9D'], ['TS', '9C'], ['QS', 'KC'], ['9H', 'TC']], turn: 0, trickNo: 1 });
        playCards(game, ['AS', 'TS', 'QS', '9H']); // 切り札のハートの 9 が取る
        expect(game.turn).toBe(3);
        expect(game.teamTricks).toEqual([0, 1]);
        expect(game.trickNo).toBe(2);
        expect(game.trick).toEqual([]);
    });

    it('得点：メーカーが3・4トリックで1点、5トリックで2点、ひとりで5トリックなら4点。取れなければ相手に2点', () => {
        expect(handScore(0, 3, false)).toEqual({ team: 0, points: 1, euchred: false });
        expect(handScore(0, 4, false)).toEqual({ team: 0, points: 1, euchred: false });
        expect(handScore(0, 5, false)).toEqual({ team: 0, points: 2, euchred: false });
        expect(handScore(1, 5, true)).toEqual({ team: 1, points: 4, euchred: false });
        expect(handScore(1, 4, true)).toEqual({ team: 1, points: 1, euchred: false });
        expect(handScore(0, 2, false)).toEqual({ team: 1, points: 2, euchred: true });
        expect(handScore(0, 0, true)).toEqual({ team: 1, points: 2, euchred: true });
    });

    // 最後のトリックを、席0が取る（teamTricks をあらかじめ決めておく）。ひとりのときは、メーカーの味方の席は降りている
    const finish = (maker, teamTricks, alone = false) => {
        const game = makeGame(1);
        const hands = [['AS'], ['9S'], ['TS'], ['QS']];
        if (alone) hands[(maker + 2) % 4] = [];
        setup(game, { maker, alone, teamTricks, trickNo: 5, turn: 0, hands });
        playCards(game, ['AS', '9S', 'TS', 'QS'].filter((c, i) => hands[i].length > 0));
        return game;
    };

    it('メーカーの組が3トリック以上で、点が入る。次の配りに進む', () => {
        const game = finish(0, [2, 2]); // 最後の1つを席0が取り、メーカーの組は3
        expect(game.scores).toEqual([1, 0]);
        expect(game.round).toBe(2);
        expect(game.phase).toBe('bid1');
        expect(game.events.some(e => e.type === 'handEnd' && e.points === 1 && !e.euchred)).toBe(true);
    });

    it('5トリックなら2点。ひとりなら4点', () => {
        expect(finish(0, [4, 0]).scores).toEqual([2, 0]);
        const alone = finish(0, [4, 0], true);
        expect(alone.scores).toEqual([4, 0]);
    });

    it('メーカーが3つ取れなければ、相手の組に2点（ユーカー）', () => {
        const game = finish(1, [2, 2]); // 席0（組0）が最後を取って、メーカー（組1）は2
        expect(game.scores).toEqual([2, 0]);
        expect(game.events.some(e => e.type === 'handEnd' && e.euchred)).toBe(true);
    });

    it('ひとりのときは、降りた席を飛ばして3人で出す', () => {
        const game = makeGame(1);
        setup(game, { maker: 0, alone: true, trickNo: 1, turn: 1, hands: [['AS', '9D'], ['TS', '9C'], [], ['9H', 'TC']] });
        expect(game.activeCount()).toBe(3);
        playCards(game, ['TS', '9H', 'AS']);
        expect(game.teamTricks).toEqual([0, 1]);
        expect(game.turn).toBe(3);
        expect(game.nextActive(1)).toBe(3);
    });

    it('目標の点に着いた組が勝つ。目標は5点か10点', () => {
        expect(TARGETS).toEqual([5, 10]);
        expect(normalizeTarget(5)).toBe(5);
        expect(normalizeTarget('5')).toBe(5);
        expect(normalizeTarget(7)).toBe(10);
        expect(normalizeTarget(undefined)).toBe(10);
        const game = makeGame(1, { target: 5 });
        setup(game, { maker: 0, teamTricks: [4, 0], trickNo: 5, turn: 0, scores: [3, 1], hands: [['AS'], ['9S'], ['TS'], ['QS']] });
        playCards(game, ['AS', '9S', 'TS', 'QS']);
        expect(game.scores).toEqual([5, 1]);
        expect(game.isOver()).toBe(true);
        expect(game.winners).toEqual([0, 2]);
        expect(game.applyCommand(0, { type: 'pass' })).toBe(false);
    });

    it('目標に届かなければ続く', () => {
        const game = makeGame(1, { target: 10 });
        setup(game, { maker: 0, teamTricks: [4, 0], trickNo: 5, turn: 0, scores: [7, 1], hands: [['AS'], ['9S'], ['TS'], ['QS']] });
        playCards(game, ['AS', '9S', 'TS', 'QS']);
        expect(game.scores).toEqual([9, 1]);
        expect(game.isOver()).toBe(false);
    });
});

describe('ビュー', () => {
    it('自分の手札だけが届き、ほかの人の手札・捨てた札・伏せた札は届かない', () => {
        const game = makeGame(11);
        const view = createGameView(game, 1);
        expect(view.hand).toEqual(game.players[1].hand);
        const text = JSON.stringify(view);
        [0, 2, 3].forEach(seat => game.players[seat].hand.forEach(c => expect(text.includes(`"${c}"`)).toBe(false)));
        game.kitty.forEach(c => expect(text.includes(`"${c}"`)).toBe(false));
        expect(text).not.toContain('"hands"');
        expect(createGameView(game, null).hand).toEqual([]);
        const events = createGameView(game, 1).events;
        expect(events.every(e => Array.isArray(e.hand))).toBe(true);
    });

    it('親が捨てた札は、親のビューにも残らない', () => {
        const game = makeGame(7);
        pass(game, 1);
        game.applyCommand(game.turn, { type: 'order' });
        const out = game.players[game.dealer].hand[5];
        game.applyCommand(game.dealer, { type: 'discard', card: out });
        const text = JSON.stringify(createGameView(game, game.dealer));
        const events = createGameView(game, (game.dealer + 1) % 4).events.filter(e => e.type === 'discard');
        expect(events.length).toBe(1);
        expect(events[0].seat).toBe(game.dealer);
        expect(createGameView(game, game.dealer).hand).not.toContain(out);
        expect(typeof text).toBe('string');
    });
});

describe('記録からの再現', () => {
    it('操作の記録から、同じ状態を再現できる（途中でも、最後まででも）', async () => {
        const { runCpuStep, cpuActors, PROFILES } = await import('../public/js/cpu-player.js');
        for (const seed of [1, 2, 3]) {
            const game = new Game(players(true), { seed, target: 5 });
            let steps = 0;
            while (!game.isOver() && steps++ < 5000) {
                runCpuStep(game, cpuActors(game)[0], PROFILES.normal);
                if (steps === 30) {
                    const saved = game.persist();
                    expect(snapshot(Game.replay(saved.players, saved.options, saved.commands))).toBe(snapshot(game));
                }
            }
            expect(game.isOver()).toBe(true);
            const saved = JSON.parse(JSON.stringify(game.persist()));
            expect(snapshot(Game.replay(saved.players, saved.options, saved.commands))).toBe(snapshot(game));
        }
    });

    it('通らない記録は、再現のときに分かる', () => {
        const game = makeGame(1);
        const saved = game.persist();
        expect(() => Game.replay(saved.players, saved.options, [{ playerId: 0, command: { type: 'play', card: '9C' } }])).toThrow();
    });
});
