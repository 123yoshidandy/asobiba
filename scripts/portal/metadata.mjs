// 入口のページ（ゲームの一覧）の検索・絞り込みに使う、ゲームごとの情報を集める
// - 人数：公開するコードの export const MIN_PLAYERS・MAX_PLAYERS・PLAYERS・PLAYER_COUNT・PLAYER_COUNTS から取る。
//   ないときは package.json の portal.players（[2] や [1, 2, 3, 4] のような、遊べる人数の一覧）を使う
// - オンライン対戦：画面側の netplay-kit の写し（公開するフォルダの js/netplay/）と、サーバーの定義（server/src/game-definition.js）の両方があるか。
//   画面側の写しがなく、server/src/game-definition.js（ゲームの定義）だけのゲームは、まだ画面から対戦できないので含めない
// - 原題とジャンル：package.json の portal.original と portal.genres に書く（コードからは分からないため）。
//   portal.aliases（読みや別名）は任意
// - 変わった遊び方の名前：portal.variants（任意。一覧の検索で名前から見つけるための短い名前の一覧。例 ["霧", "逆ルール"]）。
//   強さ・人数・持ち時間・盤の大きさだけの違いは入れない
//   一覧の検索では「ゲーム名：遊び方」のリンクになる。押すと variant-choices.mjs が index.html の選択肢と突き合わせて、その遊び方を選んだ状態で開く
//   （名前と選択肢の文字が違って選べないときは、VARIANT_OVERRIDES に足す）
// - 標準の52枚のトランプ（スート・ランク）で遊ぶゲームは、package.json の portal.playingCards を true にする。
//   ジャンル「トランプ」は portal.genres に書かず、ここから付ける（花札・UNO 型・専用カードのゲームは含めない）
// - 遊ぶ時間と難しさ：package.json の portal.minutes と portal.weight に書く（docs/standards.md の portal-meta）
//   minutes：このブラウザ版で1ゲーム（パズルは1問）を遊ぶ分数。20 か、幅があれば [20, 30]。
//     原作の箱の時間をもとに、CPU の手番がすぐ終わる分を短くする
//   weight：難しさ 1〜5（1・2 かんたん、3 ふつう、4・5 むずかしい）。BoardGameGeek の重さ（Weight）を
//     1.5・2.2・2.9・3.6 で区切って丸める。伝統ゲームのように、ルールがよく知られているものは下げてよい
//   書き方の誤りは errors、書いていないだけのときは warnings に入れる（作りかけのゲームを止めないため。いずれ errors にする）
// 例: "portal": { "original": "Azul", "genres": ["タイル配置"], "minutes": [15, 30], "weight": 2 }
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { publicDirOf, readPackage } from '../lib/games.mjs';

// ジャンルの一覧（この順で絞り込みのボタンを並べる）。portal.genres はこの中から1つ以上選ぶ
export const GENRES = [
    'ボードゲーム', 'ボードゲーム以外', 'カードゲーム', 'トランプ', 'ダイス', 'タイル配置', 'アブストラクト', '協力', 'パズル', 'リアルタイム', 'スポーツ'
];

// 自動で付くジャンル（portal.genres には書かない）。「ボードゲーム以外」は、ジャンル「ボードゲーム」を持たないゲームに付く
export const NON_BOARD_GENRE = 'ボードゲーム以外';

// ジャンルの下の分類（名前は filter.js の SUBGENRE_GROUPS と同じ）。package.json の portal の欄やゲームの名前からは決められないので、ここに一覧で持つ。
// どれにも入らないゲームがあってもよい
const SUBGENRE_LISTS = {
    'トリックを取る': 'belote bezique briscola euchre gonin-kan hearts mini-bridge napoleon oh-hell pinochle piquet sixty-six skat spades the-crew whist',
    '出し切る': 'big-two crazy-eights daifugo dou-dizhu doubt durak fixed-hand go-boom kings-corner mau-mau old-maid page-one palace sevens speed spit spite-and-malice the-game tichu',
    'ソリティア': 'accordion calculation clock-solitaire couple forty-thieves freecell golf-solitaire klondike monte-carlo pyramid spider tripeaks yukon',
    '役を作る': 'bohnanza canasta coloretto cribbage gin-rummy go-fish go-stop hanaawase jaipur koi-koi mahjong rummy sea-salt-paper seven-bridge sushi-go yaniv',
    '賭ける・はったり': 'animal-derby baccarat blackjack cockroach-poker coup draw-poker indian-poker oicho-kabu seven-card-stud skull texas-holdem three-card-poker video-poker',
    '数字': 'binary-grid calcudoku dot-numbers fillomino futoshiki kakurasu kakuro killer-sudoku letter-sums skyscrapers sudoku suguru',
    '線と道': 'country-road hashi knight-walk masyu number-trail numberlink one-stroke simple-loop slant slitherlink water-pipes yajilin',
    '塗る・分ける': 'aquarium bimaru creek double-choco galaxies heyawake hitori kurodoko lightup lits magnet-poles mochikoro nonogram norinori nurikabe shikaku star-battle statue-park tapa tatamibari tents white-corners yin-yang',
    '動かす': 'big-block-escape car-escape game-2048 peg-solitaire rail-switch ricochet-robots sliding-puzzle sokoban tower-of-hanoi water-sort',
    '言葉': 'pokemon-ierukana word-cross wordle',
    '消す・落ちもの': 'block-fill bubble-shot chain-drop falling-blocks fruit-merge mahjong-solitaire match-three number-pairs panel-de-pon shisen-sho triple-tile wagashi-match'
};
export const SUBGENRE_GAMES = Object.fromEntries(Object.entries(SUBGENRE_LISTS).map(([name, games]) => [name, games.split(' ')]));
export const subgenresOf = (game) => Object.keys(SUBGENRE_GAMES).filter((name) => SUBGENRE_GAMES[name].includes(game));

// netplay/ は netplay-kit の写しなので、人数の定数を探さない
const SKIP_DIRS = new Set(['node_modules', 'netplay']);

const listScripts = (dir) => (existsSync(dir) ? readdirSync(dir, { withFileTypes: true }) : []).flatMap((entry) => {
    if (SKIP_DIRS.has(entry.name)) return [];
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return listScripts(path);
    return /\.m?js$/.test(entry.name) && entry.name !== 'sw.js' ? [path] : [];
});

const range = (min, max) => Array.from({ length: max - min + 1 }, (_, i) => min + i);

// 公開するコードの export から、遊べる人数の一覧を読む。定数がなければ null
export const playersFromCode = (dir) => {
    const found = {};
    const conflicts = [];
    for (const file of listScripts(dir)) {
        const text = readFileSync(file, 'utf8');
        for (const [, name, value] of text.matchAll(/export const (MIN_PLAYERS|MAX_PLAYERS|PLAYERS|PLAYER_COUNT|PLAYER_COUNTS) = (\d+|\[[\d,\s]+\])/g)) {
            const parsed = JSON.parse(value);
            if (name in found && JSON.stringify(found[name]) !== JSON.stringify(parsed)) conflicts.push(name);
            found[name] = parsed;
        }
    }
    if (conflicts.length > 0) return { error: `${conflicts.join('・')} がファイルによって違う` };
    if (Array.isArray(found.PLAYER_COUNTS)) return { players: found.PLAYER_COUNTS };
    if (found.MIN_PLAYERS && found.MAX_PLAYERS) return { players: range(found.MIN_PLAYERS, found.MAX_PLAYERS) };
    const fixed = found.PLAYERS ?? found.PLAYER_COUNT;
    if (Number.isInteger(fixed)) return { players: [fixed] };
    return null;
};

// オンライン対戦が画面から遊べるか（画面側の写しとサーバーの定義がそろっている。手元のテスト用サーバーでは遊べる）
export const hasOnlinePlay = (gameDir, publicDir) => existsSync(join(publicDir, 'js', 'netplay'))
    && existsSync(join(gameDir, 'server', 'src', 'game-definition.js'));

// 配備したサーバーの接続先（サイトの直下の online-url.js の DEPLOYED_SERVER_URL に書いた wss:// の URL。全ゲームで1か所）
const DEPLOYED_URL = /\bDEPLOYED_SERVER_URL\s*=\s*(['"`])wss:\/\/[^'"`\s]+\1/;
export const hasDeployedServer = (urlFile) => existsSync(urlFile) && DEPLOYED_URL.test(readFileSync(urlFile, 'utf8'));

// ポータルで「オンライン」と出すのは、配備したサーバーにつながるゲームだけ（デプロイ前は、画面でもオンラインのボタンを隠す）
export const hasDeployedOnline = (gameDir, publicDir, urlFile) => hasOnlinePlay(gameDir, publicDir) && hasDeployedServer(urlFile);

const isMinutes = (n) => Number.isInteger(n) && n >= 1 && n <= 600;
// portal.minutes を [短い, 長い] にそろえる。書き方が違えば null
export const parseMinutes = (value) => {
    if (isMinutes(value)) return [value, value];
    if (Array.isArray(value) && value.length === 2 && value.every(isMinutes) && value[0] < value[1]) return [...value];
    return null;
};
export const isWeight = (value) => Number.isInteger(value) && value >= 1 && value <= 5;

// portal.variants の1つの長さの上限（一覧の札に小さく出すので、短くする）
export const VARIANT_MAX_LENGTH = 12;
const isVariantList = (value) => Array.isArray(value) && new Set(value).size === value.length
    && value.every((v) => typeof v === 'string' && v.trim() === v && v.length > 0 && v.length <= VARIANT_MAX_LENGTH && !v.includes('|'));

const isPlayerList = (value) => Array.isArray(value) && value.length > 0
    && value.every((n, i) => Number.isInteger(n) && n >= 1 && (i === 0 || n > value[i - 1]));

// ゲーム1本分の情報を集める。足りないものや食い違いは errors に入れる（入口のページは errors があっても作る）
// urlFile: 配備先の接続先のファイル（省略すると、games/ と並ぶ online-url.js）
export const gameMetadata = (gamesDir, game, { urlFile = join(gamesDir, '..', 'online-url.js') } = {}) => {
    const gameDir = join(gamesDir, game);
    const publicDir = publicDirOf(gamesDir, game);
    const portal = readPackage(gamesDir, game).portal;
    const errors = [];
    const warnings = [];

    if (!portal) errors.push('package.json に portal がない（原題とジャンルを書く）');
    const original = typeof portal?.original === 'string' ? portal.original.trim() : '';
    if (portal && !original) errors.push('portal.original（原題・英語名）がない');
    const genres = Array.isArray(portal?.genres) ? portal.genres : [];
    if (portal && genres.length === 0) errors.push('portal.genres（ジャンル）がない');
    for (const genre of genres) {
        if (genre === NON_BOARD_GENRE || genre === 'トランプ') errors.push(`portal.genres の「${genre}」は自動で付くので書かない`);
        else if (!GENRES.includes(genre)) errors.push(`portal.genres の「${genre}」は決めたジャンルにない（${GENRES.join('・')}）`);
    }
    // 読みや別名は任意（名前が漢字や英字だけのときに、ひらがなで探せるようにする）
    const aliases = portal?.aliases ?? [];
    if (!Array.isArray(aliases) || !aliases.every((a) => typeof a === 'string' && a.trim())) {
        errors.push('portal.aliases は、読みや別名の文字列の一覧で書く');
    }

    if (portal?.variants !== undefined && !isVariantList(portal.variants)) {
        errors.push(`portal.variants は、変わった遊び方の名前（${VARIANT_MAX_LENGTH}文字まで。重なりと「|」はなし）の一覧で書く`);
    }

    if (portal?.playingCards !== undefined && typeof portal.playingCards !== 'boolean') {
        errors.push('portal.playingCards は true か false で書く');
    }

    const fromCode = playersFromCode(publicDir);
    if (fromCode?.error) errors.push(fromCode.error);
    if (portal?.players !== undefined && !isPlayerList(portal.players)) {
        errors.push('portal.players は、小さい順の人数の一覧（例：[2, 3, 4]）で書く');
    }
    const declared = isPlayerList(portal?.players) ? portal.players : null;
    const players = fromCode?.players ?? declared ?? [];
    if (!fromCode?.players && !declared) {
        errors.push('人数が分からない（コードに MIN_PLAYERS・MAX_PLAYERS などがないので、portal.players に書く）');
    }
    if (fromCode?.players && declared && JSON.stringify(fromCode.players) !== JSON.stringify(declared)) {
        errors.push(`portal.players（${declared.join(',')}）が、コードの人数（${fromCode.players.join(',')}）と違う`);
    }

    const minutes = parseMinutes(portal?.minutes);
    if (portal?.minutes === undefined) warnings.push('portal.minutes（遊ぶ時間の分数）がない');
    else if (!minutes) errors.push('portal.minutes は、1〜600 の分数（例：20）か、小さい順の2つ（例：[20, 30]）で書く');
    const weight = isWeight(portal?.weight) ? portal.weight : null;
    if (portal?.weight === undefined) warnings.push('portal.weight（難しさ 1〜5）がない');
    else if (!weight) errors.push('portal.weight は、1〜5 の整数で書く');

    return {
        players,
        online: hasDeployedOnline(gameDir, publicDir, urlFile),
        original,
        aliases: Array.isArray(aliases) ? aliases.filter((a) => typeof a === 'string') : [],
        variants: isVariantList(portal?.variants) ? portal.variants : [],
        genres: GENRES.filter((genre) => genres.includes(genre) || (genre === 'トランプ' && portal?.playingCards === true)
            || (genre === NON_BOARD_GENRE && !genres.includes('ボードゲーム'))),
        minutes,
        weight,
        errors,
        warnings
    };
};
