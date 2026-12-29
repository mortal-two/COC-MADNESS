// COC-MADNESS Plugin Entrypoint — Strictly Dependent on LAN-coc-tool (跑团助手) Host
// Cannot run standalone: must be mounted by LAN-coc-tool's plugin-host via mountPlugin(hostApi).

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

import {
  MADNESS_PRESETS,
  WHISPER_TEMPLATES,
  normalizeTargetProfile,
  createEmptyRoomState,
  buildViewForViewer
} from './madness-engine.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const WEB_DIR = path.resolve(__dirname, './web');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp'
};

export const HOST_REQUIRED_ERROR =
  'COC-MADNESS 是「跑团助手 (LAN-coc-tool)」的专属插件，不能独立运行。请先启动跑团助手，在「🧩 插件管理」中加载本插件目录后使用。';

function assertValidHost(hostApi) {
  if (
    !hostApi ||
    hostApi.hostId !== 'LAN-coc-tool' ||
    typeof hostApi.registerHttpHandler !== 'function' ||
    !hostApi.dataDir
  ) {
    throw new Error(HOST_REQUIRED_ERROR);
  }
}

function isLocalAddress(req) {
  const addr = String((req && req.socket && req.socket.remoteAddress) || '');
  return addr === '127.0.0.1' || addr === '::1' || addr === '::ffff:127.0.0.1';
}

function readJson(req, limitBytes = 2 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', c => {
      total += c.length;
      if (total > limitBytes) {
        reject(new Error('请求体过大'));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) return resolve({});
      try { resolve(JSON.parse(raw)); } catch { reject(new Error('JSON 格式错误')); }
    });
    req.on('error', reject);
  });
}

function sendJson(res, status, data) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  });
  res.end(JSON.stringify(data));
}

function serveStatic(res, subPath) {
  const rel = subPath === '/' || !subPath ? 'index.html' : subPath.replace(/^\/+/, '');
  const full = path.resolve(WEB_DIR, rel);
  if (!full.startsWith(WEB_DIR + path.sep) && full !== WEB_DIR) return false;
  if (!fs.existsSync(full) || !fs.statSync(full).isFile()) return false;
  const ext = path.extname(full).toLowerCase();
  res.writeHead(200, {
    'Content-Type': MIME[ext] || 'application/octet-stream',
    'Cache-Control': 'no-store'
  });
  fs.createReadStream(full).pipe(res);
  return true;
}

function buildDemoSnapshot() {
  return {
    ob: true,
    view: {
      title: '暴雪山庄 · 不可靠现实演示房间',
      kpAvatar: '',
      investigators: [
        {
          id: 'inv_shen',
          name: '沈明远',
          occupation: '大学历史讲师',
          owner: 'pl_1',
          avatar: '',
          san: { cur: 34, max: 70 },
          hp: { cur: 8, max: 11 },
          status: { tempInsane: true, indInsane: false, seriousWound: false, dead: false }
        },
        {
          id: 'inv_lin',
          name: '林晚晴',
          occupation: '私家侦探',
          owner: 'pl_2',
          avatar: '',
          san: { cur: 62, max: 65 },
          hp: { cur: 11, max: 11 },
          status: { tempInsane: false, indInsane: false, seriousWound: false, dead: false }
        }
      ],
      npcs: [
        { id: 'npc_chen', name: '老管家陈伯', role: '山庄守夜人', avatar: '' },
        { id: 'npc_priest', name: '格雷神父', role: '小镇神父', avatar: '' }
      ],
      clues: [
        {
          id: 'clue_tea',
          title: '客厅茶几上的字条',
          text: '老管家陈伯微笑着端来两杯热茶，壁炉的灯光温暖而平静。字条上写着：“今晚门窗已锁好，大家都很安全，请放心休息。”',
          revealed: true
        },
        {
          id: 'clue_watch',
          title: '停摆的银怀表',
          text: '你在走廊地毯上拾起一只银怀表，指针停在 00:15，周围只有窗外风雪的声音。',
          revealed: true
        }
      ],
      log: [
        { id: 'l5', t: '23:18:12', kind: 'note', byName: 'KP', text: '格雷神父笑着向你们点头致意，房间里的灯光显得格外平静。' },
        { id: 'l4', t: '23:17:40', kind: 'san', byName: '沈明远', text: '沈明远 SAN 检定 88/38 → 失败，扣 4，SAN 38 → 34（临时疯狂！）' },
        { id: 'l3', t: '23:16:20', kind: 'note', byName: '林晚晴', text: '我的朋友，别紧张，门外面应该只是风雪的声音，我们都很安全。' },
        { id: 'l2', t: '23:15:15', kind: 'note', byName: 'KP', text: '老管家陈伯端着托盘走过来，把热茶放在壁炉旁的圆桌上。' },
        { id: 'l1', t: '23:14:00', kind: 'note', byName: 'KP', text: '二楼走廊传来轻微的脚步声，但很快恢复了平静。' }
      ]
    }
  };
}

export function mountPlugin(hostApi) {
  assertValidHost(hostApi);

  const stateFile = path.join(hostApi.dataDir, 'madness-state.json');
  const kpToken = crypto.randomBytes(16).toString('hex');
  const rooms = new Map(); // roomName -> roomState
  const streams = new Map(); // roomName -> Set<{ res, role, invId }>

  function loadState() {
    try {
      if (!fs.existsSync(stateFile)) return;
      const raw = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
      if (raw && raw.rooms && typeof raw.rooms === 'object') {
        for (const [name, st] of Object.entries(raw.rooms)) {
          const clean = createEmptyRoomState(name);
          clean.updatedAt = Number(st.updatedAt) || Date.now();
          if (st.targets && typeof st.targets === 'object') {
            for (const [invId, prof] of Object.entries(st.targets)) {
              clean.targets[invId] = normalizeTargetProfile(prof);
            }
          }
          rooms.set(name, clean);
        }
      }
    } catch (err) {
      hostApi.log(`读取状态失败：${err.message}`);
    }
  }

  function persistState() {
    try {
      const out = { rooms: {} };
      for (const [name, st] of rooms.entries()) out.rooms[name] = st;
      fs.writeFileSync(stateFile, JSON.stringify(out, null, 2), 'utf8');
    } catch (err) {
      hostApi.log(`保存状态失败：${err.message}`);
    }
  }

  function ensureRoom(name) {
    const key = String(name || '__demo__').trim() || '__demo__';
    if (!rooms.has(key)) rooms.set(key, createEmptyRoomState(key));
    return rooms.get(key);
  }

  function getSnapshotForRoom(name) {
    if (name === '__demo__') return buildDemoSnapshot();
    const snap = typeof hostApi.getHostRoomSnapshot === 'function' ? hostApi.getHostRoomSnapshot(name) : null;
    return snap || buildDemoSnapshot();
  }

  function isKpAuthorized(req, urlObj) {
    if (isLocalAddress(req)) return true;
    const tok = req.headers['x-madness-kp-token'] || (urlObj && urlObj.searchParams.get('kpToken')) || '';
    return tok && tok === kpToken;
  }

  function pushRoomUpdate(roomName, eventName = 'view', force = false) {
    const set = streams.get(roomName);
    if (!set || !set.size) return;
    const rs = ensureRoom(roomName);
    const snap = getSnapshotForRoom(roomName);
    for (const client of Array.from(set)) {
      try {
        const view = buildViewForViewer(rs, snap, { role: client.role, invId: client.invId });
        const serialized = JSON.stringify(view);
        if (!force && client.lastPayload === serialized) continue;
        client.lastPayload = serialized;
        client.res.write(`event: ${eventName}\ndata: ${serialized}\n\n`);
      } catch {
        set.delete(client);
      }
    }
  }

  // Periodic sync timer (every 3.5s) — only emits SSE when the projected view actually changes
  const syncTimer = setInterval(() => {
    for (const roomName of streams.keys()) {
      pushRoomUpdate(roomName, 'view', false);
    }
  }, 3500);
  syncTimer.unref?.();

  loadState();

  hostApi.registerHttpHandler(async (req, res, { urlObj, subPath }) => {
    const method = req.method || 'GET';

    // 1. Plugin info & rooms
    if (method === 'GET' && subPath === '/api/info') {
      const hostRooms = typeof hostApi.getHostRooms === 'function' ? hostApi.getHostRooms() : [];
      const kpAllowed = isKpAuthorized(req, urlObj);
      return sendJson(res, 200, {
        ok: true,
        pluginId: hostApi.pluginId,
        hostId: hostApi.hostId,
        hostName: hostApi.hostName,
        hostVersion: hostApi.hostVersion,
        mountPath: hostApi.mountPath,
        lanAddresses: typeof hostApi.getLanAddresses === 'function' ? hostApi.getLanAddresses() : [],
        kpAllowed,
        kpToken: kpAllowed ? kpToken : undefined,
        rooms: hostRooms,
        presets: MADNESS_PRESETS,
        whisperTemplates: WHISPER_TEMPLATES
      });
    }

    // 2. Media passthrough from host
    if (method === 'GET' && subPath.startsWith('/api/media/')) {
      const imgId = decodeURIComponent(subPath.slice('/api/media/'.length));
      const dataUrl = typeof hostApi.getHostMedia === 'function' ? hostApi.getHostMedia(imgId) : '';
      if (!dataUrl) return sendJson(res, 404, { ok: false, error: 'media not found' });
      return sendJson(res, 200, { ok: true, id: imgId, data: dataUrl });
    }

    // 3. Get projected view for kp / ob / pl
    if (method === 'GET' && subPath === '/api/view') {
      const roomName = urlObj.searchParams.get('room') || '__demo__';
      let role = urlObj.searchParams.get('role') || 'pl';
      const invId = urlObj.searchParams.get('invId') || '';
      if (role === 'kp' && !isKpAuthorized(req, urlObj)) {
        return sendJson(res, 403, { ok: false, error: 'KP 控制台仅限本机或持 KP 令牌访问' });
      }
      const rs = ensureRoom(roomName);
      const snap = getSnapshotForRoom(roomName);
      return sendJson(res, 200, { ok: true, view: buildViewForViewer(rs, snap, { role, invId }) });
    }

    // 4. SSE live stream
    if (method === 'GET' && subPath === '/api/stream') {
      const roomName = urlObj.searchParams.get('room') || '__demo__';
      const role = urlObj.searchParams.get('role') || 'pl';
      const invId = urlObj.searchParams.get('invId') || '';
      if (role === 'kp' && !isKpAuthorized(req, urlObj)) {
        return sendJson(res, 403, { ok: false, error: 'KP 控制台仅限本机或持 KP 令牌访问' });
      }
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        'Connection': 'keep-alive'
      });
      res.write(': connected\n\n');
      const rs = ensureRoom(roomName);
      const snap = getSnapshotForRoom(roomName);
      const initView = buildViewForViewer(rs, snap, { role, invId });
      const initSerialized = JSON.stringify(initView);
      res.write(`event: view\ndata: ${initSerialized}\n\n`);

      const client = { res, role, invId, lastPayload: initSerialized };
      if (!streams.has(roomName)) streams.set(roomName, new Set());
      streams.get(roomName).add(client);

      const ping = setInterval(() => {
        try { res.write(': ping\n\n'); } catch { clearInterval(ping); }
      }, 20000);
      req.on('close', () => {
        clearInterval(ping);
        const set = streams.get(roomName);
        if (set) {
          set.delete(client);
          if (!set.size) streams.delete(roomName);
        }
      });
      return;
    }

    // 5. KP-only: update target hallucination profile
    if (method === 'POST' && subPath === '/api/kp/target') {
      if (!isKpAuthorized(req, urlObj)) return sendJson(res, 403, { ok: false, error: '需要 KP 权限' });
      const body = await readJson(req);
      const roomName = String(body.room || '__demo__');
      const invId = String(body.invId || '').trim();
      if (!invId) return sendJson(res, 400, { ok: false, error: '缺少目标调查员 invId' });
      const rs = ensureRoom(roomName);
      const prev = normalizeTargetProfile(rs.targets[invId]);
      const next = normalizeTargetProfile(Object.assign({}, prev, body.profile || {}));
      if (body.profile && body.profile.effects) {
        next.effects = Object.assign({}, prev.effects, next.effects);
      }
      if (!body.profile || !('clueOverrides' in body.profile)) next.clueOverrides = prev.clueOverrides;
      if (!body.profile || !('injections' in body.profile)) next.injections = prev.injections;
      rs.targets[invId] = next;
      rs.updatedAt = Date.now();
      persistState();
      pushRoomUpdate(roomName, 'view');
      return sendJson(res, 200, { ok: true, profile: next });
    }

    // 6. KP-only: apply preset to target
    if (method === 'POST' && subPath === '/api/kp/preset') {
      if (!isKpAuthorized(req, urlObj)) return sendJson(res, 403, { ok: false, error: '需要 KP 权限' });
      const body = await readJson(req);
      const roomName = String(body.room || '__demo__');
      const invId = String(body.invId || '').trim();
      const preset = MADNESS_PRESETS[body.presetKey];
      if (!invId || !preset) return sendJson(res, 400, { ok: false, error: '参数无效' });
      const rs = ensureRoom(roomName);
      const prev = normalizeTargetProfile(rs.targets[invId]);
      rs.targets[invId] = normalizeTargetProfile(Object.assign({}, prev, {
        enabled: preset.key !== 'calm',
        autoSan: !!preset.autoSan,
        intensity: preset.intensity,
        effects: Object.assign({}, preset.effects)
      }));
      rs.updatedAt = Date.now();
      persistState();
      pushRoomUpdate(roomName, 'view');
      return sendJson(res, 200, { ok: true, profile: rs.targets[invId] });
    }

    // 7. KP-only: set / clear asymmetric clue override for a target
    if (method === 'POST' && subPath === '/api/kp/clue-override') {
      if (!isKpAuthorized(req, urlObj)) return sendJson(res, 403, { ok: false, error: '需要 KP 权限' });
      const body = await readJson(req);
      const roomName = String(body.room || '__demo__');
      const invId = String(body.invId || '').trim();
      const clueId = String(body.clueId || '').trim();
      if (!invId || !clueId) return sendJson(res, 400, { ok: false, error: '缺少 invId 或 clueId' });
      const rs = ensureRoom(roomName);
      const prof = normalizeTargetProfile(rs.targets[invId]);
      if (body.remove) {
        delete prof.clueOverrides[clueId];
      } else {
        prof.enabled = true;
        if (prof.intensity <= 0 && !prof.autoSan) prof.intensity = 45;
        prof.clueOverrides[clueId] = {
          enabled: body.enabled !== false,
          fakeTitle: String(body.fakeTitle || '').slice(0, 120),
          fakeText: String(body.fakeText || '').slice(0, 4000)
        };
      }
      rs.targets[invId] = prof;
      rs.updatedAt = Date.now();
      persistState();
      pushRoomUpdate(roomName, 'view');
      return sendJson(res, 200, { ok: true, profile: prof });
    }

    // 8. KP-only: inject forged whisper / fake system alert / flash scare
    if (method === 'POST' && subPath === '/api/kp/inject') {
      if (!isKpAuthorized(req, urlObj)) return sendJson(res, 403, { ok: false, error: '需要 KP 权限' });
      const body = await readJson(req);
      const roomName = String(body.room || '__demo__');
      const invId = String(body.invId || '').trim();
      const text = String(body.text || '').trim();
      if (!invId || !text) return sendJson(res, 400, { ok: false, error: '缺少目标或内容' });
      const rs = ensureRoom(roomName);
      const prof = normalizeTargetProfile(rs.targets[invId]);
      prof.enabled = true;
      if (prof.intensity <= 0 && !prof.autoSan) prof.intensity = 45;
      const item = {
        id: 'inj_' + crypto.randomBytes(5).toString('hex'),
        kind: /^(whisper|system|flash)$/.test(body.kind) ? body.kind : 'whisper',
        senderName: String(body.senderName || (body.kind === 'system' ? '系统提示' : '未知低语')).slice(0, 60),
        text: text.slice(0, 800),
        ts: Date.now()
      };
      prof.injections.push(item);
      if (prof.injections.length > 40) prof.injections.splice(0, prof.injections.length - 40);
      rs.targets[invId] = prof;
      rs.updatedAt = Date.now();
      persistState();
      pushRoomUpdate(roomName, 'view');
      return sendJson(res, 200, { ok: true, injection: item });
    }

    // 9. KP-only: clear injections or delete a single injection
    if (method === 'POST' && subPath === '/api/kp/clear-injections') {
      if (!isKpAuthorized(req, urlObj)) return sendJson(res, 403, { ok: false, error: '需要 KP 权限' });
      const body = await readJson(req);
      const roomName = String(body.room || '__demo__');
      const invId = String(body.invId || '').trim();
      const rs = ensureRoom(roomName);
      const prof = normalizeTargetProfile(rs.targets[invId]);
      if (body.injectionId) {
        prof.injections = prof.injections.filter(x => x.id !== String(body.injectionId));
      } else {
        prof.injections = [];
      }
      rs.targets[invId] = prof;
      rs.updatedAt = Date.now();
      persistState();
      pushRoomUpdate(roomName, 'view', true);
      return sendJson(res, 200, { ok: true, injections: prof.injections });
    }

    // 10. KP-only: restore all targets in room to calm reality
    if (method === 'POST' && subPath === '/api/kp/reset-all') {
      if (!isKpAuthorized(req, urlObj)) return sendJson(res, 403, { ok: false, error: '需要 KP 权限' });
      const body = await readJson(req);
      const roomName = String(body.room || '__demo__');
      const rs = ensureRoom(roomName);
      for (const invId of Object.keys(rs.targets)) {
        rs.targets[invId] = normalizeTargetProfile({ enabled: false, autoSan: false, intensity: 0 });
      }
      rs.updatedAt = Date.now();
      persistState();
      pushRoomUpdate(roomName, 'view', true);
      return sendJson(res, 200, { ok: true });
    }

    // Static web assets
    if (method === 'GET' && serveStatic(res, subPath)) return;

    return sendJson(res, 404, { ok: false, error: 'not found' });
  });

  hostApi.onDispose(() => {
    clearInterval(syncTimer);
    for (const set of streams.values()) {
      for (const c of set) {
        try { c.res.end(); } catch {}
      }
    }
    streams.clear();
  });

  hostApi.log('不可靠现实 · 幻觉劫持引擎已挂载');
}

// Guard against accidental standalone execution
if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  console.error('\n[拒绝启动] ' + HOST_REQUIRED_ERROR + '\n');
  process.exit(1);
}
