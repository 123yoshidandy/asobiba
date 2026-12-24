/**
 * 端末への保存（localStorage）。使えない・壊れているときは、何も保存されていないものとして動く
 *   minesweeper.save      ふつうのゲームの途中経過（シード・難しさ・操作の列・経過時間）
 *   minesweeper.daily     今日の問題の進み具合（daily.js）
 *   minesweeper.stats     記録（stats.js）
 *   minesweeper.duel・duelSettings・duelStats  地雷取りの途中の対局・選んだ設定・CPU との勝ち負け（duel-ui.js）
 *   minesweeper.settings  難しさ・運に頼らず解ける盤だけ・はてな・元に戻す・タップの役目
 *   minesweeper.sound     音の ON/OFF（music.js）
 */

const PREFIX = 'minesweeper.';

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
