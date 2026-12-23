import { describe, it, expect } from 'vitest';
import Game, { DECK, JOKER, MAX_PASSES, PASS_CHOICES, FIRST_CARD, openSlots, legalMoves, frontier, beyond, sortCards } from '../public/js/game.js';
import { isResting, createGameView } from '../public/js/game-view.js';
import { players, makeGame, setup, playToEnd, snapshot, SEVENS } from './helpers.js';

describe('配る', () => {
    it('52枚を配りきり、7は場に並ぶ。ダイヤの7を持っていた人から始める', () => {
        for (const count of [3, 4]) {
            const game = makeGame(5, {}, count);
            const deal = game.events[0];
            expect(deal.type).toBe('deal');
            expect([...game.table].sort()).toEqual([...SEVENS].sort());
            const hands = game.players.flatMap(p => p.hand);
            expect(hands).toHaveLength(48);
            expect(new Set([...hands, ...game.table])).toEqual(new Set(DECK));
            expect(deal.sevens.find(s => s.card === FIRST_CARD).seat).toBe(game.turn);
            const sizes = game.players.map(p => p.hand.length + deal.sevens.filter(s => s.seat === p.id).length);
            expect(Math.max(...sizes) - Math.min(...sizes)).toBeLessThanOrEqual(1);
        }
    });

    it('ジョーカーありは53枚。なしでは入らない', () => {
        expect(makeGame(3, { joker: true }).players.flatMap(p => p.hand)).toContain(JOKER);
        expect(makeGame(3).players.flatMap(p => p.hand)).not.toContain(JOKER);
    });

    it('人数は3〜4人', () => {
        expect(() => new Game(players(2))).toThrow();
        expect(() => new Game(players(5))).toThrow();
    });

    it('同じシードなら同じ配り方になる', () => {
        expect(snapshot(makeGame(11))).toBe(snapshot(makeGame(11)));
        expect(snapshot(makeGame(11))).not.toBe(snapshot(makeGame(12)));
    });
});

describe('出せる場所', () => {
    it('はじめは、各スートの6と8', () => {
        expect(openSlots(SEVENS).sort()).toEqual(['6C', '6D', '6H', '6S', '8C', '8D', '8H', '8S']);
    });

    it('並んだ列の、次の空きだけが出せる', () => {
        const table = [...SEVENS, '6S', '5S', '8S'];
        expect(frontier(table, 'S', -1, false)).toBe('4S');
        expect(frontier(table, 'S', 1, false)).toBe('9S');
    });

    it('端まで並んだら、その向きには出せない。トンネルありなら反対の端へ続く', () => {
        const table = [...SEVENS, '6S', '5S', '4S', '3S', '2S', 'AS'];
        expect(frontier(table, 'S', -1, false)).toBe(null);
        expect(frontier(table, 'S', -1, true)).toBe('KS');
        const high = [...SEVENS, '8H', '9H', 'TH', 'JH', 'QH', 'KH'];
        expect(frontier(high, 'H', 1, false)).toBe(null);
        expect(frontier(high, 'H', 1, true)).toBe('AH');
        expect(beyond(high, 'AH', 1, true)).toEqual(['2H', '3H', '4H', '5H', '6H']);
    });

    it('離れて置かれた札は、列が届くまで出せる場所を変えない。届いたらその先へ続く', () => {
        const table = [...SEVENS, '4D', '3D'];
        expect(frontier(table, 'D', -1, false)).toBe('6D');
        expect(frontier([...table, '6D', '5D'], 'D', -1, false)).toBe('2D');
    });

    it('スートがすべて並んだら、出せる場所はない', () => {
        const all = DECK.filter(c => c[1] === 'C');
        expect(frontier(all, 'C', -1, true)).toBe(null);
        expect(frontier(all, 'C', 1, true)).toBe(null);
    });
});

describe('手番', () => {
    it('つながる札を出すと場に並び、次の人の番になる', () => {
        const game = makeGame(1);
        setup(game, { hands: [['6S', 'KS'], ['2C', '3C'], ['4C', '5C'], ['9D', 'TD']], turn: 0 });
        expect(game.legalFor(0).cards).toEqual(['6S']);
        expect(game.applyCommand(0, { type: 'play', card: '6S' })).toBe(true);
        expect(game.table).toContain('6S');
        expect(game.turn).toBe(1);
    });

    it('つながらない札・持っていない札・手番でない人は断り、状態を変えない', () => {
        const game = makeGame(1);
        setup(game, { hands: [['6S', 'KS'], ['2C', '3C'], ['4C', '5C'], ['9D', 'TD']], turn: 0 });
        const before = snapshot(game);
        expect(game.applyCommand(0, { type: 'play', card: 'KS' })).toBe(false);
        expect(game.lastError).toBe('場の札とつながっていません');
        expect(game.applyCommand(0, { type: 'play', card: '8S' })).toBe(false);
        expect(game.applyCommand(1, { type: 'play', card: '2C' })).toBe(false);
        expect(game.applyCommand(0, { type: 'fly' })).toBe(false);
        expect(game.applyCommand(0, null)).toBe(false);
        game.lastError = null;
        expect(snapshot(game)).toBe(before);
    });

    it(`パスは${MAX_PASSES}回まで。出せる札があってもパスできる`, () => {
        const game = makeGame(1, {}, 3);
        setup(game, { hands: [['6S', 'KS'], ['6H', 'KH'], ['6D', 'KD']], turn: 0 });
        for (let i = 0; i < MAX_PASSES; i++) {
            expect(game.applyCommand(0, { type: 'pass' })).toBe(true);
            game.applyCommand(1, { type: 'pass' });
            game.applyCommand(2, { type: 'pass' });
        }
        expect(game.players[0].passes).toBe(MAX_PASSES);
        expect(game.legalFor(0).pass).toBe(false);
        expect(game.applyCommand(0, { type: 'pass' })).toBe(false);
        expect(game.applyCommand(0, { type: 'play', card: '6S' })).toBe(true);
    });

    it('パスを使い切って出せる札もない番が来たら脱落し、手札を場に並べる', () => {
        const game = makeGame(1);
        setup(game, { hands: [['6S', '5S'], ['KC', '2H'], ['6C', '5C'], ['6D', '5D']], turn: 0, passes: [0, MAX_PASSES, 0, 0] });
        game.applyCommand(0, { type: 'play', card: '6S' });
        const out = game.events.find(e => e.type === 'out');
        expect(out.seat).toBe(1);
        expect(game.players[1].status).toBe('out');
        expect(game.players[1].rank).toBe(4);
        expect(game.players[1].hand).toEqual([]);
        expect(game.table).toEqual(expect.arrayContaining(['KC', '2H']));
        expect(game.turn).toBe(2);
    });

    it('パスが残っていれば、出せる札がなくても脱落しない', () => {
        const game = makeGame(1);
        setup(game, { hands: [['6S', '5S'], ['KC', '2H'], ['6C', '5C'], ['6D', '5D']], turn: 0, passes: [0, MAX_PASSES - 1, 0, 0] });
        game.applyCommand(0, { type: 'play', card: '6S' });
        expect(game.turn).toBe(1);
        expect(game.legalFor(1)).toEqual({ cards: [], joker: [], pass: true });
    });
});

describe('順位', () => {
    it('上がった順に上から。残りが1人になったら終わる', () => {
        const game = makeGame(1, {}, 3);
        setup(game, { hands: [['6S'], ['6H'], ['6D', 'KD']], turn: 0 });
        game.applyCommand(0, { type: 'play', card: '6S' });
        expect(game.players[0]).toMatchObject({ status: 'done', rank: 1 });
        expect(game.isOver()).toBe(false);
        game.applyCommand(1, { type: 'play', card: '6H' });
        expect(game.isOver()).toBe(true);
        expect(game.ranking()).toEqual([{ seat: 0, rank: 1 }, { seat: 1, rank: 2 }, { seat: 2, rank: 3 }]);
        expect(game.players[2].status).toBe('last');
        expect(game.winners).toEqual([0]);
        expect(game.result.standings).toHaveLength(3);
        expect(game.applyCommand(2, { type: 'play', card: '6D' })).toBe(false);
    });

    it('脱落した人は下から。あとに脱落した人ほど上', () => {
        const game = makeGame(1);
        setup(game, {
            hands: [['6S', '5S', '4S'], ['KC'], ['KH'], ['6D', '5D', '4D']], turn: 0,
            passes: [0, MAX_PASSES, MAX_PASSES, 0]
        });
        game.applyCommand(0, { type: 'play', card: '6S' });
        expect(game.players[1].rank).toBe(4);
        expect(game.players[2].rank).toBe(3);
        expect(game.turn).toBe(3);
        expect(game.isOver()).toBe(false);
    });

    it('CPU 同士で最後まで進み、全員に違う順位が付く（3人・4人、設定あり・なし）', () => {
        for (const count of [3, 4]) {
            for (const options of [{}, { joker: true }, { tunnel: true }, { joker: true, tunnel: true }]) {
                for (let seed = 1; seed <= 6; seed++) {
                    const game = playToEnd(makeGame(seed, options, count));
                    expect(game.ranking().map(r => r.rank)).toEqual(Array.from({ length: count }, (_, i) => i + 1));
                    // 上がった人の手札は残っていない。場とみんなの手札で、札は1枚ずつ
                    const left = game.players.flatMap(p => p.hand).filter(c => c !== JOKER);
                    expect(new Set([...game.table, ...left]).size).toBe(game.table.length + left.length);
                }
            }
        }
    });
});

describe('ジョーカー', () => {
    const jokerGame = () => {
        const game = makeGame(1, { joker: true });
        setup(game, { hands: [[JOKER, 'KS', '6H'], ['6S', 'QS'], ['2C', '3C'], ['9D', 'TD']], turn: 0 });
        return game;
    };

    it('出せる場所のうち、自分が持っていない札の代わりに出せる', () => {
        const game = jokerGame();
        const { joker } = game.legalFor(0);
        expect(joker).toContain('6S');
        expect(joker).not.toContain('6H');
        expect(legalMoves([JOKER], SEVENS).joker).toEqual([]); // 最後の1枚としては出せない
    });

    it('その札を持っている人が、すぐに出してジョーカーを引き取る', () => {
        const game = jokerGame();
        expect(game.applyCommand(0, { type: 'joker', as: '6S' })).toBe(true);
        expect(game.table).toContain('6S');
        expect(game.players[0].hand).toEqual(sortCards(['KS', '6H']));
        expect(game.players[1].hand).toEqual(['QS', JOKER]);
        expect(game.jokerAt).toBe(1);
        expect(game.turn).toBe(1);
    });

    it('自分の札の場所・出せない場所・ジョーカーなしは断る', () => {
        const game = jokerGame();
        expect(game.applyCommand(0, { type: 'joker', as: '6H' })).toBe(false);
        expect(game.applyCommand(0, { type: 'joker', as: '5S' })).toBe(false);
        expect(game.applyCommand(0, { type: 'joker', as: JOKER })).toBe(false);
        game.applyCommand(0, { type: 'play', card: '6H' });
        setup(game, { hands: [['KS'], ['6S', 'QS'], ['2C', '3C'], ['9D', 'TD']] });
        expect(game.applyCommand(1, { type: 'joker', as: '8S' })).toBe(false);
    });

    it('ジョーカーだけが残ったら出せない。脱落すると、ジョーカーは場から除く', () => {
        const game = makeGame(1, { joker: true });
        setup(game, { hands: [['6S', '5S'], [JOKER], ['6C', '5C'], ['6D', '5D']], turn: 0, passes: [0, MAX_PASSES, 0, 0] });
        game.applyCommand(0, { type: 'play', card: '6S' });
        expect(game.players[1].status).toBe('out');
        expect(game.table).not.toContain(JOKER);
        expect(game.jokerAt).toBe(-1);
    });
});

describe('ビュー', () => {
    it('手札は本人だけ。シードは入れない', () => {
        const game = makeGame(9, { joker: true });
        const view = createGameView(game, 1);
        expect(view.hand).toEqual(game.players[1].hand);
        expect(view.players.every(p => p.hand === undefined)).toBe(true);
        const text = JSON.stringify(view);
        expect(text).not.toContain('seed');
        expect(text).not.toContain('"hands"');
        expect(view.events[0].hand).toEqual(game.events[0].hands[1]);
        const watcher = createGameView(game, null);
        expect(watcher.hand).toEqual([]);
        expect(watcher.events[0].hand).toEqual([]);
    });
});

describe('記録からの再現', () => {
    it('操作の記録から、同じ局面を再現できる', () => {
        for (const options of [{}, { joker: true, tunnel: true }]) {
            const game = playToEnd(makeGame(21, options));
            const saved = JSON.parse(JSON.stringify(game.persist()));
            const again = Game.replay(saved.players, saved.options, saved.commands);
            // CPU かどうかは再現に関係しない（保存のあとで席が CPU に替わっても同じ）
            again.players.forEach((p, i) => { p.isCPU = game.players[i].isCPU; });
            expect(snapshot(again)).toBe(snapshot(game));
        }
    });

    it('途中までの記録からも再現でき、続きを打てる', () => {
        const game = playToEnd(makeGame(22));
        const half = game.commands.slice(0, 20);
        const saved = game.persist();
        const again = Game.replay(saved.players, saved.options, half);
        expect(again.isOver()).toBe(false);
        expect(again.commands).toHaveLength(20);
        expect(again.applyCommand(game.commands[20].playerId, game.commands[20].command)).toBe(true);
    });

    it('再現できない記録は投げる', () => {
        const game = makeGame(23);
        expect(() => Game.replay(players(), game.options, [{ playerId: game.turn, command: { type: 'play', card: 'KS' } }])).toThrow();
    });
});

describe('パスの回数の設定', () => {
    it('項目のない古い保存と知らない値は、3回', () => {
        for (const passes of [undefined, 0, 99, 'x']) expect(makeGame(1, { passes }).options.passes).toBe(MAX_PASSES);
    });

    it.each([1, 5])('%i回まで使えて、次は断る', (limit) => {
        const game = makeGame(1, { passes: limit });
        setup(game, { hands: [['6S', '5S'], ['KC', '2H'], ['6C', '5C'], ['6D', '5D']], turn: 0, passes: [limit - 1, 0, 0, 0] });
        expect(game.legalFor(0).pass).toBe(true);
        expect(game.applyCommand(0, { type: 'pass' })).toBe(true);
        game.turn = 0;
        expect(game.legalFor(0).pass).toBe(false);
        expect(game.applyCommand(0, { type: 'pass' })).toBe(false);
        expect(game.lastError).toBe(`パスは${limit}回までです`);
        expect(game.publicState().rules.maxPasses).toBe(limit);
    });
});

describe('ルールの組み合わせ', () => {
    it('どの組み合わせでも、CPU だけで最後まで進み、記録から再現できる', () => {
        let seed = 0;
        for (const passes of PASS_CHOICES) {
            for (const joker of [false, true]) {
                for (const tunnel of [false, true]) {
                    seed++;
                    const level = ['easy', 'normal', 'strong'][seed % 3];
                    const game = playToEnd(makeGame(seed, { passes, joker, tunnel }, 3 + seed % 2), Array(4).fill(level));
                    expect(game.isOver()).toBe(true);
                    const saved = game.persist();
                    expect(snapshot(Game.replay(saved.players, saved.options, saved.commands))).toBe(snapshot(game));
                }
            }
        }
    });
});

describe('上がるか脱落したあとは、見ているだけ', () => {
    it('遊んでいる間と観戦は false、上がり・脱落は true', () => {
        const state = { players: [{ status: 'play' }, { status: 'done' }, { status: 'out' }] };
        expect([0, 1, 2].map(seat => isResting(state, seat))).toEqual([false, true, true]);
        expect(isResting(state, null)).toBe(false);
    });
});
