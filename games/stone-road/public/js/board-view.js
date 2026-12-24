/**
 * 石の道の盤の描き方と、押したときの動き
 * 黒の石は濃い色で点、白の石は明るい色で輪（色だけに頼らない）。寝石は平ら、立石は立った板、かしら石は丸
 * 置く：種類を選び、マスを押して（下書き）、もう一度押すと決まる
 * 動かす：(1) 自分が上の塔を押す (2) 持つ数を決める (3) 向きを選ぶ (4) 1マスずつ落とす数を決める。いつでもやめられる
 */

import { COLOR_NAME, KIND_NAMES, DIR_NAMES, createState, ownerOf, kindOf, topOf, pieceFor, neighbor, carry, isOpening, cellName, findRoad, flatCounts } from './rules.js';

export const TITLE = '石の道';
export const STEP_NAMES = { play: '手番' };

const look = (color) => (color === 1 ? { fill: '#2b2b33', line: '#f4ecdc' } : { fill: '#f6efdf', line: '#24242a' });
const markOf = (color, cx, cy) => (color === 1
    ? `<circle cx="${cx}" cy="${cy}" r="9" fill="#f4ecdc"/>`
    : `<circle cx="${cx}" cy="${cy}" r="10" fill="none" stroke="#24242a" stroke-width="6"/>`);

export function stoneSvg(piece) {
    const color = ownerOf(piece);
    const { fill, line } = look(color);
    const kind = kindOf(piece);
    const body = kind === 'F' ? `<rect x="10" y="10" width="80" height="80" rx="16" fill="${fill}" stroke="${line}" stroke-width="6"/>${markOf(color, 50, 50)}`
        : kind === 'S' ? `<g transform="rotate(45 50 50)"><rect x="34" y="4" width="32" height="92" rx="8" fill="${fill}" stroke="${line}" stroke-width="6"/></g>${markOf(color, 50, 50)}`
            : `<circle cx="50" cy="50" r="44" fill="${fill}" stroke="${line}" stroke-width="6"/><circle cx="50" cy="50" r="28" fill="none" stroke="${line}" stroke-width="6"/>${markOf(color, 50, 50)}`;
    return `<svg class="stone" viewBox="0 0 100 100" aria-hidden="true">${body}</svg>`;
}
export const pieceIcon = (color) => stoneSvg(pieceFor(color, 'F'));
// 結果の内訳 [黒, 白]（上に見えている寝石の数）。数で決まっていないときは null
export const resultScore = (view) => (view.reason === 'flats' ? flatCounts(view.state) : null);

export const stockText = (view, color) => {
    const [stones, cap] = view.state.reserve[color - 1];
    return `石${stones}・頭${cap}`;
};

const nameOfPiece = (piece) => `${COLOR_NAME[ownerOf(piece)]}の${KIND_NAMES[kindOf(piece)]}`;
const describeStack = (stack) => (stack ? stack.split('').map(nameOfPiece).join('、') : '空き');
// 塔の中身を、下から上の順に並べる
const stackStrip = (stack, carried = 0) => `<span class="strip" role="img" aria-label="下から ${describeStack(stack)}">${stack.split('').map((p, i) =>
    `<span class="chip${i >= stack.length - carried ? ' held' : ''}">${stoneSvg(p)}</span>`).join('')}</span>`;

function cellHtml(view, stacks, i, { marks, act }) {
    const stack = stacks[i];
    const size = view.state.size;
    const under = stack.length > 1
        ? `<span class="under" aria-hidden="true">${stack.slice(-7, -1).split('').map(p => `<i class="c${ownerOf(p)}"></i>`).join('')}</span><span class="height" aria-hidden="true">${stack.length}</span>` : '';
    const top = stack ? `<span class="piece">${stoneSvg(topOf(stack))}</span>` : '';
    const cls = `cell ${marks?.[i] ?? ''}`;
    const note = `${cellName(i, size)} ${stack ? `${nameOfPiece(topOf(stack))}${stack.length > 1 ? `（高さ${stack.length}）` : ''}` : '空き'}${cls.includes('target') ? '。進めます' : ''}`;
    return act
        ? `<button type="button" class="${cls}" data-act="cell" data-pt="${i}" aria-label="${note}">${top}${under}</button>`
        : `<span class="${cls}">${top}${under}</span>`;
}

const gridHtml = (view, stacks, opts = {}) => {
    const { size } = view.state;
    return `<div class="grid" style="--n:${size}">${stacks.map((_, k) => cellHtml(view, stacks, opts.flip ? stacks.length - 1 - k : k, opts)).join('')}</div>`;
};

const shownDir = (dir, flip) => (flip ? (dir + 2) % 4 : dir);

const sum = (list) => list.reduce((a, b) => a + b, 0);

// pick の向き・持つ数で打てる手のうち、落とす数の並びが prefix で始まるもの
const ways = (view, pick, prefix = pick.drops) => view.legal.filter(c => c.type === 'move' && c.from === pick.from && c.dir === pick.dir
    && sum(c.drops) === pick.count && prefix.every((n, i) => c.drops[i] === n));

// 運んでいる途中の様子。at：いまいるマス、hand：そこへ持ってきた石、ahead：drop 個置いて先へ進めるか
export function progress(view, pick) {
    const { state } = view;
    const before = carry(state.stacks, state.size, pick.from, pick.dir, pick.count, pick.drops);
    const at = neighbor(before.at, pick.dir, state.size);
    const shown = carry(state.stacks, state.size, pick.from, pick.dir, pick.count, [...pick.drops, pick.drop]);
    const prefix = [...pick.drops, pick.drop];
    const ahead = ways(view, pick, prefix).some(c => c.drops.length > prefix.length);
    return { stacks: shown.stacks, hand: before.hand, at, ahead, next: ahead ? neighbor(at, pick.dir, state.size) : -1 };
}

// 次のマスへ着いたところ。手に1個しかなければ、置くしかないので、そこで打つ
function arrive(view, pick, drops) {
    const moving = { from: pick.from, count: pick.count, dir: pick.dir, drops, drop: 1 };
    const rest = pick.count - sum(drops);
    if (rest === 1) return { command: { type: 'move', from: pick.from, dir: pick.dir, drops: [...drops, 1] } };
    return { pick: moving };
}

const kinds = (view) => {
    if (isOpening(view.state)) return view.legal.some(c => c.type === 'place') ? ['F'] : [];
    return ['F', 'S', 'C'].filter(kind => view.legal.some(c => c.type === 'place' && c.kind === kind));
};
const kindFor = (view, pick) => (kinds(view).includes(pick?.kind) ? pick.kind : kinds(view)[0]);

const button = (act, label, { cls = 'secondary', disabled = false, value = '' } = {}) =>
    `<button type="button" class="btn small ${cls}" data-act="${act}"${value === '' ? '' : ` data-value="${value}"`}${disabled ? ' disabled' : ''}>${label}</button>`;
const stepper = (value, min, max, label) => `<span class="stepper">${button('less', '−', { disabled: value <= min })}<b>${label} ${value}</b>${button('more', '＋', { disabled: value >= max })}</span>`;

function panelHtml(view, pick, active) {
    const { state } = view;
    const [a, b] = flatCounts(state);
    const inspect = pick?.inspect !== undefined ? `<div class="row">${cellName(pick.inspect, state.size)}（下 → 上） ${stackStrip(state.stacks[pick.inspect])}</div>` : '';
    if (!active) return `${inspect}<div class="row muted">上に見えている寝石：黒 ${a}・白 ${b}</div>`;
    if (pick?.from !== undefined && pick.dir === undefined) {
        const stack = state.stacks[pick.from];
        const max = Math.min(stack.length, state.size);
        return `<div class="row">塔（下→上） ${stackStrip(stack, pick.count)}</div>
            <div class="row">${stepper(pick.count, 1, max, '持つ数')}${button('cancel', 'やめる')}</div>`;
    }
    if (pick?.from !== undefined) {
        const { hand, ahead } = progress(view, pick);
        const n = pick.drop;
        return `<div class="row">手の中（下→上） ${stackStrip(hand)}</div>
            <div class="row">${stepper(n, 1, hand.length, 'ここに置く')}${button('cancel', 'やめる')}</div>
            <div class="row">${ahead ? button('go', `${n}個置いて進む`, { cls: 'primary' }) : ''}${button('finish', `ここに${hand.length}個全部置く`, { cls: ahead ? 'secondary' : 'primary' })}</div>`;
    }
    const kind = kindFor(view, pick);
    const own = isOpening(state) ? 3 - state.turn : state.turn;
    const choose = kinds(view).map(k => `<button type="button" class="kind" data-act="kind" data-value="${k}" aria-pressed="${k === kind}">
        <span class="chip">${stoneSvg(pieceFor(own, k))}</span>${KIND_NAMES[k]}</button>`).join('');
    const place = pick?.at !== undefined ? button('place', '置く', { cls: 'primary' }) : '';
    return `${inspect}<div class="row">${choose}${place}</div>${inspect ? '' : `<div class="row muted">寝石：黒 ${a}・白 ${b}</div>`}`;
}

export function render({ board, view, active, pick, hint, flip }) {
    const { state } = view;
    const marks = {};
    const add = (i, cls) => { marks[i] = `${marks[i] ?? ''} ${cls}`; };
    let stacks = state.stacks;
    const last = view.lastMove?.command;
    if (last) {
        if (last.type === 'place') add(last.at, 'last');
        else {
            add(last.from, 'from');
            let at = last.from;
            last.drops.forEach(() => { at = neighbor(at, last.dir, state.size); add(at, 'last'); });
        }
    }
    if (state.winner && state.reason === 'road') {
        const winner = findRoad(state, state.winner);
        winner?.forEach(i => add(i, 'road'));
    }
    if (active && pick?.from !== undefined) {
        add(pick.from, 'selected');
        if (pick.dir === undefined) {
            view.legal.filter(c => c.type === 'move' && c.from === pick.from && sum(c.drops) === pick.count)
                .forEach(c => add(neighbor(pick.from, c.dir, state.size), 'target'));
        } else {
            const now = progress(view, pick);
            stacks = now.stacks;
            add(now.at, 'selected');
            if (now.next >= 0) add(now.next, 'target');
        }
    }
    if (active && pick?.at !== undefined) add(pick.at, 'draft');
    if (pick?.inspect !== undefined) add(pick.inspect, 'selected');
    if (hint) {
        if (hint.type === 'place') add(hint.at, 'recommended');
        else {
            add(hint.from, 'recommended');
            add(neighbor(hint.from, hint.dir, state.size), 'recommended');
        }
    }
    let grid = gridHtml(view, stacks, { flip, marks, act: true });
    // 置く前の下書き
    if (active && pick?.at !== undefined) {
        const own = isOpening(state) ? 3 - state.turn : state.turn;
        const preview = stacks.slice();
        preview[pick.at] = pieceFor(own, kindFor(view, pick));
        grid = gridHtml(view, preview, { flip, marks, act: true });
    }
    board.innerHTML = `${grid}<div class="panel">${panelHtml(view, pick, active)}</div>`;
}

export function guideText(view, pick, flip) {
    if (isOpening(view.state)) return '最初の1手は、<b>相手の石</b>を置きます';
    if (pick?.from !== undefined && pick.dir === undefined) return '持つ数を決めて、進む向きのマスを押す';
    if (pick?.from !== undefined) return `${DIR_NAMES[shownDir(pick.dir, flip)]}へ運んでいます。置く数を決めてください`;
    if (pick?.at !== undefined) return 'もう一度押すか「置く」で決まります';
    return '空きに置くか、自分の塔を動かします';
}

export function onTap(view, pick, data) {
    const { state } = view;
    const act = data.act;
    if (act === 'cancel') return { pick: null };
    if (act === 'kind') return { pick: { kind: data.value, at: pick?.at } };
    if (act === 'place') return pick?.at === undefined ? null : { command: { type: 'place', kind: kindFor(view, pick), at: pick.at } };

    // 運んでいる途中
    if (pick?.from !== undefined && pick.dir !== undefined) {
        const now = progress(view, pick);
        if (act === 'less' || act === 'more') return { pick: { ...pick, drop: Math.min(now.hand.length, Math.max(1, pick.drop + (act === 'more' ? 1 : -1))) } };
        if (act === 'finish') return { command: { type: 'move', from: pick.from, dir: pick.dir, drops: [...pick.drops, now.hand.length] } };
        if (now.ahead && (act === 'go' || (act === 'cell' && Number(data.pt) === now.next))) return arrive(view, pick, [...pick.drops, pick.drop]);
        return { error: '下のボタンで決めるか、「やめる」を押してください', pick };
    }

    // 持つ数を決めている
    if (pick?.from !== undefined) {
        const max = Math.min(state.stacks[pick.from].length, state.size);
        if (act === 'less' || act === 'more') return { pick: { ...pick, count: Math.min(max, Math.max(1, pick.count + (act === 'more' ? 1 : -1))) } };
        const i = Number(data.pt);
        if (i === pick.from) return { pick: null };
        for (let dir = 0; dir < 4; dir++) {
            if (neighbor(pick.from, dir, state.size) !== i) continue;
            const moving = { ...pick, dir, drops: [] };
            if (!ways(view, moving).length) return { error: 'その向きへは、その数では進めません', pick };
            return arrive(view, moving, []);
        }
    }
    if (act !== 'cell') return null;
    const i = Number(data.pt);
    const stack = state.stacks[i];
    if (!stack) {
        if (!kinds(view).length) return { error: 'ここには置けません', pick: null };
        if (pick?.at === i) return { command: { type: 'place', kind: kindFor(view, pick), at: i } };
        return { pick: { kind: pick?.kind, at: i } };
    }
    const counts = view.legal.filter(c => c.type === 'move' && c.from === i).map(c => sum(c.drops));
    if (ownerOf(topOf(stack)) === state.turn && counts.length) return { pick: { from: i, count: Math.max(...counts) } };
    return { pick: pick?.inspect === i ? null : { inspect: i } };
}

export const hintPick = () => null;

export function commandText(view, command, flip) {
    const { size } = view.state;
    if (command.type === 'place') return `${KIND_NAMES[command.kind]}を ${cellName(command.at, size)} に置く`;
    return `${cellName(command.from, size)} の塔から${sum(command.drops)}個を${DIR_NAMES[shownDir(command.dir, flip)]}へ（${command.drops.join('・')}個ずつ）`;
}

// ---- タイトルと遊び方の図 ----

const sample = (stacks, size) => ({ state: { ...createState(size), stacks } });
const board5 = (cells) => Array.from({ length: 25 }, (_, i) => cells[i] ?? '');
const mini = (cells, marks = {}, cls = '') => `<div class="mini ${cls}" aria-hidden="true">${gridHtml(sample(board5(cells), 5), board5(cells), { marks })}</div>`;
const ROAD = { 20: 'f', 21: 'f', 16: 'c', 17: 'f', 12: 'f', 13: 'f', 8: 'f', 9: 'f', 7: 'S', 2: 'F', 11: 'F', 22: 'C' };
const ROAD_MARKS = Object.fromEntries([20, 21, 16, 17, 12, 13, 8, 9].map(i => [i, 'road']));

export function titleArt() {
    return mini(ROAD, ROAD_MARKS, 'big');
}

export function helpHtml() {
    const kind = (piece, text) => `<div class="legend"><span class="chip">${stoneSvg(piece)}</span><span>${text}</span></div>`;
    return `
        <h3 data-tab="目的">目的</h3>
        <p>自分の石で、盤の<b>端から向かいの端まで道</b>をつないだら勝ちです（左右でも上下でもよい。縦と横につながり、斜めはつながりません）。</p>
        ${mini(ROAD, ROAD_MARKS)}
        <h3 data-tab="石">3つの石</h3>
        ${kind('f', '<b>寝石</b>：道になります。上に重ねられます。')}
        ${kind('s', '<b>立石</b>：道にならず、上にも乗れません。じゃまをします。')}
        ${kind('c', '<b>かしら石</b>：道になります。上に乗れません。かしら石1つで進み入ると、立石を寝かせます。')}
        <p>5×5 は石21個とかしら石1個、6×6 は石30個とかしら石1個ずつ。黒（点の石）が先手、白（輪の石）が後手です。</p>
        <h3 data-tab="手番">手番</h3>
        <p><b>最初の1手ずつは、相手の寝石</b>を好きな空きに置きます。</p>
        <p>そのあとは、空きに石を置くか、<b>いちばん上が自分の石の塔</b>を動かします。塔の上から盤の一辺の数まで持ち、まっすぐ1方向へ進みながら、通るマスに<b>1個以上ずつ</b>下の石から落とします。</p>
        <p>置くときは、石の種類を選び、マスを2回押します。動かすときは、塔を押して持つ数を決め、向きのマスを押し、1マスずつ置く数を決めます。「やめる」で最初に戻れます。</p>
        <p>ほかの塔を押すと、下から上の順で中身が見られます。小さな数字は高さ、下の点は下にある石です。</p>
        <h3 data-tab="終わり">終わり</h3>
        <p>1手で両者の道ができたら、打った側の勝ちです。盤が埋まるか、どちらかの石が尽きたら、<b>上に見えている寝石</b>の多い側の勝ちです（立石とかしら石は数えません。同じなら引き分け）。同じ局面が3回出るか、400手番続いても引き分けです。</p>`;
}
