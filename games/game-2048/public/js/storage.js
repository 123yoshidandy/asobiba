/**
 * 端末への保存（localStorage）。使えない・壊れているときは、何も保存されていないものとして動く
 *   game-2048.save      ふつうのゲームの途中経過（シード・難しさ・操作の列・ヒントの数）
 *   game-2048.stats     記録（stats.js）
 *   game-2048.duel      置く側と動かす側の対戦の途中経過（シード・相手・操作の列）
 *   game-2048.duelStats CPU との対戦の勝ち数
 *   game-2048.settings  選んでいる難しさ
 *   game-2048.sound     音の ON/OFF（music.js）
 */

const PREFIX = 'game-2048.';

export function load(name) {
    try {
        const text = localStorage.getItem(PREFIX + name);
        return text ? JSON.parse(text) : null;
    } catch {
        return null;
    }
}

export function save(name, value) {
    try {
        if (value === null || value === undefined) localStorage.removeItem(PREFIX + name);
        else localStorage.setItem(PREFIX + name, JSON.stringify(value));
    } catch {
        // 保存できなくても遊べる
    }
}

// 途中の保存（続きから）：書けないときは消してから書き直し、だめなら消したままにする（古い局面から再開させない）
export function saveResume(name, value) {
    if (value === null || value === undefined) return save(name, null);
    try {
        const text = JSON.stringify(value);
        try {
            localStorage.setItem(PREFIX + name, text);
        } catch {
            localStorage.removeItem(PREFIX + name);
            localStorage.setItem(PREFIX + name, text);
        }
    } catch {
        // 保存できなくても遊べる
    }
}
