/**
 * 盤を押したときの下書きの決め方。画面に依存しない
 */

import { DETECTIVES } from './data.js';
import { TRACK } from './board.js';

// ジョーカー：選んだ刑事の1マス先なら、そこに別の刑事がいても行き先にする。ほかのマスの刑事を押すと選び直す
export function jokerTap(detectives, pick, space) {
    if (pick.who && (space - detectives[pick.who] + TRACK) % TRACK === 1) return { who: pick.who, steps: 1 };
    const here = DETECTIVES.filter(d => detectives[d.key] === space).map(d => d.key);
    if (!here.length) return { who: pick.who, steps: pick.steps };
    // 同じマスに何人かいれば、押すたびに順に選ぶ
    return { who: here[(here.indexOf(pick.who) + 1) % here.length], steps: undefined };
}
