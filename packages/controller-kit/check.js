// 進行役（game-controller.js）の共通の検査。保存→再開・壊れた保存・決着で消える・待った・決着のあとの待った
// 使い方（ゲームの test/resume.test.js）:
//   import { describeController } from '../../../packages/controller-kit/check.js';
//   describeController({ Controller, definition, loadSaved, peekSaved });
// loadSaved を渡さず Controller.loadSaved もなければ、saveData() を画面の側（main.js）が保存する形として確かめる
// そのほかの欄（setup・act・move・seat・maxMoves など）は test-kit/resume.js と同じ
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createSeededRandom } from 'netplay-kit/server/testing.js';
import { describeResume, createMemoryStorage } from 'test-kit/resume.js';
import { describeUndo } from 'test-kit/undo.js';
import { createMovePicker } from 'test-kit/picker.js';

const STEP_MS = 60_000;
const TIMEOUT_MS = 180_000;
const json = (value) => JSON.parse(JSON.stringify(value));

export function describeController({ Controller: Original, definition, loadSaved = null, peekSaved = null, undo = typeof Original.prototype.undo === 'function', setup = null, players = null, ...options }) {
    // 対局の設定は定義から作る。seed などは、設定のいちばん上に置くゲームもある
    const makeSetup = setup ?? (() => {
        const min = definition.minPlayers ?? 2;
        const count = players ?? Math.min(Math.max(2, min), definition.maxPlayers ?? 4);
        const seats = Array.from({ length: count }, (_, i) => ({ name: i ? `CPU${i}` : 'あなた', isCPU: i > 0 }));
        const game = definition.create({ players: seats, random: createSeededRandom(options.seed ?? 1), settings: {}, options: {} });
        const saved = json(definition.persist ? definition.persist(game) : game.persist());
        saved.players.forEach((p, i) => { p.isCPU = i > 0; p.cpuLevel = 'easy'; });
        return { ...saved.options, players: saved.players, options: saved.options, level: 'easy' };
    });
    // 検査が使う名前（humanSeat・game.persist）を、進行役ごとの持ち方に合わせる
    class Controller extends Original {
        constructor(...args) {
            super(...args);
            this.humanSeat ??= this.humanSeats?.[0];
            const { game } = this;
            if (game && !game.persist) Object.defineProperty(game, 'persist', { value: () => definition.persist(game) });
        }

        // canUndo をビューに入れず、進行役の関数で持つゲームもある
        getView() {
            const view = super.getView();
            if (typeof this.canUndo === 'function') view.canUndo = this.canUndo();
            return view;
        }
    }
    const load = loadSaved ?? (Original.loadSaved && (() => Original.loadSaved()));
    const peek = peekSaved ?? (Original.peekSaved && (() => Original.peekSaved()));
    if (load) describeResume({ Controller, definition, loadSaved: load, peekSaved: peek, setup: makeSetup, ...options });
    else describeSaveData({ Controller, definition, setup: makeSetup, ...options });
    if (undo) describeUndo({ Controller, definition, setup: makeSetup, maxMoves: options.maxMoves });
}

// 保存を画面の側がする進行役：saveData() を文字にして戻すと、同じ局面と強さで続けられる
function describeSaveData({ Controller, definition, setup, moves = 6 }) {
    const picker = createMovePicker({ definition });

    describe('保存と再開', () => {
        let controllers;
        beforeEach(() => {
            controllers = [];
            vi.stubGlobal('localStorage', createMemoryStorage());
            vi.useFakeTimers();
        });
        afterEach(() => {
            controllers.forEach(controller => controller.stop());
            vi.useRealTimers();
            vi.unstubAllGlobals();
        });
        const open = (config) => {
            const controller = new Controller(config, { onUpdate: () => {}, onError: () => {} });
            controllers.push(controller);
            return controller;
        };
        const runCpu = async (controller) => {
            controller.scheduleCpu();
            await vi.advanceTimersByTimeAsync(STEP_MS);
        };

        it('saveData() から、同じ局面と強さで再開できる', async () => {
            const controller = open(setup());
            let sent = 0;
            for (let wait = 0; wait < moves * 10 && sent < moves; wait++) {
                await runCpu(controller);
                const saved = json(definition.persist ? definition.persist(controller.game) : controller.game.persist());
                const command = picker.moveFor({ game: saved, players: [] }, controller.humanSeat);
                if (command && controller.send(command) !== false) sent++;
            }
            expect(sent).toBeGreaterThan(0);
            await runCpu(controller);
            controller.stop();
            const data = json(controller.saveData());
            const resumed = open(data);
            expect(json(resumed.saveData())).toEqual(data);
            expect(json(resumed.getView())).toEqual(json(controller.getView()));
        }, TIMEOUT_MS);
    });
}
