/**
 * 画面の土台（shell.js）の動きを、オンライン対戦の間だけ切り替える
 * this.race は solo-race-kit の SoloRaceSession、this.onlineLeave は online.js が渡す
 */

import { $ } from './shell.js';

export default (Base) => class extends Base {
    beginOnline(state, race) {
        // 対戦の盤の難しさや面が、タイトルの選択に残らないように控える
        this.before ??= { level: this.level, stage: this.stage };
        this.race = race;
        this.sent = null;
        // 帯が出ると盤の場所が変わるので、大きさを合わせ直す
        if (!this.fieldObserver && globalThis.ResizeObserver) {
            this.fieldObserver = new ResizeObserver(() => { if (this.race) this.resize(); });
            this.fieldObserver.observe($('field'));
        }
        $('pause').hidden = true;
        this.enter(state);
    }

    endOnline() {
        this.race = null;
        if (this.before) Object.assign(this, this.before);
        this.before = null;
        $('pause').hidden = false;
        this.showTitle();
    }

    // 対戦中の「ホーム」は、確認してから部屋を出る
    showTitle() {
        if (this.race && this.onlineLeave) this.onlineLeave();
        else super.showTitle();
    }

    // ひとりの途中の保存には残さない（対戦の記録は race が持つ）
    persist() {
        if (this.race) this.race.save();
        else super.persist();
    }

    // ひとりの記録・成績の送信・結果の窓は使わない（順位は online.js が出す）
    record() {
        if (!this.race) super.record();
    }

    finish() {
        if (this.race) this.toast('ほかの人を待っています');
        else super.finish();
    }

    // オンラインは止められない
    holdGame() {
        if (!this.race) return super.holdGame();
        this.release?.();
        this.releaseDrag?.();
        this.race.save();
        return false;
    }

    playing() {
        return super.playing() && (!this.race || this.race.canPlay());
    }

    frame(now) {
        if (!this.race) return super.frame(now);
        const state = this.state;
        // 始まる前と時間切れは、進めない
        if (state?.phase === 'play' && !this.race.canPlay()) {
            this.last = now;
            return true;
        }
        const more = super.frame(now);
        this.report();
        return more;
    }

    // 進んだことを知らせる（記録を送る・保存する）
    report() {
        const state = this.state;
        if (!this.race || !state) return;
        // 球が動いている間は知らせない（止まってから送る）
        const game = state;
        if (game.phase === 'play' && Boolean(game.ball || game.moving)) return;
        const key = `${state.log.length}:${state.phase}`;
        if (key === this.sent) return;
        this.sent = key;
        this.race.changed();
    }
};
