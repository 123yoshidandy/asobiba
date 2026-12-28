// 一覧の検索から遊び方を選んで開くための、ビルド時の対応表（build-site.mjs が使う）
// portal.variants の名前を、ゲームの index.html にある選択肢（ラジオ・スイッチ・select）と突き合わせて、押すものを決める
// ここで決められない名前（JS が作る選択肢など）は、開いたときに variant-open.js が同じ名前のボタンを探す

// index.html の文字からは決められないもの（名前と文字が違う・JS が選択肢を作る）。ゲーム → 名前 → CSS セレクタ（順に押すときは配列）
// ここにも上の突き合わせにもない名前は、一覧ではリンクにしない。足したら scripts/variant-open-check.mjs で確かめる
const at = (id, data, value) => `#${id} [data-${data}="${value}"]`;
export const VARIANT_OVERRIDES = {
    'achi': { '駒3個のタパタン': at('pieces', 'value', '3') },
    'air-hockey': { '玉が2つ': at('pucks-pick', 'pucks', '2'), '動くゴール': at('goal-pick', 'goal', 'moving') },
    'backgammon': { '短い対局': at('checkers', 'short', 'on') },
    'ball-pyramid': { '列でも戻せる': at('variant', 'value', 'line') },
    'battleship': { '命中でもう一度': '#chain', '艦が動く': '#mobile' },
    'big-two': { 'ティエンレン': at('rule', 'rule', 'tienlen') },
    'blackjack': { '親の札が見える': at('exposed', 'value', 'on'), '親が2人': at('dealers', 'value', '2'), 'スパニッシュ21': at('spanish', 'value', 'on') },
    'breakthrough': { '先後の入れ替え': at('swap-rule', 'value', 'on') },
    'briscola': { 'キアマータ': at('count', 'count', '5') },
    'calcudoku': { '記号なし': at('variant', 'variant', 'noop') },
    'canasta': { 'ハンド&フット': at('variant', 'variant', 'handfoot') },
    'carcassonne': { '川から始める': at('river-choice', 'river', 'on') },
    'card-war': { '戦略モード': at('mode', 'value', 'strategy') },
    'chain-drop': { '連鎖の問題': at('screen-title', 'mode', 'puzzle') },
    'chess': { 'ポーンの大軍': at('variant', 'value', 'horde'), '1手番に2回指す': at('variant', 'value', 'marseillais'), '手番の指し数が増える': at('variant', 'value', 'progressive') },
    'concentration': { '3枚そろえる': at('size-select', 'value', '3'), '4枚そろえる': at('size-select', 'value', '4'), '札の入れ替え': at('swap-select', 'value', 'on') },
    'connect-four': { '逆ルール': at('rule', 'value', 'misere'), '目隠し': at('blind', 'value', 'rival'), '3人で対戦': at('rule', 'value', 'three') },
    'connect6': { '目隠し': at('blind', 'value', 'rival') },
    'crazy-eights': { '重ねて出す': at('stack', 'value', 'on'), '手札の交換': at('swap', 'value', 'on') },
    'cribbage': { '3人打ち': at('players', 'players', '3'), '4人ペア戦': at('players', 'players', '4') },
    'daifugo': {
        'チーム戦': at('team', 'team', 'team'),
        '階段': at('rules', 'rule', 'stairs'),
        '縛り': at('rules', 'rule', 'bind'),
        'スペ3返し': at('rules', 'rule', 'spade3'),
        '11バック': at('rules', 'rule', 'jback'),
        '7渡し': at('rules', 'rule', 'give7'),
        '10捨て': at('rules', 'rule', 'throw10'),
        '5飛び': at('rules', 'rule', 'skip5'),
        '9リバース': at('rules', 'rule', 'rev9'),
        '禁止上がり': at('rules', 'rule', 'ban')
    },
    'dominoes': { '四方に伸ばす': at('rule', 'value', 'on'), 'オールファイブ': at('rule', 'value', 'fives') },
    'dou-dizhu': { 'ワイルドあり': at('laizi', 'laizi', 'on') },
    'doubt': { '宣言は前後も可': at('near', 'value', 'on') },
    'draw-poker': { '弱い手が勝つ': at('goal', 'value', 'on'), 'バドゥーギ': at('goal', 'value', 'badugi') },
    'falling-blocks': { '2人で協力': at('screen-title', 'coop', 'two'), 'CPU対戦': at('screen-title', 'coop', 'versus') },
    'forty-thieves': { 'ストリーツ': at('rule', 'rule', 'streets') },
    'freecell': { 'セル2〜4個': at('cell-count', 'value', '3') },
    'game-2048': { '壁のある盤': at('variant', 'variant', 'wall') },
    'gin-rummy': { 'オクラホマ': at('limit', 'limit', 'on') },
    'gonin-kan': { '関係を公開': at('rules', 'rule', 'open') },
    'hanabi': { '虹色': at('variant-select', 'value', 'rainbow') },
    'hearts': { 'チーム戦': at('team', 'team', 'team'), '全取りで−26': at('moon', 'moon', 'subtract'), 'ダイヤのJで−10': at('jack', 'jack', 'on') },
    'hex': { '逆ヘックス': at('rex-rule', 'value', 'on'), '三角の盤': at('shape', 'value', 'triangle') },
    'hit-and-blow': { '嘘つき': at('lie-select', 'value', 'on'), '同じ色も使える': at('repeat-select', 'value', 'on'), '3〜5個': at('length-select', 'value', '5') },
    'hnefatafl': { '丸腰の王': at('king', 'value', 'unarmed') },
    'killer-sudoku': { '計算まぜ': at('variant', 'variant', 'mix') },
    'kingdomino': { '中王国': at('rule-select', 'rule', 'middleKingdom'), '調和': at('rule-select', 'rule', 'harmony') },
    'klondike': { 'ベガス（点）': at('vegas', 'vegas', 'on') },
    'liars-dice': { 'ぴったり指摘': at('spot', 'spot', 'on') },
    'lights-out': { '3段階の明るさ': at('variant', 'variant', 'three'), '六角の盤': at('variant', 'variant', 'hex') },
    'lost-cities': { '6色目の紫': at('colors-select', 'colors', '6') },
    'love-letter': { '5〜8人戦': at('player-count', 'count', '5') },
    'masyu': { '端がつながる': at('variant', 'variant', 'wrap') },
    'mexican-train': { 'チキンフット': at('variant', 'value', 'chickenfoot') },
    'minesweeper': { '六角の盤': '#hex', '端がつながる': '#torus', '地雷が複数': '#multi', '道をたどる': '#path', 'うそつきの数字': '#liar' },
    'mini-golf': { '風': at('course', 'holes', '18') },
    'napoleon': { 'ジョーカー殺し': at('rules', 'rule', 'jokerKiller'), 'セイムツー': at('rules', 'rule', 'same2'), '先取り副官': at('rules', 'rule', 'firstTrick') },
    'nim': { '逆ルール（ミゼア）': at('rule', 'rule', 'misere'), '奇数で勝ち': at('rule', 'rule', 'odd'), 'ワイソフ': at('rule', 'rule', 'wythoff'), 'ケイレス': at('rule', 'rule', 'kayles') },
    'nine-mens-morris': { 'ラスカー・モリス': at('men', 'value', '10') },
    'nonogram': { 'カラー': at('variant', 'variant', 'color'), 'かくれ数字': at('variant', 'variant', 'hidden'), 'モザイク絵': at('variant', 'variant', 'mosaic') },
    'numberlink': { '橋で交差': at('variant', 'variant', 'bridge') },
    'old-maid': { 'ジジ抜き': at('mode', 'value', 'jiji') },
    'onitama': { '札を隠す': at('cards', 'cards', 'hidden') },
    'pandemic': { 'ランダムイベント': at('events', 'events', 'random'), '強い株': at('strain', 'strain', 'virulent') },
    'peg-solitaire': { '斜めに飛ぶ': at('variant', 'variant', 'diagonal'), 'ちがう形の盤': at('variant', 'variant', 'shape'), '決めた場所に残す': at('variant', 'variant', 'goal') },
    'pentago': { '4人の盤': at('size', 'value', 'xl') },
    'pente': { '目隠し': at('blind', 'value', 'rival') },
    'pig-dice': { 'ビッグピッグ': at('variant', 'variant', 'big') },
    'reversi': { '逆ルール': at('rule', 'value', 'misere'), '目隠し': at('blind', 'value', 'rival'), '3人打ち': '#three' },
    'royal-ur': { '短い対局': at('pieces', 'pieces', '4') },
    'rummy': { 'ラミー500': at('rule', 'rule', '500') },
    'santorini': { '神の力': at('gods', 'gods', 'on') },
    'schotten-totten': { '戦術カード': at('tactics', 'tactics', 'on') },
    'scopa': { 'スコポーネ': at('rule', 'rule', 'scopone') },
    'seven-card-stud': { 'ラズ': at('rule', 'value', 'razz') },
    'sevens': { 'トンネル': at('tunnel', 'value', 'on'), 'ジョーカー': at('joker', 'value', 'on') },
    'shogi': {
        '衝立将棋': at('kind', 'value', 'fog'),
        '安南将棋': at('kind', 'value', 'annan'),
        '京都将棋': at('kind', 'value', 'kyoto'),
        '禽将棋': at('kind', 'value', 'tori'),
        '3×4の小さな将棋': at('kind', 'value', 'mini'),
        '王手で勝ち': at('kind', 'value', 'check'),
        '持ち駒なし': at('kind', 'value', 'nohand')
    },
    'skyscrapers': { '空き地': at('variant', 'variant', 'park') },
    'sliding-puzzle': { '絵そろえ': at('variant', 'variant', 'picture'), '輪ずらし': at('variant', 'variant', 'ring') },
    'slitherlink': { '六角の盤': at('variant', 'variant', 'hex'), '三角の盤': at('variant', 'variant', 'tri') },
    'snake': { '壁の面': at('screen-title', 'mode', 'stage') },
    'sokoban': { '霧の中': at('variant', 'variant', 'fog'), '引くだけ': at('variant', 'variant', 'pull') },
    'spades': { '個人戦': at('style', 'style', 'solo') },
    'spider': { '7列の小型版': at('size', 'size', 'small') },
    'stack-tic': { '4段の四目': at('variant', 'value', '4') },
    'sudoku': {
        '対角線': at('variant', 'variant', 'diagonal'),
        'ジグソー': at('variant', 'variant', 'jigsaw'),
        '大小の印': at('variant', 'variant', 'greater'),
        '矢印の合計': at('variant', 'variant', 'arrow'),
        '2面の連結': at('variant', 'variant', 'twin'),
        '4面の連結': at('variant', 'variant', 'ring'),
        '温度計': at('variant', 'variant', 'thermo'),
        '桂馬の数独': at('variant', 'variant', 'knight'),
        'サンドイッチ': at('variant', 'variant', 'sandwich'),
        '非連続': at('variant', 'variant', 'nonconsecutive'),
        'ハイパー数独': at('variant', 'variant', 'hyper'),
        'XV数独': at('variant', 'variant', 'xv'),
        'クロプキ数独': at('variant', 'variant', 'kropki'),
        '偶数と奇数': at('variant', 'variant', 'parity')
    },
    'sugoroku': { '1〜6の札で進む': at('move-pick', 'move', 'cards') },
    'texas-holdem': {
        '手札4枚': at('variants', 'variant', 'four'),
        'パイナップル': at('variants', 'variant', 'pine'),
        '短い山札': at('variants', 'variant', 'short'),
        '勝ち残り戦': at('knockout', 'value', '5')
    },
    'tower-of-hanoi': { '柱が4本': at('variant', 'variant', 'four'), 'となりにだけ': at('variant', 'variant', 'adjacent'), '磁石': at('variant', 'variant', 'magnetic') },
    'ubongo': { '早解き': at('scoring-select', 'value', 'speed') },
    'ultimate-tic-tac-toe': { '目隠し': at('blind', 'value', 'rival') },
    'video-poker': { '2がワイルド': at('paytable', 'paytable', 'deuces') },
    'water-sort': { '下の色が？': at('variant', 'variant', 'hidden') },
    'whist': { 'ジャーマンホイスト': at('variant', 'value', 'german') },
    'wordle': {
        'ハードコア': ['#screen-title [data-mode="word"]', '#screen-title [data-variant="hardcore"]'],
        'ダブル': ['#screen-title [data-mode="word"]', '#screen-title [data-variant="double"]'],
        '4つ同時': ['#screen-title [data-mode="word"]', '#screen-title [data-variant="quad"]'],
        '答えが逃げる': ['#screen-title [data-mode="word"]', '#screen-title [data-variant="escape"]'],
        '熟語': at('screen-title', 'mode', 'jukugo')
    },
    'yahtzee': { '3列': at('columns', 'table', '3'), 'マキシ・ヤッツィー': at('columns', 'table', 'maxi'), '上から順': at('order', 'order', '1') },
    'yukon': { 'ロシアン・ソリティア': at('variant', 'variant', 'russian') }
};

const VOID_TAGS = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
export const normalizeLabel = (text) => text.normalize('NFKC').replace(/\s+/g, '').toLowerCase();

const attributes = (text) => Object.fromEntries([...text.matchAll(/([\w:-]+)(?:\s*=\s*"([^"]*)")?/g)].map(([, key, value]) => [key, value ?? '']));

// index.html の選択肢を { label, selector } で返す（ダイアログの中と、id で指せないものは除く）
export const readChoices = (html) => {
    const source = html.replace(/<!--[\s\S]*?-->/g, '').replace(/<(script|style|svg|small)\b[\s\S]*?<\/\1>/g, '');
    const stack = [];
    const choices = [];
    for (const [token, closing, tag, attrText, text] of source.matchAll(/<(\/?)([a-zA-Z][\w-]*)((?:"[^"]*"|[^>"])*)>|([^<]+)/g)) {
        if (text !== undefined) {
            for (const node of stack) if (node.choice) node.choice.label += token;
            continue;
        }
        const name = tag.toLowerCase();
        if (closing) {
            const at = stack.map((node) => node.name).lastIndexOf(name);
            if (at >= 0) stack.length = at;
            continue;
        }
        const attrs = attributes(attrText);
        const node = { name, id: attrs.id };
        const data = Object.keys(attrs).find((key) => key.startsWith('data-') && key !== 'data-default');
        const isChoice = name === 'option' || (name === 'button' && (['radio', 'switch', 'tab'].includes(attrs.role) || ('aria-pressed' in attrs && data)));
        if (name === 'input' && attrs.type === 'checkbox' && attrs.id) {
            const label = [...stack].reverse().find((parent) => parent.name === 'label');
            if (label && !label.choice && !stack.some((parent) => parent.name === 'dialog')) {
                label.choice = { label: '', selector: `#${attrs.id}` };
                choices.push(label.choice);
            }
        }
        if (VOID_TAGS.has(name) || attrText.trim().endsWith('/')) continue;
        const owner = [...stack].reverse().find((parent) => parent.id)?.id;
        if (isChoice && !stack.some((parent) => parent.name === 'dialog')) {
            let selector = null;
            if (attrs.id) selector = `#${attrs.id}`;
            else if (owner && name === 'option' && 'value' in attrs) selector = `#${owner} option[value="${attrs.value}"]`;
            else if (owner && data) selector = `#${owner} [${data}="${attrs[data]}"]`;
            else if (owner && attrs.role === 'switch') selector = `#${owner} [role="switch"]`;
            if (selector) { node.choice = { label: '', selector, spare: attrs['aria-label'] ?? '' }; choices.push(node.choice); }
        }
        stack.push(node);
    }
    // 文字のないスイッチ（つまみだけ）は、aria-label を名前にする
    return choices.map(({ label, selector, spare }) => ({ label: label.trim() || spare || '', selector }));
};

// 名前に当たる選択肢を1つ決める。決められなければ null（違う遊び方を選ばないよう、候補が複数なら決めない）
export const pickChoice = (choices, variant) => {
    const name = normalizeLabel(variant);
    const only = (test) => {
        const found = choices.filter((choice) => test(normalizeLabel(choice.label)));
        return found.length === 1 ? found[0] : null;
    };
    // 一部だけの一致では、「なし」の側（目隠しなし など）を選ばない
    const part = (test) => only((label) => !label.includes('なし') && test(label));
    return only((label) => label === name)
        ?? only((label) => label.replace(/\(.*\)$/, '') === name)
        ?? part((label) => label.length >= 2 && name.startsWith(label))
        ?? part((label) => label.length >= 3 && name.includes(label))
        ?? part((label) => name.length >= 2 && label.includes(name));
};

// ゲーム1本分の { 名前: セレクタ }（決められた名前だけ）
export const variantChoices = (game, variants, html) => {
    const choices = readChoices(html);
    return Object.fromEntries(variants.flatMap((variant) => {
        const selector = VARIANT_OVERRIDES[game]?.[variant] ?? pickChoice(choices, variant)?.selector;
        return selector ? [[variant, selector]] : [];
    }));
};

// ゲームの index.html に、開く部品と対応表を足す（build-site.mjs が _site/ の写しにだけ足す。games/ は変えない）
export const injectVariantOpener = (html, game, variants) => {
    const data = JSON.stringify(variantChoices(game, variants, html)).replace(/</g, '\\u003c');
    const tags = `<script type="application/json" id="asobi-choices">${data}</script>\n    <script type="module" src="../portal/variant-open.js"></script>\n`;
    const at = html.lastIndexOf('</body>');
    return at < 0 ? html : `${html.slice(0, at)}    ${tags}${html.slice(at)}`;
};
