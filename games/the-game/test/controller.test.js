// 進行役の保存と再開は共通の検査、待ったはこのゲームの決まり（番を終える前だけ、出した札を戻せる）で確かめる
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createSeededRandom } from 'netplay-kit/server/testing.js';
import { createMemoryStorage } from 'test-kit/resume.js';
import { createMovePicker } from 'test-kit/picker.js';
import { describeController } from '../../../packages/controller-kit/check.js';
import LocalGameController from '../public/js/game-controller.js';
import definition from '../server/src/game-definition.js';

describeController({ Controller: LocalGameController, definition, undo: false });

const json = (value) => JSON.parse(JSON.stringify(value));

describe('待った', () => {
    beforeEach(() => {
        vi.stubGlobal('localStorage', createMemoryStorage());
        vi.useFakeTimers();
    });
    afterEach(() => {
        vi.useRealTimers();
        vi.unstubAllGlobals();
    });

    it('番を終える前だけ、出した札を戻せる', async () => {
        const players = Array.from({ length: 2 }, (_, i) => ({ name: i ? 'CPU' : 'あなた', isCPU: i > 0 }));
        const game = definition.create({ players, random: createSeededRandom(1), settings: {}, options: {} });
        const saved = json(definition.persist(game));
        const controller = new LocalGameController({ ...saved.options, players: saved.players, options: saved.options });
        const picker = createMovePicker({ definition });
        const seat = controller.humanSeat;
        let tried = false;
        for (let i = 0; i < 10 && !tried; i++) {
            controller.scheduleCpu();
            await vi.advanceTimersByTimeAsync(60_000);
            const command = picker.moveFor({ game: json(definition.persist(controller.game)), players: [] }, seat);
            if (!command) continue;
            const before = json(controller.game.commands);
            expect(controller.send(command)).toBe(true);
            if (!controller.canUndo()) continue;
            expect(controller.undo()).toBe(true);
            expect(json(controller.game.commands)).toEqual(before);
            tried = true;
        }
        controller.stop();
        expect(tried).toBe(true);
    });
});
