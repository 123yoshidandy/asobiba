// 札の見た目（HTML と CSS）と、札の説明、題の絵（SVG）
// 札の絵は公式サイトの画像を直接表示し、このサイトには保存しない。読めないときは文字と図形だけの札にする
// 効果の説明は、カードのデータの部品（手順）から、このファイルの言い方で組み立てる

export const escapeHtml = (text) => String(text).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

export const COLOR_NAMES = { red: '赤', blue: '青', green: '緑', yellow: '黄', purple: '紫' };
export const TYPE_NAMES = { character: 'キャラ', field: 'フィールド', event: 'イベント' };

const TRIGGERS = {
    get: ['ゲ', 'ゲット：めくったこの札を手札に加える'],
    draw: ['引', 'ドロー：1枚引く'],
    active: ['起', 'アクティブ：自分のキャラ1体をアクティブにして、この番は BP+3000'],
    raid: ['レ', 'レイド：手札に加えるか、条件を満たせば AP なしでレイドする'],
    special: ['S', 'スペシャル：相手のフロントのキャラ1体を退場させる'],
    final: ['F', 'ファイナル：自分のライフがなければ、山札の上の1枚をライフにする'],
    colorGreen: ['色', 'カラー（緑）：手札の軽い緑のキャラ1体を、アクティブで出す']
};
export const triggerMark = (trigger) => (trigger ? (TRIGGERS[trigger]?.[0] ?? 'ト') : '');
export const triggerText = (trigger) => (trigger ? (TRIGGERS[trigger]?.[1] ?? 'トリガーあり') : '');

export function keywordList(keywords = {}) {
    return [
        keywords.impact && [`インパクト${keywords.impact}`, `ブロックした相手に勝つと、ライフに${keywords.impact}ダメージ`],
        keywords.impactPlus && [`インパクト+${keywords.impactPlus}`, `インパクトのダメージが${keywords.impactPlus}増える`],
        keywords.impactNull && ['インパクト無効', 'ブロックしたとき、相手のインパクトを受けない'],
        keywords.damage > 1 && [`ダメージ${keywords.damage}`, `ブロックされないアタックが${keywords.damage}ダメージになる`],
        keywords.sniper && ['狙い撃ち', '相手のフロントのキャラを選んで攻撃できる（ブロックされない）'],
        keywords.attacks > 1 && [`${keywords.attacks}回アタック`, `1ターンに${keywords.attacks}回アタックできる`],
        keywords.blocks > 1 && [`${keywords.blocks}回ブロック`, `1ターンに${keywords.blocks}回ブロックできる`],
        keywords.step && ['ステップ', '移動のときに、フロントからエナジーへ戻れる']
    ].filter(Boolean);
}

const signed = (n) => (n < 0 ? `−${-n}` : `+${n}`);
const upTo = (step) => (step.upTo ? '1体まで' : '1体');
const gainText = (step) => [
    step.bp ? `BP${signed(step.bp)}` : '',
    step.unblockableBelow ? `BP${step.unblockableBelow}以下のキャラにブロックされない` : '',
    step.impactPlus ? `インパクト+${step.impactPlus}（なければインパクト${step.impactPlus}）` : '',
    ...keywordList(step.keywords).map(([name]) => name)
].filter(Boolean).join('・');
const limitText = ({ maxBp }) => ({ allyMax: '自分のキャラの最大 BP 以下の', otherAllyMax: '自分のほかのキャラの最大 BP 以下の' }[maxBp] ?? (maxBp === undefined ? '' : `BP${maxBp}以下の`));

const STEP_TEXTS = {
    draw: (step) => `${step.n ?? 1}枚引く`,
    boost(step) {
        if (step.same) return `同じキャラに、この番は ${gainText(step)}`;
        const who = `${step.side === 'foe' ? '相手' : '自分'}の${step.area === 'front' ? 'フロントの' : ''}${step.other ? 'ほかの' : ''}${step.minBp ? `BP${step.minBp}以上の` : ''}キャラ${upTo(step)}`;
        return `${who}に、この番は ${gainText(step)}`;
    },
    boostAll: (step) => `今いる自分の${step.trait ? `「${step.trait}」の` : ''}キャラ全部に、この番は ${gainText(step)}`,
    gain: (step) => `この番は ${gainText(step)} を得る`,
    retire: (step) => `相手のフロントの${limitText(step)}キャラ${upTo(step)}を退場させる`,
    bounce: (step) => `相手のフロントの${limitText(step)}キャラ${upTo(step)}を手札に戻す${step.orRetireIf ? `（自分の場に「${step.orRetireIf.ally}」がいれば、代わりに退場させる）` : ''}`,
    returnAlly: (step) => `必要エナジー${step.maxNeed}以下の自分のほかのキャラ1体を手札に戻す${step.elseSelf ? '（いなければ、この札を戻す）' : ''}`,
    readyAp: (step) => `自分の AP を${step.n}枚まで使える状態に戻す`,
    look(step) {
        const what = step.take.trait ? `「${step.take.trait}」の札` : `${TYPE_NAMES[step.take.type] ?? ''}の札`;
        return `山札の上から${step.n}枚を見て、${what}を${step.take.upTo}枚まで公開して手札に加え、残りは山札の下へ${step.drawIfName ? `。「${step.drawIfName}」なら1枚引く` : ''}${step.discardIfTaken ? `。加えたら、手札${step.discardIfTaken}枚を場外へ` : ''}`;
    },
    peek: () => '山札の一番上を見て、上か下に置く',
    recover: (step) => `場外から${COLOR_NAMES[step.color] ?? ''}の${TYPE_NAMES[step.type] ?? '札'}を${step.upTo}枚まで手札に加える`,
    selfEnergy: (step) => `この番は、この札の発生エナジー+${step.n}`,
    retireSelfAtMainEnd: () => 'メインの終わりに、この札を退場させる'
};
const whenText = (when) => (when?.self === 'active' ? 'アクティブのあいだ' : when?.energyAtLeast ? `自分の発生エナジーが${when.energyAtLeast}以上なら`
    : when?.bpAtLeast ? `BP が${when.bpAtLeast}以上なら` : when?.ally ? `自分の場に「${when.ally}」がいれば` : '');
const stepText = (step) => `${step.if ? `${whenText(step.if)}、` : ''}${STEP_TEXTS[step.op]?.(step) ?? 'そのほかの効果'}`;
const stepsText = (steps) => steps.map(stepText).join('。');
const auraText = ({ when, bp, energy, keywords }) => `${whenText(when)}、${[bp ? `BP${signed(bp)}` : '', energy ? `発生エナジー+${energy}` : '', ...keywordList(keywords).map(([name]) => name)].filter(Boolean).join('・')}`;
const WHEN = { onPlay: '出たとき', onLeave: '退場したとき', effect: '使うと' };

// 1枚の説明の行（文字だけ）
export function cardLines(info) {
    const lines = [];
    for (const [name, text] of keywordList(info.keywords)) lines.push(`${name}：${text}`);
    if (info.raid) lines.push(`レイド：「${info.raid.name ?? info.raid.trait}」${info.raid.name ? '' : 'の特徴を持つキャラ'}に重ねて出せる`);
    if (info.enterActive) lines.push('アクティブで場に出る');
    for (const each of info.aura ?? []) lines.push(auraText(each));
    for (const [key, when] of Object.entries(WHEN)) {
        if (info[key]?.length) lines.push(`${when}：${stepsText(info[key])}`);
    }
    if (info.main) lines.push(`起動（メインで。${[info.main.rest ? 'レストにして使う' : '', info.main.once ? '1ターン1回' : ''].filter(Boolean).join('・')}）：${stepsText(info.main.steps)}`);
    if (info.trigger) lines.push(`トリガー ${triggerText(info.trigger)}`);
    return lines;
}

export function cardStats(info) {
    return [
        TYPE_NAMES[info.type] ?? info.type,
        `${COLOR_NAMES[info.color] ?? ''}${info.need ?? 0}必要`,
        `AP${info.ap ?? 1}`,
        info.type === 'character' ? `BP${info.bp}` : '',
        info.energy ? `発生${info.energy}` : '',
        ...(info.traits ?? [])
    ].filter(Boolean).join('・');
}

export const cardLabel = (info) => [info.name, cardStats(info), ...cardLines(info)].join('。');

// 読めなかった絵。描き直すたびに読み直さないよう覚えておく（ページを開き直すと、また試す）
const broken = new Set();
export function watchImages(root = document) {
    root.addEventListener('error', (event) => {
        const img = event.target;
        if (!img.classList?.contains('k-img')) return;
        broken.add(img.getAttribute('src'));
        img.closest('.card')?.classList.remove('with-img');
        img.remove();
    }, true);
}
const hasImage = (info) => Boolean(info.img) && !broken.has(info.img);

// 絵だけを大きく出す（読めなければ空）
export const largeImage = (info) => (hasImage(info) ? `<span class="card large with-img"><img class="k-img" src="${escapeHtml(info.img)}" alt="${escapeHtml(info.name)}" decoding="async" referrerpolicy="no-referrer"></span>` : '');

// 場と手札の札。bp は常時の効果まで入れた今の BP（なければ、もとの値とこの番の増減）。card があれば、レスト・BP の増減・重なりを出す
export function cardHtml(info, { card = null, bp, cls = '', attrs = '', tag = 'span' } = {}) {
    const type = tag === 'button' ? 'type="button"' : 'role="img"';
    const now = bp ?? (info.bp ?? 0) + (card?.boost ?? 0);
    const image = hasImage(info) ? `<img class="k-img" src="${escapeHtml(info.img)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" draggable="false">` : '';
    const main = info.type === 'character'
        ? `<b class="k-bp ${now === info.bp ? '' : 'mod'}">${now}</b>`
        : `<b class="k-kind">${TYPE_NAMES[info.type]}</b>`;
    const under = card?.under?.length ? '<i class="k-raid">重</i>' : '';
    const rest = card?.rested ? '<i class="k-rest">レスト</i>' : '';
    const classes = ['card', `c-${info.color ?? 'none'}`, info.type, image ? 'with-img' : '', card?.rested ? 'rested' : '', cls].filter(Boolean).join(' ');
    return `<${tag} ${type} class="${classes}" ${attrs} aria-label="${escapeHtml(info.name)} ${escapeHtml(cardStats(info))}${card?.rested ? ' レスト' : ''}">
        ${image}<span class="k-name">${escapeHtml(info.name)}</span>${main}
        <span class="k-foot"><span>要${info.need ?? 0}${info.energy ? ` 発${info.energy}` : ''}</span><i class="k-trigger">${triggerMark(info.trigger)}</i></span>${under}${rest}</${tag}>`;
}

// 題の絵：向かい合う札の列と、まんなかの印
export const titleArt = () => {
    const row = (y, color) => [0, 1, 2, 3].map((i) => `<rect x="${58 + i * 48}" y="${y}" width="34" height="42" rx="5" fill="${color}" stroke="#fff" stroke-width="2" transform="rotate(${(i - 1.5) * 4} ${75 + i * 48} ${y + 21})"/>`).join('');
    return `<svg viewBox="0 0 300 120" width="300" height="120" aria-hidden="true">
    ${row(6, '#8a4fc7')}${row(72, '#2f8f63')}
    <path d="M150 38l8 15 17 2-12 12 3 17-16-8-16 8 3-17-12-12 17-2z" fill="#ffc94d" stroke="#1d1b33" stroke-width="3" stroke-linejoin="round"/>
    <path d="M14 60h96M190 60h96" stroke="#ffc94d" stroke-width="3" stroke-linecap="round" stroke-dasharray="2 9"/>
</svg>`;
};
