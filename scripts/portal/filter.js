// 入口のページの検索・絞り込みの判定（画面を持たない部分）。ブラウザと node のテストの両方で読む
// 状態は { q, players, times, weights, genres, sort, fav, open, played } の形。
// URL の ?q=...&players=2&genre=協力&genre=パズル&time=1&time=2&weight=easy&sort=time&fav=1&panel=open と行き来する
// 遊ぶ時間・難しさ・ジャンルはいくつでも選べ、どれか1つに当たれば残す（選んでいなければすべて）。種類の違う条件どうしは、すべてを満たすものだけ残す
// fav はお気に入りだけを出すか（「絞り込み」の欄の外のボタン。欄の数と「解除」には数えない）。
// 初心者向けは、状態を持たず、時間「とても短い」と難しさ「かんたん」をいっしょに選ぶショートカット（古い URL の easy=1 も、この2つを選ぶ意味にする）
// open は「絞り込み」の欄を開いているか、sort は並べる順（どちらも条件ではないので、本数の表示や「解除」には数えない）

// 「6人以上」のボタンの値（5人までは、その人数ちょうどで遊べるもの）
export const MANY_PLAYERS = 6;
export const PLAYER_CHOICES = [1, 2, 3, 4, 5, MANY_PLAYERS];

// 遊ぶ時間（package.json の portal.minutes。1ゲーム、パズルは1問の分数）と難しさ（portal.weight。1〜5）は、
// 全ゲームを短い順・かんたんな順に並べ、順位で等分した段階に分ける（時間は5段階、難しさは3段階）。
// 具体的な数ではなく「短い〜長い」「かんたん〜むずかしい」で絞り、どのゲームもちょうど1つの段階に入る（重ならず、本数はほぼ同じ）。
// 同じ値のゲームの順序は、ゲーム同士を比べて付けた細かい値（scripts/portal/rank.json）で決める。ない場合は、粗い値だけで並べ、同じなら真ん中に置く
// （それでも同じなら、フォルダ名の順）
export const TIME_CHOICES = ['1', '2', '3', '4', '5'];
export const TIME_LABELS = { 1: 'とても短い', 2: '短め', 3: 'ふつう', 4: '長め', 5: 'とても長い' };
export const WEIGHT_CHOICES = ['easy', 'normal', 'hard'];
export const WEIGHT_LABELS = { easy: 'かんたん', normal: 'ふつう', hard: 'むずかしい' };

// items：[{ game, value }]（value が数でないものは入れない）。返すのは、ゲーム名→段階の Map と、
// 各段階の { level, from, to, count }（value の範囲と本数。画面の目安に使う）
const splitByRank = (items, choices, tieBreak) => {
    const sorted = items.filter((item) => Number.isFinite(item.value)).sort((x, y) => x.value - y.value || tieBreak(x, y) || (x.game < y.game ? -1 : 1));
    const levelOf = new Map();
    const levels = choices.map((level) => ({ level, from: null, to: null, count: 0 }));
    sorted.forEach((item, rank) => {
        const info = levels[Math.floor((rank * choices.length) / sorted.length)];
        levelOf.set(item.game, info.level);
        info.from ??= item.value;
        info.to = item.value;
        info.count++;
    });
    return { levels, levelOf };
};
// 時間：items は [{ game, minutes, fine }]（minutes は [短い, 長い] か null。fine は rank.json の所要時間の見積もり（分）か null）。
// 見積もりがあれば、それで並べる。なければ、範囲の真ん中で並べる
export const timeLevels = (items) => splitByRank(
    items.filter((item) => Array.isArray(item.minutes) && item.minutes.length > 0)
        .map((item) => ({ game: item.game, value: Number.isFinite(item.fine) ? item.fine : (item.minutes[0] + item.minutes[item.minutes.length - 1]) / 2 })),
    TIME_CHOICES, () => 0
);
// 難しさ：items は [{ game, weight, fine }]（weight は 1〜5 か null。fine は rank.json の 0〜1 未満の度合いか null）。
// 粗い値の順序は守り（weight + 度合い）、見積もりがなければ、その粗い値の真ん中に置く
export const weightLevels = (items) => splitByRank(
    items.map((item) => ({ game: item.game, value: item.weight == null ? NaN : item.weight + (Number.isFinite(item.fine) ? Math.min(Math.max(item.fine, 0), 0.99) : 0.5) })),
    WEIGHT_CHOICES, () => 0
);

// 初心者向け：いちばん短くて、いちばんかんたんなものを選ぶショートカット
export const BEGINNER_TIMES = Object.freeze(['1']);
export const BEGINNER_WEIGHTS = Object.freeze(['easy']);
const sameList = (x, y) => x.length === y.length && x.every((v, i) => v === y[i]);
// いまの絞り込みが、ちょうどそのショートカットの形か（ボタンを押した見た目にする）
export const isBeginnerPreset = (state) => sameList(state.times, BEGINNER_TIMES) && sameList(state.weights, BEGINNER_WEIGHTS);
// ボタンを押したとき：ショートカットの形なら、時間と難しさを外す。そうでなければ、時間と難しさをその2つにする（人数やジャンルなどは変えない）
export const toggleBeginner = (state) => (isBeginnerPreset(state) ? { ...state, times: [], weights: [] } : { ...state, times: [...BEGINNER_TIMES], weights: [...BEGINNER_WEIGHTS] });

// 遊んだこと（記録にあるもの。ログインしていないときは、すべて「ない」）のボタン
export const PLAYED_CHOICES = ['yes', 'no'];

// 並べる順（null は一覧の順）。time：短い順、weight：かんたん順、new：新着順
export const SORT_CHOICES = ['time', 'weight', 'new'];

// 新着：追加から14日以内（追加日は scripts/portal/added.json。書いていないゲームは新着にしない）
export const NEW_DAYS = 14;
const DAY_MS = 24 * 60 * 60 * 1000;
const toDay = (text) => (/^\d{4}-\d{2}-\d{2}$/.test(text ?? '') ? Date.parse(`${text}T00:00:00Z`) : NaN);
// today は 'YYYY-MM-DD'（その日の端末の日付）。追加日の当日が 0 日め。未来の日付は新着にしない
export const isNewGame = (added, today) => {
    const days = (toDay(today) - toDay(added)) / DAY_MS;
    return days >= 0 && days <= NEW_DAYS;
};
export const todayString = (now = new Date()) => `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

// 「ランダム」：表示中のゲームから1本選ぶ（0本なら null）。random は 0 以上 1 未満を返す関数（テストで差し替える）
export const pickRandom = (games, random = Math.random) => {
    if (games.length === 0) return null;
    return games[Math.min(games.length - 1, Math.floor(random() * games.length))];
};

// 「ランダム」の候補：表示中のゲームから、重ならないように最大 count 本をランダムに選ぶ（games 自体は変えない）。random は上と同じ
export const CANDIDATES = 9;
export const pickCandidates = (games, random = Math.random, count = CANDIDATES) => {
    const rest = [...games];
    const out = [];
    while (out.length < count && rest.length > 0) {
        out.push(rest.splice(Math.min(rest.length - 1, Math.floor(random() * rest.length)), 1)[0]);
    }
    return out;
};

export const EMPTY_STATE = Object.freeze({
    q: '', players: null, genres: Object.freeze([]), times: Object.freeze([]), weights: Object.freeze([]), sort: null, fav: false, open: false, played: null
});

// 検索のための文字の正規化：全角・半角をそろえ、大文字を小文字に、欧文のアクセントを外し（é → e）、
// カタカナをひらがなにし、空白と区切りの記号を除く
export const normalize = (text) => String(text)
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60))
    .replace(/[\s・･\-‐–—_:：!！?？'’"“”.,、。&＆()（）「」『』]/g, '');

// 検索の言い換え。名前に書いていなくても、ジャンル・人数・遊びやすさの言葉で探せるようにする（data-keywords に入れる）。
// 1文字の検索語（「2」「ろ」など）には使わない（matches）。名前・別名に当たったものを先に出す（searchRank）
export const GENRE_KEYWORDS = Object.freeze({
    'ボードゲーム': ['ボドゲ', 'ボードゲーム'],
    'ボードゲーム以外': ['ボードゲーム以外'],
    'カードゲーム': ['カード', 'カードゲーム'],
    'トランプ': ['トランプ', 'playingcards'],
    'ダイス': ['ダイス', 'さいころ', 'サイコロ', '賽'],
    'タイル配置': ['タイル', 'タイル配置'],
    'アブストラクト': ['アブストラクト', '二人零和', '2人対戦'],
    '協力': ['協力', 'きょうりょく', 'coop', 'cooperative'],
    'パズル': ['パズル', 'ひとりパズル', 'ロジック'],
    'リアルタイム': ['リアルタイム', 'アクション', '反射'],
    'スポーツ': ['スポーツ']
});
const PLAYER_WORDS = { 1: ['ひとり', 'ソロ', '1人用'], 2: ['ふたり', '二人', '2人用'], 3: ['3人用', 'さんにん'], 4: ['4人用', 'よにん'] };
export const searchKeywords = ({ genres = [], players = [], minutes = null, weight = null, online = false }) => {
    const words = genres.flatMap((genre) => GENRE_KEYWORDS[genre] ?? [genre]);
    for (const n of players) words.push(...(PLAYER_WORDS[n] ?? [`${n}人用`]), `${n}人`);
    if (online) words.push('オンライン', 'ネット対戦');
    if (minutes && minutes[1] <= 15) words.push('短時間', 'さくっと', 'サクッと');
    if (weight != null && weight <= 2) words.push('かんたん', '簡単', '初心者', '入門');
    if (weight != null && weight >= 4) words.push('じっくり', 'むずかしい', '重量級');
    return [...new Set(words.map(normalize))].join('/');
};

export const parseState = (search, genres) => {
    const params = new URLSearchParams(search);
    const players = Number(params.get('players'));
    const picked = params.getAll('genre');
    const legacyEasy = params.get('easy') === '1';
    const pick = (key, choices) => (choices.includes(params.get(key)) ? params.get(key) : null);
    return {
        q: (params.get('q') ?? '').slice(0, 100),
        players: PLAYER_CHOICES.includes(players) ? players : null,
        // 並びはジャンルの一覧の順にそろえ、重なりと知らない値は捨てる
        genres: genres.filter((genre) => picked.includes(genre)),
        // 時間と難しさも、並びは選択肢の順にそろえる
        times: TIME_CHOICES.filter((choice) => params.getAll('time').includes(choice) || (legacyEasy && BEGINNER_TIMES.includes(choice))),
        weights: WEIGHT_CHOICES.filter((choice) => params.getAll('weight').includes(choice) || (legacyEasy && BEGINNER_WEIGHTS.includes(choice))),
        sort: pick('sort', SORT_CHOICES),
        fav: params.get('fav') === '1',
        open: params.get('panel') === 'open',
        played: pick('played', PLAYED_CHOICES)
    };
};

// 既定の値は URL に書かない（何も絞っていなければ ? もつけない）
export const stateToSearch = (state) => {
    const params = new URLSearchParams();
    if (state.q.trim()) params.set('q', state.q.trim());
    if (state.players) params.set('players', String(state.players));
    for (const genre of state.genres) params.append('genre', genre);
    for (const time of state.times) params.append('time', time);
    for (const weight of state.weights) params.append('weight', weight);
    if (state.sort) params.set('sort', state.sort);
    if (state.fav) params.set('fav', '1');
    if (state.open) params.set('panel', 'open');
    if (state.played) params.set('played', state.played);
    const text = params.toString();
    return text ? `?${text}` : '';
};

export const isEmptyState = (state) => !state.q.trim() && !state.fav && !state.played && activeFilterCount(state) === 0;

// 一覧の見出し。何も絞っていなければ「すべてのゲーム（176本）」、絞っていれば「条件に合うゲーム（12本）」
export const resultsHeading = (filtered, shown, total) => filtered ? `条件に合うゲーム（${shown}本）` : `すべてのゲーム（${total}本）`;

// 「絞り込み」の欄の中で選んでいる条件の数（人数は1つ、時間・難しさ・ジャンルは選んだ数）。閉じていても「絞り込み（2）」と出す
export const activeFilterCount = (state) => (state.players ? 1 : 0) + state.times.length + state.weights.length + state.genres.length;

// 「解除」：欄の中の条件だけを外す（検索の文字と、並べる順と、欄の開け閉めと、欄の外のボタン（お気に入り・遊んだこと）は残す）
// 遊んだこと：null（絞らない）→ 'yes'（プレイ済）→ 'no'（未プレイ）→ null の順に、ボタンを押すたびに変わる
export const nextPlayed = (played) => (played === 'yes' ? 'no' : played === 'no' ? null : 'yes');
export const clearFilters = (state) => ({ ...state, players: null, genres: [], times: [], weights: [] });

// 複数選べるボタン（時間・難しさ・ジャンル）を押したとき：選んでいなければ足し、選んでいれば外す（並びは選択肢の順）
export const toggleChoice = (selected, value, choices) => choices.filter((c) => (c === value) !== selected.includes(c));

// game は { search（正規化した名前・原題・フォルダ名）, players（人数の一覧）, genres, minutes（[短い, 長い] か null）, weight（1〜5 か null）, fav（お気に入りか）, played（遊んだことがあるか）}
// 時間や難しさを書いていないゲームは、その条件を選んだときには出さない
export const queryWords = (q) => q.split(/[\s　]+/).map(normalize).filter(Boolean);
export const matches = (game, state) => {
    const words = queryWords(state.q);
    if (!words.every((word) => game.search.includes(word) || (word.length >= 2 && (game.keywords ?? '').includes(word)))) return false;
    if (state.fav && !game.fav) return false;
    if (state.players === MANY_PLAYERS && !game.players.some((n) => n >= MANY_PLAYERS)) return false;
    if (state.players && state.players !== MANY_PLAYERS && !game.players.includes(state.players)) return false;
    if (state.played === 'yes' && !game.played) return false;
    if (state.played === 'no' && game.played) return false;
    if (state.genres.length > 0 && !state.genres.some((genre) => game.genres.includes(genre))) return false;
    if (state.times.length > 0 && !state.times.includes(game.timeLevel)) return false;
    if (state.weights.length > 0 && !state.weights.includes(game.weightLevel)) return false;
    return true;
};

// 「遊んだことのないゲーム」の並び：一覧の順のまま、遊んだものを除く
export const unplayedOnly = (games) => games.filter((game) => !game.played);

// 並べる順の比べ方（同じなら一覧の順のまま。時間や難しさのないゲームは後ろ）
const byTime = (a, b) => (a.minutes?.[0] ?? Infinity) - (b.minutes?.[0] ?? Infinity) || (a.minutes?.[1] ?? Infinity) - (b.minutes?.[1] ?? Infinity);
const byWeight = (a, b) => (a.weight ?? Infinity) - (b.weight ?? Infinity);
// 新着順：追加日の新しい順。追加日のないものは最後（同じなら一覧の順のまま）
const byAdded = (a, b) => (a.added ? (b.added ? (a.added < b.added ? 1 : a.added > b.added ? -1 : 0) : -1) : b.added ? 1 : 0);
// 検索の当たり具合（小さいほど先）：0 名前の頭、1 名前の中、2 原題・別名・フォルダ名、3 言い換え（ジャンル・人数など）。語が複数なら、いちばん遠いもの
export const searchRank = (game, words) => Math.max(0, ...words.map((word) => {
    const names = (game.name ?? '').split('/').filter(Boolean);
    if (names.some((name) => name.startsWith(word))) return 0;
    if (names.some((name) => name.includes(word))) return 1;
    return game.search.includes(word) ? 2 : 3;
}));
export const sortGames = (games, sort, q = '') => {
    const words = queryWords(q);
    if (!sort && words.length > 0) return [...games].sort((a, b) => searchRank(a, words) - searchRank(b, words));
    if (sort === 'time') return [...games].sort((a, b) => byTime(a, b) || byWeight(a, b));
    if (sort === 'weight') return [...games].sort((a, b) => byWeight(a, b) || byTime(a, b));
    if (sort === 'new') return [...games].sort(byAdded);
    return [...games];
};

// 一覧の標準の並び：日本語の読みの順（ひらがな・カタカナは同じ扱い）。
// 名前が仮名だけならそのまま読みとし、漢字や英字を含むときは、portal.aliases のうち仮名だけのもの（読み）を使う。
// 読みがなければ名前のまま比べる（日本語の照合では、仮名のあとに英字・漢字が来る）
const KANA_ONLY = /^[ぁ-ゖー]+$/;
const kanaReading = (name, aliases) => {
    const own = normalize(name);
    if (KANA_ONLY.test(own)) return own;
    return aliases.map(normalize).find((alias) => KANA_ONLY.test(alias)) ?? null;
};
export const readingKey = (name, aliases = []) => kanaReading(name, aliases) ?? normalize(name);
// 読みの順に入れられるか（名前が仮名だけ、または仮名だけの別名がある）。入れられないと、並びの後ろに回る
export const hasReading = (name, aliases = []) => kanaReading(name, aliases) !== null;
const collator = new Intl.Collator('ja');
// 並べ替えの比べ方。{ name, aliases, game } を持つもの。読みが同じなら名前、それも同じならフォルダ名
export const compareByReading = (a, b) => collator.compare(readingKey(a.name, a.aliases), readingKey(b.name, b.aliases))
    || collator.compare(a.name, b.name)
    || (a.game < b.game ? -1 : a.game > b.game ? 1 : 0);// 遊んだこと（記録にあるもの。ログインしていないときは、すべて「ない」）のボタン
export const PLAYED_CHOICES = ['yes', 'no'];

// 並べる順（null は一覧の順）。time：短い順、weight：かんたん順、new：新着順
export const SORT_CHOICES = ['time', 'weight', 'new'];

// 新着：追加から14日以内（追加日は scripts/portal/added.json。書いていないゲームは新着にしない）
export const NEW_DAYS = 14;
const DAY_MS = 24 * 60 * 60 * 1000;
const toDay = (text) => (/^\d{4}-\d{2}-\d{2}$/.test(text ?? '') ? Date.parse(`${text}T00:00:00Z`) : NaN);
// today は 'YYYY-MM-DD'（その日の端末の日付）。追加日の当日が 0 日め。未来の日付は新着にしない
export const isNewGame = (added, today) => {
    const days = (toDay(today) - toDay(added)) / DAY_MS;
    return days >= 0 && days <= NEW_DAYS;
};
export const todayString = (now = new Date()) => `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

// 「ランダム」：表示中のゲームから1本選ぶ（0本なら null）。random は 0 以上 1 未満を返す関数（テストで差し替える）
export const pickRandom = (games, random = Math.random) => {
    if (games.length === 0) return null;
    return games[Math.min(games.length - 1, Math.floor(random() * games.length))];
};

// 「ランダム」の候補：表示中のゲームから、重ならないように最大 count 本をランダムに選ぶ（games 自体は変えない）。random は上と同じ
export const CANDIDATES = 9;
export const pickCandidates = (games, random = Math.random, count = CANDIDATES) => {
    const rest = [...games];
    const out = [];
    while (out.length < count && rest.length > 0) {
        out.push(rest.splice(Math.min(rest.length - 1, Math.floor(random() * rest.length)), 1)[0]);
    }
    return out;
};

export const EMPTY_STATE = Object.freeze({
    q: '', players: null, genres: Object.freeze([]), times: Object.freeze([]), weights: Object.freeze([]), sort: null, fav: false, open: false, played: null
});

// 検索のための文字の正規化：全角・半角をそろえ、大文字を小文字に、欧文のアクセントを外し（é → e）、
// カタカナをひらがなにし、空白と区切りの記号を除く
export const normalize = (text) => String(text)
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60))
    .replace(/[\s・･\-‐–—_:：!！?？'’"“”.,、。&＆()（）「」『』]/g, '');

// 検索の言い換え。名前に書いていなくても、ジャンル・人数・遊びやすさの言葉で探せるようにする（data-keywords に入れる）。
// 1文字の検索語（「2」「ろ」など）には使わない（matches）。名前・別名に当たったものを先に出す（searchRank）
export const GENRE_KEYWORDS = Object.freeze({
    'ボードゲーム': ['ボドゲ', 'ボードゲーム'],
    'ボードゲーム以外': ['ボードゲーム以外'],
    'カードゲーム': ['カード', 'カードゲーム'],
    'トランプ': ['トランプ', 'playingcards'],
    'ダイス': ['ダイス', 'さいころ', 'サイコロ', '賽'],
    'タイル配置': ['タイル', 'タイル配置'],
    'アブストラクト': ['アブストラクト', '二人零和', '2人対戦'],
    '協力': ['協力', 'きょうりょく', 'coop', 'cooperative'],
    'パズル': ['パズル', 'ひとりパズル', 'ロジック'],
    'リアルタイム': ['リアルタイム', 'アクション', '反射'],
    'スポーツ': ['スポーツ']
});
const PLAYER_WORDS = { 1: ['ひとり', 'ソロ', '1人用'], 2: ['ふたり', '二人', '2人用'], 3: ['3人用', 'さんにん'], 4: ['4人用', 'よにん'] };
export const searchKeywords = ({ genres = [], players = [], minutes = null, weight = null, online = false }) => {
    const words = genres.flatMap((genre) => GENRE_KEYWORDS[genre] ?? [genre]);
    for (const n of players) words.push(...(PLAYER_WORDS[n] ?? [`${n}人用`]), `${n}人`);
    if (online) words.push('オンライン', 'ネット対戦');
    if (minutes && minutes[1] <= 15) words.push('短時間', 'さくっと', 'サクッと');
    if (weight != null && weight <= 2) words.push('かんたん', '簡単', '初心者', '入門');
    if (weight != null && weight >= 4) words.push('じっくり', 'むずかしい', '重量級');
    return [...new Set(words.map(normalize))].join('/');
};

export const parseState = (search, genres) => {
    const params = new URLSearchParams(search);
    const players = Number(params.get('players'));
    const picked = params.getAll('genre');
    const legacyEasy = params.get('easy') === '1';
    const pick = (key, choices) => (choices.includes(params.get(key)) ? params.get(key) : null);
    return {
        q: (params.get('q') ?? '').slice(0, 100),
        players: PLAYER_CHOICES.includes(players) ? players : null,
        // 並びはジャンルの一覧の順にそろえ、重なりと知らない値は捨てる
        genres: genres.filter((genre) => picked.includes(genre)),
        // 時間と難しさも、並びは選択肢の順にそろえる
        times: TIME_CHOICES.filter((choice) => params.getAll('time').includes(choice) || (legacyEasy && BEGINNER_TIMES.includes(choice))),
        weights: WEIGHT_CHOICES.filter((choice) => params.getAll('weight').includes(choice) || (legacyEasy && BEGINNER_WEIGHTS.includes(choice))),
        sort: pick('sort', SORT_CHOICES),
        fav: params.get('fav') === '1',
        open: params.get('panel') === 'open',
        played: pick('played', PLAYED_CHOICES)
    };
};

// 既定の値は URL に書かない（何も絞っていなければ ? もつけない）
export const stateToSearch = (state) => {
    const params = new URLSearchParams();
    if (state.q.trim()) params.set('q', state.q.trim());
    if (state.players) params.set('players', String(state.players));
    for (const genre of state.genres) params.append('genre', genre);
    for (const time of state.times) params.append('time', time);
    for (const weight of state.weights) params.append('weight', weight);
    if (state.sort) params.set('sort', state.sort);
    if (state.fav) params.set('fav', '1');
    if (state.open) params.set('panel', 'open');
    if (state.played) params.set('played', state.played);
    const text = params.toString();
    return text ? `?${text}` : '';
};

export const isEmptyState = (state) => !state.q.trim() && !state.fav && !state.played && activeFilterCount(state) === 0;

// 一覧の見出し。何も絞っていなければ「すべてのゲーム（176本）」、絞っていれば「条件に合うゲーム（12本）」
export const resultsHeading = (filtered, shown, total) => filtered ? `条件に合うゲーム（${shown}本）` : `すべてのゲーム（${total}本）`;

// 「絞り込み」の欄の中で選んでいる条件の数（人数は1つ、時間・難しさ・ジャンルは選んだ数）。閉じていても「絞り込み（2）」と出す
export const activeFilterCount = (state) => (state.players ? 1 : 0) + state.times.length + state.weights.length + state.genres.length;

// 「解除」：欄の中の条件だけを外す（検索の文字と、並べる順と、欄の開け閉めと、欄の外のボタン（お気に入り・遊んだこと）は残す）
// 遊んだこと：null（絞らない）→ 'yes'（プレイ済）→ 'no'（未プレイ）→ null の順に、ボタンを押すたびに変わる
export const nextPlayed = (played) => (played === 'yes' ? 'no' : played === 'no' ? null : 'yes');
export const clearFilters = (state) => ({ ...state, players: null, genres: [], times: [], weights: [] });

// 複数選べるボタン（時間・難しさ・ジャンル）を押したとき：選んでいなければ足し、選んでいれば外す（並びは選択肢の順）
export const toggleChoice = (selected, value, choices) => choices.filter((c) => (c === value) !== selected.includes(c));

// game は { search（正規化した名前・原題・フォルダ名）, players（人数の一覧）, genres, minutes（[短い, 長い] か null）, weight（1〜5 か null）, fav（お気に入りか）, played（遊んだことがあるか）}
// 時間や難しさを書いていないゲームは、その条件を選んだときには出さない
export const queryWords = (q) => q.split(/[\s　]+/).map(normalize).filter(Boolean);
export const matches = (game, state) => {
    const words = queryWords(state.q);
    if (!words.every((word) => game.search.includes(word) || (word.length >= 2 && (game.keywords ?? '').includes(word)))) return false;
    if (state.fav && !game.fav) return false;
    if (state.players === MANY_PLAYERS && !game.players.some((n) => n >= MANY_PLAYERS)) return false;
    if (state.players && state.players !== MANY_PLAYERS && !game.players.includes(state.players)) return false;
    if (state.played === 'yes' && !game.played) return false;
    if (state.played === 'no' && game.played) return false;
    if (state.genres.length > 0 && !state.genres.some((genre) => game.genres.includes(genre))) return false;
    if (state.times.length > 0 && !state.times.includes(game.timeLevel)) return false;
    if (state.weights.length > 0 && !state.weights.includes(game.weightLevel)) return false;
    return true;
};

// 「遊んだことのないゲーム」の並び：一覧の順のまま、遊んだものを除く
export const unplayedOnly = (games) => games.filter((game) => !game.played);

// 並べる順の比べ方（同じなら一覧の順のまま。時間や難しさのないゲームは後ろ）
const byTime = (a, b) => (a.minutes?.[0] ?? Infinity) - (b.minutes?.[0] ?? Infinity) || (a.minutes?.[1] ?? Infinity) - (b.minutes?.[1] ?? Infinity);
const byWeight = (a, b) => (a.weight ?? Infinity) - (b.weight ?? Infinity);
// 新着順：追加日の新しい順。追加日のないものは最後（同じなら一覧の順のまま）
const byAdded = (a, b) => (a.added ? (b.added ? (a.added < b.added ? 1 : a.added > b.added ? -1 : 0) : -1) : b.added ? 1 : 0);
// 検索の当たり具合（小さいほど先）：0 名前の頭、1 名前の中、2 原題・別名・フォルダ名、3 言い換え（ジャンル・人数など）。語が複数なら、いちばん遠いもの
export const searchRank = (game, words) => Math.max(0, ...words.map((word) => {
    const names = (game.name ?? '').split('/').filter(Boolean);
    if (names.some((name) => name.startsWith(word))) return 0;
    if (names.some((name) => name.includes(word))) return 1;
    return game.search.includes(word) ? 2 : 3;
}));
export const sortGames = (games, sort, q = '') => {
    const words = queryWords(q);
    if (!sort && words.length > 0) return [...games].sort((a, b) => searchRank(a, words) - searchRank(b, words));
    if (sort === 'time') return [...games].sort((a, b) => byTime(a, b) || byWeight(a, b));
    if (sort === 'weight') return [...games].sort((a, b) => byWeight(a, b) || byTime(a, b));
    if (sort === 'new') return [...games].sort(byAdded);
    return [...games];
};

// 一覧の標準の並び：日本語の読みの順（ひらがな・カタカナは同じ扱い）。
// 名前が仮名だけならそのまま読みとし、漢字や英字を含むときは、portal.aliases のうち仮名だけのもの（読み）を使う。
// 読みがなければ名前のまま比べる（日本語の照合では、仮名のあとに英字・漢字が来る）
const KANA_ONLY = /^[ぁ-ゖー]+$/;
const kanaReading = (name, aliases) => {
    const own = normalize(name);
    if (KANA_ONLY.test(own)) return own;
    return aliases.map(normalize).find((alias) => KANA_ONLY.test(alias)) ?? null;
};
export const readingKey = (name, aliases = []) => kanaReading(name, aliases) ?? normalize(name);
// 読みの順に入れられるか（名前が仮名だけ、または仮名だけの別名がある）。入れられないと、並びの後ろに回る
export const hasReading = (name, aliases = []) => kanaReading(name, aliases) !== null;
const collator = new Intl.Collator('ja');
// 並べ替えの比べ方。{ name, aliases, game } を持つもの。読みが同じなら名前、それも同じならフォルダ名
export const compareByReading = (a, b) => collator.compare(readingKey(a.name, a.aliases), readingKey(b.name, b.aliases))
    || collator.compare(a.name, b.name)
    || (a.game < b.game ? -1 : a.game > b.game ? 1 : 0);
