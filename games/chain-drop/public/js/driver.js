/**
 * 1 フレーム分の進め方（DOM に触れない）。CPU は、読んだ置き場所へ、人と同じ操作（applyCommand）で動かす
 * 考えの途中は保存しない。「続きから」では、今の盤から読み直す
 */

import { applyCommand, step } from './game.js';
import { choosePlacement } from './cpu-player.js';

// think：出てから動き始めるまで。every：操作の間隔（フレーム）。finish：置き場所の上に来てからの落とし方
export const PACE = {
    easy: { think: 45, every: 16, finish: null },
    normal: { think: 22, every: 10, finish: 'soft' },
    strong: { think: 12, every: 6, finish: 'soft' }
};

export function createBrain(level, seat = 1) {
    return { level: PACE[level] ? level : 'normal', seat, n: -1, target: null, wait: 0, fails: 0 };
}

export function think(match, brain, emit) {
    const player = match.players[brain.seat];
    if (match.phase !== 'play' || player.state !== 'fall') return;
    const pace = PACE[brain.level];
    const p = brain.seat;
    if (brain.n !== player.n) {
        brain.n = player.n;
        brain.target = choosePlacement(match, p, brain.level);
        brain.wait = pace.think;
        brain.fails = 0;
        if (player.soft) applyCommand(match, { type: 'soft', down: false, p }, emit);
    }
    if (brain.wait > 0) { brain.wait--; return; }
    brain.wait = pace.every;
    const { cur } = player;
    const target = brain.target;
    if (target && brain.fails < 3) {
        let command = null;
        if (cur.rot !== target.rot) command = { type: 'rotate', dir: (target.rot - cur.rot + 4) % 4 === 3 ? -1 : 1, p };
        else if (cur.x !== target.x) command = { type: 'move', dir: Math.sign(target.x - cur.x), p };
        if (command) {
            if (!applyCommand(match, command, emit)) brain.fails++;
            return;
        }
    }
    if (pace.finish === 'soft' && !player.soft) applyCommand(match, { type: 'soft', down: true, p }, emit);
}

/** 1 フレーム進める。brains は CPU の席の考え（いなければ空） */
export function advance(match, brains, emit) {
    for (const brain of brains) think(match, brain, emit);
    step(match, emit);
}
