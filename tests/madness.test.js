import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import {
  computeEffectiveIntensity,
  applyTextDistortion,
  createEmptyRoomState,
  buildViewForViewer
} from '../src/madness-engine.js';
import { mountPlugin, HOST_REQUIRED_ERROR } from '../src/plugin.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PLUGIN_ENTRY = path.resolve(__dirname, '../src/plugin.js');

const SAMPLE_SNAPSHOT = {
  ob: true,
  view: {
    title: '阿卡姆测试团',
    investigators: [
      { id: 'inv_a', name: '沈明远', occupation: '学者', san: { cur: 30, max: 70 }, hp: { cur: 8, max: 11 }, status: { tempInsane: true } },
      { id: 'inv_b', name: '林晚晴', occupation: '侦探', san: { cur: 65, max: 65 }, hp: { cur: 11, max: 11 }, status: {} }
    ],
    npcs: [{ id: 'n1', name: '老管家', role: '守夜人' }],
    clues: [
      { id: 'c1', title: '客厅字条', text: '老管家微笑着端来一杯热茶，门口很安全。', revealed: true },
      { id: 'c_secret', title: '机密真相', text: '绝不能给玩家看', revealed: false }
    ],
    log: [
      { id: 'l2', t: '22:01:00', kind: 'note', byName: 'KP', text: '朋友，这里非常平静。' },
      { id: 'l1', t: '22:00:00', kind: 'dice', priv: 1, byName: 'KP', text: '🔒 暗骰秘密不能外泄' }
    ]
  }
};

test('1. Refuses standalone execution and rejects invalid hostApi', () => {
  assert.throws(() => mountPlugin(null), new RegExp(HOST_REQUIRED_ERROR.slice(0, 12)));
  assert.throws(() => mountPlugin({ hostId: 'wrong-host' }), /LAN-coc-tool/);

  let exitedNonZero = false;
  try {
    execFileSync(process.execPath, [PLUGIN_ENTRY], { stdio: 'pipe' });
  } catch (err) {
    exitedNonZero = err.status !== 0 && /跑团助手/.test(String(err.stderr || ''));
  }
  assert.equal(exitedNonZero, true);
});

test('2. Auto-SAN scaling & silent lexicon / custom keyword hijacking work accurately', () => {
  const autoProf = { enabled: true, autoSan: true, intensity: 10, effects: { textDistort: true }, replaceRules: [{ from: '老管家', to: '剥皮怪' }] };
  // tempInsane forces at least 68% intensity
  const effA = computeEffectiveIntensity(autoProf, SAMPLE_SNAPSHOT.view.investigators[0]);
  assert.ok(effA >= 68);
  // Healthy investigator stays at manual 10%
  const effB = computeEffectiveIntensity(autoProf, SAMPLE_SNAPSHOT.view.investigators[1]);
  assert.equal(effB, 10);

  const dist = applyTextDistortion('老管家微笑着端来热茶。', autoProf, effA);
  assert.equal(dist.altered, true);
  assert.match(dist.text, /剥皮怪/);
  assert.match(dist.text, /温热的暗红血液/);
});

test('3. Strict asymmetric viewer projection: PL zero-leakage, healthy PL unaffected, OB sees side-by-side diff', () => {
  const rs = createEmptyRoomState('r1');
  rs.targets.inv_a = {
    enabled: true,
    autoSan: false,
    intensity: 80,
    useDefaultLexicon: true,
    effects: { textDistort: true, vignettePulse: true, edgeShadows: true },
    replaceRules: [],
    clueOverrides: {
      c1: { enabled: true, fakeTitle: '血迹斑斑的警告', fakeText: '快逃！林晚晴已经不是人了！' }
    },
    injections: [
      { id: 'inj_1', kind: 'whisper', senderName: '林晚晴', text: '别回头，我一直在盯着你。', ts: Date.now() }
    ]
  };

  // Hijacked PL (inv_a) sees fake clue + forged whisper, ZERO raw text / ZERO private logs / ZERO "altered" metadata
  const viewA = buildViewForViewer(rs, SAMPLE_SNAPSHOT, { role: 'pl', invId: 'inv_a' });
  assert.equal(viewA.clues.length, 1); // c_secret filtered out
  assert.equal(viewA.clues[0].title, '血迹斑斑的警告');
  assert.equal(viewA.clues[0].text, '快逃！林晚晴已经不是人了！');
  assert.equal('realText' in viewA.clues[0], false);
  assert.equal('altered' in viewA.clues[0], false);
  assert.equal(viewA.feed.some(f => f.text.includes('暗骰秘密')), false);
  assert.equal(viewA.feed.some(f => f.byName === '林晚晴' && f.text.includes('盯着你')), true);
  assert.equal(viewA.sensory.level, 80);

  // Healthy teammate (inv_b) sees 100% authentic reality
  const viewB = buildViewForViewer(rs, SAMPLE_SNAPSHOT, { role: 'pl', invId: 'inv_b' });
  assert.equal(viewB.clues[0].title, '客厅字条');
  assert.match(viewB.clues[0].text, /热茶/);
  assert.equal(viewB.feed.some(f => f.text.includes('盯着你')), false);
  assert.equal(viewB.sensory.level, 0);

  // OB sees real-vs-hallucinated comparison for inv_a
  const viewOb = buildViewForViewer(rs, SAMPLE_SNAPSHOT, { role: 'ob', invId: 'inv_a' });
  assert.equal(viewOb.comparisons.inv_a.clues[0].altered, true);
  assert.match(viewOb.comparisons.inv_a.clues[0].realText, /热茶/);
  assert.match(viewOb.comparisons.inv_a.clues[0].perceivedText, /快逃/);
});

test('4. Mounted inside mock LAN-coc-tool host: HTTP APIs, presets, clue override, whisper injection & persistence', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'coc-madness-test-'));
  let handler = null;
  let disposer = null;

  mountPlugin({
    hostId: 'LAN-coc-tool',
    hostName: '跑团助手',
    hostVersion: '1.5.0',
    pluginId: 'coc-madness',
    mountPath: '/plugins/coc-madness',
    dataDir: tmp,
    getPort: () => 0,
    getLanAddresses: () => [],
    getHostRooms: () => [{ room: 'r1', players: 2 }],
    getHostRoomSnapshot: name => (name === 'r1' ? SAMPLE_SNAPSHOT : null),
    getHostMedia: () => '',
    registerHttpHandler: fn => { handler = fn; },
    onDispose: fn => { disposer = fn; },
    log: () => {}
  });

  const server = http.createServer((req, res) => {
    const urlObj = new URL(req.url, 'http://127.0.0.1');
    const subPath = urlObj.pathname.replace(/^\/plugins\/coc-madness/, '') || '/';
    Promise.resolve(handler(req, res, { urlObj, subPath })).catch(e => {
      res.writeHead(500);
      res.end(e.message);
    });
  });

  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const base = `http://127.0.0.1:${port}/plugins/coc-madness`;

  try {
    const info = await (await fetch(`${base}/api/info`)).json();
    assert.equal(info.ok, true);
    assert.equal(info.hostId, 'LAN-coc-tool');
    assert.equal(info.kpAllowed, true);

    // Apply paranoia preset to inv_a
    const pRes = await (await fetch(`${base}/api/kp/preset`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ room: 'r1', invId: 'inv_a', presetKey: 'paranoia' })
    })).json();
    assert.equal(pRes.ok, true);
    assert.equal(pRes.profile.enabled, true);

    // Inject forged whisper
    const iRes = await (await fetch(`${base}/api/kp/inject`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ room: 'r1', invId: 'inv_a', kind: 'whisper', senderName: '林晚晴', text: '快把钥匙交给我' })
    })).json();
    assert.equal(iRes.ok, true);

    // Fetch PL view for inv_a
    const plRes = await (await fetch(`${base}/api/view?room=r1&role=pl&invId=inv_a`)).json();
    assert.equal(plRes.ok, true);
    assert.match(plRes.view.clues[0].text, /温热的暗红血液/);
    assert.equal(plRes.view.feed.some(x => x.text === '快把钥匙交给我'), true);

    // Delete individual injection & verify reset-all restores calm reality
    const delRes = await (await fetch(`${base}/api/kp/clear-injections`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ room: 'r1', invId: 'inv_a', injectionId: iRes.injection.id })
    })).json();
    assert.equal(delRes.ok, true);
    assert.equal(delRes.injections.length, 0);

    const resetRes = await (await fetch(`${base}/api/kp/reset-all`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ room: 'r1' })
    })).json();
    assert.equal(resetRes.ok, true);
    const plAfterReset = await (await fetch(`${base}/api/view?room=r1&role=pl&invId=inv_a`)).json();
    assert.equal(plAfterReset.view.sensory.level, 0);

    // Verify state persisted on disk
    assert.equal(fs.existsSync(path.join(tmp, 'madness-state.json')), true);
  } finally {
    if (disposer) disposer();
    server.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
