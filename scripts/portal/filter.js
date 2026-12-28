// 入口のページの検索・絞り込みの判定（画面を持たない部分）。ブラウザと node のテストの両方で読む
// 状態は { q, players, time, weight, genres, excludeGenres, subs, sort, fav, open, played } の形。
// URL の ?q=...&players=2-4&time=0-35&weight=10-80&genre=協力&genre=パズル&nogenre=スポーツ&sort=time&fav=1&panel=open と行き来する
// 人数・遊ぶ時間・難しさは、シークバーで選ぶ範囲 [最小, 最大]（null は全体＝絞らない）。人数は人数そのもの（1〜6。6は「6人以上」）、
// 時間と難しさは、全ゲームを短い順・かんたんな順に並べたときの順位（0 始まり）。範囲の中の順位のゲームが残る
// 種類の違う条件どうしは、すべてを満たすものだけ残す
// ジャンルのボタンは、押すたびに 含める（どれか1つに当たれば残す）→ 除外（取り消し線。nogenre=。そのジャンルのゲームを出さない）→ 解除 と変わる（cycleGenre）
// subs はジャンルの下の分類（sub=）。親のジャンルを含めているときだけ効く
// fav はお気に入りだけを出すか（「絞り込み」の欄の外のボタン。欄の数と「解除」には数えない）。
// 初心者向けは、状態を持たず、時間を「いちばん短い段階」、難しさを「いちばんかんたんな段階」の順位の範囲にするショートカット
// 古い URL（players=3・time=1&time=2・weight=easy・easy=1）も、同じ意味の範囲として読む（parseState の scale が要る）
// open は「絞り込み」の欄を開いているか、sort は並べる順（どちらも条件ではないので、本数の表示や「解除」には数えない）

// 人数のシークバーの両端（いちばん大きい値の 6 は「6人以上」。7人以上のゲームも 6 として扱う）
export const MANY_PLAYERS = 6;
export const PLAYER_MIN = 1;
export const PLAYER_RANGE = Object.freeze([PLAYER_MIN, MANY_PLAYERS]);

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
    const rankOf = new Map();
    const valueOf = new Map();
    const levels = choices.map((level) => ({ level, from: null, to: null, count: 0 }));
    sorted.forEach((item, rank) => {
        const info = levels[Math.floor((rank * choices.length) / sorted.length)];
        levelOf.set(item.game, info.level);
        rankOf.set(item.game, rank);
        valueOf.set(item.game, item.value);
        info.from ??= item.value;
        info.to = item.value;
        info.count++;
    });
    return { levels, levelOf, rankOf, valueOf, total: sorted.length };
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

// 範囲（順位・人数）の扱い。range は [最小, 最大]。全体（total 件の順位なら [0, total - 1]）に当たるものは、null（絞らない）にそろえる
const sameRange = (x, y) => Boolean(x) && Boolean(y) && x[0] === y[0] && x[1] === y[1];
// 順位の範囲（0 〜 total - 1）にそろえる。total が分からなければ、整数で小さい順にするだけ。全体なら null
export const normalizeRank = (range, total = null) => {
    if (!Array.isArray(range) || range.length !== 2 || !range.every(Number.isInteger)) return null;
    let [lo, hi] = [Math.min(...range), Math.max(...range)];
    if (total !== null) {
        if (total <= 0) return null;
        [lo, hi] = [Math.max(0, Math.min(lo, total - 1)), Math.max(0, Math.min(hi, total - 1))];
        if (lo === 0 && hi === total - 1) return null;
    }
    return [lo, hi];
};
export const normalizePlayers = (range) => {
    if (!Array.isArray(range) || range.length !== 2 || !range.every(Number.isInteger)) return null;
    const [lo, hi] = [Math.min(...range), Math.max(...range)].map((n) => Math.max(PLAYER_MIN, Math.min(n, MANY_PLAYERS)));
    return lo === PLAYER_MIN && hi === MANY_PLAYERS ? null : [lo, hi];
};
// 段階（levels：timeLevels・weightLevels の levels）の選んだものを、順位の範囲にする（古い URL の読み込みと、初心者向け用）。ない・選んでいなければ null
export const levelRange = (levels, selected) => {
    let start = 0;
    let lo = null;
    let hi = null;
    for (const info of levels) {
        if (selected.includes(info.level) && info.count > 0) {
            lo ??= start;
            hi = start + info.count - 1;
        }
        start += info.count;
    }
    return lo === null ? null : normalizeRank([lo, hi], start);
};

// 初心者向け：いちばん短くて、いちばんかんたんなものの順位の範囲。scale は { time: { total, levels }, weight: { total, levels } }（parseState と同じ）
export const BEGINNER_TIME_LEVEL = TIME_CHOICES[0];
export const BEGINNER_WEIGHT_LEVEL = WEIGHT_CHOICES[0];
export const beginnerRanges = (scale = {}) => ({
    time: levelRange(scale.time?.levels ?? [], [BEGINNER_TIME_LEVEL]),
    weight: levelRange(scale.weight?.levels ?? [], [BEGINNER_WEIGHT_LEVEL])
});
// いまの絞り込みが、ちょうどそのショートカットの形か（ボタンを押した見た目にする）
export const isBeginnerPreset = (state, scale = {}) => {
    const range = beginnerRanges(scale);
    return sameRange(state.time, range.time) && sameRange(state.weight, range.weight);
};
// ボタンを押したとき：ショートカットの形なら、時間と難しさを外す。そうでなければ、時間と難しさをその2つにする（人数やジャンルなどは変えない）
export const toggleBeginner = (state, scale = {}) => {
    if (isBeginnerPreset(state, scale)) return { ...state, time: null, weight: null };
    const range = beginnerRanges(scale);
    return { ...state, time: range.time, weight: range.weight };
};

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

// 「おまかせ」の1本：直前に出したもの（previous）は続けて出さない（1本しかなければ、それを出す）
export const pickAgain = (games, previous, random = Math.random) => pickRandom(games.length > 1 ? games.filter((game) => game !== previous) : games, random);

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
    q: '', players: null, time: null, weight: null, genres: Object.freeze([]), excludeGenres: Object.freeze([]), subs: Object.freeze([]), sort: null, fav: false, open: false, played: null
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

// 長音（と波線）の有無の違いを吸収して当てる。短い語は当たりすぎるので、長音を除いて2文字以上のときだけ
const loose = (text) => text.replace(/[ー〜~]/g, '');
export const includesWord = (text, word) => text.includes(word) || (loose(word).length >= 2 && loose(text).includes(loose(word)));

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
export const searchKeywords = ({ genres = [], subs = [], players = [], minutes = null, weight = null, online = false }) => {
    const words = genres.flatMap((genre) => GENRE_KEYWORDS[genre] ?? [genre]);
    words.push(...subs);
    for (const n of players) words.push(...(PLAYER_WORDS[n] ?? [`${n}人用`]), `${n}人`);
    if (online) words.push('オンライン', 'ネット対戦');
    if (minutes && minutes[1] <= 15) words.push('短時間', 'さくっと', 'サクッと');
    if (weight != null && weight <= 2) words.push('かんたん', '簡単', '初心者', '入門');
    if (weight != null && weight >= 4) words.push('じっくり', 'むずかしい', '重量級');
    return [...new Set(words.map(normalize))].join('/');
};

// ジャンルの下の分類。親のジャンル（parents のどれか）を含めているときだけ、ボタンを出して効かせる。
// どのゲームがどれに入るかは metadata.mjs の SUBGENRE_GAMES
export const SUBGENRE_GROUPS = Object.freeze([
    { parents: ['カードゲーム', 'トランプ'], subs: ['トリックを取る', '出し切る', 'ソリティア', '役を作る', '賭ける・はったり'] },
    { parents: ['パズル'], subs: ['数字', '線と道', '塗る・分ける', '動かす', '言葉', '消す・落ちもの'] }
]);
export const SUBGENRES = Object.freeze(SUBGENRE_GROUPS.flatMap((group) => group.subs));
// いま選べる分類（含めているジャンルが親のもの）
export const availableSubgenres = (genres = []) => SUBGENRE_GROUPS.filter((group) => group.parents.some((parent) => genres.includes(parent))).flatMap((group) => group.subs);
// 含めているジャンルのどれかに当たり、そのジャンルで分類を選んでいれば分類にも当たるか。
// 「カードゲーム＋パズル」で「ソリティア」を選んだら、ソリティアと全部のパズルが残る
const matchesGenres = (game, genres, subs) => genres.some((genre) => {
    if (!game.genres.includes(genre)) return false;
    const own = subs.filter((sub) => availableSubgenres([genre]).includes(sub));
    return own.length === 0 || own.some((sub) => (game.subs ?? []).includes(sub));
});

// 古い「ボードゲーム以外」のボタンのジャンル名（metadata.mjs の NON_BOARD_GENRE と同じ。metadata.mjs は node 専用なので、ここに写す）
const NON_BOARD_GENRE = 'ボードゲーム以外';
// 範囲の URL の書き方は「最小-最大」（time=0-35）。上が端（全体の最後）のときは「100-」と番号を書かない（ゲームが増えても端のまま）。古い書き方の段階（time=1&time=2・weight=easy）は levels で順位の範囲にする
const parseRange = (values, scale, choices) => {
    for (const value of values) {
        const m = /^(\d+)-(\d*)$/.exec(value);
        // 上が空（端）は、いまの全体の最後。全体の数が分からなければ読まない
        const hi = m?.[2] === '' ? (scale?.total ?? 0) - 1 : Number(m?.[2]);
        if (m && hi >= 0) return normalizeRank([Number(m[1]), hi], scale?.total ?? null);
    }
    const levels = choices.filter((choice) => values.includes(choice));
    return levels.length > 0 && scale ? levelRange(scale.levels ?? [], levels) : null;
};
// scale は { time: { total, levels }, weight: { total, levels } }（全ゲームの順位の数と、段階ごとの本数。build-site.mjs が書き出す）。なくても読める
export const parseState = (search, genres, scale = {}) => {
    const params = new URLSearchParams(search);
    const picked = params.getAll('genre');
    const legacyEasy = params.get('easy') === '1';
    const pick = (key, choices) => (choices.includes(params.get(key)) ? params.get(key) : null);
    const playersText = params.get('players') ?? '';
    const playersMatch = /^(\d+)(?:-(\d+))?$/.exec(playersText);
    const timeRange = parseRange(params.getAll('time'), scale.time, TIME_CHOICES);
    const weightRange = parseRange(params.getAll('weight'), scale.weight, WEIGHT_CHOICES);
    const beginner = legacyEasy ? beginnerRanges(scale) : { time: null, weight: null };
    // 古い「ボードゲーム以外」のボタンは、なくなった。genre=ボードゲーム以外 は「ボードゲームを除外」と同じ意味に読む
    const legacyNonBoard = picked.includes(NON_BOARD_GENRE) ? ['ボードゲーム'] : [];
    const exclude = [...params.getAll('nogenre'), ...legacyNonBoard];
    const included = genres.filter((genre) => picked.includes(genre));
    return {
        q: (params.get('q') ?? '').slice(0, 100),
        players: playersMatch ? normalizePlayers([Number(playersMatch[1]), Number(playersMatch[2] ?? playersMatch[1])]) : null,
        // 並びはジャンルの一覧の順にそろえ、重なりと知らない値は捨てる
        genres: included,
        subs: availableSubgenres(included).filter((sub) => params.getAll('sub').includes(sub)),
        // 除外するジャンル（含めるほうにも書いてあれば、含めるほうを優先する）
        excludeGenres: genres.filter((genre) => exclude.includes(genre) && !picked.includes(genre)),
        time: timeRange ?? beginner.time,
        weight: weightRange ?? beginner.weight,
        sort: pick('sort', SORT_CHOICES),
        fav: params.get('fav') === '1',
        open: params.get('panel') === 'open',
        played: pick('played', PLAYED_CHOICES)
    };
};

// 既定の値は URL に書かない（何も絞っていなければ ? もつけない）
export const stateToSearch = (state, scale = {}) => {
    const rangeText = ([lo, hi], total) => (total && hi >= total - 1 ? `${lo}-` : `${lo}-${hi}`);
    const params = new URLSearchParams();
    if (state.q.trim()) params.set('q', state.q.trim());
    if (state.players) params.set('players', `${state.players[0]}-${state.players[1]}`);
    for (const genre of state.genres) params.append('genre', genre);
    for (const genre of state.excludeGenres ?? []) params.append('nogenre', genre);
    for (const sub of state.subs ?? []) params.append('sub', sub);
    if (state.time) params.set('time', rangeText(state.time, scale.time?.total));
    if (state.weight) params.set('weight', rangeText(state.weight, scale.weight?.total));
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

// 「絞り込み」の欄の中で選んでいる条件の数（人数・時間・難しさは、範囲を狭めていれば1つずつ。ジャンルは選んだ数）。閉じていても「絞り込み（2）」と出す
export const activeFilterCount = (state) => (state.players ? 1 : 0) + (state.time ? 1 : 0) + (state.weight ? 1 : 0) + state.genres.length + (state.excludeGenres?.length ?? 0) + (state.subs?.length ?? 0);

// 「解除」：欄の中の条件だけを外す（検索の文字と、並べる順と、欄の開け閉めと、欄の外のボタン（お気に入り・遊んだこと）は残す）
// 遊んだこと：null（絞らない）→ 'yes'（プレイ済）→ 'no'（未プレイ）→ null の順に、ボタンを押すたびに変わる
export const nextPlayed = (played) => (played === 'yes' ? 'no' : played === 'no' ? null : 'yes');
export const clearFilters = (state) => ({ ...state, players: null, time: null, weight: null, genres: [], excludeGenres: [], subs: [] });

// 複数選べるボタン（ジャンル）を押したとき：選んでいなければ足し、選んでいれば外す（並びは選択肢の順）
export const toggleChoice = (selected, value, choices) => choices.filter((c) => (c === value) !== selected.includes(c));

// ジャンルのボタンを押したとき：選んでいなければ「含める」、含めていれば「除外」、除外していれば解除（並びは選択肢の順）
export const cycleGenre = (state, value, choices) => {
    const included = state.genres.includes(value);
    const excluded = (state.excludeGenres ?? []).includes(value);
    const without = (list) => list.filter((c) => c !== value);
    const order = (list) => choices.filter((c) => list.includes(c));
    // 親のジャンルを外した分類は、一緒に外す
    const withSubs = (next) => ({ ...next, subs: (state.subs ?? []).filter((sub) => availableSubgenres(next.genres).includes(sub)) });
    if (included) return withSubs({ genres: without(state.genres), excludeGenres: order([...(state.excludeGenres ?? []), value]) });
    if (excluded) return withSubs({ genres: [...state.genres], excludeGenres: without(state.excludeGenres) });
    return withSubs({ genres: order([...state.genres, value]), excludeGenres: [...(state.excludeGenres ?? [])] });
};

// 変わった遊び方（package.json の portal.variants）の検索。語が当たった遊び方の名前（元の表記）を返す。
// 当たり：遊び方の名前の一部（1文字は漢字だけ。「霧」など）か、「霧のチェス」「目隠し五目並べ」のように、遊び方（と「の」）にゲームの名前の頭を続けた形
const variantsFor = (game, word) => (game.variants ?? []).filter((variant) => {
    const text = normalize(variant);
    if ((word.length >= 2 || /\p{Script=Han}/u.test(word)) && text.includes(word)) return true;
    if (!word.startsWith(text)) return false;
    const rest = word.slice(text.length).replace(/^の/, '');
    return rest.length > 0 && (game.name ?? '').split('/').some((name) => name.startsWith(rest));
});
// ゲームの札に出す、当たった遊び方（名前・原題に当たった語は数えない。重なりなし）
export const variantHits = (game, q) => [...new Set(queryWords(q).filter((word) => !includesWord(game.search, word)).flatMap((word) => variantsFor(game, word)))];

// 遊び方を選んだ状態でゲームを開く URL（受け取る側は variant-open.js。招待の ?room= とは混ざらないように # で渡す）
export const variantHref = (gameHref, variant) => `${gameHref}#asobi=${encodeURIComponent(variant)}`;

// game は { description（正規化した説明。読み込むまでは空）, subs（下の分類）, search（正規化した名前・原題・フォルダ名）, variants（変わった遊び方の名前）, players（人数の一覧）, genres, minutes（[短い, 長い] か null）, weight（1〜5 か null）,
//   timeRank・weightRank（全ゲームの中での順位。0 始まり。書いていなければ null）, fav（お気に入りか）, played（遊んだことがあるか）}
// 時間や難しさを書いていないゲームは、その範囲を狭めたときには出さない
export const queryWords = (q) => q.split(/[\s　]+/).map(normalize).filter(Boolean);
export const matches = (game, state) => {
    const words = queryWords(state.q);
    if (!words.every((word) => includesWord(game.search, word) || (word.length >= 2 && (includesWord(game.keywords ?? '', word) || includesWord(game.description ?? '', word))) || variantsFor(game, word).length > 0)) return false;
    if (state.fav && !game.fav) return false;
    // 人数：範囲の中の人数で遊べるものを残す（7人以上は「6人以上」として数える。5〜5 なら5人ちょうどで遊べるもの）
    if (state.players && !game.players.some((n) => Math.min(n, MANY_PLAYERS) >= state.players[0] && Math.min(n, MANY_PLAYERS) <= state.players[1])) return false;
    if (state.played === 'yes' && !game.played) return false;
    if (state.played === 'no' && game.played) return false;
    if (state.genres.length > 0 && !matchesGenres(game, state.genres, state.subs ?? [])) return false;
    if ((state.excludeGenres ?? []).some((genre) => game.genres.includes(genre))) return false;
    if (state.time && !(Number.isInteger(game.timeRank) && game.timeRank >= state.time[0] && game.timeRank <= state.time[1])) return false;
    if (state.weight && !(Number.isInteger(game.weightRank) && game.weightRank >= state.weight[0] && game.weightRank <= state.weight[1])) return false;
    return true;
};

// 並べる順の比べ方。シークバーの絞りと同じ順位（timeRank・weightRank）で並べる（時間や難しさのないゲームは後ろ）
const byTime = (a, b) => (a.timeRank ?? Infinity) - (b.timeRank ?? Infinity);
const byWeight = (a, b) => (a.weightRank ?? Infinity) - (b.weightRank ?? Infinity);
// 新着順：追加日の新しい順。追加日のないものは最後（同じなら一覧の順のまま）
const byAdded = (a, b) => (a.added ? (b.added ? (a.added < b.added ? 1 : a.added > b.added ? -1 : 0) : -1) : b.added ? 1 : 0);
// 検索の当たり具合（小さいほど先）：0 名前の頭、1 名前の中、2 原題・別名・フォルダ名、2.5 変わった遊び方、3 言い換え（ジャンル・人数など）、4 説明の文だけ。語が複数なら、いちばん遠いもの
export const searchRank = (game, words) => Math.max(0, ...words.map((word) => {
    const names = (game.name ?? '').split('/').filter(Boolean);
    if (names.some((name) => name.startsWith(word))) return 0;
    if (names.some((name) => includesWord(name, word))) return 1;
    if (includesWord(game.search, word)) return 2;
    if (variantsFor(game, word).length > 0) return 2.5;
    return !includesWord(game.keywords ?? '', word) && includesWord(game.description ?? '', word) ? 4 : 3;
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

// 絞り込み・並び替えの最終状態の保存（localStorage の asobiba.last-filters。設定の rememberFilters がオンのときだけ使う）
// 保存するのは URL と同じ書き方（?genre=...）。検索の文字と「絞り込み」の欄の開け閉めは、保存しない
export const LAST_FILTERS_KEY = 'asobiba.last-filters';
const CONDITION_KEYS = ['q', 'players', 'genre', 'nogenre', 'sub', 'time', 'weight', 'sort', 'fav', 'played', 'easy'];
// URL に条件の指定があるか（あれば、保存した状態より URL を優先する。panel=open だけなら条件ではない）
export const hasExplicitConditions = (search) => { const params = new URLSearchParams(search); return CONDITION_KEYS.some((key) => params.has(key)); };
export const filtersToSave = (state, scale) => stateToSearch({ ...state, q: '', open: false }, scale);
export const createFilterMemory = ({ storage, scale } = {}) => ({
    // 保存した状態の URL の書き方（なければ空）
    load() {
        try {
            const text = storage?.getItem(LAST_FILTERS_KEY) ?? '';
            return typeof text === 'string' && text.startsWith('?') ? text : '';
        } catch {
            return '';
        }
    },
    // 何も絞っていなければ、空の文字を保存する（保存を消す代わり。load は空を「なし」として読む）
    save(state) {
        try {
            const text = filtersToSave(state, scale);
            storage?.setItem(LAST_FILTERS_KEY, text);
        } catch {
            // 保存できなくても、表示には関係ない
        }
    }
});
