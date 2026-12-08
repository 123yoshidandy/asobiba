// 入口のページの「最近遊んだゲーム」（画面を持たない部分）。ブラウザと node のテストの両方で読む
// 記録の API には「いつ遊んだか」がないので、端末（localStorage の portal.recent）に、一覧からゲームを開いた時刻を残す。
// 送れていない結果（user-stats.js の待ち行列。遊んだ時刻 at を持つ）があれば、それも遊んだ時刻として足す。
// ログインしていなくても使える。別の端末の分は出ない

export const RECENT_KEY = 'portal.recent';
// 残す数と、欄に出す数
export const KEEP = 20;
export const SHOWN = 8;

const isEntry = (value) => Boolean(value) && typeof value.game === 'string' && Number.isFinite(value.at);

// 新しい順にし、同じゲームは新しいほうだけ残す
export const mergeRecent = (...lists) => {
    const latest = new Map();
    for (const entry of lists.flat().filter(isEntry)) {
        if (!(latest.get(entry.game) >= entry.at)) latest.set(entry.game, entry.at);
    }
    return [...latest].map(([game, at]) => ({ game, at })).sort((a, b) => b.at - a.at || (a.game < b.game ? -1 : 1));
};

// storage は localStorage の形、now は今の時刻（ミリ秒）を返す関数
export function createRecent({ storage, now = Date.now }) {
    const read = () => {
        try {
            const value = JSON.parse(storage?.getItem(RECENT_KEY) ?? 'null');
            return Array.isArray(value) ? value.filter(isEntry) : [];
        } catch {
            return [];
        }
    };
    return {
        // 新しい順の { game, at }。extra は待ち行列の結果など、足したい { game, at }
        list: (extra = []) => mergeRecent(read(), extra),
        // ゲームを開いた印を付ける
        touch(game) {
            if (!game) return;
            try {
                storage?.setItem(RECENT_KEY, JSON.stringify(mergeRecent(read(), [{ game, at: now() }]).slice(0, KEEP)));
            } catch {
                // 保存できなくても、遊ぶのには関係ない
            }
        }
    };
}
