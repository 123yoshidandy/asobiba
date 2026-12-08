// 入口のページの「最近遊んだゲーム」（画面を持たない部分）。ブラウザと node のテストの両方で読む
// 遊んだ時刻は3つから集めて、新しい順に並べる（同じゲームは新しいほうだけ）
//   (a) 端末（localStorage の portal.recent）に残した、一覧からゲームを開いた時刻。ログインしていなくても使える
//   (b) 送れていない結果（user-stats.js の待ち行列。遊んだ時刻 at を持つ）
//   (c) 記録の API の、ゲームごとの最後に遊んだ時刻（lastPlayedAt。netplay-kit 1.19.0〜。ログインしているときだけ。別の端末の分も入る）
// (b)・(c) は記録（stats.js）が portal-stats で知らせ、page.js が recentShelf でまとめる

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

// 欄に出すゲームの並び（ゲームの名前の一覧。重なりなし。欄に出す数で切るのは呼ぶ側）
//   1. 遊んだ時刻が分かるもの（timed：上の (a)・(b)・(c) の { game, at }）を、新しい順
//   2. その後ろに、記録のあるゲーム（plays：{ ゲーム: 回数 } のうち 1 回以上）を、回数の多い順。同じ回数なら order の順
//      （order は一覧の標準の並び＝名前の読みの順。order にないゲームは、その後ろに名前の順）
// 2 は過去の分を埋めるため：lastPlayedAt がない以前の記録（1.19.0 より前）や、別の端末で遊んだゲームも、
// 時刻の分かるものが欄の数に足りないときに、よく遊んだ順で出る（時刻の分かるものより前には来ない）
export const recentShelf = ({ timed = [], plays = {}, order = [] } = {}) => {
    const games = mergeRecent(timed).map(({ game }) => game);
    const seen = new Set(games);
    const rank = new Map(order.map((game, index) => [game, index]));
    const position = (game) => rank.get(game) ?? Infinity;
    const frequent = Object.entries(plays ?? {})
        .filter(([game, count]) => !seen.has(game) && Number.isFinite(count) && count > 0)
        .sort(([a, x], [b, y]) => y - x || position(a) - position(b) || (a < b ? -1 : a > b ? 1 : 0))
        .map(([game]) => game);
    return [...games, ...frequent];
};
