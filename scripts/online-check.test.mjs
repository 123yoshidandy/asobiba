import { test } from 'node:test';
import assert from 'node:assert/strict';
import { closesOnStart, hasGameDialog, memberNames, addedMembers, hidesHintOnline, unguardedCalls } from './online-check-rules.mjs';

const ui = (body) => `class UI {
    constructor() {
        this.online = new NetplayLobby({
            onStart: (controller) => this.begin(controller),
            onUpdate: () => this.render()
        });
    }

    begin(controller) {
${body}
    }

    stopGame() {
        document.querySelectorAll('dialog[open]').forEach(d => d.close());
    }
}`;

test('同じ進行役では通らない分岐の中でしか閉じなければ、挙げる', () => {
    assert.equal(closesOnStart([ui('        if (this.controller !== controller) this.stopGame();')]), false);
    assert.equal(closesOnStart([ui('        if (this.controller !== controller) {\n            this.stopGame();\n        }\n        this.closeSheet();')]), false);
    assert.equal(closesOnStart([ui("        if (this.controller !== controller) this.stopGame();\n        else document.querySelectorAll('dialog[open]').forEach(d => d.close());")]), true);
    assert.equal(closesOnStart([ui("        $('#result').close?.();")]), true);
    assert.equal(closesOnStart(['const x = 1;']), null);
});

test('画面を組むときに渡す関数もたどる', () => {
    const race = "new NetplayLobby({ onStart: (controller) => session.attach(controller),\n});\nclass Race {\n    attach(controller) {\n        this.begin();\n    }\n\n    begin() {\n        this.onBegin();\n    }\n}\nconst options = {\n    onBegin: () => ui.beginOnline(),\n};\nclass UI {\n    beginOnline() {\n        this.closeDialogs();\n    }\n}";
    assert.equal(closesOnStart([race]), true);
});

test('遊び方の窓だけなら、対局の窓はない', () => {
    assert.equal(hasGameDialog('<dialog id="help-dialog">', []), false);
    assert.equal(hasGameDialog('<dialog id="help"><dialog id="result">', []), true);
});

test('進行役の名前を集める', () => {
    const source = 'export class OnlineGameController {\n    send(command) {\n        this.view = command;\n    }\n}\nexport class NetplayLobby {\n    open() {}\n}';
    assert.deepEqual([...memberNames(source, /^Online/)].sort(), ['send', 'view']);
    assert.deepEqual(addedMembers('const adapter = {\n    canControl: (seat) => seat === 0\n};'), ['canControl']);
});

test('守りのない呼び出しだけを挙げる', () => {
    const localOnly = new Set(['setPaused', 'scheduleCpu']);
    const source = `class UI {
    open() {
        this.controller?.setPaused(true);
    }

    begin(controller) {
        if (!controller.isOnline) controller.scheduleCpu();
    }

    close() {
        this.controller?.setPaused?.(false);
        if (this.controller.setPaused) this.controller.setPaused(false);
    }
}`;
    assert.deepEqual(unguardedCalls(source, localOnly).map((c) => [c.name, c.line]), [['setPaused', 3]]);
});

test('ヒントをオンラインで出さない書き方', () => {
    assert.equal(hidesHintOnline(["$('hint').hidden = Boolean(this.controller?.isOnline);"]), true);
    assert.equal(hidesHintOnline(['// hint isOnline']), false);
});
