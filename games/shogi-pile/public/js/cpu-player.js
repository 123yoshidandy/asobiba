/**
 * CPU とヒント。まっすぐ引く道すじを同じ物理で試し、崩れずに取れる駒を選ぶ
 * 実際に引くときは、強さに応じた手のぶれ（誤差）を足す。ぶれは、シードと局面から作る
 */

import { KINDS } from './game.js';
import { BOARD, runDrag, distance, encodePath, decodePath } from './physics.js';
import { createRandom } from './random.js';
import { createNormalizeLevel } from './cpu-levels.js';

export const normalizeLevel = createNormalizeLevel();
export const CPU_OPTIONS = [{ value: 'easy', label: 'やさしい' }, { value: 'normal', label: 'ふつう' }, { value: 'strong', label: 'つよい' }];

// speed：1刻みに進む長さ、shake：手のぶれ、look：調べる駒の割合
export const PROFILES = {
    easy: { speed: 7, shake: 4, look: 0 },
    normal: { speed: 5, shake: 2, look: 0.4 },
    strong: { speed: 3, shake: 1, look: 1 }
};

const DIAGONAL = Math.SQRT1_2;
const DIRECTIONS = [[1, 0], [-1, 0], [0, 1], [0, -1], [DIAGONAL, DIAGONAL], [-DIAGONAL, DIAGONAL], [DIAGONAL, -DIAGONAL], [-DIAGONAL, -DIAGONAL]];

// 駒から、ある向きへまっすぐ盤の外まで引く道すじ
export function straightPath(piece, [ux, uy], speed) {
    const path = [];
    for (let n = 1; n <= 160; n++) {
        const x = Math.round(piece.x + ux * speed * n);
        const y = Math.round(piece.y + uy * speed * n);
        path.push([x, y]);
        if (x < 0 || y < 0 || x > BOARD || y > BOARD) break;
    }
    return encodePath(path);
}

const edgeDistance = (piece, [ux, uy]) => Math.min(
    ux > 0 ? (BOARD - piece.x) / ux : ux < 0 ? piece.x / -ux : Infinity,
    uy > 0 ? (BOARD - piece.y) / uy : uy < 0 ? piece.y / -uy : Infinity);

const nearestWay = (piece) => [...DIRECTIONS].sort((a, b) => edgeDistance(piece, a) - edgeDistance(piece, b))[0];

// 崩れずに取れる引き方のうち、点が高く、ゆれの小さいもの
export function findTake(pieces, speed, pick = () => true) {
    let best = null;
    for (const piece of pieces) {
        if (piece.out || !pick(piece)) continue;
        for (const way of DIRECTIONS) {
            const path = straightPath(piece, way, speed);
            const drag = runDrag(pieces, piece.id, path);
            if (drag.status !== 'taken') continue;
            const value = KINDS[piece.kind].point * 100 - drag.max;
            if (!best || value > best.value) best = { piece: piece.id, path, value };
        }
    }
    return best;
}

// 安全に取れる駒がないとき：いちばん外にある駒を、外へ引いて山を動かす
function loosen(pieces, speed, random) {
    const left = pieces.filter(p => !p.out).map(p => ({ p, d: distance(p.x, p.y, BOARD / 2, BOARD / 2) + random() * 30 }));
    const piece = left.sort((a, b) => b.d - a.d)[0].p;
    return { piece: piece.id, path: straightPath(piece, nearestWay(piece), speed) };
}

const shaken = (path, amount, random) => (amount
    ? encodePath(decodePath(path).map(point => point.map(v => Math.min(BOARD + 80, Math.max(-80, v + Math.round((random() * 2 - 1) * amount))))))
    : path);

// profile の shake を 0 にすると、ぶれのない道すじになる（ヒント）
export function decide(game, level = 'normal', profile = PROFILES[level]) {
    const random = createRandom((game.options.seed ^ Math.imul(game.turns + 1, 2654435761)) >>> 0);
    const found = profile.look ? findTake(game.pieces, profile.speed, () => random() < profile.look) : null;
    let choice = found;
    if (!choice && profile.look === 0) {
        const left = game.pieces.filter(p => !p.out);
        // やさしい：上の方の駒を、なんとなく近いふちへ
        const top = [...left].sort((a, b) => b.z - a.z).slice(0, 8);
        const piece = top[Math.floor(random() * top.length)];
        choice = { piece: piece.id, path: straightPath(piece, nearestWay(piece), profile.speed) };
    }
    choice ??= loosen(game.pieces, profile.speed, random);
    return { type: 'drag', piece: choice.piece, path: shaken(choice.path, profile.shake, random) };
}

export const cpuActors = (game) => game.actors().filter(seat => game.players[seat].isCPU);

export function runCpuStep(game, seat, level = 'normal') {
    if (seat === undefined || !game.actors().includes(seat)) return false;
    return game.applyCommand(seat, decide(game, level));
}

export function suggest(game, seat) {
    return game.actors().includes(seat) ? decide(game, 'strong', { ...PROFILES.strong, shake: 0 }) : null;
}
