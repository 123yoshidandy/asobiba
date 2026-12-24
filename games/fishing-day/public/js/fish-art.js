/**
 * 魚の絵（SVG の文字列）。左向き。図鑑でまだ釣っていない魚は影にする
 */

export function fishSvg(fish, { shadow = false, label = '' } = {}) {
    const { look } = fish;
    const h = look.h * 100;
    const body = shadow ? '#1c2a36' : look.body;
    const belly = shadow ? '#1c2a36' : look.belly;
    const top = 40 - h / 2;
    const tail = look.long ? h * 0.7 + 3 : h * 0.55 + 5;
    const shape = `M6 40 Q22 ${top} 52 ${top} Q72 ${top + h * 0.12} 84 ${40 - h * 0.14} L98 ${40 - tail} L93 40 L98 ${40 + tail} L84 ${40 + h * 0.14} Q68 ${40 + h / 2} 46 ${40 + h / 2} Q20 ${40 + h / 2} 6 40Z`;
    let out = `<path d="M38 ${top + 2} L52 ${top - h * 0.28 - 3} L66 ${top + 3}Z M40 ${40 + h / 2 - 2} L50 ${40 + h / 2 + 7} L56 ${40 + h / 2 - 2}Z" fill="${body}"/>`
        + `<path d="${shape}" fill="${body}" stroke="${shadow ? body : '#1a1a1a'}" stroke-width="1"/>`;
    if (!shadow) {
        out += `<path d="M8 41 Q30 ${40 + h * 0.55} 60 ${40 + h * 0.4} Q76 ${40 + h * 0.2} 86 41 Q50 ${40 + h * 0.08} 8 41Z" fill="${belly}"/>`;
        const at = (x, y) => `cx="${x}" cy="${40 + y * h}"`;
        if (look.mark === 'bars') out += [32, 44, 56, 68].map(x => `<path d="M${x} ${40 - h * 0.38} v${h * 0.55}" stroke="#1d2a22" stroke-width="4" opacity=".45"/>`).join('');
        if (look.mark === 'spots') out += [[28, -.15], [40, -.28], [48, -.05], [58, -.25], [68, -.08], [76, 0], [36, .08]].map(([x, y]) => `<circle ${at(x, y)} r="2.2" fill="#f4e6b0"/>`).join('');
        if (look.mark === 'parr') out += [30, 42, 54, 66, 76].map(x => `<ellipse ${at(x, 0)} rx="3.5" ry="${h * 0.22}" fill="#3a4a55" opacity=".6"/>`).join('');
        if (look.mark === 'line') out += `<path d="M24 40 Q50 ${40 - h * 0.06} 84 40" stroke="${look.body === '#5a8a78' ? '#e0607a' : '#1d2a18'}" stroke-width="${h * 0.14}" fill="none"/>`;
        if (look.mark === 'scales') out += [34, 44, 54, 64, 74].flatMap(x => [-.2, .02].map(y => `<path d="M${x} ${40 + y * h - 4} q6 4 0 8" stroke="#4a3808" stroke-width="1.2" fill="none"/>`)).join('');
        if (look.mark === 'eye') out += `<circle ${at(28, -.02)} r="4" fill="#f2d438"/>`;
        out += `<path d="M26 ${40 - h * 0.3} q6 ${h * 0.3} 0 ${h * 0.6}" stroke="#1a1a1a" stroke-width="1.2" fill="none"/>`
            + `<circle cx="16" cy="${40 - h * 0.12}" r="3.6" fill="#fff"/><circle cx="15.4" cy="${40 - h * 0.12}" r="2.1" fill="#111"/>`;
    }
    if (look.whisker) out += `<path d="M9 42 q-6 6 -2 14 M12 43 q0 8 8 12" stroke="${body}" stroke-width="1.6" fill="none"/>`;
    const a11y = label ? `role="img" aria-label="${label}"` : 'aria-hidden="true"';
    return `<svg viewBox="0 0 100 80" ${a11y}>${out}</svg>`;
}
