import { describe, it, expect } from 'vitest';
import Game, {
    DECK, cardPower, legalCards, trickWinner, handScore, sortCards, normalizeTarget, TARGETS, DEFAULT_TARGET
} from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { players, makeGame, setup, playCards, snapshot } from './helpers.js';

describe('配り', () => {
    it('52枚を13枚ずつ配り、親の最後の札のスートが切り札。親の左隣から始める', () => {
        const game = makeGame(3);
        expect(DECK.length).toBe(52);
        expect(game.players.every(p => p.hand.length === 13)).toBe(true);
        expect(game.players.flatMap(p => p.hand).sort()).toEqual([...DECK].sort());
        expect(game.phase).toBe('play');
        expect(game.turn).toBe((game.dealer + 1) % 4);
        // 表向きの札は親の手札の中にあり、そのスートが切り札
        expect(game.players[game.dealer].hand).toContain(game.trumpCard);
        expect(game.trump).toBe(game.trumpCard[1]);
        expect(game.trumpHeld).toBe(true);
        expect(() => new Game(players().slice(0, 3))).toThrow();
    });

    it('同じシードなら同じ配り。違うシードなら違う配り', () => {
        expect(snapshot(makeGame(5))).toBe(snapshot(makeGame(5)));
        expect(snapshot(makeGame(5))).not.toBe(snapshot(makeGame(6)));
    });

    it('親は配りごとに時計回りに替わる', () => {
        const game = makeGame(2);
        const dealers = [game.dealer];
        for (let i = 0; i < 3; i++) {
            game.deal();
            dealers.push(game.dealer);
        }
        expect(dealers).toEqual([3, 0, 1, 2]);
    });

    it('親が表向きの札を出すと、手元に置いていない扱いになる', () => {
        const game = makeGame(4);
        const dealer = game.dealer;
        // 親が最初に出す番まで、ほかの人が出す（持っているスートを出す）
        while (game.turn !== dealer) playCards(game, [game.legalFor(game.turn)[0]]);
        expect(game.trumpHeld).toBe(true);
        playCards(game, [game.trumpCard]);
        expect(game.trumpHeld).toBe(false);
    });
});

describe('札の強さ', () => {
    it('切り札は、A が一番強く 2 が一番弱い。どの切り札も、ほかのスートに勝つ', () => {
        expect(cardPower('AH', 'H', 'S')).toBeGreaterThan(cardPower('KH', 'H', 'S'));
        expect(cardPower('3H', 'H', 'S')).toBeGreaterThan(cardPower('2H', 'H', 'S'));
        expect(cardPower('2H', 'H', 'S')).toBeGreaterThan(cardPower('AS', 'H', 'S'));
        expect(cardPower('AD', 'H', 'S')).toBe(0);
    });

    it('切り札が出なければ、最初のスートの一番高い札。別のスートは勝てない', () => {
        const trick = [{ seat: 0, card: 'TS' }, { seat: 1, card: 'AD' }, { seat: 2, card: 'KS' }, { seat: 3, card: 'JS' }];
        expect(trickWinner(trick, 'H')).toBe(2);
    });

    it('スートを持たない人の切り札が、一番高い札に勝つ。切り札が複数なら、高いほう', () => {
        const trick = [{ seat: 0, card: 'AS' }, { seat: 1, card: '2H' }, { seat: 2, card: 'KS' }, { seat: 3, card: '5H' }];
        expect(trickWinner(trick, 'H')).toBe(3);
        expect(trickWinner(trick.slice(0, 3), 'H')).toBe(1);
    });

    it('最初のスートを持っていれば出す。持っていなければ何でもよい', () => {
        expect(legalCards(['TD', '9D', '9S'], [{ seat: 0, card: 'AD' }])).toEqual(['TD', '9D']);
        expect(legalCards(['TD', '9S'], [{ seat: 0, card: '9H' }])).toEqual(['TD', '9S']);
        expect(legalCards(['TD', '9S'], [])).toEqual(['TD', '9S']);
    });

    it('手札は、切り札を左に、ほかのスートはスートごとに強い順に並べる', () => {
        expect(sortCards(['9S', 'JD', 'AH', '2H', 'KS'], 'H')).toEqual(['AH', '2H', 'KS', '9S', 'JD']);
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
        expect(game.applyCommand(1, { type: 'pass' })).toBe(false);             // 知らない操作
        expect(game.applyCommand(1, null)).toBe(false);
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

    it('得点：6トリックを超えた分だけ点になる', () => {
        expect(handScore([7, 6])).toEqual({ team: 0, points: 1 });
        expect(handScore([4, 9])).toEqual({ team: 1, points: 3 });
        expect(handScore([13, 0])).toEqual({ team: 0, points: 7 });
        expect(handScore([0, 13])).toEqual({ team: 1, points: 7 });
        // 13回は奇数なので同数にならない。多いほうの組だけが、6を超えた分を得る
        for (let a = 0; a <= 13; a++) expect(handScore([a, 13 - a]).points).toBe(Math.max(a, 13 - a) - 6);
    });

    // 最後のトリックを、席0が取る（teamTricks をあらかじめ決めておく）
    const finish = (teamTricks, options = {}) => {
        const game = makeGame(1, options);
        setup(game, { teamTricks, trickNo: 13, turn: 0, hands: [['AS'], ['9S'], ['TS'], ['QS']] });
        playCards(game, ['AS', '9S', 'TS', 'QS']);
        return game;
    };

    it('13回目のトリックのあとに点が入り、次の配りに進む', () => {
        const game = finish([6, 6]); // 最後の1つを席0が取り、組0は7
        expect(game.scores).toEqual([1, 0]);
        expect(game.round).toBe(2);
        expect(game.phase).toBe('play');
        expect(game.teamTricks).toEqual([0, 0]);
        expect(game.players.every(p => p.hand.length === 13)).toBe(true);
        expect(game.events.some(e => e.type === 'handEnd' && e.points === 1 && e.team === 0)).toBe(true);
    });

    it('相手の組が7つ以上取っていれば、相手の組に点が入る', () => {
        const game = finish([3, 9]);
        expect(game.scores).toEqual([0, 3]);
    });

    it('目標の点に着いた組が勝つ。目標は5点・7点・10点', () => {
        expect(TARGETS).toEqual([5, 7, 10]);
        expect(DEFAULT_TARGET).toBe(7);
        expect(normalizeTarget(5)).toBe(5);
        expect(normalizeTarget('10')).toBe(10);
        expect(normalizeTarget(8)).toBe(7);
        expect(normalizeTarget(undefined)).toBe(7);
        const game = makeGame(1, { target: 5 });
        setup(game, { teamTricks: [8, 4], trickNo: 13, turn: 0, scores: [3, 1], hands: [['AS'], ['9S'], ['TS'], ['QS']] });
        playCards(game, ['AS', '9S', 'TS', 'QS']);
        expect(game.scores).toEqual([6, 1]);
        expect(game.isOver()).toBe(true);
        expect(game.winners).toEqual([0, 2]);
        expect(game.applyCommand(0, { type: 'play', card: '9C' })).toBe(false);
    });

    it('目標に届かなければ続く', () => {
        const game = finish([6, 6], { target: 10 });
        expect(game.isOver()).toBe(false);
    });
});

describe('ビュー', () => {
    it('自分の手札だけが届き、ほかの人の手札は届かない。表向きの札は全員に届く', () => {
        const game = makeGame(11);
        const view = createGameView(game, 1);
        expect(view.hand).toEqual(game.players[1].hand);
        const text = JSON.stringify(view);
        [0, 2, 3].forEach(seat => game.players[seat].hand.filter(c => c !== game.trumpCard).forEach(c => expect(text.includes(`"${c}"`)).toBe(false)));
        expect(view.trumpCard).toBe(game.trumpCard);
        expect(view.trump).toBe(game.trump);
        expect(text).not.toContain('"hands"');
        expect(createGameView(game, null).hand).toEqual([]);
        const events = createGameView(game, 1).events;
        expect(events.every(e => Array.isArray(e.hand))).toBe(true);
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
