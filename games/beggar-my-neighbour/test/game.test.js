import { describe, it, expect } from 'vitest';
import Game, { DECK, MAX_PLAYS, REPEAT_LIMIT, faceValue } from '../public/js/game.js';
import { makeGame, setup, flip, snapshot, players, playOut } from './helpers.js';

describe('配り方と絵札', () => {
    it('2人なら26枚ずつ、3人なら18・17・17枚。52枚で重なりがない（ジョーカーなし）', () => {
        const two = makeGame(3, 2);
        expect(two.players.map(p => p.hand.length)).toEqual([26, 26]);
        const three = makeGame(3, 3);
        expect(three.players.map(p => p.hand.length)).toEqual([18, 17, 17]);
        [two, three].forEach(game => {
            const all = game.players.flatMap(p => p.hand);
            expect(new Set(all).size).toBe(52);
            expect([...all].sort()).toEqual([...DECK].sort());
        });
    });

    it('絵札の枚数は J=1・Q=2・K=3・A=4。ほかの札は0', () => {
        expect(['JS', 'QH', 'KD', 'AC'].map(faceValue)).toEqual([1, 2, 3, 4]);
        expect(['2S', '9H', 'TD'].map(faceValue)).toEqual([0, 0, 0]);
    });

    it('同じシードなら同じ配りと先手、違うシードなら違う配り', () => {
        expect(makeGame(5).players[0].hand).toEqual(makeGame(5).players[0].hand);
        expect(makeGame(5).turn).toBe(makeGame(5).turn);
        expect(makeGame(5).players[0].hand).not.toEqual(makeGame(6).players[0].hand);
    });

    it('人数は2〜3人', () => {
        expect(() => new Game(players(1), {})).toThrow();
        expect(() => new Game(players(4), {})).toThrow();
    });
});

describe('めくる', () => {
    it('数字の札なら、そのまま次の人の番になる。場の札が増える', () => {
        const game = setup(makeGame(), { hands: [['7H', '2S'], ['3D', '4D']] });
        flip(game);
        expect(game.pile).toEqual(['7H']);
        expect(game.turn).toBe(1);
        expect(game.challenge).toBe(null);
        flip(game);
        expect(game.pile).toEqual(['7H', '3D']);
        expect(game.turn).toBe(0);
        expect(game.players.map(p => p.hand.length)).toEqual([1, 1]);
    });

    it('自分の番でない人の操作と、知らない操作は断り、状態を変えない', () => {
        const game = setup(makeGame(), { hands: [['7H', '2S'], ['3D', '4D']] });
        const before = snapshot(game);
        expect(game.applyCommand(1, { type: 'play' })).toBe(false);
        expect(game.lastError).toBe('あなたの番ではありません');
        [[0, { type: 'draw' }], [0, null], [0, 'play'], [5, { type: 'play' }]].forEach(([seat, command]) => {
            expect(game.applyCommand(seat, command), JSON.stringify(command)).toBe(false);
        });
        expect(snapshot(game)).toBe(before);
    });
});

describe('絵札と返す', () => {
    it('絵札が出たら、次の人はその枚数を返す。返し終えたら、絵札を出した人が場を全部取る', () => {
        const game = setup(makeGame(), { hands: [['KS', '2S', '3S'], ['4H', '5H', '6H', '7H']] });
        flip(game);   // K：相手は3枚返す
        expect(game.challenge).toMatchObject({ by: 0, owes: 3, value: 3 });
        expect(game.turn).toBe(1);
        flip(game);   // 4H
        expect(game.challenge.owes).toBe(2);
        expect(game.turn).toBe(1);
        flip(game, 2);   // 5H・6H：返し終えた
        expect(game.challenge).toBe(null);
        expect(game.pile).toEqual([]);
        expect(game.turn).toBe(0);
        // 山の下に、出た順に積む
        expect(game.players[0].hand).toEqual(['2S', '3S', 'KS', '4H', '5H', '6H']);
        expect(game.players[1].hand).toEqual(['7H']);
        expect(game.lastTake).toMatchObject({ seat: 0, count: 4 });
    });

    it('J は1枚、返すと取る', () => {
        const game = setup(makeGame(), { hands: [['JS', '2S'], ['3D', '4D']] });
        flip(game, 2);
        expect(game.players[0].hand).toEqual(['2S', 'JS', '3D']);
        expect(game.turn).toBe(0);
    });

    it('返す途中で絵札を出したら、返す役が交代する（出した絵札の枚数を、次の人が返す）', () => {
        const game = setup(makeGame(), { hands: [['KS', '2S', '3S', '4S', '5S'], ['6H', 'QH', '7H']] });
        flip(game, 2);   // K、6H（あと2枚）
        expect(game.challenge).toMatchObject({ by: 0, owes: 2 });
        flip(game);      // Q：役が交代
        expect(game.challenge).toMatchObject({ by: 1, owes: 2, value: 2 });
        expect(game.turn).toBe(0);
        flip(game, 2);   // 2S・3S：返し終えた
        expect(game.turn).toBe(1);
        expect(game.pile).toEqual([]);
        expect(game.players[1].hand).toEqual(['7H', 'KS', '6H', 'QH', '2S', '3S']);
        expect(game.players[0].hand).toEqual(['4S', '5S']);
    });

    it('絵札を絵札で返してもよい（A で4枚）', () => {
        const game = setup(makeGame(), { hands: [['JS', '2S', '3S', '4S', '5S', '6S'], ['AH', '7H']] });
        flip(game, 2);
        expect(game.challenge).toMatchObject({ by: 1, owes: 4 });
        expect(game.turn).toBe(0);
    });
});

describe('3人', () => {
    it('席の順に出し、絵札は次の席が返す。取った人から始める', () => {
        const game = setup(makeGame(1, 3), { hands: [['5H', '2S', '3S'], ['QH', '4S', '4D'], ['6D', '7D', '8D']], turn: 0 });
        flip(game);
        expect(game.turn).toBe(1);
        flip(game);   // Q：席2が2枚返す
        expect(game.turn).toBe(2);
        expect(game.challenge).toMatchObject({ by: 1, owes: 2 });
        flip(game, 2);
        expect(game.turn).toBe(1);
        expect(game.players[1].hand).toEqual(['4S', '4D', '5H', 'QH', '6D', '7D']);
    });
});

describe('脱落と終わり', () => {
    it('自分の番に手札がない人は負け。残った1人が勝ち、場の札も取る', () => {
        const game = setup(makeGame(), { hands: [['2S'], ['3H', '4H']] });
        flip(game);   // 席0が最後の1枚を出す
        flip(game);   // 席1
        expect(game.isOver()).toBe(true);
        expect(game.reason).toBe('out');
        expect(game.winners).toEqual([1]);
        expect(game.draw).toBe(false);
        expect(game.players[0].out).toBe(true);
        expect(game.players[1].hand).toHaveLength(3);
        expect(game.pile).toEqual([]);
        expect(game.lastOut).toMatchObject({ seat: 0 });
    });

    it('最後の1枚が絵札でも、相手が絵札を出さなければ、場を取って続けられる', () => {
        const game = setup(makeGame(), { hands: [['JS'], ['3H', '4H']] });
        flip(game, 2);
        expect(game.isOver()).toBe(false);
        expect(game.players[0].hand).toEqual(['JS', '3H']);
        expect(game.turn).toBe(0);
    });

    it('返す途中で札がなくなったら、その人は負け。最後の絵札の人が場を取る', () => {
        const game = setup(makeGame(), { hands: [['KS', '2S'], ['3H']] });
        flip(game);   // K：相手は3枚返す
        flip(game);   // 3H（あと2枚）。相手の手札がなくなった
        expect(game.isOver()).toBe(true);
        expect(game.reason).toBe('out');
        expect(game.winners).toEqual([0]);
        expect(game.players[1].out).toBe(true);
        expect(game.players[0].hand).toHaveLength(3);
    });

    it('3人では、1人が脱落しても続く。2人になったら残りで続けて、1人になったら終わる', () => {
        const game = setup(makeGame(1, 3), { hands: [['KS', '2S', '3S'], ['4H'], ['5H', '6H', '7H']], turn: 0 });
        flip(game);   // K：席1が3枚返す
        flip(game);   // 4H（あと2枚）。席1の手札がなくなった
        // 席1は脱落し、席0が場を取る
        expect(game.players[1].out).toBe(true);
        expect(game.isOver()).toBe(false);
        expect(game.turn).toBe(0);
        expect(game.players[0].hand).toEqual(['2S', '3S', 'KS', '4H']);
        flip(game, 2);   // 席0 → 席2（脱落した席1を飛ばす）
        expect(game.turn).toBe(0);
        expect(game.pile).toEqual(['2S', '5H']);
    });

    it('同じ局面が REPEAT_LIMIT 回そろったら引き分け（脱落していない人全員が winners）', () => {
        const hands = [['JS', '2S', '3S'], ['4H', '5H', '6H']];
        const probe = setup(makeGame(), { hands });
        flip(probe, 2);
        const [key] = [...probe.seen.keys()];
        const game = setup(makeGame(), { hands });
        game.seen.set(key, REPEAT_LIMIT - 1);
        flip(game, 2);
        expect(game.isOver()).toBe(true);
        expect(game.reason).toBe('loop');
        expect(game.draw).toBe(true);
        expect(game.winners).toEqual([0, 1]);
    });

    it('MAX_PLAYS 枚に達しても、場に札がある間は続き、場が空になったときに終わる。札の多い人の勝ち', () => {
        const game = setup(makeGame(), { hands: [['JS', '2S', '3S', '4S'], ['3H', '4H', '5H']] });
        game.plays = MAX_PLAYS - 1;
        flip(game);   // J：場に札がある
        expect(game.plays).toBe(MAX_PLAYS);
        expect(game.isOver()).toBe(false);
        flip(game);   // 3H：返し終えて、場が空になった
        expect(game.isOver()).toBe(true);
        expect(game.reason).toBe('limit');
        expect(game.winners).toEqual([0]);
        expect(game.draw).toBe(false);
    });

    it('MAX_PLAYS 枚で、札の枚数が同じなら引き分け', () => {
        const game = setup(makeGame(), { hands: [['2S', '3S', '4S', '5S', '6S', '7S', '8S', '9S'], ['JS', '3H', '4H', '5H']] });
        game.plays = MAX_PLAYS - 1;
        flip(game, 3);   // 2S・J・3S：席1が場を取る
        expect(game.players.map(p => p.hand.length)).toEqual([6, 6]);
        expect(game.reason).toBe('limit');
        expect(game.draw).toBe(true);
        expect(game.winners).toEqual([0, 1]);
    });

    it('終わったあとの操作は断る', () => {
        const game = playOut(makeGame(2));
        expect(game.isOver()).toBe(true);
        expect(game.applyCommand(game.turn, { type: 'play' })).toBe(false);
    });
});

describe('止まらずに終わる', () => {
    it.each([[2], [3]])('%i人：多くのシードで、終わりまで進み、札は52枚のまま', (count) => {
        for (let seed = 1; seed <= 60; seed++) {
            const game = playOut(makeGame(seed, count));
            expect(game.isOver(), `シード ${seed}`).toBe(true);
            const total = game.players.reduce((sum, p) => sum + p.hand.length, 0) + game.pile.length;
            expect(total).toBe(52);
            expect(game.plays).toBeLessThanOrEqual(MAX_PLAYS + 100);
            expect(game.winners.length).toBeGreaterThan(0);
        }
    });
});

describe('記録からの再現', () => {
    it.each([[2], [3]])('操作の記録から、同じ状態に戻る（%i人）', (count) => {
        const game = makeGame(9, count);
        flip(game, 40);
        const copy = Game.replay(game.persist().players, game.persist().options, game.persist().commands);
        expect(snapshot(copy)).toBe(snapshot(game));
    });

    it('終局まで遊んだ記録も再現でき、記録には種類だけが残る', () => {
        const game = playOut(makeGame(4));
        const saved = JSON.parse(JSON.stringify(game.persist()));
        expect(saved.commands[0]).toEqual({ playerId: game.commands[0].playerId, command: { type: 'play' } });
        const copy = Game.replay(saved.players, saved.options, saved.commands);
        expect(snapshot(copy)).toBe(snapshot(game));
        expect(copy.winners).toEqual(game.winners);
    });

    it('食い違う記録は、再現できずに例外になる', () => {
        const game = makeGame(4);
        const { players: p, options } = game.persist();
        const turn = game.turn;
        expect(() => Game.replay(p, options, [{ playerId: (turn + 1) % 2, command: { type: 'play' } }])).toThrow();
    });
});
