import Game from '../public/js/game.js';

// 狙いの座標から、必ずそこに刺さる（ばらつきが最小）命令を作る
export const exact = (x, y) => ({ type: 'throw', x, y, spread: 5, seed: 1 });

// 狙った場所のちょうど中央（ばらつき 5mm）に当てるための、数字ごとの座標
export function game(players = 2, options = {}) {
    return new Game(Array.from({ length: players }, (_, i) => ({ name: `P${i}` })), { seed: 1, ...options });
}

// 指定した位置に、その席から投げる（ばらつきは最小。位置の誤差は 5mm 以内なので、中央を指定する）
export function throwAt(g, x, y) {
    const seat = g.current;
    const ok = g.applyCommand(seat, exact(x, y));
    if (!ok) throw new Error(g.lastError);
    return g.state.turn.throws.at(-1) ?? g.state.previousTurn.throws.at(-1);
}
