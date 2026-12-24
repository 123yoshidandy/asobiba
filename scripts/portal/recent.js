// 入口のページの「最近遊んだゲーム」（画面を持たない部分）。ブラウザと node のテストの両方で読む
// 遊んだ時刻は3つから集めて、新しい順に並べる（同じゲームは新しいほうだけ）
//   (a) 端末（localStorage の portal.recent）に残した、一覧からゲームを開いた時刻。ログインしていなくても使える
//   (b) 送れていない結果（user-stats.js の待ち行列。遊んだ時刻 at を持つ）
//   (c) 記録の API の、ゲームごとの最後に遊んだ時刻（lastPlayedAt。netplay-kit 1.19.0〜。ログインしているときだけ。別の端末の分も入る）
// (b)・(c) は記録（stats.js）が portal-stats で知らせ、page.js が recentShelf でまとめる
// 「よく遊んでいるゲーム」（記録の回数の多い順。frequentShelf）も、ここに置く

export const RECENT_KEY = 'portal.recent';
// 残す数と、欄に出す数
export const KEEP = 20;
export const SHOWN = 8;
// 「途中のゲーム」に最初に出す数（残りは「もっと見る」）
export const RESUME_SHOWN = 5;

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

// 「最近遊んだゲーム」の並び（ゲームの名前の一覧。重なりなし。欄に出す数で切るのは呼ぶ側）
//   遊んだ時刻が分かるもの（timed：上の (a)・(b)・(c) の { game, at }）だけを、新しい順。時刻の分からない記録では埋めない
export const recentShelf = ({ timed = [] } = {}) => mergeRecent(timed).map(({ game }) => game);

// 「よく遊んでいるゲーム」の並び（ゲームの名前の一覧。欄に出す数で切るのは呼ぶ側）
//   記録のあるゲーム（plays：{ ゲーム: 回数 } のうち 1 回以上。回数はオンライン・オフライン・以前の記録の合計）を、回数の多い順。
//   同じ回数なら order の順（order は一覧の標準の並び＝名前の読みの順。order にないゲームは、その後ろに名前の順）
export const frequentShelf = ({ plays = {}, order = [] } = {}) => {
    const rank = new Map(order.map((game, index) => [game, index]));
    const position = (game) => rank.get(game) ?? Infinity;
    return Object.entries(plays ?? {})
        .filter(([, count]) => Number.isFinite(count) && count > 0)
        .sort(([a, x], [b, y]) => y - x || position(a) - position(b) || (a < b ? -1 : a > b ? 1 : 0))
        .map(([game]) => game);
};

// 「途中のゲーム」の並び（ゲームの名前の一覧）。途中の対局の保存が端末に残っているゲームを、最近遊んだ順（時刻の分からないものは後ろに、order の順）
//   保存の名前は「<ゲーム>.save」の形（記号や大文字の違いは無視する。packages/storage の createSaveSlot を使うゲームと、puzzle-kit の storage.js）。読むだけで、書き換えない
const SAVE_NAME = /^(.+)[.:](?:save(?:\.v\d+)?|resume|cpu-game)$/;
const SAVE_ALIASES = { burgundy: 'castles-of-burgundy', rftg: 'race-for-the-galaxy', tm: 'terraforming-mars', ierukana: 'pokemon-ierukana' }; // 保存の名前がゲームの名前と違うもの
const plain = (name) => name.toLowerCase().replace(/[^a-z0-9]/g, '');

// 人が1手でも動かした保存か（safe-storage.js の hasProgress と同じ考え。一人用のゲームの保存の形も見る）
export const hasProgress = (saved) => {
    if (!saved || typeof saved !== 'object' || Array.isArray(saved) || Object.keys(saved).length === 0) return false;
    if (Array.isArray(saved.commands)) {
        if (saved.commands.length === 0) return saved.hole > 0; // 何ホールかを回る遊び方は、次のホールの始めでは操作が空
        return saved.commands.some((entry) => !saved.players?.[entry?.playerId ?? entry?.seat]?.isCPU);
    }
    return !['log', 'moves'].some((key) => Array.isArray(saved[key]) && saved[key].length === 0);
};

const isSaved = (text) => {
    try {
        return hasProgress(JSON.parse(text ?? 'null'));
    } catch {
        return false; // 壊れた保存
    }
};

export const resumeShelf = ({ storage, timed = [], order = [] } = {}) => {
    const byName = new Map(order.map((game) => [plain(game), game]));
    const saved = new Set();
    try {
        for (let i = 0; i < storage.length; i++) {
            const key = storage.key(i);
            const name = key?.match(SAVE_NAME)?.[1];
            const game = name && (SAVE_ALIASES[name] ?? byName.get(plain(name)));
            if (game && isSaved(storage.getItem(key))) saved.add(game);
        }
    } catch {
        return []; // 端末の保存が使えない
    }
    const recent = recentShelf({ timed }).filter((game) => saved.has(game));
    return [...recent, ...order.filter((game) => saved.has(game) && !recent.includes(game))];
};

// 「〜が好きなら」の並び（ゲームの名前の一覧）。base（直近に遊んだゲーム）に似た、まだ遊んでいないゲームを、似ている順に
//   games は { game, genres, players, weight, minutes: [短い, 長い] } の一覧。weight・minutes は、書いていなければ null
//   似ている度合い：同じジャンル（本数の少ないジャンルほど重い）を主に、遊べる人数・難しさ・時間の近さを足す。同じ度合いなら games の順
export const similarShelf = ({ base, games = [], played = new Set() } = {}) => {
    const from = games.find(({ game }) => game === base);
    if (!from) return [];
    const count = new Map();
    for (const { genres } of games) for (const genre of genres) count.set(genre, (count.get(genre) ?? 0) + 1);
    const weigh = (genres) => genres.reduce((sum, genre) => sum + Math.log(1 + games.length / count.get(genre)), 0);
    const share = (a, b) => { // 重なりの割合（0〜1）
        const all = new Set([...a, ...b]);
        return all.size === 0 ? 0 : a.filter((x) => b.includes(x)).length / all.size;
    };
    const middle = ({ minutes }) => (minutes ? (minutes[0] + minutes[1]) / 2 : null);
    const score = (to) => {
        const common = from.genres.filter((genre) => to.genres.includes(genre));
        if (common.length === 0) return 0;
        const genre = weigh(common) / weigh([...new Set([...from.genres, ...to.genres])]);
        const weight = from.weight && to.weight ? 1 - Math.abs(from.weight - to.weight) / 4 : 0.5;
        const [a, b] = [middle(from), middle(to)];
        const time = a && b ? Math.min(a, b) / Math.max(a, b) : 0.5;
        return genre * 3 + share(from.players, to.players) + weight + time;
    };
    return games
        .filter(({ game }) => game !== base && !played.has(game))
        .map((to, index) => ({ game: to.game, index, score: score(to) }))
        .filter((entry) => entry.score > 0)
        .sort((a, b) => b.score - a.score || a.index - b.index)
        .map(({ game }) => game);
};
