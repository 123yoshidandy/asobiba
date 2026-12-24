/**
 * 自動の打ち手。長いほど覚え違える（span 個くらいで半分まちがえる）
 */
import { FPS, createGame, step, applyCommand, expectedOrder } from '../public/js/game.js';
import { createRandom } from '../public/js/random.js';

export function play({ span = Infinity, botSeed = 1, ...options }) {
    const state = createGame(options);
    const rand = createRandom(botSeed);
    let wrongAt = -1;
    for (let i = 0; i < FPS * 3600 && state.phase === 'play'; i++) {
        if (state.step === 'input') {
            const order = expectedOrder(state);
            if (state.input === 0) wrongAt = rand() < 1 / (1 + Math.exp((span - order.length) / 1.1)) ? Math.floor(rand() * order.length) : -1;
            const right = order[state.input];
            applyCommand(state, { type: 'tap', panel: state.input === wrongAt ? (right + 1) % state.panels : right });
        } else if (state.step === 'add') applyCommand(state, { type: 'tap', panel: Math.floor(rand() * state.panels) });
        step(state);
    }
    return state;
}
