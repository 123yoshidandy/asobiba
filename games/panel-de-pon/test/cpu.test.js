import { describe, it, expect } from 'vitest';
import { gameState, resetGame, updateGame, loadRows, getSnapshot } from '../public/js/game.js';
// gameState は withGame で切り替わる（ここでは切り替えないので、いつも同じ状態を指す）
import { createCpu, CPU_LEVELS } from '../public/js/cpu.js';
import { getChoice, loadSettings, normalizeLevel, SETTING_OPTIONS } from '../public/js/settings.js';
import { createCpuMatch } from '../public/js/cpu-match.js';
import { playMatch } from '../scripts/cpu-match.mjs';
import { WIDTH, HEIGHT } from '../public/js/constants.js';

const PRACTICE = { difficulty: 'easy', sound: 'off', bgm: 'off' };
const bottomRow = () => getSnapshot().cells.slice((HEIGHT - 1) * WIDTH);

// CPU に frames フレーム打たせ、送った操作を返す（events に、その間の出来事を入れる）
function runCpu(cpu, frames, events = []) {
    const actions = [];
    for (let i = 0; i < frames; ++i) {
        const input = cpu.step(gameState);
        actions.push(...input.actions);
        updateGame(input);
        events.push(...gameState.events);
    }
    return actions;
}

describe('CPU', () => {
    it('入れ替えで消せる手を見つけ、人と同じ操作（つかむ・ドラッグ・離す）で消す', () => {
        resetGame(PRACTICE);
        loadRows(['001034']);
        gameState.raiseTime = 1e9;
        const events = [];
        const actions = runCpu(createCpu({ seed: 1, level: 'normal' }), 200, events);
        expect(actions.slice(0, 3).map(action => action.type)).toEqual(['touch', 'drag', 'release']);
        expect(events.filter(event => event.type === 'pop')).toHaveLength(3);
    });

    it('消せる手がなく盤面が低いと、せり上げる（つよい）', () => {
        resetGame(PRACTICE);
        loadRows(['012012']);
        gameState.raiseTime = 600;
        runCpu(createCpu({ seed: 1, level: 'strong' }), 200);
        expect(bottomRow()).not.toBe('012012');
    });

    it('人が操作できる速さで打つ（ふつうで1秒に1手まで）', () => {
        resetGame({ ...PRACTICE, difficulty: 'normal' }, { mode: 'versus', seed: 7 });
        const touches = runCpu(createCpu({ seed: 7, level: 'normal' }), 60 * 60).filter(action => action.type === 'touch');
        expect(touches.length).toBeGreaterThan(10);
        expect(touches.length).toBeLessThanOrEqual(60);
    });

    it('同じシードなら、同じ試合になる', () => {
        const a = playMatch({ seed: 42, difficulty: 'strong' });
        const b = playMatch({ seed: 42, difficulty: 'strong' });
        expect(a.timeout).toBeUndefined();
        expect(b).toEqual(a);
    });

    it('CPU 同士の試合は、どのシードでも決着する', () => {
        for (const difficulty of ['normal', 'strong']) {
            for (let seed = 1; seed <= 8; ++seed) {
                expect(playMatch({ seed, difficulty }).loser).not.toBeNull();
            }
        }
    });
});

describe('CPU の強さ（やさしい・ふつう・つよい）', () => {
    it('難易度は3つだけ。旧い id（practice・hard）は、今の3段階に読み替える', () => {
        expect(SETTING_OPTIONS[0].choices.map(c => c.label)).toEqual(['やさしい', 'ふつう', 'つよい']);
        expect(Object.keys(CPU_LEVELS)).toEqual(['easy', 'normal', 'strong']);
        expect(['practice', 'hard', 'expert', 'strong'].map(normalizeLevel)).toEqual(['easy', 'strong', 'strong', 'strong']);
        expect(['easy', 'normal', null, undefined, 'xyz', 'toString'].map(normalizeLevel)).toEqual(['easy', 'normal', 'normal', 'normal', 'normal', 'normal']);
        // 旧い id の設定でも、同じ難易度（せり上がりの速さ・色数・CPU）が選ばれる
        expect(getChoice({ difficulty: 'practice' }, 'difficulty')).toBe(getChoice({ difficulty: 'easy' }, 'difficulty'));
        expect(getChoice({ difficulty: 'hard' }, 'difficulty')).toBe(getChoice({ difficulty: 'strong' }, 'difficulty'));
    });

    it('保存した設定を読むとき、旧い難易度の id を読み替える（せり上がりの速さ・色数は変わらない）', () => {
        const store = new Map();
        globalThis.localStorage = { getItem: key => store.get(key) ?? null, setItem: (key, value) => store.set(key, value) };
        try {
            store.set('panel-de-pon-settings', JSON.stringify({ difficulty: 'practice', sound: 'on', bgm: 'on' }));
            expect(loadSettings().difficulty).toBe('easy');
            store.set('panel-de-pon-settings', JSON.stringify({ difficulty: 'hard', sound: 'on', bgm: 'on' }));
            expect(loadSettings().difficulty).toBe('strong');
            expect(getChoice(loadSettings(), 'difficulty')).toMatchObject({ raiseTime: 360, colorCount: 6 });
            expect(SETTING_OPTIONS[0].choices.map(c => [c.raiseTime, c.colorCount])).toEqual([[900, 5], [600, 5], [360, 6]]);
        } finally {
            delete globalThis.localStorage;
        }
    });

    it('やさしいは、ほとんど消せるかどうかを見ずに動かす（消せる手があっても、消さないことが多い）', () => {
        // 横に同じ色が2つ並び、隣に3つ目がある盤面。消せる手がいつもある局面で、手を何回選ばせるか
        const cleared = (level) => {
            let pops = 0;
            for (let seed = 1; seed <= 12; ++seed) {
                resetGame(PRACTICE);
                loadRows(['001034']);
                gameState.raiseTime = 1e9;
                const events = [];
                runCpu(createCpu({ seed, level }), 200, events);
                pops += events.filter(event => event.type === 'pop').length;
            }
            return pops;
        };
        expect(cleared('normal')).toBeGreaterThan(cleared('easy') * 2);
    });

    // フレームごとに進める対戦で、時計は使わない。同じシードなら同じ試合になる（マシンの速さによらない）
    // 難易度（せり上がりの速さ・色数）は2つの盤で同じなので、a と b の対戦は、難易度を b にした試合と a にした試合の両方で数える
    const score = (a, b, games = 15) => {
        let win = 0;
        for (let seed = 1; seed <= games; ++seed) {
            if (playMatch({ seed, difficulty: b, playerLevel: a }).loser === 'cpu') win++;
            if (playMatch({ seed: seed + 1000, difficulty: a, playerLevel: b }).loser === 'player') win++;
        }
        return win / (games * 2);
    };

    it('やさしい < ふつう < つよい：強い CPU のほうが勝ち越す（CPU どうしの対戦、席を替えて）', () => {
        expect(score('normal', 'easy')).toBeGreaterThan(0.6);
        expect(score('strong', 'normal')).toBeGreaterThan(0.6);
    });
});

describe('CPU 対戦の進行', () => {
    it('自分と CPU は同じ盤面で始まり、自分の同時消しが CPU への予告に届く', () => {
        const match = createCpuMatch({ settings: PRACTICE, seed: 3 });
        const colors = (state) => state.grid.map(row => row.map(item => item?.color ?? null));
        expect(colors(match.player)).toEqual(colors(match.cpu));
        expect(match.cpuSnapshot().cells).toHaveLength(WIDTH * HEIGHT);

        // 自分の盤面の一番下の段に、同じ色を4つ並べる（同時消しで、幅3のお邪魔ブロックを送る）
        // 色は、上の段と右隣にないものにする（ほかと一緒に消えて、数が変わらないように）
        const bottom = match.player.grid[HEIGHT - 1];
        const nearby = [...match.player.grid[HEIGHT - 2].slice(0, 4), bottom[4]].map(panel => panel.color);
        const color = [0, 1, 2, 3, 4].find(c => !nearby.includes(c));
        for (let x = 0; x < 4; ++x) bottom[x].color = color;
        match.step({ raise: false, flatten: false, actions: [] });
        expect(match.cpu.incoming).toEqual([{ width: 3, height: 1, wait: 0 }]);
    });
});
