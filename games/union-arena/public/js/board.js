// 場の描き方と、押したときの操作（画面の流れは ui.js）。ビューとカードの表だけを使う
// ボタンは legalActions の一覧から作る。上から、相手の欄とエナジー・フロント、帯、自分のフロント・エナジーと欄、手札
// sel：{ uids: [選んだ札…], swap: 入れ替え先を選んでいる操作の置き場 }
import { legalActions, totalEnergy, freeAp, bpOf, LINE_SIZE } from './game.js';
import { cardHtml, cardLines, cardStats, escapeHtml } from './art.js';

const PHASE_NAMES = { mulligan: '準備', start: 'スタート', move: '移動', main: 'メイン', attack: 'アタック', end: 'エンド' };
const NEXT_LABELS = { start: '移動へ', move: 'メインへ', main: 'アタックへ', attack: '番を終える' };
const ZONE_NAMES = { front: 'フロント', energy: 'エナジー' };

export const info = (view) => (view.phase === 'mulligan' ? '対戦の前' : `${view.turnCount}番目`);

const meOf = (view) => view.players[view.you ?? 0];
const pendingOf = (view) => (view.pending && view.pending.player === view.you ? view.pending : null);
const fieldOf = (player) => [...player.front, ...player.energy];

// 見えている札を、番号から引く
export function findCard(view, uid) {
    const extra = [...(view.pending?.card ? [view.pending.card] : []), ...(view.pending?.cards ?? [])];
    for (const player of view.players) {
        const card = [...(player.hand ?? []), ...player.front, ...player.energy, ...player.removed, ...player.outside, ...extra]
            .find((each) => each.uid === uid);
        if (card) return card;
    }
    return null;
}

export const nameOfUid = (view, cards, uid) => cards[findCard(view, uid)?.id]?.name ?? '札';

export function legalOf(view, cards) {
    return view.you === null || view.winner !== null ? [] : legalActions({ ...view, cards }, view.you);
}

// 操作が指す札（これを選ぶと、その操作のボタンが出る）
export const refOf = (action) => action.uid ?? action.target ?? action.raidOn;

// 何枚かまとめて選ぶ場面：選ぶ枚数（min〜count）と、選べる札
function multiOf(view, cards) {
    const pending = pendingOf(view);
    if (!pending) return null;
    if (pending.kind === 'look') return { min: 0, count: pending.count, options: pending.options };
    if (!pending.count) return null;
    return { min: pending.count, count: pending.count, options: pending.options ?? (meOf(view).hand ?? []).map((card) => card.uid) };
}

// 移動できる自分の札
export function movable(view, cards) {
    const { phase, turn, you, pending } = view;
    if (pending || turn !== you || (phase !== 'start' && phase !== 'move')) return [];
    const me = meOf(view);
    return [
        ...me.energy.filter((card) => cards[card.id].type === 'character'),
        ...me.front.filter((card) => cards[card.id].keywords?.step)
    ].map((card) => card.uid);
}

function moveFits(view, uids) {
    const me = meOf(view);
    const forward = me.energy.filter((card) => uids.includes(card.uid)).length;
    const back = me.front.filter((card) => uids.includes(card.uid)).length;
    return me.front.length + forward - back <= LINE_SIZE && me.energy.length - forward + back <= LINE_SIZE;
}

// 押せる札（選ぶと何かできる札）
export function targetsOf(view, cards) {
    const multi = multiOf(view, cards);
    if (multi) return new Set(multi.options);
    return new Set([...legalOf(view, cards).map(refOf).filter((uid) => uid !== undefined), ...movable(view, cards)]);
}

// 札を押した。選べる操作に合わせて、選び方を変える
export function onTap(uid, { view, cards, sel }) {
    const picked = sel.uids ?? [];
    delete sel.swap;
    if (picked.includes(uid)) {
        sel.uids = picked.filter((each) => each !== uid);
        return;
    }
    const multi = multiOf(view, cards);
    if (multi?.options.includes(uid)) {
        sel.uids = [...picked.filter((each) => multi.options.includes(each)), uid].slice(-multi.count);
        return;
    }
    const moves = movable(view, cards);
    sel.uids = moves.includes(uid) ? [...picked.filter((each) => moves.includes(each)), uid] : [uid];
}

function actionLabel(action, view, cards) {
    const name = (uid) => nameOfUid(view, cards, uid);
    const { pending } = view;
    switch (action.type) {
    case 'next': return NEXT_LABELS[view.phase] ?? '次へ';
    case 'extraDraw': return '1AP で1枚引く';
    case 'activate': return '起動する';
    case 'move': return `移動（${action.uids.length}体）`;
    case 'attack': return action.target === undefined ? 'アタック' : `${name(action.target)}を狙う`;
    case 'play': {
        if (action.raidOn !== undefined) return action.toFront ? 'レイドしてフロントへ' : `${name(action.raidOn)}にレイド`;
        if (action.zone) return `${ZONE_NAMES[action.zone]}へ出す`;
        return '使う';
    }
    case 'answer': break;
    default: return action.label ?? '決定';
    }
    switch (pending.kind) {
    case 'mulligan': return action.redraw ? '全部引き直す' : 'このまま始める';
    case 'discard': return `${action.picks.length}枚をリムーブ`;
    case 'life': return `${action.picks.length}枚めくる`;
    case 'look': return action.picks.length ? `${action.picks.length}枚を手札に加える` : pending.options.length ? '加えない' : '山札の下へ';
    case 'drop': return `${action.picks.length}枚を場外へ`;
    case 'peek': return action.bottom ? '山札の下に置く' : '山札の上に戻す';
    case 'block': return action.uid === undefined ? 'ブロックしない' : 'ブロックする';
    case 'target': return action.skip ? '選ばない' : 'この札に決める';
    case 'trigger': {
        if (!action.use) return '使わない';
        if (action.raidOn !== undefined) return action.toFront ? 'レイドしてフロントへ' : 'レイドする';
        if (action.zone) return `${ZONE_NAMES[action.zone]}へ出す`;
        if (action.target !== undefined) return 'アクティブにする';
        return cards[pending.card?.id]?.trigger === 'raid' ? '手札に加える' : 'トリガーを使う';
    }
    default: return action.label ?? (action.uid === undefined ? '決定' : 'この札に決める');
    }
}

const button = (label, command, cls = 'secondary') => ({ label, command, cls });

// 操作の欄のボタン。{ label, command（送る操作）か swap（入れ替え先を選ぶ）・keep, cls }
export function buttonsFor({ view, cards, sel, can }) {
    if (!can) return [];
    const list = legalOf(view, cards);
    const uids = sel.uids ?? [];
    const multi = multiOf(view, cards);
    if (multi) {
        const picks = uids.filter((uid) => multi.options.includes(uid));
        const answer = { type: 'answer', choice: view.pending.id, picks };
        return picks.length >= multi.min
            ? [button(actionLabel(answer, view, cards), answer, 'primary')]
            : [{ label: `${multi.count}枚選んでください（${picks.length}枚）`, cls: 'primary', disabled: true }];
    }
    if (sel.swap) {
        const options = list.filter((action) => action.uid === uids[0] && action.zone === sel.swap && action.replace !== undefined);
        return [
            ...options.map((action) => button(`${nameOfUid(view, cards, action.replace)}を外す`, action, 'primary')),
            { label: 'やめる', keep: true, cls: 'secondary' }
        ];
    }
    const result = [];
    const picked = uids.length ? list.filter((action) => action.type !== 'move' && uids.includes(refOf(action))) : [];
    const swaps = new Set();
    for (const action of picked) {
        if (action.replace === undefined) result.push(button(actionLabel(action, view, cards), action, 'primary'));
        else if (!swaps.has(action.zone)) {
            swaps.add(action.zone);
            result.push({ label: `${ZONE_NAMES[action.zone]}で入れ替え`, swap: action.zone, cls: 'primary' });
        }
    }
    const moves = movable(view, cards);
    const moving = uids.filter((uid) => moves.includes(uid));
    if (moving.length && moveFits(view, moving)) result.push(button(actionLabel({ type: 'move', uids: moving }, view, cards), { type: 'move', uids: moving }, 'primary'));
    for (const action of list) {
        if (action.type === 'move' || refOf(action) !== undefined) continue;
        // 手札の札（イベント）は refOf で拾う。ここは、札を指さない操作だけ
        const main = !result.length && (pendingOf(view) === null || view.pending.kind === 'mulligan');
        result.push(button(actionLabel(action, view, cards), action, main && !action.redraw && targetsOf(view, cards).size === 0 ? 'primary' : 'secondary'));
    }
    return result;
}

const sameAction = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// ヒントの操作を、選んだ状態にする
export function hintSelection(command) {
    if (!command) return {};
    const uids = command.picks ?? command.uids ?? (refOf(command) === undefined ? [] : [refOf(command)]);
    return { uids: [...uids], ...(command.replace === undefined ? {} : { swap: command.zone }) };
}

export function isRecommended(entry, hint) {
    if (!hint) return false;
    if (entry.command) return sameAction(entry.command, hint);
    return Boolean(entry.swap) && hint.replace !== undefined && hint.zone === entry.swap;
}

export function renderActions(ctx) {
    return buttonsFor(ctx).map((entry, i) => `<button type="button" class="btn ${entry.cls} ${isRecommended(entry, ctx.hint) ? 'recommended' : ''}" data-button="${i}" ${entry.disabled ? 'disabled' : ''}>${escapeHtml(entry.label)}</button>`).join('');
}

function headHtml({ view, cards, who }, seat) {
    const player = view.players[seat];
    const active = view.winner === null && view.turn === seat ? 'active' : '';
    const energy = totalEnergy({ cards, players: view.players }, seat);
    return `<div class="head ${active}" data-seat="${seat}"><span class="nm ellipsis">${who(seat)}</span>
        <span class="stat life">ライフ${player.life.length}</span><span class="stat stat-hand">手札${player.handCount}</span><span class="stat stat-deck">山${player.deckCount}</span>
        <span class="stat ap">AP${freeAp(player)}/${player.ap}</span><span class="stat">発生${energy}</span></div>`;
}

function lineHtml(ctx, seat, zone, targets) {
    const { view, cards, sel } = ctx;
    const player = view.players[seat];
    const slots = Array.from({ length: LINE_SIZE }, (_, i) => {
        const card = player[zone][i];
        if (!card) return `<span class="slot">${i === 0 && !player[zone].length ? ZONE_NAMES[zone] : ''}</span>`;
        const cls = [
            (sel.uids ?? []).includes(card.uid) ? 'picked' : '',
            targets.has(card.uid) ? 'can' : '',
            view.attack?.uid === card.uid ? 'attacking' : ''
        ].join(' ');
        return cardHtml(cards[card.id], { card, bp: cards[card.id].type === 'character' ? bpOf({ cards, players: view.players }, card) : undefined, cls, tag: 'button', attrs: `data-uid="${card.uid}"` });
    });
    return `<div class="line ${zone}" aria-label="${view.you === null ? escapeHtml(view.names[seat]) : seat === view.you ? 'あなた' : '相手'}の${ZONE_NAMES[zone]}ライン">${slots.join('')}</div>`;
}

function bandHtml({ view, cards }) {
    const { pending, attack } = view;
    let text = '<span class="band-line">アタックは、フロントから</span>';
    if (pending?.kind === 'trigger') text = `<span>トリガー：</span><b class="ellipsis">${escapeHtml(cards[pending.card.id].name)}</b>`;
    else if (attack) text = `<span class="ellipsis">${escapeHtml(nameOfUid(view, cards, attack.uid))} がアタック中</span>`;
    else if (view.phase !== 'mulligan') text = `<b>${PHASE_NAMES[view.phase] ?? ''}フェイズ</b>`;
    return `<div class="band">${text}</div>`;
}

// 手札・ライフの伏せ札・めくった札・場の外から選ぶ札
function handHtml(ctx, targets) {
    const { view, cards, sel } = ctx;
    const picked = sel.uids ?? [];
    const me = meOf(view);
    const pending = pendingOf(view);
    const face = (card) => cardHtml(cards[card.id], {
        tag: 'button', id: card.id, attrs: `data-uid="${card.uid}"`,
        cls: `${picked.includes(card.uid) ? 'picked' : ''} ${targets.has(card.uid) ? 'can' : ''}`
    });
    if (pending?.kind === 'life') {
        const backs = pending.options.map((uid, i) => `<button type="button" class="card back can ${picked.includes(uid) ? 'picked' : ''}" data-uid="${uid}">ライフ${i + 1}</button>`).join('');
        return `<div class="hand" aria-label="相手のライフ">${backs}</div>`;
    }
    // 山札から見ている札は、選べないものも並べる
    if (pending?.cards) return `<div class="hand" aria-label="山札から見ている札">${pending.cards.map(face).join('')}</div>`;
    const shown = new Set([...(me.hand ?? []), ...view.players.flatMap(fieldOf)].map((card) => card.uid));
    const outside = [...targets].filter((uid) => !shown.has(uid)).map((uid) => findCard(view, uid)).filter(Boolean);
    const revealed = view.pending?.kind === 'trigger' && !outside.some((card) => card.uid === view.pending.card.uid)
        ? cardHtml(cards[view.pending.card.id], { tag: 'button', id: view.pending.card.id, attrs: `data-uid="${view.pending.card.uid}"`, cls: 'revealed' }) : '';
    const hand = (me.hand ?? []).map(face).join('');
    return `<div class="hand" aria-label="手札">${revealed}${outside.map(face).join('')}${hand || (view.you === null || revealed ? '' : '<span class="table-note">手札はありません</span>')}</div>`;
}

export function renderTable(ctx) {
    const { view, cards, can } = ctx;
    const me = view.you ?? 0;
    const targets = can ? targetsOf(view, cards) : new Set();
    return `<div class="field">${headHtml(ctx, 1 - me)}${lineHtml(ctx, 1 - me, 'energy', targets)}${lineHtml(ctx, 1 - me, 'front', targets)}${bandHtml(ctx)}${lineHtml(ctx, me, 'front', targets)}${lineHtml(ctx, me, 'energy', targets)}${headHtml(ctx, me)}</div>${handHtml(ctx, targets)}`;
}

// 選んでいる札の説明（なければ空）
export function detail({ view, cards, sel }) {
    const uid = (sel.uids ?? []).at(-1) ?? view.pending?.card?.uid ?? (view.pending?.kind === 'peek' ? view.pending.cards?.[0].uid : undefined);
    const card = uid === undefined ? null : findCard(view, uid);
    if (!card) return '';
    const data = cards[card.id];
    return `<button type="button" class="detail" data-card="${escapeHtml(card.id)}" aria-label="${escapeHtml(data.name)}をくわしく見る"><b>${escapeHtml(data.name)}</b> <span>${escapeHtml(cardStats(data))}</span><br>${escapeHtml(cardLines(data).join('／') || '効果なし')}</button>`;
}

const TARGET_MESSAGES = {
    retire: '退場させる相手のキャラを選びます',
    bounce: '手札に戻す相手のキャラを選びます',
    returnAlly: '手札に戻す自分のキャラを選びます',
    recover: '場外から手札に加える札を選びます'
};
function targetMessage(step) {
    if (step.op !== 'boost') return TARGET_MESSAGES[step.op] ?? '効果の対象を選びます';
    if (step.unblockableBelow) return `BP${step.unblockableBelow}以下にブロックされなくする、自分のキャラを選びます`;
    return `BP${step.bp > 0 ? '+' : '−'}${Math.abs(step.bp)} する、${step.side === 'foe' ? '相手' : '自分'}のキャラを選びます`;
}

export function message(ctx) {
    const { view, cards, can, who } = ctx;
    if (view.winner !== null) return `<b>${who(view.winner)}</b>の勝ち`;
    if (!can) return `<b>${who(view.pending ? view.pending.player : view.turn)}</b>が考えています`;
    const { pending } = view;
    if (pending) {
        if (pending.kind === 'block' && !legalOf(view, cards).some((action) => action.uid !== undefined)) return 'ブロックできるキャラがいないので、そのまま受けます';
        const texts = {
            mulligan: '引き直しは1回だけ。手札を全部入れ替えます',
            discard: `手札が多いので、${pending.count}枚を選んで外します`,
            block: 'ブロックするキャラを選ぶか、そのまま受けます',
            life: `めくる相手のライフを${pending.count}枚選びます`,
            target: pending.kind === 'target' ? targetMessage(pending.step) : '',
            look: pending.options?.length ? `手札に加える札を${pending.count}枚まで選びます。残りは山札の下へ` : '加えられる札がありません。山札の下へ置きます',
            peek: '山札の一番上の札です。上に戻すか、下に置きます',
            drop: `場外に置く手札を${pending.count}枚選びます`,
            trigger: 'めくられた札のトリガーを使いますか'
        };
        return texts[pending.kind] ?? '効果の対象を選びます';
    }
    const movers = movable(view, cards);
    const list = legalOf(view, cards);
    const has = (...types) => list.some((action) => types.includes(action.type));
    const texts = {
        start: movers.length ? '移す札を選ぶか、次へ進みます' : '引き終えたら、次へ進みます',
        move: movers.length ? 'フロントへ移す札を選びます' : '移せる札はありません。メインへ進みます',
        main: has('play', 'activate') ? '手札を押して出します。札を押すと説明が出ます' : '今は出せる札がありません。アタックへ進みます',
        attack: has('attack') ? 'アタックするキャラを選びます' : 'アタックできるキャラはいません。番を終えます'
    };
    return texts[view.phase] ?? '';
}

export function hintText(command, view, cards) {
    const name = (uid) => nameOfUid(view, cards, uid);
    if (command.picks) return view.pending.kind === 'life' || !command.picks.length ? actionLabel(command, view, cards) : `${command.picks.map(name).join('・')}を選ぶ`;
    const label = actionLabel(command, view, cards);
    if (command.type === 'move') return `${command.uids.map(name).join('・')}を移す`;
    if (command.replace !== undefined) return `${name(command.uid)}を、${name(command.replace)}と入れ替えて${label}`;
    const ref = refOf(command);
    return ref === undefined || command.target !== undefined && command.type === 'attack'
        ? (command.type === 'attack' ? `${name(command.uid)}で${label}` : label)
        : `${name(ref)}：${label}`;
}

export function sound(before, view) {
    const life = (v) => v.players.map((player) => player.life.length).join();
    const field = (v) => v.players.map((player) => `${player.front.length},${player.energy.length}`).join();
    if (life(view) !== life(before)) return 'gain';
    if (view.attack && !before.attack) return 'select';
    if (field(view) !== field(before)) return 'place';
    return view.logCount !== before.logCount ? 'select' : null;
}

export function resultRows(view) {
    return [...view.players.keys()].sort((a, b) => Number(view.winner === b) - Number(view.winner === a))
        .map((seat, i) => ({ seat, place: i + 1, detail: `残りのライフ${view.players[seat].life.length}` }));
}
