import { describe, it, expect } from 'vitest';
import * as g from '../public/js/game.js';

const shoot = (state, aim) => {
    const ok = g.applyCommand(state, { type: 'shoot', aim });
    g.runShot(state);
    return ok;
};

// 面ごとの、クリアできる撃ち方。面の作り方か玉の動きを変えたら、bot.js の playStage で作り直す
const ANSWERS = {
    easy: [[28,-25],[-152,-93],[109,-167],[-51,-164],[-104,-162,-148],[8,-88,-169],[-158,-86],[-155,-50,-148],[-56,-27,-100],[123,-142],[53,70],[-165,-149]],
    normal: [[-161,51],[-67,89],[49,-138,-165],[53,-167],[87,-144,-93],[127,-10,-107],[65,-169],[-93,93,-167],[106,-110,-97],[-159,40,-160],[-169,115,-157],[44,-136,-168]],
    strong: [[74,-49,-168],[24,77,-156],[79,-155,-162],[77,-92,-166],[-28,37,-122],[9,-55,-66],[-111,163,-157],[-159,-45,-163],[152,-150,-168],[67,150,-29,-170],[55,57,-166],[-21,-133,-98,-161]]
};

describe('面', () => {
    it.each(g.LEVELS)('%s は、どの面も持ち玉で的をすべて消せる', (level) => {
        expect(ANSWERS[level]).toHaveLength(g.STAGES);
        ANSWERS[level].forEach((shots, i) => {
            const state = g.createGame(i + 1, level);
            for (const aim of shots) expect(shoot(state, aim)).toBe(true);
            expect(state.phase, `${i + 1} 面`).toBe('clear');
            expect(g.targetsLeft(state)).toBe(0);
        });
    });

    it('seed が決まっているので、同じ面は同じ並び。難しいほど、玉が少なく的が多い', () => {
        expect(g.makeBoard('normal', 3)).toEqual(g.makeBoard('normal', 3));
        const [easy, normal, strong] = g.LEVELS.map(level => g.createGame(1, level));
        expect(easy.balls).toBeGreaterThan(normal.balls);
        expect(normal.balls).toBeGreaterThan(strong.balls);
        expect(g.targetsLeft(strong)).toBeGreaterThan(g.targetsLeft(easy));
    });

    it('どの向きに撃っても、打ち切りより前に玉が下へ抜ける', () => {
        for (let stage = 1; stage <= g.STAGES; stage++) {
            for (let aim = -g.AIM_MAX; aim <= g.AIM_MAX; aim += 5) {
                const state = g.createGame(stage, 'strong');
                shoot(state, aim);
                expect(state.ball).toBeNull();
                expect(state.flight).toBeLessThan(g.MAX_FLIGHT);
            }
        }
    });
});

describe('操作', () => {
    it('範囲の外の向きは断り、玉が飛んでいる間は次を撃てない', () => {
        const state = g.createGame(1);
        expect(g.applyCommand(state, { type: 'shoot', aim: g.AIM_MAX + 1 })).toBe(false);
        expect(g.applyCommand(state, { type: 'shoot', aim: 0.5 })).toBe(false);
        expect(g.applyCommand(state, { type: 'shoot', aim: 10 })).toBe(true);
        expect(g.applyCommand(state, { type: 'shoot', aim: 10 })).toBe(false);
    });

    it('当たったピンは消える。玉を撃ち切ると終わり', () => {
        const state = g.createGame(1, 'strong');
        const before = state.pegs.length;
        while (state.phase === 'play') shoot(state, g.AIM_MAX);
        expect(state.pegs.length).toBeLessThan(before);
        expect(state.phase).toBe('over');
    });

    it('道すじは出だしだけで、盤を変えない。むずかしいほど短い', () => {
        const [easy, normal, strong] = g.LEVELS.map(level => g.createGame(1, level));
        const before = JSON.stringify(strong);
        expect(g.guidePoints(strong, 40).length).toBeLessThan(10);
        expect(JSON.stringify(strong)).toBe(before);
        expect(g.guidePoints(easy, 40).length).toBeGreaterThan(0);
        expect(g.guidePoints(normal, 40).length).toBeGreaterThan(0);
    });
});

describe('保存と再現', () => {
    it('撃った記録から同じ結果になり、飛んでいる途中を JSON にして戻しても同じように続く', () => {
        const state = g.createGame(2, 'normal');
        shoot(state, 30);
        expect(g.replay(2, 'normal', state.log, state.frame)).toEqual(state);
        g.applyCommand(state, { type: 'shoot', aim: -40 });
        for (let i = 0; i < 20; i++) g.step(state);
        const back = g.restore(JSON.parse(JSON.stringify(state)));
        g.runShot(state);
        g.runShot(back);
        expect(back).toEqual(state);
        expect(g.restore(null)).toBeNull();
        expect(g.restore({ version: 1 })).toBeNull();
        expect(g.restore({ ...g.createGame(1), phase: 'over' })).toBeNull();
    });
});
