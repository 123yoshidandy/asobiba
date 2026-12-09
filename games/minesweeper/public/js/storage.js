/**
 * 端末への保存（localStorage）。使えない・壊れているときは、何も保存されていないものとして動く
 *   minesweeper.save      ふつうのゲームの途中経過（シード・難しさ・操作の列・経過時間）
 *   minesweeper.daily     今日の問題の進み具合（daily.js）
 *   minesweeper.stats     記録（stats.js）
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
