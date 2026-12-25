import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import Game, { normalizeTeam } from '../public/js/game.js';
import { GYMS, PROGRESS_KEY, gymById, nextGym, starsOf, starCount, loadProgress, recordGym, isOpen } from '../public/js/gym.js';
import { listHtml, foeHtml } from '../public/js/gym-view.js';
import { MAPS2, SPECIES_IDS } from '../public/js/data.js';
import { chooseCommand } from '../public/js/cpu-player.js';
import { defaultTeam } from '../public/js/team.js';
import LocalGameController, { loadSavedGame, clearSavedGame } from '../public/js/game-controller.js';

let store;
beforeEach(() => {
    store = new Map();
    globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
});
afterEach(() => { delete globalThis.localStorage; });

const win = (left) => ({ winner: 0, left: [left, 0] });

describe('ジムめぐり', () => {
    it('ジム8人・四天王4人・チャンピオン。手持ちは版3で正しく、持ち物が重ならない', () => {
        expect(GYMS).toHaveLength(13);
        expect(new Set(GYMS.map(g => g.id)).size).toBe(13);
        for (const g of GYMS) {
            expect(normalizeTeam(g.team, 3), g.id).toBeTruthy();
            expect(g.team.every(t => SPECIES_IDS.includes(t.id))).toBe(true);
            expect(MAPS2[g.map], g.id).toBeTruthy();
            expect(['normal', 'strong']).toContain(g.level);
            expect(g.name.length).toBeLessThan(13);
        }
    });

    it('勝つと次が開く。星は足し合わせて残る', () => {
        expect(isOpen('g1')).toBe(true);
        expect(isOpen('g2')).toBe(false);
        expect(recordGym('g1', { winner: 1, left: [0, 3] }, 5)).toBe(0);
        expect(isOpen('g2')).toBe(false);
        expect(recordGym('g1', win(1), 99)).toBe(1);
        expect(isOpen('g2')).toBe(true);
        recordGym('g1', win(6), 99);
        recordGym('g1', win(1), 1);
        expect(loadProgress().g1).toBe(7);
        expect(starCount(7)).toBe(3);
        expect(starsOf(gymById('g1'), { winner: null, left: [6, 6] }, 1)).toBe(0);
        expect(nextGym('g1').id).toBe('g2');
        expect(nextGym('champion')).toBe(null);
    });

    it('壊れた保存でも開ける', () => {
        for (const broken of ['{', 'null', '[]', '"x"', '{"g1":"3","g2":99,"g3":-1,"zz":1}']) {
            store.set(PROGRESS_KEY, broken);
            expect(loadProgress(), broken).toEqual({});
            expect(listHtml(loadProgress())).toContain('未開放');
        }
        for (const g of GYMS) expect(foeHtml(g.id, {})).toContain(g.quote);
    });

    it('相手の手持ちは決まったもので、途中の保存から同じ相手の対戦に戻れる', () => {
        const g = gymById('g1');
        const controller = new LocalGameController({
            players: [{ name: 'あなた' }, { name: g.name, isCPU: true }],
            options: { seed: 5, first: 0, level: g.level, rules: 3, map: g.map, gym: g.id },
            team: defaultTeam(),
            foeTeam: g.team
        });
        controller.stop();
        expect(controller.gym).toBe('g1');
        expect(controller.getView().sides[1].units.map(u => u.id)).toEqual(g.team.map(t => t.id));
        const saved = loadSavedGame();
        expect(saved.options.gym).toBe('g1');
        const resumed = new LocalGameController(saved);
        resumed.stop();
        expect(resumed.getView().sides[1].units.map(u => u.id)).toEqual(g.team.map(t => t.id));
        clearSavedGame();
    });

    it.each(GYMS.map(g => g.id))('%s との対戦は最後まで進む', (id) => {
        const g = gymById(id);
        const game = new Game([{ name: 'A' }, { name: 'B', isCPU: true }], { seed: 11, first: 0, rules: 3, map: g.map, level: g.level, gym: id });
        expect(game.applyCommand(0, { type: 'team', team: defaultTeam() })).toBe(true);
        expect(game.applyCommand(1, { type: 'team', team: g.team })).toBe(true);
        let steps = 0;
        while (!game.isOver() && steps++ < 2000) {
            const seat = game.actors()[0];
            expect(game.applyCommand(seat, chooseCommand(game, seat, seat === 0 ? 'strong' : g.level)), game.lastError).toBe(true);
        }
        expect(game.isOver()).toBe(true);
    });
});
