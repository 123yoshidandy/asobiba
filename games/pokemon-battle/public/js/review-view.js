/**
 * ふり返りの画面の中身。HTML の文字列を返すだけ
 */

// 形勢の目盛りを、ことばにする
export const balanceWord = (value) => (value >= 25 ? '大きく有利' : value >= 8 ? '有利' : value > -8 ? '互角' : value > -25 ? '不利' : '大きく不利');
export const lossWord = (loss) => (loss >= 50 ? '勝ち負けに関わる' : loss >= 1.5 ? 'とても大きい' : loss >= 1 ? '大きい' : 'やや大きい');
const signed = (n) => (n > 0 ? `+${n}` : `${n}`);
const luckWord = (total) => (total >= 0.6 ? 'あなたに味方した' : total <= -0.6 ? '相手に味方した' : 'ほぼ互角だった');

// ターンの終わりごとの戦力の差。右へ伸びる（塗り）が有利、左へ伸びる（しま）が不利
function chart(points) {
    const rows = points.map(p => {
        const width = Math.min(50, Math.abs(p.value) / 2);
        return `<li><span class="rv-turn">${p.turn}ターン</span>
            <span class="rv-track" aria-hidden="true"><i class="${p.value >= 0 ? 'up' : 'down'}" style="width:${width}%"></i></span>
            <span class="rv-value">${signed(p.value)} ${balanceWord(p.value)}</span></li>`;
    }).join('');
    return `<ol class="rv-chart">${rows}</ol>`;
}

// 負けた結果の窓に出す1行は、差が「大きい」以上の場面だけ
export const NOTABLE_LOSS = 1;
// 手を打つ前から、これ以上の戦力の差（元気な2匹ぶん）で負けていた場面は、分かれ目にしない
export const DECIDED_GAP = -4;
// 最後の1匹がたおれる手は、勝敗の点が入って差がとても大きい。1匹ぶんの差として比べる
const weight = (loss) => (loss > 20 ? 2 : loss);

// 差がいちばん大きい場面の番号。目立った場面がなければ null
export function turningPoint({ picks }) {
    let top = null;
    picks.forEach((p, i) => {
        if (p.loss < NOTABLE_LOSS || p.gap <= DECIDED_GAP) return;
        if (top === null || weight(p.loss) > weight(picks[top].loss)) top = i;
    });
    return top;
}

export function turningHtml(data) {
    const at = turningPoint(data);
    return at === null ? '' : `<button type="button" class="rv-pick rv-turning" data-turning="${at}">分かれ目は${data.picks[at].turn}ターン目。この場面を見る</button>`;
}

export function reviewHtml({ points, picks, luck }) {
    const list = picks.length
        ? picks.map((p, i) => `<button type="button" class="rv-pick" data-review="${i}">
            <b>${p.turn}ターン目・差が${lossWord(p.loss)}</b>
            <span>実際：${p.actualText}${p.auto ? '（戦術ルール）' : ''}</span>
            <span>おすすめ：${p.bestText}</span>
            ${p.luck.length ? `<span>運：${p.luck.join('。')}</span>` : ''}</button>`).join('')
        : '<p>大きな失敗はありませんでした。</p>';
    return `<h3>ほかの手もあった場面</h3>${list}
        <h3>戦力の差（残っている数と HP）</h3><p class="rv-note">右（塗り）が有利、左（しま）が不利。±100 が6匹ぶんの差です。勝率ではありません。</p>${chart(points)}
        <h3>運</h3><p>乱数は${luckWord(luck.total)}。外れた技：あなた ${luck.misses} 回・相手 ${luck.foeMisses} 回。</p>`;
}
