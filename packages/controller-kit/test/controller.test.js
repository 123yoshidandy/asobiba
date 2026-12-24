// 本体の検査。本体はゲームの js（./motion/ など）と一緒に動くので、写した先のゲームで確かめる
import fs from 'node:fs';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createSeededRandom } from 'netplay-kit/server/testing.js';
import { createMemoryStorage } from 'test-kit/resume.js';
import { describeController } from '../check.js';
import Teeko, { loadSavedGame as loadTeeko, peekSavedGame as peekTeeko } from '../../../games/teeko/public/js/game-controller.js';
import teeko from '../../../games/teeko/server/src/game-definition.js';
import Amazons from '../../../games/amazons/public/js/game-controller.js';
import Treasure, { loadSavedGame as loadTreasure, peekSavedGame as peekTreasure } from '../../../games/deep-treasure/public/js/game-controller.js';
import treasure from '../../../games/deep-treasure/server/src/game-definition.js';

// 2人用の盤（待ったは番ごと）と、人1人と CPU の卓
describeController({ Controller: Teeko, definition: teeko, loadSaved: loadTeeko, peekSaved: peekTeeko });
describeController({ Controller: Treasure, definition: treasure, loadSaved: loadTreasure, peekSaved: peekTreasure });

const GAMES = new URL('../../../games/', import.meta.url);
const copiedGames = fs.readdirSync(GAMES).filter(name => fs.existsSync(new URL(`${name}/controller-kit.lock.json`, GAMES)));

const setupOf = (definition, cpu) => {
    const players = cpu.map((isCPU, i) => ({ name: `P${i}`, isCPU, cpuLevel: isCPU ? 'easy' : null }));
    const game = definition.create({ players, random: createSeededRandom(1), options: {} });
    const { options } = JSON.parse(JSON.stringify(game.persist()));
    return { players, options, level: 'easy' };
};

describe('進行役の本体', () => {
    let storage;
    beforeEach(() => {
        storage = createMemoryStorage();
        vi.stubGlobal('localStorage', storage);
        vi.useFakeTimers();
    });
    afterEach(() => {
        vi.useRealTimers();
        vi.unstubAllGlobals();
    });

    it('CPU は間を置いて打ち、2人で1台のときは打たない', async () => {
        const solo = new Teeko(setupOf(teeko, [true, false]));
        solo.scheduleCpu();
        expect(solo.game.commands).toHaveLength(0);
        await vi.advanceTimersByTimeAsync(10000);
        expect(solo.game.commands).toHaveLength(1);
        solo.stop();

        const pair = new Teeko(setupOf(teeko, [false, false]));
        pair.scheduleCpu();
        await vi.advanceTimersByTimeAsync(10000);
        expect(pair.game.commands).toHaveLength(0);
        expect(pair.getView().you).toBe(pair.game.current);
        pair.stop();
    });

    it('待ったの戻し方：番ごとと、手ごと', () => {
        const commands = [0, 1, 0, 0].map(playerId => ({ playerId }));
        const lengthOf = (Controller) => {
            const controller = new Controller(setupOf(teeko, [false, true]));
            controller.game = { commands };
            controller.humanSeats = [0];
            const length = controller.undoLength();
            controller.stop();
            return length;
        };
        expect(lengthOf(Teeko)).toBe(2);
        expect(Amazons.prototype.undoLength.call({ game: { commands }, humanSeats: [0] })).toBe(3);
    });

    it('どのゲームも、自分の名前で保存して読み込める', async () => {
        expect(copiedGames.length).toBeGreaterThan(0);
        for (const name of copiedGames) {
            storage.clear();
            const module = await import(`../../../games/${name}/public/js/game-controller.js`);
            const { default: definition } = await import(`../../../games/${name}/server/src/game-definition.js`);
            const players = definition.minPlayers ?? 2;
            const controller = new module.default(setupOf(definition, Array.from({ length: players }, (_, i) => i > 0)));
            expect([...storage.map.keys()], name).toEqual([`${name}.save`]);
            expect(module.peekSavedGame(), name).not.toBeNull();
            expect(module.loadSavedGame(), name).not.toBeNull();
            module.clearSavedGame();
            expect(module.peekSavedGame(), name).toBeNull();
            controller.stop();
        }
    });
});
