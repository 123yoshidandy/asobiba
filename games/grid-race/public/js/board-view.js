/**
 * 盤の描き方と、押したときの動き
 * 車は色のほかに、形（丸・四角・三角・ひし形）と番号で見分ける。走った跡も線の形が違う
 * 次に行ける9点を示し、1回押して選び、もう1回（か下のボタン）で決める
 */

import { createTrack, moveResult, ACCELS, GOAL_Y, startY } from './rules.js';

export const TITLE = 'レーストラック';

const S = 100;
export const CAR_COLORS = ['#ffd257', '#ff7a66', '#7fd0ff', '#d9a8ff'];
const INK = '#15211c';
const DASH = ['', ' stroke-dasharray="36 22"', ' stroke-dasharray="8 22"', ' stroke-dasharray="50 20 8 20"'];
const KIND_TEXT = { ok: '', goal: 'ゴール', out: 'コースの外', car: 'ほかの車' };

function shape(i, x, y, r) {
    const fill = `fill="${CAR_COLORS[i]}" stroke="${INK}" stroke-width="8"`;
    if (i === 1) return `<rect x="${x - r * 0.88}" y="${y - r * 0.88}" width="${r * 1.76}" height="${r * 1.76}" ${fill}/>`;
    if (i === 2) return `<path d="M${x} ${y - r * 1.2}L${x + r * 1.15} ${y + r * 0.85}H${x - r * 1.15}Z" ${fill}/>`;
    if (i === 3) return `<path d="M${x} ${y - r * 1.25}L${x + r * 1.25} ${y}L${x} ${y + r * 1.25}L${x - r * 1.25} ${y}Z" ${fill}/>`;
    return `<circle cx="${x}" cy="${y}" r="${r}" ${fill}/>`;
}
const carShape = (i, x, y, r = 40) => `${shape(i, x, y, r)}<text class="car-no" x="${x}" y="${y + (i === 2 ? 8 : 0)}" font-size="${r}">${i + 1}</text>`;
export const carIcon = (i) => `<svg class="stone" viewBox="-56 -56 112 112" aria-hidden="true">${carShape(i, 0, 0)}</svg>`;

export const arrowText = (vx, vy) => `${vx === 0 ? '横0' : `${vx > 0 ? '右' : '左'}${Math.abs(vx)}`}・${vy === 0 ? '縦0' : `${vy < 0 ? '上' : '下'}${Math.abs(vy)}`}`;

const same = (a, b) => !!a && !!b && a.ax === b.ax && a.ay === b.ay;
export const moveOf = (view, pick) => view.legal.find(c => same(c, pick));

// pick = { ax, ay }
export function onTap(view, pick, data) {
    if (data.act === 'go') {
        const move = moveOf(view, pick);
        return move ? { command: { type: 'move', ax: move.ax, ay: move.ay } } : { pick, error: '先に、行き先の点を押します' };
    }
    const next = { ax: Number(data.ax), ay: Number(data.ay) };
    if (same(next, pick)) return { command: { type: 'move', ...next } };
    return { pick: next };
}

export const hintPick = (view, command) => ({ ax: command.ax, ay: command.ay });

export function guideText(view, pick) {
    const move = moveOf(view, pick);
    if (!move) return '行き先の点を押してください';
    if (move.rest) return `${KIND_TEXT[move.kind]}にぶつかり、${move.rest}回休みです`;
    return move.kind === 'goal' ? 'ゴールできます。もう1回押して決めます' : 'もう1回押すか、下のボタンで決めます';
}

export function commandText(view, command) {
    const move = moveOf(view, command);
    return move ? `${arrowText(move.vx, move.vy)}へ進む` : '';
}

export function supplyHtml(view, pick, active) {
    if (view.over) return '';
    const car = view.cars[view.current];
    const move = active ? moveOf(view, pick) : null;
    const text = move ? `次の速さ ${move.rest ? '0' : arrowText(move.vx, move.vy)}` : `いまの速さ ${arrowText(car.vx, car.vy)}`;
    return `<span class="speed">${text}</span><button type="button" class="btn primary go" data-act="go"${move ? '' : ' disabled'}>この点に決める</button>`;
}

export function stockText(view, seat) {
    const car = view.cars[seat];
    if (car.done) return `${car.done.round}手でゴール`;
    if (car.rest) return `あと${car.rest}回休み`;
    return `速さ ${Math.max(Math.abs(car.vx), Math.abs(car.vy))}`;
}

// コースの地
function ground(track) {
    let road = '';
    let dots = '';
    track.rows.forEach((row, y) => [...row].forEach((ch, x) => {
        if (ch !== '.') return;
        const goal = y <= GOAL_Y;
        road += `<rect class="${goal ? ((x + y) % 2 ? 'goal-a' : 'goal-b') : 'road'}" x="${x * S - 52}" y="${y * S - 52}" width="104" height="104"/>`;
        dots += `<circle class="dot" cx="${x * S}" cy="${y * S}" r="7"/>`;
    }));
    const y = startY(track) * S + 34;
    return `${road}${dots}<line class="start-line" x1="${4 * S - 40}" y1="${y}" x2="${8 * S + 40}" y2="${y}"/>`;
}

const point = (track, x, y) => [Math.max(-1, Math.min(track.w, x)) * S, Math.max(-1, Math.min(track.h, y)) * S];

export function boardSvg({ view, active = false, pick = null, hint = null, fresh = false, plain = false }) {
    const { track, cars, legal = [] } = view;
    let body = `<rect class="grass" x="-160" y="-160" width="${track.w * S + 220}" height="${track.h * S + 220}"/>${ground(track)}`;
    cars.forEach((car, i) => {
        if (car.trail.length < 2) return;
        const d = car.trail.map(([x, y]) => point(track, x, y).join(' ')).join('L');
        body += `<path class="trail" d="M${d}" stroke="${CAR_COLORS[i]}"${DASH[i]}/>`;
    });
    cars.forEach((car, i) => {
        const [x, y] = point(track, car.x, car.y);
        let attr = '';
        const last = view.lastMove;
        if (fresh && last?.seat === i && (last.kind === 'ok' || last.kind === 'goal')) {
            const [fx, fy] = point(track, ...last.from);
            attr = ` class="hop" style="--dx:${fx - x}px;--dy:${fy - y}px"`;
        }
        const turn = !plain && !view.over && view.current === i ? `<circle class="turn-ring" cx="${x}" cy="${y}" r="62"/>` : '';
        body += `${turn}<g${attr}>${carShape(i, x, y)}</g>`;
    });
    if (active) {
        const car = cars[view.current];
        const [cx, cy] = point(track, car.x, car.y);
        const chosen = moveOf(view, pick);
        if (chosen) {
            const [x, y] = point(track, chosen.x, chosen.y);
            body += `<line class="aim" x1="${cx}" y1="${cy}" x2="${x}" y2="${y}"/>`;
        }
        const order = { out: 0, car: 1, ok: 2, goal: 3 };
        for (const c of [...legal].sort((a, b) => order[a.kind] - order[b.kind] || (same(a, pick) ? 1 : 0) - (same(b, pick) ? 1 : 0))) {
            const [x, y] = point(track, c.x, c.y);
            const cls = ['cell', c.kind];
            if (same(c, pick)) cls.push('selected');
            if (same(c, hint)) cls.push('recommended');
            const notes = `${arrowText(c.vx, c.vy)}へ${KIND_TEXT[c.kind] ? `。${KIND_TEXT[c.kind]}` : ''}${c.rest ? `。${c.rest}回休み` : ''}`;
            const mark = c.rest ? `<path class="cross" d="M${x - 18} ${y - 18}L${x + 18} ${y + 18}M${x + 18} ${y - 18}L${x - 18} ${y + 18}"/>` : c.kind === 'goal' ? `<text class="star" x="${x}" y="${y}">★</text>` : '';
            body += `<g class="${cls.join(' ')}" data-act="cell" data-ax="${c.ax}" data-ay="${c.ay}" role="button" aria-label="${notes}" aria-pressed="${same(c, pick)}"><circle class="hit" cx="${x}" cy="${y}" r="50"/><circle class="target" cx="${x}" cy="${y}" r="34"/>${mark}</g>`;
        }
    }
    return `<svg class="grid" viewBox="-130 -90 ${track.w * S + 160} ${track.h * S + 80}" role="group" aria-label="コース">${body}</svg>`;
}

export const render = ({ board, ...options }) => {
    const { w, h } = options.view.track;
    board.style.setProperty('--ratio', ((w + 1.6) / (h + 0.8)).toFixed(3));
    board.innerHTML = boardSvg(options);
};

const still = (x, y, vx = 0, vy = 0, trail = [[x, y]]) => ({ x, y, vx, vy, rest: 0, done: null, trail });

export function titleArt() {
    const track = createTrack(11, 'short');
    const y = startY(track);
    const cars = [still(5, y - 6, -1, -3, [[5, y], [5, y - 1], [5, y - 3], [5, y - 6]]), still(7, y - 3, 0, -2, [[7, y], [7, y - 1], [7, y - 3]])];
    return boardSvg({ view: { track, cars, legal: [] }, plain: true });
}

// 遊び方の図：前の移動をそのままくり返した点と、そのまわりの8点
export function helpHtml() {
    const track = { w: 5, h: 6, rows: Array(6).fill('.....') };
    const car = still(2, 4, 0, -2, [[2, 6], [2, 4]]);
    const legal = ACCELS.map(([ax, ay]) => ({ ax, ay, ...moveResult({ w: 5, h: 9, rows: ['#####', '#####', '.....', '.....', '.....', '.....', '.....', '.....', '.....'] }, { ...car, y: 6 }, ax, ay) }))
        .map(c => ({ ...c, y: c.y - 2, kind: 'ok', rest: 0 }));
    const svg = boardSvg({ view: { track: { ...track, h: 6 }, cars: [car], legal, current: 0, over: false }, active: true, plain: true });
    return `<h3 data-tab="目的">目的</h3>
        <p>方眼のコースを走り、先に<b>ゴール（市松の帯）</b>へ着いた人の勝ちです。1人で走るときは、少ない手数をねらいます。終わったあとは、‹ › で1手ずつ見返せます。</p>
        <h3 data-tab="動く">動き方</h3>
        <p>車は<b>前と同じ移動</b>をくり返そうとします。手番では、その先の点と、まわりの8点の合わせて9点から1つを選びます。急に止まったり曲がったりはできません。</p>
        <figure class="pic">${inert(svg)}<figcaption>上へ2進んだ次は、この9点のどれか</figcaption></figure>
        <h3 data-tab="ぶつかる">外に出る</h3>
        <p>線がコースの外を通る点や、ほかの車がいる点（×の印）を選ぶと、<b>いまの場所で止まり、速さが0になって、速さと同じ回数だけ休みます</b>。曲がり角の前で、速さを落としておきます。</p>
        <h3 data-tab="順位">順位</h3>
        <p>だれかがゴールしたら、ほかの人も同じ手目まで走って終わりです。同じ手目にゴールした人は、手の中で早くゴール線を越えた人が勝ちです。80手で決まらなければ、ゴールに近い人の勝ちです。並んだら、勝ちを分け合います。</p>`;
}

// 遊び方の図の中の丸は、押せる部品にしない
function inert(svg) {
    return svg.replace(/ (?:data-[a-z]+|role="button"|aria-pressed|aria-label)(?:="[^"]*")?(?=[ >])/g, '');
}
