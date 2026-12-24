/**
 * 「絵」で並べるときの絵。図形を組み合わせた SVG（400×400）。DOM に触れない
 * どのタイルも見分けられるように、空・地面に濃淡を付けて、全体に物を散らす
 */

const svg = (body) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400" width="400" height="400">${body}</svg>`;
const sky = (id, stops) => `<defs><linearGradient id="${id}" x1="0" y1="0" x2="1" y2="1">${stops.map((c, i) => `<stop offset="${i / (stops.length - 1)}" stop-color="${c}"/>`).join('')}</linearGradient></defs><rect width="400" height="400" fill="url(#${id})"/>`;
const circle = (x, y, r, fill, extra = '') => `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}"${extra}/>`;
const rect = (x, y, w, h, fill, extra = '') => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}"${extra}/>`;
const poly = (points, fill) => `<polygon points="${points}" fill="${fill}"/>`;
const cloud = (x, y, s, fill = '#fff') => circle(x, y, 18 * s, fill) + circle(x + 22 * s, y - 8 * s, 24 * s, fill) + circle(x + 46 * s, y, 17 * s, fill) + rect(x, y, 46 * s, 18 * s, fill);

// 気球と丘
function balloons() {
    const balloon = (x, y, r, a, b) => `<path d="M${x - r * 0.45} ${y + r * 1.5}L${x - r} ${y}M${x + r * 0.45} ${y + r * 1.5}L${x + r} ${y}" stroke="#5a4632" stroke-width="3"/>`
        + circle(x, y, r, a) + `<ellipse cx="${x}" cy="${y}" rx="${r * 0.42}" ry="${r}" fill="${b}"/>` + rect(x - r * 0.45, y + r * 1.45, r * 0.9, r * 0.55, '#8a5a2b', ' rx="3"');
    return svg(sky('a', ['#2f7fd0', '#8fd0f0', '#ffe2b0'])
        + circle(340, 55, 32, '#ffd23f') + cloud(20, 70, 1.1) + cloud(250, 170, 0.9) + cloud(150, 30, 0.6)
        + balloon(110, 130, 56, '#e0483a', '#ffd23f') + balloon(290, 90, 36, '#7a4fc0', '#f08ab8') + balloon(215, 230, 28, '#1f9e8a', '#f4f4f4')
        + poly('0,330 90,250 200,340 310,240 400,320 400,400 0,400', '#6cae4f') + poly('0,370 130,310 260,385 400,340 400,400 0,400', '#3f7d3a')
        + rect(58, 325, 46, 36, '#f4ead2') + poly('52,327 81,300 110,327', '#b8402f') + rect(74, 339, 13, 22, '#6b4324')
        + [150, 172, 330, 356, 382].map((x, i) => poly(`${x - 14},${375 - i % 2 * 12} ${x},${335 - i % 2 * 12} ${x + 14},${375 - i % 2 * 12}`, '#205a30')).join(''));
}

// 灯台のある夜の海
function lighthouse() {
    const stars = [[30, 40], [80, 95], [140, 30], [190, 80], [235, 25], [370, 130], [335, 190], [40, 170], [120, 150], [260, 140], [390, 40], [15, 110]];
    return svg(sky('b', ['#101b48', '#3c3f82', '#c66a86'])
        + stars.map(([x, y], i) => circle(x, y, 2 + (i % 3), '#fff6c8')).join('')
        + circle(330, 70, 34, '#fdf2b8') + circle(316, 60, 29, '#2b3068')
        + poly('110,118 400,200 400,250', 'rgba(255,240,150,.45)') + poly('90,118 0,70 0,112', 'rgba(255,240,150,.45)')
        + rect(0, 270, 400, 130, '#163a63')
        + [285, 312, 340, 368, 392].map((y, i) => `<path d="M${(i % 2) * -30} ${y}q20 -12 40 0t40 0t40 0t40 0t40 0t40 0t40 0t40 0t40 0t40 0t40 0t40 0" fill="none" stroke="#6fa8d8" stroke-width="${3 + i}"/>`).join('')
        + poly('20,300 60,250 150,250 185,300', '#3a2f3a')
        + poly('78,255 88,135 114,135 124,255', '#f3efe6') + poly('83,195 85,170 117,170 119,195', '#d0402f') + poly('79,243 81,218 121,218 123,243', '#d0402f')
        + rect(84, 105, 34, 30, '#ffdd55') + poly('76,107 101,78 126,107', '#b8332a') + rect(76, 133, 50, 8, '#2c2430') + rect(93, 232, 16, 24, '#4a3326')
        + poly('245,325 370,325 345,352 265,352', '#7a3f2a') + rect(303, 258, 4, 68, '#e8dcc0') + poly('307,262 307,318 355,318', '#f6f0df') + poly('301,270 301,318 262,318', '#f0a63a'));
}

// 海の中
function reef() {
    const fish = (x, y, s, body, stripe, flip = 1) => `<g transform="translate(${x} ${y}) scale(${s * flip} ${s})">`
        + poly('-38,0 -66,-24 -66,24', stripe) + `<ellipse rx="44" ry="27" fill="${body}"/>` + `<path d="M-8 -26q14 26 0 52M12 -25q12 25 0 50" fill="none" stroke="${stripe}" stroke-width="7"/>`
        + circle(27, -7, 7, '#fff') + circle(29, -7, 3.5, '#16202c') + '</g>';
    const weed = (x, h, fill) => `<path d="M${x} 400q-22 -${h / 4} 0 -${h / 2}t0 -${h / 2}" fill="none" stroke="${fill}" stroke-width="14" stroke-linecap="round"/>`;
    return svg(sky('c', ['#8ee3e0', '#1f86b4', '#123a70'])
        + poly('40,0 90,0 30,230', 'rgba(255,255,255,.22)') + poly('200,0 240,0 250,260', 'rgba(255,255,255,.16)')
        + [[60, 60, 9], [78, 38, 5], [350, 40, 12], [372, 76, 7], [215, 120, 6], [190, 90, 10], [120, 210, 5]].map(([x, y, r]) => circle(x, y, r, 'none', ' stroke="#eaffff" stroke-width="3"')).join('')
        + fish(130, 110, 1.35, '#ff9a2e', '#fff3d0') + fish(300, 165, 1, '#f4d93b', '#3450a0', -1) + fish(110, 250, 0.8, '#e4588f', '#7a2a66') + fish(290, 62, 0.6, '#9be06a', '#2d7a4a', -1)
        + rect(0, 345, 400, 55, '#e0c285') + weed(30, 150, '#2f9a54') + weed(62, 90, '#57b848') + weed(360, 170, '#2f9a54') + weed(385, 100, '#8ac43f')
        + `<g stroke="#e2574a" stroke-width="12" stroke-linecap="round" fill="none"><path d="M205 355v-70M205 320l-30 -30M205 305l32 -28"/></g>`
        + poly('300,368 310,340 320,368 350,372 324,386 332,398 310,390 288,398 296,386 270,372', '#ff7b39')
        + circle(120, 362, 24, '#9066c8') + circle(150, 374, 17, '#b58be0') + circle(255, 378, 14, '#f2f2f2'));
}

// 夕方の街と虹
function town() {
    const house = (x, y, w, h, wall, roof) => rect(x, y, w, h, wall) + poly(`${x - 7},${y} ${x + w / 2},${y - w * 0.55} ${x + w + 7},${y}`, roof)
        + rect(x + w * 0.15, y + 12, w * 0.24, w * 0.24, '#fff2a8') + rect(x + w * 0.6, y + 12, w * 0.24, w * 0.24, '#8fd0f0') + rect(x + w * 0.38, y + h - 30, w * 0.24, 30, '#6b4324');
    return svg(sky('d', ['#6b5fb5', '#f08a7a', '#ffd98a'])
        + ['#e8483f', '#f59a2c', '#f6dc3a', '#47ad55', '#3b7fd0', '#7a52b8'].map((c, i) => `<path d="M${20 + i * 14} 330a${180 - i * 14} ${200 - i * 14} 0 0 1 ${360 - i * 28} 0" fill="none" stroke="${c}" stroke-width="14"/>`).join('')
        + circle(48, 56, 30, '#fff0a0') + cloud(270, 55, 1.2, '#ffeef0') + cloud(120, 60, 0.7, '#e9d9ff')
        + house(18, 265, 76, 75, '#f4ead2', '#c2432f') + house(112, 235, 66, 105, '#a9d6c4', '#2f5f8a') + house(194, 285, 90, 55, '#f7c6a0', '#6a3f7a') + house(303, 245, 72, 95, '#cfd8f5', '#8a5a2b')
        + rect(0, 338, 400, 62, '#4b5563') + [10, 90, 170, 250, 330].map(x => rect(x, 366, 46, 7, '#f6dc3a')).join('')
        + rect(215, 350, 74, 22, '#e8483f', ' rx="6"') + rect(232, 337, 36, 16, '#e8483f', ' rx="5"') + circle(232, 374, 9, '#1b1f27') + circle(272, 374, 9, '#1b1f27')
        + rect(52, 345, 7, 30, '#6b4324') + circle(55, 338, 19, '#2f7d46'));
}

export const ARTS = [balloons(), lighthouse(), reef(), town()];
export const ART_NAMES = ['気球', '灯台', '海の中', '虹の街'];
export const artUrl = (index) => `url("data:image/svg+xml,${encodeURIComponent(ARTS[index])}")`;
