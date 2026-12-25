/**
 * 得点盤（ペグボード）の絵（自作の SVG）
 * 実物は3列×2段（120穴＋ゴール）の盤だが、ここでは、各自（4人は組ごと）が1本の溝（U字に折り返す）を進む簡略版にした。
 * 外側の溝から順に席0・1・2。穴は目標の点の数だけ並べ、5つごとに大きい穴、区切りの数字を添える。
 * ペグは2本：前のペグが今の点、後ろのペグが、直前に点が入る前の位置（点が動いた幅が見える）。
 * 位置は、ペグの要素の transform で動かす（CSS の transition で、なめらかに進む）
 */

const NS = 'http://www.w3.org/2000/svg';
const X0 = 18;          // 溝の左端
const WIDTH = 290;      // まっすぐな部分の長さ
// 溝の数ごとの、まっすぐな上の段と下の段の高さ
const LANE_SETS = {
    2: [{ top: 15, bottom: 77 }, { top: 33, bottom: 59 }],
    3: [{ top: 12, bottom: 80 }, { top: 23, bottom: 69 }, { top: 34, bottom: 58 }]
};
const lanesFor = (count) => LANE_SETS[count === 3 ? 3 : 2];
// 席 seat のペグの色（自分・相手・2人目の相手）
const colorOf = (players, seat, mine) => {
    if (seat === mine) return 'me';
    return players.map((_, i) => i).filter(i => i !== mine).indexOf(seat) === 1 ? 'opp2' : 'opp';
};

export const BOARD_VIEWBOX = { width: 360, height: 92 };

const radiusOf = (lane) => (lane.bottom - lane.top) / 2;
const lengthOf = (lane) => 2 * WIDTH + Math.PI * radiusOf(lane);

// 溝のはじめからの道のり d の位置
function pointAt(lane, d) {
    const r = radiusOf(lane);
    if (d <= WIDTH) return { x: X0 + d, y: lane.top };
    if (d <= WIDTH + Math.PI * r) {
        const phi = -Math.PI / 2 + (d - WIDTH) / r;
        return { x: X0 + WIDTH + r * Math.cos(phi), y: lane.top + r + r * Math.sin(phi) };
    }
    return { x: X0 + WIDTH - (d - WIDTH - Math.PI * r), y: lane.bottom };
}

// 席 seat の点 score の位置（0 点はスタート、目標の点はゴール）
export function pegPosition(seat, score, target, count = 2) {
    const lane = lanesFor(count)[seat];
    const clamped = Math.max(0, Math.min(target, score));
    return pointAt(lane, lengthOf(lane) * clamped / (target + 1));
}

const groovePath = (lane) => {
    const r = radiusOf(lane);
    return `M${X0} ${lane.top}H${X0 + WIDTH}A${r} ${r} 0 0 1 ${X0 + WIDTH} ${lane.bottom}H${X0}`;
};

// 盤の絵（穴まで）。ペグは、あとから renderPegs で入れる
export function boardHtml(target, count = 2) {
    const LANES = lanesFor(count);
    const step = target === 121 ? 30 : 15;
    const grooves = LANES.map(lane => `<path class="groove-edge" d="${groovePath(lane)}"/><path class="groove" d="${groovePath(lane)}"/>`).join('');
    const holes = LANES.map((lane, seat) => {
        const dots = [];
        for (let k = 1; k <= target; k++) {
            const { x, y } = pointAt(lane, lengthOf(lane) * k / (target + 1));
            const cls = k === target ? 'hole goal' : k % 5 === 0 ? 'hole five' : 'hole';
            dots.push(`<circle class="${cls}" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${k === target ? 3 : k % 5 === 0 ? 1.7 : 1.2}"/>`);
        }
        return dots.join('');
    }).join('');
    const marks = [];
    for (let k = step; k <= target - 5; k += step) {
        const { x, y } = pointAt(LANES[0], lengthOf(LANES[0]) * k / (target + 1));
        const outer = pointAt(LANES[0], lengthOf(LANES[0]) * k / (target + 1));
        const ny = outer.y < 40 ? y - 5.5 : y + 11;
        const nx = outer.x > X0 + WIDTH ? outer.x + 7 : outer.x;
        marks.push(`<text class="mark" x="${nx.toFixed(1)}" y="${(outer.x > X0 + WIDTH ? outer.y + 3 : ny).toFixed(1)}" text-anchor="${outer.x > X0 + WIDTH ? 'start' : 'middle'}">${k}</text>`);
    }
    const goal = pointAt(LANES[0], lengthOf(LANES[0]) * target / (target + 1));
    marks.push(`<text class="mark goal-mark" x="${(goal.x - 7).toFixed(1)}" y="${(goal.y + 11).toFixed(1)}" text-anchor="end">${target}</text>`);
    return `<svg class="board-svg" viewBox="0 0 ${BOARD_VIEWBOX.width} ${BOARD_VIEWBOX.height}" role="img" aria-label="得点盤（${target}点）" preserveAspectRatio="xMidYMid meet">
        <rect class="board-wood" x="2" y="2" width="${BOARD_VIEWBOX.width - 4}" height="${BOARD_VIEWBOX.height - 4}" rx="16"/>
        ${grooves}${holes}${marks.join('')}
        <g class="pegs"></g>
        <g class="board-names"></g>
    </svg>`;
}

// ペグを置く（溝の数×前後2本）。players は溝ごとの { score, back }、mine は「あなた」の溝。同じ要素を使い回して、動きをなめらかにする
export function renderPegs(svg, players, target, mine) {
    const layer = svg.querySelector('.pegs');
    players.forEach((p, seat) => {
        [['back', p.back, 3], ['front', p.score, 4.6]].forEach(([kind, score, radius]) => {
            let el = layer.querySelector(`.peg[data-seat="${seat}"][data-kind="${kind}"]`);
            if (!el) {
                el = document.createElementNS(NS, 'g');
                el.setAttribute('class', 'peg');
                el.dataset.seat = String(seat);
                el.dataset.kind = kind;
                el.innerHTML = `<circle r="${radius}"/><circle class="shine" r="${radius * 0.4}" cx="${-radius * 0.3}" cy="${-radius * 0.3}"/>`;
                layer.appendChild(el);
            }
            const color = colorOf(players, seat, mine);
            ['me', 'opp', 'opp2'].forEach(name => el.classList.toggle(name, color === name));
            const { x, y } = pegPosition(seat, score, target, players.length);
            el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
        });
    });
    // 前のペグを手前に
    layer.querySelectorAll('.peg[data-kind="front"]').forEach(el => layer.appendChild(el));
}

// 盤の内側に、得点を書く
export function renderBoardNames(svg, players, mine, nameOf) {
    const layer = svg.querySelector('.board-names');
    const three = players.length === 3;
    const order = [mine, ...players.map((_, i) => i).filter(i => i !== mine)].filter(seat => seat >= 0 && seat < players.length);
    layer.innerHTML = order.map((seat, i) => {
        const x = three ? [52, 142, 232][i] : i === 0 ? 40 : 196;
        const cls = colorOf(players, seat, mine);
        return `<circle class="name-dot ${cls}" cx="${x}" cy="46" r="4"/><text class="name-text" x="${x + 9}" y="50">${nameOf(seat, three ? 5 : 12)} <tspan class="name-score">${players[seat].score}</tspan></text>`;
    }).join('');
}
