import { describe, it, expect } from 'vitest';
import Game, { CARDS, REQUIRED, HAND_SIZE, buildDeck } from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep } from '../public/js/cpu-player.js';
import { createRandom } from '../public/js/random.js';

const players = (n) => Array.from({ length: n }, (_, i) => ({ name: `P${i + 1}`, isCPU: true }));
const autoPlay = (game, level = 'normal') => {
    for (let i = 0; i < 300 && !game.isOver(); i++) expect(runCpuStep(game, game.actors()[0], level), game.lastError).toBe(true);
    return game;
};
// 席0の番にして、手札を決める
const rig = (hands) => {
    const game = new Game(players(hands.length), { seed: 1 });
    game.hands = hands.map(h => [...h]);
    game.turn = 0;
    game.opening = false;
    return game;
};

describe('札の組', () => {
    it('32枚で、人数の4倍を配り、必ず入る札がそろう', () => {
        expect(Object.values(CARDS).reduce((sum, c) => sum + c.count, 0)).toBe(32);
        for (let n = 3; n <= 8; n++) {
            const deck = buildDeck(n, createRandom(n));
            expect(deck.length).toBe(n * HAND_SIZE);
            const count = (id) => deck.filter(c => c === id).length;
            expect(count('first')).toBe(1);
            expect(count('culprit')).toBe(1);
            Object.entries(REQUIRED[n]).forEach(([id, min]) => expect(count(id)).toBeGreaterThanOrEqual(min));
            Object.keys(CARDS).forEach(id => expect(count(id)).toBeLessThanOrEqual(CARDS[id].count));
        }
    });
});

describe('札の効果', () => {
    it('通報者の持ち主が最初に出す', () => {
        const game = new Game(players(4), { seed: 3 });
        expect(game.hands[game.turn]).toContain('first');
        expect(game.applyCommand(game.turn, { type: 'play', index: game.hands[game.turn].findIndex(c => c !== 'first') })).toBe(false);
    });

    it('犯人は最後の1枚で出せて、共犯と一緒に勝つ', () => {
        const game = rig([['culprit', 'civilian'], ['civilian'], ['civilian']]);
        expect(game.applyCommand(0, { type: 'play', index: 0 })).toBe(false);
        game.hands[0] = ['culprit'];
        game.accomplices = [2];
        expect(game.applyCommand(0, { type: 'play', index: 0 })).toBe(true);
        expect(game.winners).toEqual([0, 2]);
    });

    it('探偵は、アリバイがあると当たらない', () => {
        const game = rig([['detective', 'civilian', 'civilian'], ['culprit', 'alibi'], ['civilian']]);
        expect(game.applyCommand(0, { type: 'play', index: 0, target: 1 })).toBe(true);
        expect(game.isOver()).toBe(false);
        const caught = rig([['detective', 'civilian', 'civilian'], ['culprit'], ['civilian']]);
        caught.applyCommand(0, { type: 'play', index: 0, target: 1 });
        expect(caught.result).toEqual({ reason: 'detective', actor: 0, culprit: 1 });
    });

    it('番犬は、アリバイがあってもめくれば勝ち', () => {
        const game = rig([['dog', 'civilian'], ['alibi', 'culprit'], ['civilian']]);
        expect(game.applyCommand(0, { type: 'play', index: 0, target: 1, pick: 1 })).toBe(true);
        expect(game.winners).toEqual([0]);
    });

    it('交換は、2人がそろうまで選んだ札を明かさない', () => {
        const game = rig([['trade', 'culprit'], ['alibi'], ['civilian']]);
        game.applyCommand(0, { type: 'play', index: 0, target: 1 });
        expect(game.applyCommand(0, { type: 'give', index: 0 })).toBe(true);
        expect(createGameView(game, 2).pending).toEqual({ type: 'trade', actor: 0, target: 1, waiting: [0, 1], done: [0] });
        expect(game.applyCommand(1, { type: 'give', index: 0 })).toBe(true);
        expect(game.hands[0]).toEqual(['alibi']);
        expect(game.hands[1]).toEqual(['culprit']);
        expect(createGameView(game, 2).events.every(e => e.mine === null)).toBe(true);
        expect(createGameView(game, 0).events.at(-1).mine).toEqual({ gave: 'culprit', to: 1, got: 'alibi', from: 1 });
    });

    it('目撃と夜回りの中身は、使った本人にだけ出る', () => {
        const game = rig([['witness', 'civilian'], ['culprit', 'alibi'], ['patrol']]);
        game.applyCommand(0, { type: 'play', index: 0, target: 1 });
        expect(createGameView(game, 0).events.at(-1).mine.cards).toEqual(['culprit', 'alibi']);
        expect(createGameView(game, 2).events.at(-1).mine).toBe(null);
        expect(JSON.stringify(createGameView(game, 2))).not.toContain('"culprit"');
    });
});

describe('進行', () => {
    it.each([3, 4, 5, 6, 7, 8])('%i人の CPU だけの対局が、どの強さでも終わる', (n) => {
        for (const level of ['easy', 'normal', 'strong']) {
            for (let seed = 1; seed <= 10; seed++) expect(autoPlay(new Game(players(n), { seed }), level).isOver()).toBe(true);
        }
    });

    it('ほかの人の手札とシードはビューに入らず、終わったら全員の手札を見せる', () => {
        const game = new Game(players(4), { seed: 5 });
        const view = createGameView(game, 0);
        expect(view.hand).toEqual(game.hands[0]);
        expect(view.reveal).toBe(null);
        expect(JSON.stringify(view)).not.toContain('seed');
        expect(createGameView(autoPlay(game), 0).reveal).toEqual(game.hands);
    });

    it('記録からの再現', () => {
        const game = autoPlay(new Game(players(5), { seed: 11 }));
        const saved = JSON.parse(JSON.stringify(game.persist()));
        const again = Game.replay(saved.players, saved.options, saved.commands);
        expect(again.hands).toEqual(game.hands);
        expect(again.winners).toEqual(game.winners);
    });
});
