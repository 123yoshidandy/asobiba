/** 盤の絵（自作の SVG）。赤の点は丸、青の点は四角。opts: { last, path, hint, playable, width } */
import { board } from './board.js';

export const COLORS = ['#e0574f', '#3f8fd8'];

export function boardSvg(size, owner, { last = null, path = null, pathColor = 0, hint = null, playable = false, width = null, pending = null, pendingColor = 0 } = {}) {
    const b = board(size);
    const s = b.span;
    const edges = [
        `<rect x="0.6" y="-0.75" width="${s - 1.2}" height="0.4" rx=".2" fill="${COLORS[0]}"/><rect x="0.6" y="${s + 0.35}" width="${s - 1.2}" height="0.4" rx=".2" fill="${COLORS[0]}"/>`,
        `<rect x="-0.75" y="0.6" width="0.4" height="${s - 1.2}" rx=".2" fill="${COLORS[1]}"/><rect x="${s + 0.35}" y="0.6" width="0.4" height="${s - 1.2}" rx=".2" fill="${COLORS[1]}"/>`
    ].join('');
    const spots = owner.map((c, at) => {
        const p = b.points[at];
        if (c !== null) {
            const [[x1, y1], [x2, y2]] = p.ends[c];
            const line = `M${x1} ${y1}L${x2} ${y2}`;
            return `<path d="${line}" stroke="#2a1b10" stroke-width=".62" stroke-linecap="round"/><path d="${line}" stroke="${COLORS[c]}" stroke-width="${at === last ? 0.3 : 0.42}" stroke-linecap="round"/>`
                + (at === last ? `<circle cx="${p.x}" cy="${p.y}" r=".22" fill="#ffea00"/>` : '');
        }
        // 下見：これから架ける橋を薄く出す
        const [[px1, py1], [px2, py2]] = p.ends[pendingColor];
        const ghost = pending === at ? `<path class="ghost" d="M${px1} ${py1}L${px2} ${py2}" stroke="${COLORS[pendingColor]}" stroke-width=".42" stroke-linecap="round" opacity=".5" pointer-events="none"/>` : '';
        return `<circle cx="${p.x}" cy="${p.y}" r="${hint === at ? 0.42 : 0.1}" fill="${hint === at ? '#ffea00' : '#8a7358'}"/>${ghost}`
            + (playable ? `<circle class="spot${hint === at ? ' recommended' : ''}" data-at="${at}" cx="${p.x}" cy="${p.y}" r=".7" fill="transparent"/>` : '');
    });
    const dots = b.dots.map((list, c) => list.map(([x, y]) => (c === 0
        ? `<circle cx="${x}" cy="${y}" r=".3" fill="${COLORS[0]}" stroke="#2a1b10" stroke-width=".08" pointer-events="none"/>`
        : `<rect x="${x - 0.27}" y="${y - 0.27}" width=".54" height=".54" fill="${COLORS[1]}" stroke="#2a1b10" stroke-width=".08" pointer-events="none"/>`)).join('')).join('');
    const win = path ? `<polyline points="${path.map(d => b.dots[pathColor][d].join(',')).join(' ')}" fill="none" stroke="#ffea00" stroke-width=".18" stroke-linecap="round" pointer-events="none"/>` : '';
    return `<svg viewBox="-1 -1 ${s + 2} ${s + 2}"${width ? ` width="${width}" height="${width}"` : ''} role="img" aria-label="橋の盤">
        <rect x="-.9" y="-.9" width="${s + 1.8}" height="${s + 1.8}" rx=".6" fill="#f3e6c8"/>${edges}${spots.join('')}${dots}${win}</svg>`;
}

export const titleArt = () => {
    const owner = board(5).points.map((_, i) => ([0, 5, 12, 21, 30].includes(i) ? 0 : [3, 8, 16, 25].includes(i) ? 1 : null));
    return boardSvg(5, owner, { width: 170 });
};
