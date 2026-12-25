/**
 * まわり将棋の盤と駒の決まり（ルール・画面・図で同じものを使う）
 *
 * 盤は9×9の外周の32マス。右下の角が 0 で、右の辺を上へ、上の辺を左へ、左の辺を下へ、下の辺を右へと回る（反時計回り）
 * 角は 0・8・16・24
 */

export const LAP = 32;

// 駒の位（下から順）。金将は振り駒に使うので、出世の順には入れない
export const COURSES = {
    full: { label: '通し', ranks: ['歩', '香', '桂', '銀', '角', '飛', '王'], maxRounds: 150 },
    short: { label: '短め', ranks: ['歩', '香', '桂', '銀'], maxRounds: 90 }
};
export const COURSE_IDS = ['full', 'short'];
export const normalizeCourse = (value) => (COURSE_IDS.includes(value) ? value : 'full');

// 選べるローカルルール
export const RULE_IDS = ['sleep', 'corner', 'again'];
export const RULES = {
    sleep: { label: '追い越しで休み', default: true, note: '追い越した相手（自分と同じ位か下）は、次の番が1回休み' },
    corner: { label: '角で飛ぶ', default: true, note: '自分の陣地でない角にぴったり止まると、次の角へ飛ぶ' },
    again: { label: '裏なしでもう一度', default: false, note: '裏の駒が1枚もなければ、続けて振る（2回まで）' }
};
export const normalizeRule = (id, value) => (typeof value === 'boolean' ? value : RULES[id].default);

// 振り駒（金将4枚）の1枚の向きと点。weight は1000のうちの出る割合
export const FACES = {
    back: { label: '裏', points: 0, weight: 440 },
    face: { label: '表', points: 1, weight: 440 },
    side: { label: '横', points: 5, weight: 90 },
    stand: { label: '立ち', points: 10, weight: 25 },
    upside: { label: '逆さ', points: 20, weight: 5 }
};
export const FACE_IDS = ['back', 'face', 'side', 'stand', 'upside'];
export const PIECES = 4;
export const ALL_BACK_POINTS = 8;   // 4枚とも裏
export const SPILL_RATE = 0.04;     // 駒が重なる・盤から落ちる割合（その番は進めない）
export const MAX_AGAIN = 2;         // 「裏なしでもう一度」が続く上限

export const isCorner = (pos) => pos % (LAP / 4) === 0;

// 参加者の陣地（2人は向かい合う角）
export const homeOf = (seat, count) => (count === 2 ? seat * 16 : seat * 8);

// マス pos の、9×9の盤の上の列と行（0〜8。左上が 0, 0）
export function cellXY(pos) {
    const side = Math.floor(pos / 8);
    const k = pos % 8;
    if (side === 0) return { col: 8, row: 8 - k };
    if (side === 1) return { col: 8 - k, row: 0 };
    if (side === 2) return { col: 0, row: k };
    return { col: k, row: 8 };
}

export function faceOf(roll) {
    let n = roll * 1000;
    for (const id of FACE_IDS) {
        n -= FACES[id].weight;
        if (n < 0) return id;
    }
    return 'back';
}

// 出た向きから進む数を数える
export function pointsOf(faces, spill) {
    if (spill) return 0;
    if (faces.every(f => f === 'back')) return ALL_BACK_POINTS;
    return faces.reduce((sum, f) => sum + FACES[f].points, 0);
}

// 金将4枚を振る。乱数は、いつも同じ回数（5回）使う
export function throwPieces(random) {
    const spill = random() < SPILL_RATE;
    const faces = Array.from({ length: PIECES }, () => faceOf(random()));
    return { faces, spill, value: pointsOf(faces, spill) };
}
