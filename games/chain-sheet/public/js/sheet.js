/**
 * 記録用紙：欄の形・付けられる場所・ボーナス・点（DOM に触れない）
 *
 * 赤＝格子（出た目のます）／青＝和（青＋白）／緑＝段（決まった目以上）／橙＝足し算（目を書く）／紫＝登り坂（前より大きい目）
 */

export const AREAS = ['red', 'blue', 'green', 'orange', 'purple'];
export const AREA_NAMES = { red: '赤', blue: '青', green: '緑', orange: '橙', purple: '紫' };

export const RED = [1, 4, 2, 6, 3, 6, 5, 1, 5, 2, 4, 3];   // 4列×3段
export const RED_COLUMN_POINTS = [8, 10, 12, 16];
export const RED_ROW_BONUS = ['green', 'orange5', 'star'];
export const BLUE = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];   // 1段目は6ます、2段目は5ます
export const BLUE_ROWS = [[0, 1, 2, 3, 4, 5], [6, 7, 8, 9, 10]];
export const BLUE_ROW_BONUS = ['purple6', 'star'];
export const BLUE_POINTS = [0, 1, 2, 4, 7, 11, 16, 22, 29, 37, 46, 56];
export const GREEN_NEED = [1, 2, 3, 4, 5, 2, 3, 4, 5, 6];
export const GREEN_POINTS = [0, 1, 3, 6, 10, 15, 21, 28, 36, 45, 55];
export const ORANGE_TIMES = [1, 1, 1, 2, 1, 1, 2, 1, 1, 3];
export const ROW_LENGTH = 10;
// 段の欄の、n ます目（0から）を埋めたときのボーナス
export const ROW_BONUS = {
    green: { 3: 'reroll', 5: 'blue', 8: 'star' },
    orange: { 2: 'reroll', 4: 'extra', 7: 'purple6' },
    purple: { 2: 'reroll', 3: 'green', 4: 'extra', 5: 'red', 6: 'blue', 7: 'orange6', 8: 'star' }
};
export const BONUS_LABELS = {
    red: '赤', blue: '青', green: '緑', orange5: '橙5', orange6: '橙6', purple6: '紫6', star: '★', reroll: '振直', extra: '+1'
};
export const BONUS_NAMES = {
    red: '赤の好きなますに印', blue: '青の好きなますに印', green: '緑に印', orange5: '橙に5を書く', orange6: '橙に6を書く',
    purple6: '紫に6を書く', star: '星（点の一番低い欄の点がもう一度入る）', reroll: '振り直し', extra: 'ダイスをもう1個使う'
};

export const emptySheet = () => ({
    red: Array(RED.length).fill(false), blue: Array(BLUE.length).fill(false),
    green: 0, orange: [], purple: [], stars: 0, rerolls: 0, extras: 0
});
export const copySheet = (s) => ({ ...s, red: [...s.red], blue: [...s.blue], orange: [...s.orange], purple: [...s.purple] });

export const purpleFits = (sheet, value) => sheet.purple.length < ROW_LENGTH
    && (!sheet.purple.length || sheet.purple.at(-1) === 6 || value > sheet.purple.at(-1));

// die の色と目（dice は色 → 目）で、付けられる場所 [{ area, cell }]。白はどの色としても使える
export function targetsOf(sheet, die, dice) {
    const areas = die === 'white' ? AREAS : [die];
    const found = [];
    for (const area of areas) {
        const value = dice[die];
        if (area === 'red') RED.forEach((n, cell) => { if (n === value && !sheet.red[cell]) found.push({ area, cell }); });
        else if (area === 'blue') {
            const cell = BLUE.indexOf(dice.blue + dice.white);
            if (cell >= 0 && !sheet.blue[cell]) found.push({ area, cell });
        } else if (area === 'green') {
            if (sheet.green < ROW_LENGTH && value >= GREEN_NEED[sheet.green]) found.push({ area, cell: sheet.green });
        } else if (area === 'orange') {
            if (sheet.orange.length < ROW_LENGTH) found.push({ area, cell: sheet.orange.length });
        } else if (purpleFits(sheet, value)) found.push({ area, cell: sheet.purple.length });
    }
    return found;
}

// 好きなますに付けるボーナス（赤・青）の、選べる場所
export const freeTargets = (sheet, area) => sheet[area].flatMap((done, cell) => (done ? [] : [{ area, cell }]));

// 印を付けて、得たボーナスを順に受け取る。choices には、あとで場所を選ぶボーナス（'red'・'blue'）を足す
// got には、受け取ったボーナスの名前を足す
export function mark(sheet, target, value, choices = [], got = []) {
    const { area, cell } = target;
    const bonuses = [];
    if (area === 'red') {
        sheet.red[cell] = true;
        const row = Math.floor(cell / 4);
        if ([0, 1, 2, 3].every((i) => sheet.red[row * 4 + i])) bonuses.push(RED_ROW_BONUS[row]);
    } else if (area === 'blue') {
        sheet.blue[cell] = true;
        const row = BLUE_ROWS.findIndex((cells) => cells.includes(cell));
        if (BLUE_ROWS[row].every((i) => sheet.blue[i])) bonuses.push(BLUE_ROW_BONUS[row]);
    } else {
        if (area === 'green') sheet.green += 1;
        else sheet[area].push(value);
        const bonus = ROW_BONUS[area][cell];
        if (bonus) bonuses.push(bonus);
    }
    for (const bonus of bonuses) give(sheet, bonus, choices, got);
}

function give(sheet, bonus, choices, got) {
    got.push(bonus);
    if (bonus === 'star') sheet.stars += 1;
    else if (bonus === 'reroll') sheet.rerolls += 1;
    else if (bonus === 'extra') sheet.extras += 1;
    else if (bonus === 'red' || bonus === 'blue') {
        // 空きがなければ流れる（すでに待っている分も数える）
        if (freeTargets(sheet, bonus).length > choices.filter((c) => c === bonus).length) choices.push(bonus);
    } else if (bonus === 'green') {
        if (sheet.green < ROW_LENGTH) mark(sheet, { area: 'green', cell: sheet.green }, 0, choices, got);
    } else {
        const area = bonus.startsWith('orange') ? 'orange' : 'purple';
        if (sheet[area].length < ROW_LENGTH) mark(sheet, { area, cell: sheet[area].length }, Number(bonus.slice(-1)), choices, got);
    }
}

export function areaScores(sheet) {
    return {
        red: RED_COLUMN_POINTS.reduce((sum, points, col) => sum + ([0, 4, 8].every((r) => sheet.red[r + col]) ? points : 0), 0),
        blue: BLUE_POINTS[sheet.blue.filter(Boolean).length],
        green: GREEN_POINTS[sheet.green],
        orange: sheet.orange.reduce((sum, v, i) => sum + v * ORANGE_TIMES[i], 0),
        purple: sheet.purple.reduce((sum, v) => sum + v, 0)
    };
}

export const starPoints = (sheet) => sheet.stars * Math.min(...Object.values(areaScores(sheet)));
export const totalScore = (sheet) => Object.values(areaScores(sheet)).reduce((a, b) => a + b, 0) + starPoints(sheet);
