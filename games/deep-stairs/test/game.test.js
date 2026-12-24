import { describe, it, expect } from 'vitest';
import {
    createGame, applyCommand, restore, findPath, planPath, visibleSet, idx, isFloor, onStairs, roomAt,
    ENEMIES, ITEMS, GEAR, FLOORS, W, H
} from '../public/js/game.js';
import { playOut, openRoom } from './helpers.js';

// 主人公の右に床を作り、敵や道具を好きに置ける部屋にする
const stepRight = { type: 'step', dx: 1, dy: 0 };

describe('迷路', () => {
    it('どの階も、始まりの場所から階段まで行ける', () => {
        for (let seed = 1; seed <= 60; seed++) {
            const state = createGame(seed);
            for (let floor = 1; floor <= FLOORS; floor++) {
                expect(findPath(state.player, state.stairs, (x, y) => isFloor(state, x, y))?.length, `seed ${seed} floor ${floor}`).toBeGreaterThan(0);
                if (floor < FLOORS) {
                    Object.assign(state.player, state.stairs);
                    expect(applyCommand(state, { type: 'descend' }).ok).toBe(true);
                }
            }
        }
    });

    it('種が違えば形が違い、同じなら同じ', () => {
        expect(createGame(5).map).toEqual(createGame(5).map);
        expect(createGame(5).map).not.toEqual(createGame(6).map);
    });

    it('敵は5種と番人、道具は8種、装備は武器と盾がある', () => {
        expect(Object.keys(ENEMIES)).toHaveLength(6);
        expect(Object.keys(ITEMS)).toHaveLength(8);
        expect(new Set(Object.values(GEAR).map(g => g.slot))).toEqual(new Set(['weapon', 'shield']));
    });

    it('見えるのは、部屋の中なら部屋の全部、通路なら周り1マス', () => {
        const state = createGame(3);
        const room = roomAt(state, state.player.x, state.player.y);
        const seen = visibleSet(state);
        for (let i = 0; i < W * H; i++) if (state.rooms[i] === room) expect(seen.has(i)).toBe(true);
        const corridor = state.map.findIndex((v, i) => v === 1 && state.rooms[i] < 0);
        state.player.x = corridor % W;
        state.player.y = Math.floor(corridor / W);
        expect(visibleSet(state).size).toBe(9);
    });
});

describe('1手', () => {
    it('壁へは進めず、記録もしない', () => {
        const state = openRoom();
        state.map[idx(state.player.x + 1, state.player.y)] = 0;
        expect(applyCommand(state, stepRight).ok).toBe(false);
        expect(state.turn).toBe(0);
        expect(state.commands).toHaveLength(0);
    });

    it('となりの敵へ進むと攻撃し、敵も1手動く', () => {
        const state = openRoom();
        const { x, y } = state.player;
        state.enemies.push({ id: 1, kind: 'warden', x: x + 1, y, hp: 75, sleep: 0, tx: -1, ty: -1, beat: 0 });
        applyCommand(state, stepRight);
        expect(state.enemies[0].hp).toBeLessThan(75);
        expect(state.player.hp).toBeLessThan(30);
        expect(state.player.x).toBe(x);
    });

    it('道具：使えないときは減らず、使うと減る', () => {
        const state = openRoom();
        expect(applyCommand(state, { type: 'use', slot: 0 }).ok).toBe(false);
        expect(state.bag).toEqual(['knife', 'heal']);
        const { x, y } = state.player;
        state.enemies.push({ id: 1, kind: 'rat', x: x + 3, y, hp: 7, sleep: 0, tx: -1, ty: -1, beat: 0 });
        expect(applyCommand(state, { type: 'use', slot: 0 }).ok).toBe(true);
        expect(state.enemies).toHaveLength(0);
        expect(state.bag).toEqual(['heal']);
    });

    it('強い装備は拾うと装備し、弱い装備は置いたまま', () => {
        const state = openRoom();
        const { x, y } = state.player;
        state.items.push({ kind: 'sword', x: x + 1, y }, { kind: 'dagger', x: x + 2, y });
        applyCommand(state, stepRight);
        applyCommand(state, stepRight);
        expect(state.player.weapon).toBe('sword');
        expect(state.items.map(i => i.kind)).toEqual(['dagger']);
    });

    it('底の階は、番人を倒すまで箱が開かない', () => {
        const state = openRoom();
        state.floor = FLOORS;
        state.stairs = { x: state.player.x, y: state.player.y };
        state.enemies.push({ id: 1, kind: 'warden', x: 1, y: 1, hp: 75, sleep: 0, tx: -1, ty: -1, beat: 0 });
        expect(onStairs(state)).toBe(true);
        const log = [...state.log];
        expect(applyCommand(state, { type: 'descend' }).ok).toBe(false);
        expect(state.log).toEqual(log);
        state.enemies = [];
        expect(applyCommand(state, { type: 'descend' }).ok).toBe(true);
        expect(state.phase).toBe('clear');
    });

    it('知らない所へは道を引かない', () => {
        const state = createGame(2);
        const hidden = state.map.findIndex((v, i) => v === 1 && !state.explored[i]);
        expect(planPath(state, { x: hidden % W, y: Math.floor(hidden / W) })).toBeNull();
    });
});

describe('通しで遊ぶ', () => {
    it('自動で進めると、どの冒険も終わる（成功もする）', () => {
        const results = [];
        for (let seed = 1; seed <= 20; seed++) results.push(playOut(createGame(seed)).phase);
        expect(results.every(phase => phase !== 'play')).toBe(true);
        expect(results).toContain('clear');
    });
});

describe('途中の保存', () => {
    it('JSON にして戻すと、そのまま続きが遊べる', () => {
        const state = createGame(9);
        for (let i = 0; i < 5; i++) applyCommand(state, { type: 'wait' });
        const back = restore(JSON.parse(JSON.stringify(state)));
        expect(back).toEqual(state);
    });

    it('壊れた保存と、終わった冒険は読まない', () => {
        expect(restore(null)).toBeNull();
        expect(restore({ version: 1 })).toBeNull();
        expect(restore({ ...createGame(1), phase: 'dead' })).toBeNull();
    });
});
