import { describe, it, expect } from 'vitest';
import { createGame, applyCommand, step, restore, stageWaves, HIT_RADIUS, STAGES, RULES, W } from '../public/js/game.js';
import { play, playThrough } from './helpers.js';

describe('敵の並び', () => {
    it('シードと面から決まる', () => {
        expect(stageWaves(5, 1)).toEqual(stageWaves(5, 1));
        expect(stageWaves(5, 1)).not.toEqual(stageWaves(6, 1));
        expect(stageWaves(5, 1)).not.toEqual(stageWaves(5, 2));
    });
});

describe('操作', () => {
    it('指の動いた分だけ動き、盤の外へは出ない', () => {
        const state = createGame(1);
        const { x, y } = state.player;
        applyCommand(state, { type: 'move', dx: 12, dy: -7 });
        expect(state.player).toMatchObject({ x: x + 12, y: y - 7 });
        applyCommand(state, { type: 'move', dx: 999, dy: 0 });
        expect(state.player.x).toBe(W - 10);
    });

    it('弾は自動で出る', () => {
        const state = createGame(1);
        for (let i = 0; i < 16; i++) step(state);
        expect(state.shots.length).toBeGreaterThan(0);
    });
});

describe('当たり', () => {
    const bulletAt = (dx) => {
        const state = createGame(1);
        state.bullets.push({ x: state.player.x + dx, y: state.player.y, vx: 0, vy: 0, r: 5 });
        step(state);
        return state;
    };

    it('光る点に触れたら機体が減り、直後は当たらない', () => {
        const state = bulletAt(HIT_RADIUS);
        expect(state.player.lives).toBe(RULES.normal.lives - 1);
        expect(state.player.inv).toBeGreaterThan(0);
    });

    it('羽に触れるだけなら当たらない', () => {
        expect(bulletAt(14).player.lives).toBe(RULES.normal.lives);
    });

    it('機体がなくなると終わり', () => {
        const state = createGame(1);
        state.player.lives = 1;
        state.bullets.push({ x: state.player.x, y: state.player.y, vx: 0, vy: 0, r: 5 });
        step(state);
        expect(state.phase).toBe('over');
    });
});

describe('通しで遊ぶ', () => {
    it.each(['easy', 'normal', 'strong'])('%s：3つの面と親玉を越えて、全面突破になる（約3分）', (level) => {
        const { state, events } = playThrough(3, level);
        expect(state.phase).toBe('clear');
        expect(events.filter(e => e === 'boss')).toHaveLength(STAGES);
        expect(state.frame / 60).toBeGreaterThan(140);
        expect(state.frame / 60).toBeLessThan(300);
    });
});

describe('途中の保存', () => {
    it('JSON にして戻すと、同じように続く', () => {
        const state = play(createGame(8), 1500);
        const back = restore(JSON.parse(JSON.stringify(state)));
        expect(back).not.toBeNull();
        play(state, 400);
        play(back, 400);
        expect(back).toEqual(state);
    });

    it('壊れた保存と、終わった回は読まない', () => {
        expect(restore(null)).toBeNull();
        expect(restore({ version: 1 })).toBeNull();
        expect(restore({ ...createGame(1), phase: 'over' })).toBeNull();
    });
});
