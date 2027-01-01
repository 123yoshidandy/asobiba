import { describe, it, expect } from 'vitest';
import { CARDS } from '../public/js/card-data.js';
import { cloneGame, runCpuStep } from '../public/js/cpu-player.js';
import { startedGame, arrange } from './helpers.js';

const withAttack = (name, move) => Object.values(CARDS).find(card => card.supported && card.name === name && card.attacks?.some(attack => attack.name === move));
const SNORLAX = Object.values(CARDS).find(card => card.supported && card.name === 'カビゴン').id;

// プレイヤー0がワザを使った直後（プレイヤー1の番）の対局
function afterAttack(name, move, defender) {
    const card = withAttack(name, move);
    const game = startedGame(3);
    game.turn = 3;
    game.current = 0;
    game.players[0].turnsTaken = 2;
    game.canPayCost = () => true;
    arrange(game, 0, { active: card.id, bench: [SNORLAX] });
    arrange(game, 1, { active: defender, bench: [SNORLAX] });
    expect(game.applyCommand(0, { type: 'attack', index: card.attacks.findIndex(attack => attack.name === move) })).toBe(true);
    return game;
}

describe('CPU の先読みの写し', () => {
    it('遅れて効くワザの効果は、先を読むときは写しの盤面で働き、元の盤面は変わらない', () => {
        const game = afterAttack('ヒスイ ゾロアーク', 'はめつののろい', SNORLAX);
        const target = game.players[1].active;
        const sim = cloneGame(game, 1);
        expect(sim.applyCommand(1, { type: 'endTurn' })).toBe(true);
        expect(sim.players[1].active?.id).not.toBe(target.id);
        expect([game.players[1].active, target.damage, game.players[1].discard.length]).toEqual([target, 0, 0]);

        // CPU が番の途中で先を読んでも、元の盤面にはまだ効かない
        const played = afterAttack('ヒスイ ゾロアーク', 'はめつののろい', SNORLAX);
        played.players[1].isCPU = true;
        const aimed = played.players[1].active;
        for (let step = 0; step < 20 && played.current === 1 && played.phase === 'main'; step++) {
            runCpuStep(played, { level: 'normal' });
            if (played.current === 1) expect(aimed.damage).toBe(0);
        }
    });
});
