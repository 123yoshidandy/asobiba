import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { EXAMPLES } from '../public/js/help-pictures.js';

const rig = (hands) => {
    const game = new Game(hands.map((_, i) => ({ name: `P${i + 1}`, isCPU: true })), { seed: 1 });
    game.hands = hands.map(h => [...h]);
    game.turn = 0;
    game.opening = false;
    return game;
};
const others = ['civilian', 'civilian'];

describe('遊び方の図', () => {
    it('犯人は、手札がそれ1枚のときだけ出せる', () => {
        expect(rig([EXAMPLES.last, others, others]).playable(0, 0)).toBe(true);
        expect(rig([EXAMPLES.early, others, others]).playable(0, 0)).toBe(false);
    });
    it('アリバイがあれば探偵は外れ、番犬は当てる', () => {
        const detective = rig([['detective', 'civilian'], EXAMPLES.hidden, others]);
        expect(detective.applyCommand(0, { type: 'play', index: 0, target: 1 })).toBeTruthy();
        expect(detective.isOver()).toBe(false);
        const dog = rig([['dog', 'civilian'], EXAMPLES.hidden, others]);
        expect(dog.applyCommand(0, { type: 'play', index: 0, target: 1, pick: 0 })).toBeTruthy();
        expect(dog.isOver()).toBe(true);
    });
});
