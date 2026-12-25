/**
 * CPU の判断（DOM に依存しない）
 * CPU は自分の席のビュー（盤・手番・指せる手。隠す情報はない）だけを見て決める。乱数はゲームのものを使わず、ビューから作る
 *
 * 強さ（読みは engine.js。深さと局面の数で打ち切り、時間は使わない）
 * - やさしい：ほとんど合法手からの無作為（読まない）。1割強だけ、2手読みに点の大きな迷いを足して指す
 * - ふつう：4手読み（取り合いの途中は読み続ける）。点に小さな迷いを足す。ただし見落としがある（ときどき点を使わず、
 *   負けが決まらない手から無作為に選ぶ。取れるときは必ず取る決まりは変わらず、勝ちが読めたときは読みに任せる）
 * - つよい：必ず6手、局面の上限まで深く（16手まで）。迷いなし
 * 旧い保存の強さ（expert・hard）は normalizeLevel で つよい に読み替える
 * 局面の上限は、スマホで1手1秒ほどに収まるように決めた（README に測った値を書く）
 * 逆ルール（ビューの misere）：勝ち負けを逆にして読む（engine.js）。強さの段階と読む量は、ふつうのルールと同じ
 * とんで来る王（ビューの flying）：その動きで読み、キングの価値を高く見る（engine.js）
 * 10×10 の盤も同じ読み（盤の大きさはビューの盤から分かる）
 */

import { createRandom } from './random.js';
import { createGameView } from './game-view.js';
import { analyze, WIN } from './engine.js';
import { colorOf } from './rules.js';
import { CPU_LEVELS, createNormalizeLevel } from './cpu-levels.js';

export { CPU_LEVELS };
export const LEVELS = {
    easy: { depth: 2, noise: 60, margin: Infinity },
    // slip：読みの良し悪しを使わず、負けが決まらない手から無作為に選ぶ割合
    normal: { depth: 4, noise: 12, margin: Infinity, slip: 0.3 },
    strong: { depth: 6, maxDepth: 16, nodeLimit: 500000, noise: 0.5 }
};
// やさしいが、無作為ではなく読んで指す割合
const EASY_SENSIBLE = 0.12;
// 旧い強さの id（保存した設定・遊びかけの対局・部屋の保存）を今の3段階に読み替える。知らない id は ふつう
export const normalizeLevel = createNormalizeLevel({ aliases: { hard: 'strong', expert: 'strong', master: 'strong' } });

const cpuRandom = (view) => {
    let seed = Math.imul(view.ply + 1, 0x9E3779B1) ^ Math.imul(view.current + 1, 0x85EBCA6B);
    view.board.forEach((s, i) => { if (s) seed = Math.imul(seed ^ (s * 67 + i), 0x165667B1); });
    return createRandom(seed >>> 0);
};

// 引き分けの提案の間は、答える側の番
export const isCpuTurn = (game) => !game.isOver() && game.players[game.actors()[0]]?.isCPU;

// 引き分けの提案を受けるか。view は、提案した側の番の局面。序盤は受けない。
// 提案した側の形勢が、互角（DRAW_MARGIN 以内の不利まで。駒の価値は1つが約100）か良いとき＝CPU が互角か不利なときに受ける
export const DRAW_MIN_PLY = 30;
export const DRAW_MARGIN = 30;
export function wantsDraw(view) {
    if (view.ply < DRAW_MIN_PLY) return false;
    const { scored } = think(view, 'normal');
    return scored.length > 0 && Math.max(...scored.map(s => s.score)) >= -DRAW_MARGIN;
}

export function think(view, level = 'normal') {
    const opt = LEVELS[normalizeLevel(level)];
    const rules = { ...(view.misere ? { misere: true } : {}), ...(view.flying ? { flying: true } : {}) };
    return analyze(view.board, colorOf(view.current, view.redSeat ?? 0), { ...opt, ...rules });
}

// 手（{ path, caps, promote }）を選ぶ。指せる手がなければ null
export function chooseMove(view, level = 'normal') {
    level = normalizeLevel(level);
    const opt = LEVELS[level];
    const random = cpuRandom(view);
    if (!view.moves?.length) return null;
    if (level === 'easy' && random() >= EASY_SENSIBLE) {
        // 読まずに、合法手から無作為に選ぶ
        return view.moves[Math.floor(random() * view.moves.length)];
    }
    const { moves, scored } = think(view, level);
    if (!scored.length) return null;
    // 見落とし。勝ちが読めたときは、読みに任せる
    if (opt.slip && !scored.some(s => s.score > WIN / 2) && random() < opt.slip) {
        const safe = scored.filter(s => s.score > -WIN / 2);
        if (safe.length) return moves[safe[Math.floor(random() * safe.length)].index];
    }
    let best = null;
    let bestScore = -Infinity;
    scored.forEach(({ index, score }) => {
        const decided = Math.abs(score) > WIN / 2;
        const value = score + (decided ? 0 : random() * (opt.noise ?? 0.5));
        if (value > bestScore) {
            bestScore = value;
            best = moves[index];
        }
    });
    return best;
}

export function decide(view, level = 'normal') {
    const move = chooseMove(view, level);
    return move ? { type: 'move', path: [...move.path] } : null;
}

// 人の席のおすすめの手（ヒント）。CPU（つよい）と同じ読みを、その席のビューで出す。画面に出すだけで、記録には入れない
export function suggest(game, seat) {
    if (game.isOver() || game.current !== seat) return null;
    return decide(createGameView(game, seat), 'strong');
}

// CPU の番なら1手打つ。打てたら true
export function runCpuStep(game) {
    if (!isCpuTurn(game)) return false;
    // 引き分けの提案には、形勢を見て答える
    if (game.drawOffer !== null) {
        const seat = game.actors()[0];
        return game.applyCommand(seat, { type: wantsDraw(createGameView(game, seat)) ? 'acceptDraw' : 'declineDraw' });
    }
    const seat = game.current;
    const view = createGameView(game, seat);
    const command = decide(view, game.players[seat].cpuLevel ?? 'normal');
    if (command && game.applyCommand(seat, command)) return true;
    const fallback = view.moves[0];
    return fallback !== undefined && game.applyCommand(seat, { type: 'move', path: [...fallback.path] });
}
