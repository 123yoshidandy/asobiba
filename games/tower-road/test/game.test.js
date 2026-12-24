import { describe, it, expect } from 'vitest';
import {
    applyCommand, createGame, restore, step, sellValue, towerAt, waveSummary,
    DIFFICULTIES, TOWERS, TOWER_KINDS, WAVE_COUNT, HP_SCALE
} from '../public/js/game.js';
import { MAPS, COLS, ROWS, isRoad, pathOf } from '../public/js/maps.js';
import { autoPlay, runWave } from './helpers.js';

const build = (state, x, y, kind) => applyCommand(state, { type: 'build', x, y, kind });

describe('面', () => {
    it('5 つあり、道はまっすぐな区間だけで、盤の外から外へ抜ける', () => {
        expect(MAPS.length).toBe(5);
        for (const { id, points } of MAPS) {
            for (let i = 1; i < points.length; i++) {
                expect(points[i][0] === points[i - 1][0] || points[i][1] === points[i - 1][1]).toBe(true);
            }
            for (const [x, y] of [points[0], points[points.length - 1]]) {
                expect(x < 0 || y < 0 || x >= COLS || y >= ROWS).toBe(true);
            }
            expect(pathOf(id).length).toBeGreaterThan(10);
        }
    });
});

describe('塔', () => {
    it('道・盤の外・塔の上・お金が足りないときは建てられず、状態は変わらない', () => {
        const state = createGame('wind', 'normal');
        const before = JSON.stringify({ ...state, lastError: null });
        expect(isRoad('wind', 0, 1)).toBe(true);
        expect(build(state, 0, 1, 'rapid')).toBe(false);
        expect(build(state, 8, 0, 'rapid')).toBe(false);
        expect(build(state, 0, 0, 'toString')).toBe(false);
        expect(JSON.stringify({ ...state, lastError: null })).toBe(before);
        expect(build(state, 0, 0, 'far')).toBe(true);
        expect(build(state, 0, 0, 'rapid')).toBe(false);
        expect(build(state, 1, 0, 'far')).toBe(true);
        expect(build(state, 2, 0, 'rapid')).toBe(false);
        expect(state.lastError).toBe('お金が足りません');
    });

    it('2 回まで強くでき、売ると 70% が戻る', () => {
        const state = createGame('wind', 'normal');
        state.gold = 1000;
        build(state, 0, 0, 'rapid');
        const up = () => applyCommand(state, { type: 'upgrade', x: 0, y: 0 });
        expect([up(), up(), up()]).toEqual([true, true, false]);
        const tower = towerAt(state, 0, 0);
        const spent = TOWERS.rapid.cost + TOWERS.rapid.up[0] + TOWERS.rapid.up[1];
        expect(tower.spent).toBe(spent);
        expect(sellValue(tower)).toBe(Math.floor(spent * 0.7));
        const gold = state.gold;
        applyCommand(state, { type: 'sell', x: 0, y: 0 });
        expect(state.gold).toBe(gold + Math.floor(spent * 0.7));
        expect(state.towers).toEqual([]);
    });

    it.each(TOWER_KINDS)('%s は敵に届けば傷をつける', (kind) => {
        const state = createGame('wind', 'normal');
        build(state, 1, 0, kind);
        applyCommand(state, { type: 'start' });
        let hurt = false;
        for (let i = 0; i < 600 && !hurt; i++) {
            step(state, (e) => { if (e.type === 'shot') hurt = true; });
        }
        expect(hurt).toBe(true);
    });
});

describe('波', () => {
    it('10 波あり、次の波の中身が先に分かる', () => {
        expect(WAVE_COUNT).toBe(10);
        expect(HP_SCALE.length).toBe(WAVE_COUNT);
        for (let i = 0; i < WAVE_COUNT; i++) expect(waveSummary(i).length).toBeGreaterThan(0);
        expect(waveSummary(WAVE_COUNT)).toEqual([]);
    });

    it('準備の間は時間が進まない', () => {
        const state = createGame();
        step(state);
        expect(state.tick).toBe(0);
    });

    it('塔がないと、通されて負ける', () => {
        const state = createGame('short', 'normal');
        while (state.phase === 'build') runWave(state);
        expect(state.phase).toBe('lost');
        expect(state.lives).toBe(0);
    });
});

describe('難しさ', () => {
    it.each(MAPS.map((m) => m.id))('%s：ふつうまでは、見渡しのよい所に建て続ければ守りきれる', (map) => {
        expect(autoPlay(map, 'easy').phase).toBe('won');
        expect(autoPlay(map, 'normal').phase).toBe('won');
    });

    it('こおり花だけでは守れない', () => {
        for (const level of DIFFICULTIES) expect(autoPlay('wind', level, ['slow']).phase).toBe('lost');
    });
});

describe('保存', () => {
    it('途中の状態を読み戻せる。壊れた保存・終わった保存は読まない', () => {
        const state = createGame('cross', 'hard');
        build(state, 0, 0, 'rapid');
        applyCommand(state, { type: 'start' });
        for (let i = 0; i < 100; i++) step(state);
        const back = restore(JSON.parse(JSON.stringify(state)));
        expect(back).toEqual(state);
        expect(restore(null)).toBeNull();
        expect(restore({ ...state, map: 'none' })).toBeNull();
        expect(restore({ ...state, phase: 'won' })).toBeNull();
        expect(restore({ ...state, towers: [{ kind: 'x', x: 0, y: 0, lv: 1 }] })).toBeNull();
    });
});
