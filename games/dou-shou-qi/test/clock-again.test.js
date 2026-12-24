import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { withClockUI } from '../public/js/clock-ui.js';
import { FISCHER_PRESETS } from '../public/js/clock-kit.js';

const [first, second] = Object.keys(FISCHER_PRESETS).filter(id => FISCHER_PRESETS[id].clock);

// 画面を作る所は通さず、対局の始め方だけを見る
class Base {
    startGame(setup) { this.setup = setup; }
    newGame() { this.startGame({ players: [], options: { startedAt: 1 } }); }
    playAgain() { this.newGame(); }
}
const makeUI = () => Object.create(withClockUI(Base, { game: 'demo' }).prototype);

describe('「もう一度」の持ち時間', () => {
    let store;
    const pick = (id) => { store['demo.clock'] = JSON.stringify(id); };
    beforeEach(() => {
        store = {};
        vi.stubGlobal('localStorage', {
            getItem: (key) => store[key] ?? null,
            setItem: (key, value) => { store[key] = String(value); },
            removeItem: (key) => { delete store[key]; }
        });
    });
    afterEach(() => vi.unstubAllGlobals());

    it('始めたときの持ち時間で始め、タイトルの選びは変えない', () => {
        const ui = makeUI();
        pick(first);
        ui.newGame();
        pick(second);
        ui.playAgain();
        expect(ui.setup.options.clock).toEqual(FISCHER_PRESETS[first].clock);
        expect(JSON.parse(store['demo.clock'])).toBe(second);
        ui.newGame();
        expect(ui.setup.options.clock).toEqual(FISCHER_PRESETS[second].clock);
    });

    it('持ち時間なしで始めた対局は、なしで始める', () => {
        const ui = makeUI();
        pick('none');
        ui.newGame();
        pick(first);
        ui.playAgain();
        expect(ui.setup.options).toEqual({ startedAt: 1 });
    });

    it('控えがない・壊れているときは、タイトルの選びで始める', () => {
        const ui = makeUI();
        pick(first);
        ui.playAgain();
        expect(ui.setup.options.clock).toEqual(FISCHER_PRESETS[first].clock);
        store['demo.clock.start'] = '{';
        ui.playAgain();
        expect(ui.setup.options.clock).toEqual(FISCHER_PRESETS[first].clock);
    });

    it('「続きから」の対局は、保存した持ち時間のまま', () => {
        const ui = makeUI();
        pick(first);
        const saved = { players: [], options: { clock: { initial: 1 } }, commands: [] };
        ui.startGame(saved);
        expect(ui.setup).toBe(saved);
        expect(store['demo.clock.start']).toBeUndefined();
    });
});
