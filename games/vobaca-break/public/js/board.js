/**
 * 盤の描き方と、押したときの操作（画面の流れは ui.js）
 * 上から、相手の欄とコート、ネット（オフェンスポイント）、自分のコートと欄、手札
 * sel：{ picks: [手札の位置…]（ブロックは先頭がセンター）, look: 札を並べて選ぶ場面（山札の上・イベントの札）で選んだ位置, giveUp: ロストの確かめ中 }
 */

import { AREAS, AREA_LETTERS, AREA_NAMES, CARDS, POINT, isEvent, nameOf, shortOf, skillTextOf } from './cards.js';
import { MAX_BLOCKERS, PAY_GUTS, isSearchTarget, topOf } from './match.js';
import { cardHtml, motifHtml, titleArt } from './art.js';
import { artHtml } from './card-art.js';

export { titleArt };
export const resultNote = 'セットカードがないままロストすると負けです';

const attr = (command) => `data-cmd='${JSON.stringify(command)}'`;
const button = (label, attrs, cls = 'secondary') => `<button type="button" class="btn ${cls}" ${attrs}>${label}</button>`;

export const info = (view) => (['mulligan', 'deck'].includes(view.phase) ? '試合の前' : `第${view.set}セット`);

// 自分の手札を、表の順に並べる（位置は、この並びでの番号）
export const handOf = (view) => [...view.hand].sort((a, b) => a - b);
const picksOf = (sel) => sel.picks ?? [];
const pickedCards = ({ view, sel }) => picksOf(sel).map(i => handOf(view)[i]);

const blockLimit = (view) => Math.min(MAX_BLOCKERS, view.now.blockLimit);

// その札を、今の段に登場させられるか（match.js の canEnter と同じ条件を、ビューで見る）
export function canEnterView(view, code) {
    if ((POINT[view.phase]?.[code] ?? null) === null) return false;
    const { court } = view.players[view.turn];
    if (view.phase === 'attack' && view.now.noMB && CARDS[code].position === 'MB') return false;
    if (view.phase === 'toss') return nameOf(code) !== nameOf(topOf(court.receive));
    if (view.phase === 'attack') return nameOf(code) !== nameOf(topOf(court.toss));
    return true;
}
// 使えるイベントは、条件つきのものがあるので、ビューの playable で見る
const canPlay = (view, code) => (view.playable ? view.playable.includes(code) : isEvent(code) && CARDS[code].timing.includes(view.phase));

// 手札から使うキャラのスキル（操作はイベントと同じで、言い方だけ変える）
const isHandSkill = (code) => code !== undefined && CARDS[code].skill?.kind === 'hand';

// スキルの費用に選べる手札（札を選ばないスキルは null）
const costCards = (view) => view.skillCards ?? (CARDS[view.queue[0]].skill.discard ? view.hand : null);

// 費用の種類ごとの言い方。button はボタンに、guide は案内に、done はヒントに出す
function costOf(code) {
    const { skill } = CARDS[code];
    if (skill.discard) return { button: '手札1枚', guide: `手札の${skill.discardSchool ? `${skill.discardSchool}の札` : ''}を1枚選んでドロップ`, done: 'をドロップ' };
    if (skill.bottom) return { button: '手札1枚を下へ', guide: '手札を1枚選んで山札の下へ', done: 'を山札の下へ' };
    if (skill.eventCost) return { button: 'イベント1枚', guide: '手札のイベントを1枚選んでイベントエリアへ', done: 'をイベントエリアへ' };
    if (!skill.guts) return { button: '', guide: '費用なし', done: '' };
    return { button: `${skill.guts}ガッツ`, guide: `ガッツ${skill.guts}枚を払う`, done: '' };
}

// 効果の中の選択で、札を並べて選ぶときの札（イベントエリアから戻す札、ドロップから加える札）
const ROW_LABEL = { recall: 'イベントエリアの札', recover: 'ドロップの札' };
const choiceCards = (view) => (view.wait === 'choose' && view.choice && ROW_LABEL[view.choice.kind] ? view.choice.options.filter(code => code !== null) : null);
// 効果の中の選択で、手札から1枚を選ぶ場面
const FROM_HAND = ['bottom', 'drop'];

function usable(view, code) {
    if (view.wait === 'mulligan') return true;
    if (view.wait === 'enter') return canEnterView(view, code);
    if (view.wait === 'free') return canPlay(view, code);
    if (view.wait === 'choose') return FROM_HAND.includes(view.choice?.kind) && view.choice.options.includes(code);
    return view.wait === 'skill' && Boolean(costCards(view)?.includes(code));
}

// ---- コート ----

const blockers = (p) => [topOf(p.court.block), ...p.wing].filter(code => code !== null);
const sumOf = (p, area) => (area === 'block' ? blockers(p) : [topOf(p.court[area])]).reduce((n, code) => n + POINT[area][code], 0);

function cellHtml(view, p, area) {
    const pile = p.court[area];
    const active = view.phase === area && view.turn === p.id;
    const label = AREA_NAMES[area];
    if (!pile.length && !(area === 'block' && p.wing.length)) return `<div class="cell empty ${active ? 'active' : ''}"><span class="c-label">${label}</span></div>`;
    const mod = view.turn === p.id && view.phase !== 'end' ? view.mods[area] : 0;
    const guts = pile.length - 1;
    const names = area === 'block' ? blockers(p) : [topOf(pile)];
    // 2人以上は枠に入らないので、1文字ずつ並べる。頭の字が重なる名前（宮侑と宮治）は、終わりの字にする
    const heads = names.map(code => shortOf(code)[0]);
    const initials = names.map((code, i) => (heads.indexOf(heads[i]) === heads.lastIndexOf(heads[i]) ? heads[i] : shortOf(code).at(-1)));
    const shown = names.length > 1 ? initials.join('・') : shortOf(names[0]);
    return `<button type="button" class="cell ${CARDS[names[0]].team} ${active ? 'active' : ''}" data-tap="pile" data-seat="${p.id}" data-area="${area}"
        aria-label="${label}：${names.map(shortOf).join('・')}、ガッツ${guts}枚">
        ${artHtml(names[0])}${motifHtml(names[0])}<span class="c-label">${label}</span><b class="c-name ellipsis ${names.length > 1 ? 'multi' : ''}">${shown}</b>
        <span class="c-foot"><span class="c-point ${mod ? 'mod' : ''}">${sumOf(p, area) + mod}</span><span class="c-guts">${guts ? `G${guts}` : ''}</span></span></button>`;
}

function headHtml({ view, who }, p) {
    const active = view.phase !== 'end' && view.turn === p.id ? 'active' : '';
    return `<div class="head ${active}"><span class="team ${p.deckKey ?? ''} ellipsis">${p.deckLabel ?? ''}</span><span class="nm ellipsis">${who(p.id)}</span>
        <span class="stat">手札${p.handCount}</span><span class="stat">山${p.deckCount}</span>
        <button type="button" class="stat drop" data-tap="pile" data-seat="${p.id}" data-area="drop" aria-label="使い終わった札 ${p.drop.length + p.events.length}枚を見る">捨${p.drop.length + p.events.length}</button>
        <span class="sets" aria-label="残りのセットカード${p.setCount}枚">${'■'.repeat(p.setCount)}${'□'.repeat(Math.max(0, 2 - p.setCount))}</span></div>`;
}

// ネットの帯：受けるポイントと、今の合計
function netHtml(view) {
    const p = view.players[view.turn];
    const { op, phase, mods, judge } = view;
    const entered = view.wait !== 'enter';
    let main = '';
    if (op && phase !== 'end') main = `<span>${AREA_NAMES[op.from]}のオフェンス</span><b class="op">${op.value}</b>`;
    else if (judge && phase !== 'end' && ['toss', 'attack'].includes(phase)) main = `<span class="ok">${AREA_NAMES[judge.area]}成功 ${judge.dp}対${judge.op}</span>`;
    let now = '';
    if (phase === 'serve' && entered) now = `サーブ ${sumOf(p, 'serve') + mods.serve}`;
    else if (['receive', 'block'].includes(phase) && entered) now = `${AREA_NAMES[phase]} ${sumOf(p, phase) + mods[phase]}`;
    else if (phase === 'toss' && entered) now = `トス ${sumOf(p, 'toss') + mods.toss}`;
    else if (phase === 'attack') {
        const toss = sumOf(p, 'toss') + mods.toss;
        now = entered ? `攻撃 ${toss}＋${sumOf(p, 'attack') + mods.attack}＝${toss + sumOf(p, 'attack') + mods.attack}` : `トス ${toss}`;
    }
    const notes = [view.now.attackDown ? `アタック−${view.now.attackDown}` : '', view.now.tossDown ? `トス−${view.now.tossDown}` : '', phase === 'start' && view.now.blockLimit < MAX_BLOCKERS ? `ブロック${view.now.blockLimit}人まで` : '', view.shut ? `ドシャット${view.shut}` : '', view.now.tax && phase !== 'end' ? '手札が増えると捨てる' : '', view.now.noMB && phase !== 'end' ? 'MBはアタックに出せない' : '', view.now.muted && phase !== 'end' ? 'レシーブ・トスのスキル不可' : '', view.now.centerDown && phase !== 'end' ? `センターブロック−${view.now.centerDown}` : ''].filter(Boolean);
    return `<div class="net">${main}${now ? `<span class="sum">${now}</span>` : ''}${notes.map(n => `<span class="net-note">${n}</span>`).join('')}${!main && !now && !notes.length ? '<span class="net-line">ネット</span>' : ''}</div>`;
}

export function renderTable(ctx) {
    const { view, can, sel, hint } = ctx;
    const mine = view.players[view.you ?? 0];
    const foe = view.players[1 - mine.id];
    const court = (p) => `<div class="court">${AREAS.map(area => cellHtml(view, p, area)).join('')}</div>`;
    const picks = picksOf(sel);
    let hand;
    const row = can && view.wait === 'look' ? view.look : can ? choiceCards(view) : null;
    if (row) {
        const looking = view.wait === 'look';
        hand = `<div class="hand look" aria-label="${looking ? '山札の上の札' : ROW_LABEL[view.choice.kind]}">${row.map((code, i) => cardHtml(code, {
            tag: 'button', cls: `${sel.look === i ? 'picked' : ''} ${!looking || isSearchTarget(code) ? '' : 'dim'}`, attrs: `data-tap="look" data-index="${i}" aria-pressed="${sel.look === i}"`
        })).join('')}</div>`;
    } else {
        const cards = handOf(view).map((code, i) => {
            const at = picks.indexOf(i);
            const order = at >= 0 && view.wait === 'enter' && view.phase === 'block' ? (at === 0 ? 'センター' : 'サイド') : '';
            return cardHtml(code, {
                tag: 'button', focus: view.phase, order,
                cls: `${at >= 0 ? 'picked' : ''} ${at >= 0 && hint ? 'recommended' : ''} ${can && !usable(view, code) ? 'dim' : ''}`,
                attrs: `data-tap="card" data-index="${i}" aria-pressed="${at >= 0}"`
            });
        }).join('');
        hand = `<div class="hand" aria-label="手札">${cards || (view.you === null ? '' : '<span class="table-note">手札はありません</span>')}</div>`;
    }
    return `${headHtml(ctx, foe)}${court(foe)}${netHtml(view)}${court(mine)}${headHtml(ctx, mine)}${hand}`;
}

// ---- 操作のボタン ----

export function renderActions(ctx) {
    const { view, sel, hint } = ctx;
    const cards = pickedCards(ctx);
    const rec = (yes) => (hint && yes ? ' recommended' : '');
    switch (view.wait) {
    case 'deck': return '<span class="act-label">使うデッキを選びます</span>';
    case 'mulligan':
        return cards.length
            ? button(`${cards.length}枚を引き直す`, attr({ type: 'mulligan', cards }), `primary${rec(true)}`)
            : button('引き直さない', attr({ type: 'mulligan', cards: [] }), `primary${rec(true)}`);
    case 'mode':
        return `${button('レシーブ', attr({ type: 'mode', mode: 'receive' }), `primary${rec(hint?.mode === 'receive')}`)}${button('ブロック', attr({ type: 'mode', mode: 'block' }), `secondary${rec(hint?.mode === 'block')}`)}`;
    case 'enter': {
        if (sel.giveUp) return `${button('ロストする', attr({ type: 'lost' }), 'danger')}${button('やめる', 'data-tap="keep"')}`;
        const ok = cards.length > 0 && cards.every(code => canEnterView(view, code));
        return `${button(`${AREA_NAMES[view.phase]}に登場`, ok ? attr({ type: 'enter', cards }) : 'disabled', `primary wide${rec(hint?.type === 'enter')}`)}${button('ロスト', 'data-tap="giveup"', `secondary${rec(hint?.type === 'lost')}`)}`;
    }
    case 'skill': {
        const list = costCards(view);
        const ready = !list || (cards.length === 1 && list.includes(cards[0]));
        const cost = costOf(view.queue[0]).button;
        return `${button(cost ? `使う（${cost}）` : '使う', ready ? attr({ type: 'skill', use: true, card: list ? cards[0] : null }) : 'disabled', `primary${rec(hint?.use === true)}`)}${button('使わない', attr({ type: 'skill', use: false, card: null }), `secondary${rec(hint?.use === false)}`)}`;
    }
    case 'free': {
        const ok = cards.length === 1 && canPlay(view, cards[0]);
        return `${button(isHandSkill(cards[0]) ? 'スキルを使う' : 'イベントを使う', ok ? attr({ type: 'event', card: cards[0] }) : 'disabled', `primary${rec(hint?.type === 'event')}`)}${button('次へ', attr({ type: 'next' }), `secondary${rec(hint?.type === 'next')}`)}`;
    }
    case 'choose': return chooseActions(ctx);
    default: {
        const code = view.look[sel.look];
        const ok = code !== undefined && isSearchTarget(code);
        return `${button('手札に加える', ok ? attr({ type: 'look', card: code }) : 'disabled', `primary${rec(ok)}`)}${button('加えない', attr({ type: 'look', card: null }), `secondary${rec(hint && hint.card === null)}`)}`;
    }
    }
}

// 効果の中の選択のボタン。札を選ぶ場面は、選んでから押す
function chooseActions(ctx) {
    const { view, sel, hint } = ctx;
    const { kind, options } = view.choice;
    const choose = (label, pick, cls) => button(label, attr({ type: 'choose', pick }), `${cls}${hint && hint.pick === pick ? ' recommended' : ''}`);
    const decide = (label, pick) => (pick === undefined ? button(label, 'disabled', 'primary wide') : choose(label, pick, 'primary wide'));
    switch (kind) {
    case 'recall': return `${decide('手札に戻す', choiceCards(view)[sel.look])}${choose('戻さない', null, 'secondary')}`;
    case 'bottom': return decide('山札の下へ置く', pickedCards(ctx).find(code => options.includes(code)));
    case 'drop': return decide('ドロップする', pickedCards(ctx).find(code => options.includes(code)));
    case 'recover': return decide('手札に加える', choiceCards(view)[sel.look]);
    case 'draw': return `${choose('1枚引く', true, 'primary')}${choose('引かない', false, 'secondary')}`;
    case 'option': return `${choose('サーブ+1', 'serveUp', 'primary')}${choose('相手のトス−2', 'tossDown', 'secondary')}`;
    case 'pay': return `${choose(`${PAY_GUTS}ガッツで1枚引く`, true, 'primary')}${choose('払わない', false, 'secondary')}`;
    default: return `${choose('公開する', true, 'primary')}${choose('公開しない', false, 'secondary')}`;
    }
}

// ヒントの手を、選んだ状態にする
export function hintSelection(command, view) {
    if (command.type === 'look') return command.card === null ? {} : { look: view.look.indexOf(command.card) };
    if (command.type === 'choose' && choiceCards(view)) return command.pick === null ? {} : { look: choiceCards(view).indexOf(command.pick) };
    const picked = command.type === 'choose' ? command.pick : command.card;
    const wanted = command.cards ?? (Number.isInteger(picked) ? [picked] : []);
    const hand = handOf(view);
    const picks = [];
    wanted.forEach(code => picks.push(hand.findIndex((c, i) => c === code && !picks.includes(i))));
    return { picks };
}

export function onTap(el, { view, sel, can }) {
    const kind = el.dataset.tap;
    const index = Number(el.dataset.index);
    if (kind === 'look') sel.look = sel.look === index ? undefined : index;
    else if (kind === 'card' && can && ['skill', 'choose'].includes(view.wait) && !usable(view, handOf(view)[index])) sel.picks = [index]; // 選べない札も、説明は読める
    else if (kind === 'giveup') sel.giveUp = true;
    else if (kind === 'keep') delete sel.giveUp;
    else if (kind === 'card') {
        const picks = picksOf(sel);
        const hand = handOf(view);
        delete sel.giveUp;
        if (picks.includes(index)) sel.picks = picks.filter(i => i !== index);
        else if (can && view.wait === 'mulligan') sel.picks = [...picks, index];
        else if (can && view.wait === 'enter' && view.phase === 'block' && canEnterView(view, hand[index])) {
            // 同じ名前は入れ替え、上限を超えたら最後の1人と入れ替える
            const kept = picks.filter(i => canEnterView(view, hand[i]) && nameOf(hand[i]) !== nameOf(hand[index]));
            sel.picks = [...kept.slice(0, blockLimit(view) - 1), index];
        } else sel.picks = [index];
    }
    return null;
}

// ---- 案内 ----

const STEP_TEXT = {
    serve: 'サーブするキャラを選びます',
    receive: 'レシーブするキャラを選びます',
    toss: 'トスするキャラを選びます（レシーブと同じ名前は不可）',
    attack: 'アタックするキャラを選びます（トスと同じ名前は不可）'
};

// 説明の左の小さい絵。押すと大きく見られる（絵が読めたときだけ出る）
const thumb = (code) => `<button type="button" class="d-art" data-tap="zoom" data-code="${code}" aria-label="${shortOf(code)}のカードを大きく見る">${artHtml(code)}</button>`;

// 効果の中の選択の案内（何を、何枚選ぶか）
const CHOICE_TEXT = {
    recall: 'イベントエリアの「今日 何をする？」を手札に戻せます。戻すなら札を選びます（1枚）',
    bottom: '手札を1枚選んで、山札の下へ置きます（必ず1枚）',
    option: 'どちらか1つを選びます。このキャラのサーブ+1か、次の相手の番のトス−2',
    pay: `レシーブのガッツ${PAY_GUTS}枚を払うと、1枚引けます`,
    reveal: '山札の上の1枚を公開できます。青葉城西なら手札へ、ほかは山札の下へ。イベントなら1枚引きます',
    recover: 'ドロップの青葉城西のキャラを1枚選んで、手札に加えます（必ず1枚）',
    draw: '1枚まで引けます。そのあと青葉城西のレシーブキャラのレシーブ+1（手札が3枚以下なら+2）',
    drop: '引く以外で手札が増えたので、手札を1枚選んでドロップします（必ず1枚）'
};

// 選んでいる札の説明（あれば、履歴の行の代わりに出す）。効果で選ぶ場面は、どの札の何を選ぶかを出す
export function detail(ctx) {
    const { view, can, sel } = ctx;
    if (sel.giveUp) return 'このセットを落とし、セットカード1枚を手札に加えます。両者は6枚になるまで引き、次は相手のサーブです';
    if (can && view.wait === 'choose') {
        const { kind, card } = view.choice;
        return `${thumb(card)}<b>${shortOf(card)}の効果</b>：${CHOICE_TEXT[kind]}`;
    }
    if (can && view.wait === 'skill') {
        const code = view.queue[0];
        return `${thumb(code)}<b>${shortOf(code)}のスキル</b>（${costOf(code).guide}）：${skillTextOf(code)}`;
    }
    const code = view.wait === 'look' && can ? view.look[sel.look] : pickedCards(ctx).at(-1);
    if (code === undefined) return '';
    return `${thumb(code)}<b>${nameOf(code)}</b>${skillTextOf(code) ? `：${skillTextOf(code)}` : '：スキルなし'}`;
}

// 相手が決めている間の案内。何の札の効果かは、公開されている分（待っているスキル・直前に出た札）から出す
function waiting({ view, who }) {
    const name = `<b>${who(view.turn)}</b>`;
    if (view.wait === 'skill') return `${name}が${shortOf(view.queue[0])}のスキルを使うか選んでいます`;
    if (view.wait === 'choose') {
        const play = view.plays?.at(-1);
        // 手札が増えて落とす番もあるので、その間は札の名前を出さない
        return !view.now.tax && play && play.seat === view.turn ? `${name}が${shortOf(play.cards[0])}の効果を選んでいます` : `${name}が効果を選んでいます`;
    }
    if (view.wait === 'look') return `${name}が山札の上の札を選んでいます`;
    return `${name}が考えています`;
}

export function message(ctx) {
    const { view, can, who } = ctx;
    if (view.phase === 'end') return `<b>${view.winners.map(who).join('')}</b>の勝ち`;
    if (view.wait === 'deck') return 'デッキを選んでいます';
    if (!can) return waiting(ctx);
    if (view.wait === 'mulligan') return '引き直す札を選びます（1度だけ。何枚でも）';
    if (view.wait === 'mode') return 'レシーブで受けるか、ブロックで返すか';
    if (view.wait === 'free') return `使う${view.playable?.some(isHandSkill) ? 'イベントやスキルの札' : 'イベント'}を選ぶか、次へ進みます`;
    if (view.wait === 'look') return '灰羽か犬岡を1枚まで手札に加えます';
    if (view.phase === 'block') return `ブロックするキャラを${blockLimit(view)}人まで選びます（最初がセンター）`;
    return STEP_TEXT[view.phase] ?? '';
}

export function hintText(command, view) {
    const names = (command.cards ?? []).map(shortOf).join('・');
    switch (command.type) {
    case 'mulligan': return names ? `${names}を引き直す` : '引き直さない';
    case 'mode': return command.mode === 'block' ? 'ブロック' : 'レシーブ';
    case 'enter': return `${AREA_NAMES[view.phase]}に${names}`;
    case 'lost': return 'このセットはロスト';
    case 'skill': return command.use ? `スキルを使う${command.card === null ? '' : `（${shortOf(command.card)}${costOf(view.queue[0]).done}）`}` : 'スキルを使わない';
    case 'choose': return chooseText(command.pick, view.choice.kind);
    case 'event': return isHandSkill(command.card) ? `${shortOf(command.card)}のスキルを使う` : `イベント「${shortOf(command.card)}」`;
    case 'look': return command.card === null ? '加えない' : `${shortOf(command.card)}を加える`;
    default: return '次へ';
    }
}

function chooseText(pick, kind) {
    switch (kind) {
    case 'recall': return pick === null ? '戻さない' : `${shortOf(pick)}を手札に戻す`;
    case 'bottom': return `${shortOf(pick)}を山札の下へ`;
    case 'drop': return `${shortOf(pick)}をドロップ`;
    case 'recover': return `${shortOf(pick)}を手札に加える`;
    case 'draw': return pick ? '1枚引く' : '引かない';
    case 'option': return pick === 'serveUp' ? 'サーブ+1' : '相手のトス−2';
    case 'pay': return pick ? `${PAY_GUTS}ガッツを払って引く` : '払わない';
    default: return pick ? '公開する' : '公開しない';
    }
}

// 札の一覧の1行。絵が読めたときは、札の代わりにカード全体を出し、名前と数は文字で添える
export function listItem(code, note = '', options = {}, cls = '') {
    const c = CARDS[code];
    const stats = c.event ? `${c.timing.map(t => AREA_NAMES[t]).join('・')}で使うイベント`
        : AREAS.map((area, i) => `${AREA_LETTERS[area]}${c.points[i] ?? '－'}`).join(' ');
    return `<li class="${cls}"><span class="p-card">${cardHtml(code, options)}${artHtml(code)}</span><span class="p-text">${note}<span class="p-stats">${c.short} ${stats}</span>${skillTextOf(code) || 'スキルなし'}</span></li>`;
}

export const zoomDialog = (code) => ({ title: nameOf(code), html: listItem(code, '', {}, 'zoom') });

// 重なっている札の中身（だれでも見てよい）
export function pileDialog(view, seat, area, who) {
    const p = view.players[seat];
    const line = (code, note = '') => listItem(code, `${note ? `<b>${note}</b>` : ''}`, { focus: area });
    if (area === 'drop') {
        const cards = [...p.drop, ...p.events].sort((a, b) => a - b);
        return { title: `${who(seat)}の使い終わった札`, html: cards.map(code => line(code)).join('') || '<li class="muted">まだありません</li>' };
    }
    const pile = [...p.court[area]].reverse();
    const wing = area === 'block' ? p.wing : [];
    return {
        title: `${who(seat)}の${AREA_NAMES[area]}`,
        html: [...pile.slice(0, 1).map(code => line(code, area === 'block' ? 'センター ' : 'キャラ ')), ...wing.map(code => line(code, 'サイド ')), ...pile.slice(1).map(code => line(code, 'ガッツ '))].join('')
    };
}

export function sound(before, view) {
    if (view.set !== before.set || (view.phase === 'end' && before.phase !== 'end')) return 'capture';
    if (JSON.stringify(view.judge) !== JSON.stringify(before.judge)) return 'gain';
    const cards = (v) => v.players.map(p => AREAS.map(a => p.court[a].length).join()).join('/');
    if (cards(view) !== cards(before)) return 'place';
    return view.logCount !== before.logCount ? 'select' : null;
}

export function resultRows(view) {
    return [...view.players].sort((a, b) => Number(view.winners.includes(b.id)) - Number(view.winners.includes(a.id)))
        .map((p, i) => ({ seat: p.id, place: i + 1, detail: `${p.deckLabel}・残りのセットカード${p.setCount}枚` }));
}
