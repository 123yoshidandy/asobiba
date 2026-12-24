import { applyCommand, createGame, step, towerAt, upgradeCost, isOver, TOWERS } from '../public/js/game.js';
import { COLS, ROWS, isRoad, pathOf, pointAt } from '../public/js/maps.js';

// 道をたくさん見渡せる、あいた草地
export function bestSpot(state, kind) {
    const { length } = pathOf(state.map);
    let best = null;
    for (let y = 0; y < ROWS; y++) {
        for (let x = 0; x < COLS; x++) {
            if (isRoad(state.map, x, y) || towerAt(state, x, y)) continue;
            let cover = 0;
            for (let d = 0; d < length; d += 0.25) {
                const p = pointAt(state.map, d);
                if ((p.x - x - 0.5) ** 2 + (p.y - y - 0.5) ** 2 <= TOWERS[kind].range[0] ** 2) cover++;
            }
            if (!best || cover > best.cover) best = { x, y, cover };
        }
    }
    return best;
}

// 準備の間に、建てる（6 本になったら強くする）
export function prepare(state, plan = ['rapid', 'splash', 'slow', 'rapid', 'far', 'splash']) {
    for (;;) {
        const upgradable = state.towers.filter((t) => upgradeCost(t) !== null).sort((a, b) => a.lv - b.lv);
        if (state.towers.length >= 6 && upgradable.length) {
            const { x, y } = upgradable[0];
            if (!applyCommand(state, { type: 'upgrade', x, y })) return;
            continue;
        }
        const kind = plan[state.towers.length % plan.length];
        const spot = bestSpot(state, kind);
        if (!applyCommand(state, { type: 'build', x: spot.x, y: spot.y, kind })) return;
    }
}

export function runWave(state) {
    applyCommand(state, { type: 'start' });
    while (state.phase === 'wave') step(state);
}

export function autoPlay(map, level, plan) {
    const state = createGame(map, level);
    while (!isOver(state)) {
        prepare(state, plan);
        runWave(state);
    }
    return state;
}
