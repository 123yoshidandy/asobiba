// 戦術の言葉（エディタ・結果・ログの表示）
import { ARMS } from './arms.js';

export const CLASS_NAMES = { all: 'すべて', ground: '地上', air: '空', antiAir: '空を撃てる', antiGround: '地上を撃てる', none: 'なし' };
export const armName = (type) => ARMS[type]?.name ?? CLASS_NAMES[type] ?? type;
export const COND_NAMES = {
    always: 'いつでも', money: 'お金', threat: '脅威', near: '対象の高さの敵', count: '数', life: '体力', time: '時間', chance: '確率'
};
export const COND_HELP = {
    always: '毎回',
    money: '自分のお金で決める',
    threat: '自陣に近づいた敵。いちばん近い1体を「対象」にする',
    near: '「脅威」の対象と同じ高さ（±10）の敵',
    count: '盤面の兵器の数',
    life: '陣地の体力',
    time: '始まってからの秒数',
    chance: '判断のたびにくじを引く'
};
// 行が動いた量。「ためる」は判断のたび（1秒に30回）に数えるので、回数ではなく秒にする
export const firedText = (line, count) => (line.act.k === 'save' ? `約${Math.round(count / 30)}秒` : `${count}回`);
export const ACT_NAMES = { spawn: '出撃', formation: '編成', save: 'ためる' };
export const POSITION_NAMES = {
    target: '対象の高さ', top: '上端', upper: '上', middle: '中', lower: '下', bottom: '下端', random: 'ランダム', weakest: '一番手薄'
};
export const ADVANCE_NAMES = { enemyBase: '敵陣まで', range: '射程の手前', center: '中央', home: '自陣の前' };
export const OP_NAMES = { ge: '以上', lt: '未満', le: '以下' };
export const WHO_NAMES = { own: '自軍', enemy: '敵軍', diff: '差' };
export const LIFE_WHO_NAMES = { own: '自陣', enemy: '敵陣', diff: '差（自−敵）' };
export const FORMATION_NAMES = ['編成A', '編成B', '編成C', '編成D'];

export const unitName = (unit) => (unit === 'random' ? 'ランダム' : ARMS[unit].name);

// 文の中で使う言い方（ボタンの短い名前とは分ける）
const PLACE_TEXT = {
    target: '対象の高さに', top: '上端に', upper: '上寄りに', middle: '中央の高さに', lower: '下寄りに', bottom: '下端に',
    random: 'ランダムな高さに', weakest: '味方の手薄な高さに'
};
const SIDE_TEXT = { own: '味方', enemy: '敵' };
// 敵や味方の種類（すべて・地上・空・兵種）
const groupText = (side, cls) => {
    if (cls === 'all') return side === 'enemy' ? '敵' : '味方の兵器';
    if (cls === 'ground' || cls === 'air') return `${SIDE_TEXT[side]}の${CLASS_NAMES[cls]}の兵器`;
    return `${SIDE_TEXT[side]}の${ARMS[cls].name}`;
};

export function condText(c) {
    switch (c.k) {
        case 'always': return 'いつでも';
        case 'money': return `お金が${c.n}${OP_NAMES[c.op]}`;
        case 'threat': {
            const base = `${groupText('enemy', c.cls)}が自陣から${c.dist}以内`;
            return c.unless.length > 0 ? `${base}（${c.unless.map((t) => ARMS[t].name).join('・')}が迎えていない）` : base;
        }
        case 'near': {
            const who = c.cls === 'antiAir' || c.cls === 'antiGround' ? `${CLASS_NAMES[c.cls]}敵` : groupText('enemy', c.cls);
            return `対象の高さに${who}が${c.has ? 'いる' : 'いない'}`;
        }
        case 'count': return `${groupText(c.who, c.cls)}が${c.n}体${OP_NAMES[c.op]}`;
        case 'life': return c.who === 'diff' ? `体力の差（自分−敵）が${c.n}${OP_NAMES[c.op]}` : `${LIFE_WHO_NAMES[c.who]}の体力が${c.n}${OP_NAMES[c.op]}`;
        case 'time': return c.op === 'ge' ? `開始${c.n}秒から` : `開始${c.n}秒まで`;
        case 'chance': return `${c.n}%の確率で`;
        default: return '';
    }
}

export function actText(a) {
    if (a.k === 'save') return '出さずにためる';
    if (a.k === 'formation') return `${FORMATION_NAMES[a.i]}を出撃`;
    const unit = a.unit === 'random' ? 'ランダムな兵種' : ARMS[a.unit].name;
    return `${unit}を${PLACE_TEXT[a.at]}`;
}

export const lineText = (line) => `${line.when.length > 0 ? line.when.map(condText).join('、') : 'いつでも'} → ${actText(line.act)}`;
