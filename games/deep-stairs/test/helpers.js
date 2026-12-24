import {
    createGame, applyCommand, findPath, visibleEnemies, idx, isFloor, onStairs, GEAR, ITEMS, W, H
} from '../public/js/game.js';

// 敵も道具もない、広い1部屋の状態
export function openRoom() {
    const state = createGame(1);
    for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) { state.map[idx(x, y)] = 1; state.rooms[idx(x, y)] = 0; }
    Object.assign(state.player, { x: 5, y: 10 });
    state.stairs = { x: 20, y: 20 };
    state.enemies = [];
    state.items = [];
    return state;
}

// 単純な自動の探検（敵を殴り、道具を拾い、階段を下りる）。終わるまで進める
export function playOut(state, limit = 6000) {
    for (let i = 0; i < limit && state.phase === 'play'; i++) {
        const p = state.player;
        const foes = visibleEnemies(state);
        const use = (kind) => {
            const slot = state.bag.indexOf(kind);
            return slot >= 0 && applyCommand(state, { type: 'use', slot }).ok;
        };
        if (p.hp < p.maxHp * 0.4 && use('heal')) continue;
        if (use('power') || (foes.length >= 3 && use('fire'))) continue;
        if (foes.some(e => e.kind !== 'rat') && use('knife')) continue;
        const near = foes.find(e => Math.abs(e.x - p.x) + Math.abs(e.y - p.y) === 1);
        if (near) { applyCommand(state, { type: 'step', dx: near.x - p.x, dy: near.y - p.y }); continue; }
        if (onStairs(state) && applyCommand(state, { type: 'descend' }).ok) continue;
        const wanted = state.items.filter(it => state.explored[idx(it.x, it.y)]
            && (ITEMS[it.kind] ? state.bag.length < 8 : GEAR[it.kind].value > (GEAR[p[GEAR[it.kind].slot]]?.value ?? 0)));
        const goals = [...foes.filter(e => e.kind !== 'shade'), ...wanted, ...state.enemies.filter(e => e.kind === 'warden'), state.stairs];
        let path = null;
        for (const goal of goals) {
            path = findPath(p, goal, (x, y) => isFloor(state, x, y));
            if (path?.length) break;
        }
        if (!path?.length || !applyCommand(state, { type: 'step', dx: path[0].x - p.x, dy: path[0].y - p.y }).ok) {
            applyCommand(state, { type: 'wait' });
        }
    }
    return state;
}
