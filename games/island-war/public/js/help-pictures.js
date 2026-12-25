/**
 * 遊び方の図：画面と同じ地図（board.js の mapSvg）の一部と、さいころの目で描く
 * index.html の [data-pic] の中に描く。場面：map（道と丸の数字）/ dice（目の比べ方）
 */
import { mapSvg } from './board.js';
import { COUNT, TERRITORIES } from './map.js';

// 霜の島の樺林から、船の道で森の島の苔森を攻める場面
export const FROM = 3;
export const TO = 8;
export const VIEW = {
    owner: TERRITORIES.map((_, i) => (i < 4 ? 0 : 1)),
    armies: Array.from({ length: COUNT }, (_, i) => ({ 3: 5, 8: 2 }[i] ?? 1))
};
export const DICE = { att: [6, 3, 2], def: [5, 3] };

// 大きい目どうしを比べる。同じ目は守りの勝ち（game.js の攻撃と同じ）
export const compare = ({ att, def }) => def.slice(0, att.length).map((d, i) => ({ att: att[i], def: d, attWins: att[i] > d }));

const die = (n, kind) => `<span class="pic-die ${kind}">${n}</span>`;

export const SCENES = {
    map: () => `<div class="pic pic-column">${mapSvg(VIEW, { sel: { from: FROM, to: TO } }).replace(/viewBox="[^"]*"/, 'viewBox="6 0 200 182"').replace('class="map"', `class="map pic-map" role="img" aria-label="${TERRITORIES[FROM].name}の兵${VIEW.armies[FROM]}から、点線の船の道でつながる${TERRITORIES[TO].name}の兵${VIEW.armies[TO]}を攻める"`).replace(/ role="button"| data-spot="\d+"/g, '')}
        <span class="pic-note">実線は島の道、点線は船の道。大きい数字が兵、右下が持ち主。金の枠から赤の枠を攻めます</span></div>`,
    dice: () => {
        const pairs = compare(DICE);
        const lost = [pairs.filter(p => !p.attWins).length, pairs.filter(p => p.attWins).length];
        return `<div class="pic pic-column" role="group" aria-label="攻め ${DICE.att.join('、')}、守り ${DICE.def.join('、')} の比べ方">
            ${DICE.att.map((a, i) => {
                const p = pairs[i];
                return `<span class="pic-row"><span class="pic-side">攻</span>${die(a, 'att')}<span class="pic-vs">${p ? (p.attWins ? '＞' : '≦') : '　'}</span>${p ? die(p.def, 'def') : '<span class="pic-die none">―</span>'}<span class="pic-side">守</span><span class="pic-result">${p ? (p.attWins ? '守りが1人減る' : '攻めが1人減る') : '使わない'}</span></span>`;
            }).join('')}
            <span class="pic-note">この回は、攻めが${lost[0]}人、守りが${lost[1]}人減ります。同じ目は守りの勝ち</span></div>`;
    }
};

export function renderHelpPictures(root) {
    root.querySelectorAll('[data-pic]').forEach(node => {
        const draw = SCENES[node.dataset.pic];
        if (draw) node.innerHTML = draw();
    });
}
