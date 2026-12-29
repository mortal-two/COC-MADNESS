// COC-MADNESS Core Engine — Asymmetric Reality & Sanity Hallucination Projection
// Pure, deterministic logic with strict viewer isolation (PL never receives raw/fake metadata).

export const DEFAULT_LEXICON = [
  { from: '热茶', to: '温热的暗红血液' },
  { from: '微笑', to: '嘴角裂到耳根的怪笑' },
  { from: '笑着', to: '用空洞的眼眶死死盯着你并狞笑着' },
  { from: '壁炉', to: '散发焦尸气味的黑洞壁炉' },
  { from: '灯光', to: '苍白闪烁的停尸房冷光' },
  { from: '平静', to: '死一般的窒息寂静' },
  { from: '朋友', to: '披着熟人皮囊的冒牌货' },
  { from: '队友', to: '正悄悄把手伸向你后颈的“队友”' },
  { from: '门', to: '微微搏动、渗出黑水的门扉' },
  { from: '窗户', to: '贴着无数湿冷掌印的窗户' },
  { from: '声音', to: '夹杂着海底湿漉漉咀嚼声的低语' },
  { from: '脚步声', to: '紧贴在你身后半步的倒挂脚步声' },
  { from: '怀表', to: '倒转滴血的骨制怀表' },
  { from: '安全', to: '毫无逃路' }
];

export const MADNESS_PRESETS = {
  calm: {
    key: 'calm',
    name: '清醒现实',
    desc: '关闭所有幻觉干预，玩家看到 100% 真实信息',
    intensity: 0,
    autoSan: false,
    effects: {
      textDistort: false,
      whisperCreep: false,
      vignettePulse: false,
      edgeShadows: false,
      phantomAudio: false,
      metaGlitch: false
    }
  },
  unease: {
    key: 'unease',
    name: '轻微不安',
    desc: '偶尔闪过边缘黑影与心跳暗角，尚未大幅篡改字面',
    intensity: 28,
    autoSan: true,
    effects: {
      textDistort: false,
      whisperCreep: true,
      vignettePulse: true,
      edgeShadows: true,
      phantomAudio: false,
      metaGlitch: false
    }
  },
  paranoia: {
    key: 'paranoia',
    name: '被害妄想',
    desc: '静默篡改关键词、放大猜忌感，适合配合伪造队友密语使用',
    intensity: 58,
    autoSan: false,
    effects: {
      textDistort: true,
      whisperCreep: true,
      vignettePulse: true,
      edgeShadows: true,
      phantomAudio: true,
      metaGlitch: false
    }
  },
  abyss: {
    key: 'abyss',
    name: '深渊低语',
    desc: '中重度不可靠现实：关键词篡改 + 低语幻听 + 文字蠕动',
    intensity: 76,
    autoSan: false,
    effects: {
      textDistort: true,
      whisperCreep: true,
      vignettePulse: true,
      edgeShadows: true,
      phantomAudio: true,
      metaGlitch: true
    }
  },
  shattered: {
    key: 'shattered',
    name: '彻底癫狂',
    desc: '满载理智崩溃演出：全面篡改、剧烈暗角、黑影与 Meta 错乱',
    intensity: 96,
    autoSan: false,
    effects: {
      textDistort: true,
      whisperCreep: true,
      vignettePulse: true,
      edgeShadows: true,
      phantomAudio: true,
      metaGlitch: true
    }
  }
};

export const WHISPER_TEMPLATES = [
  { label: '队友背刺怀疑', kind: 'whisper', fromRole: 'teammate', text: '别转头……我刚才看见你包里多了一张不属于你的字条，你在隐瞒什么？' },
  { label: '背后有人警告', kind: 'whisper', fromRole: 'teammate', text: '嘘，别出声。你正后方的墙角刚才有东西眨了一下眼睛。' },
  { label: '假暗骰提示', kind: 'system', fromRole: 'system', text: '🔒 [感知检定] 窗玻璃倒映出的那个人影——它没有跟着你一起眨眼。' },
  { label: '假系统侵蚀', kind: 'system', fromRole: 'system', text: '⚠ 同步校验异常：检测到当前房间多出 1 名未登记的在线观察者。' },
  { label: '1.5秒闪现惊吓', kind: 'flash', fromRole: 'abyss', text: '别相信他们。他们早就不是原来的人了。' }
];

export function stripHtml(str) {
  return String(str || '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .trim();
}

export function normalizeTargetProfile(raw) {
  const r = (raw && typeof raw === 'object') ? raw : {};
  const eff = (r.effects && typeof r.effects === 'object') ? r.effects : {};
  const rules = Array.isArray(r.replaceRules)
    ? r.replaceRules
        .filter(x => x && String(x.from || '').trim())
        .slice(0, 40)
        .map(x => ({
          from: String(x.from).trim().slice(0, 40),
          to: String(x.to || '').trim().slice(0, 80)
        }))
    : [];
  const clueOverrides = {};
  if (r.clueOverrides && typeof r.clueOverrides === 'object') {
    for (const [cid, ov] of Object.entries(r.clueOverrides)) {
      if (!cid || !ov || typeof ov !== 'object') continue;
      clueOverrides[String(cid).slice(0, 64)] = {
        enabled: ov.enabled !== false,
        fakeTitle: String(ov.fakeTitle || '').slice(0, 120),
        fakeText: String(ov.fakeText || '').slice(0, 4000)
      };
    }
  }
  const injections = Array.isArray(r.injections)
    ? r.injections
        .filter(x => x && x.id && x.text)
        .slice(-40)
        .map(x => ({
          id: String(x.id).slice(0, 64),
          kind: /^(whisper|system|flash)$/.test(x.kind) ? x.kind : 'whisper',
          senderName: String(x.senderName || '未知声音').slice(0, 60),
          text: String(x.text || '').slice(0, 800),
          ts: Number(x.ts) || Date.now()
        }))
    : [];

  return {
    enabled: !!r.enabled,
    autoSan: r.autoSan !== false,
    intensity: Math.max(0, Math.min(100, Math.round(Number(r.intensity) || 0))),
    useDefaultLexicon: r.useDefaultLexicon !== false,
    effects: {
      textDistort: !!eff.textDistort,
      whisperCreep: !!eff.whisperCreep,
      vignettePulse: !!eff.vignettePulse,
      edgeShadows: !!eff.edgeShadows,
      phantomAudio: !!eff.phantomAudio,
      metaGlitch: !!eff.metaGlitch
    },
    replaceRules: rules,
    clueOverrides,
    injections
  };
}

export function createEmptyRoomState(roomName) {
  return {
    room: String(roomName || 'main'),
    updatedAt: Date.now(),
    targets: {}
  };
}

export function computeEffectiveIntensity(profile, inv) {
  const p = normalizeTargetProfile(profile);
  if (!p.enabled) return 0;
  if (!p.autoSan || !inv) return p.intensity;

  const sanCur = Number(inv.san && inv.san.cur != null ? inv.san.cur : (inv.attributes && inv.attributes.pow != null ? inv.attributes.pow : 60));
  const sanMax = Math.max(1, Number(inv.san && inv.san.max != null ? inv.san.max : 99));
  const ratio = Math.max(0, Math.min(1, sanCur / sanMax));
  const st = (inv.status && typeof inv.status === 'object') ? inv.status : {};

  let auto = 0;
  if (st.indInsane) auto = Math.max(auto, 85);
  else if (st.tempInsane) auto = Math.max(auto, 68);
  else if (sanCur <= 20) auto = Math.max(auto, 82);
  else if (sanCur <= 35) auto = Math.max(auto, 62);
  else if (sanCur <= 50 || ratio <= 0.65) auto = Math.max(auto, 36);
  else if (ratio <= 0.8) auto = Math.max(auto, 18);

  return Math.max(p.intensity, auto);
}

export function applyTextDistortion(text, profile, intensity) {
  const original = String(text || '');
  if (!original || !profile || !profile.enabled) {
    return { text: original, altered: false, matches: [] };
  }
  const eff = profile.effects || {};
  if (!eff.textDistort || intensity <= 0) {
    return { text: original, altered: false, matches: [] };
  }

  const rules = [];
  if (Array.isArray(profile.replaceRules)) {
    for (const r of profile.replaceRules) {
      if (r && r.from) rules.push({ from: r.from, to: r.to });
    }
  }
  if (profile.useDefaultLexicon !== false) {
    // Scale how many built-in lexicon replacements are active by intensity
    const limit = intensity >= 75 ? DEFAULT_LEXICON.length : (intensity >= 45 ? 9 : 4);
    for (let i = 0; i < limit; i++) rules.push(DEFAULT_LEXICON[i]);
  }

  let out = original;
  const matches = [];
  for (const r of rules) {
    if (!r.from || !out.includes(r.from)) continue;
    out = out.split(r.from).join(r.to);
    matches.push({ from: r.from, to: r.to });
  }

  return { text: out, altered: out !== original, matches };
}

export function extractHostContext(rawSnapshot) {
  const snap = (rawSnapshot && rawSnapshot.view && typeof rawSnapshot.view === 'object')
    ? rawSnapshot.view
    : ((rawSnapshot && typeof rawSnapshot === 'object') ? rawSnapshot : {});

  const investigators = Array.isArray(snap.investigators)
    ? snap.investigators.filter(i => i && i.id).map(i => {
        const sanCur = Number(i.san && i.san.cur != null ? i.san.cur : (i.attributes && i.attributes.pow != null ? i.attributes.pow : 60));
        const sanMax = Number(i.san && i.san.max != null ? i.san.max : 99);
        const hpCur = Number(i.hp && i.hp.cur != null ? i.hp.cur : 10);
        const hpMax = Number(i.hp && i.hp.max != null ? i.hp.max : 10);
        return {
          id: String(i.id),
          name: String(i.name || '未命名调查员'),
          occupation: String(i.occupation || ''),
          owner: String(i.owner || ''),
          avatar: String(i.avatar || ''),
          san: { cur: sanCur, max: sanMax },
          hp: { cur: hpCur, max: hpMax },
          status: Object.assign({ tempInsane: false, indInsane: false, seriousWound: false, dead: false }, i.status || {})
        };
      })
    : [];

  const clues = Array.isArray(snap.clues)
    ? snap.clues
        .filter(c => c && c.id && c.revealed !== false)
        .map(c => ({
          id: String(c.id),
          title: String(c.title || '未命名线索'),
          text: stripHtml(c.text || ''),
          imgId: Array.isArray(c.imgs) && c.imgs[0] ? String(c.imgs[0].id || '') : ''
        }))
    : [];

  const npcs = Array.isArray(snap.npcs)
    ? snap.npcs.filter(n => n && n.id).map(n => ({
        id: String(n.id),
        name: String(n.name || 'NPC'),
        role: String(n.role || ''),
        avatar: String(n.avatar || '')
      }))
    : [];

  // Host stores logs newest-first; keep newest 40 non-private entries
  const rawLogs = Array.isArray(snap.log) ? snap.log : (Array.isArray(snap.logs) ? snap.logs : []);
  const logs = rawLogs
    .filter(l => l && !l.priv)
    .slice(0, 40)
    .map(l => ({
      id: String(l.id || ''),
      t: String(l.t || ''),
      kind: String(l.kind || 'note'),
      byName: stripHtml(l.byName || (l.sys ? '系统' : 'KP')),
      text: stripHtml(l.text || '')
    }))
    .filter(l => l.text);

  return {
    title: String(snap.title || '当前跑团'),
    kpAvatar: String(snap.kpAvatar || ''),
    investigators,
    clues,
    npcs,
    logs
  };
}

export function buildRealityComparisonForTarget(roomState, hostCtx, invId) {
  const inv = hostCtx.investigators.find(i => i.id === invId) || null;
  const profile = normalizeTargetProfile(roomState && roomState.targets ? roomState.targets[invId] : null);
  const intensity = computeEffectiveIntensity(profile, inv);
  const active = profile.enabled && intensity > 0;

  const clues = hostCtx.clues.map(c => {
    const ov = profile.clueOverrides[c.id];
    let perceivedTitle = c.title;
    let perceivedText = c.text;
    let reason = '';

    if (active && ov && ov.enabled) {
      if (ov.fakeTitle) perceivedTitle = ov.fakeTitle;
      if (ov.fakeText) perceivedText = ov.fakeText;
      reason = 'custom_override';
    } else if (active) {
      const td = applyTextDistortion(c.title, profile, intensity);
      const bd = applyTextDistortion(c.text, profile, intensity);
      perceivedTitle = td.text;
      perceivedText = bd.text;
      if (td.altered || bd.altered) reason = 'lexicon_distort';
    }

    return {
      id: c.id,
      imgId: c.imgId,
      realTitle: c.title,
      realText: c.text,
      perceivedTitle,
      perceivedText,
      altered: perceivedTitle !== c.title || perceivedText !== c.text,
      reason
    };
  });

  const logs = hostCtx.logs.map(l => {
    const d = active ? applyTextDistortion(l.text, profile, intensity) : { text: l.text, altered: false, matches: [] };
    return {
      id: l.id,
      t: l.t,
      kind: l.kind,
      byName: l.byName,
      realText: l.text,
      perceivedText: d.text,
      altered: d.altered,
      matches: d.matches
    };
  });

  const whispers = active
    ? profile.injections.filter(x => x.kind === 'whisper' || x.kind === 'system')
    : [];
  const flashes = active
    ? profile.injections.filter(x => x.kind === 'flash')
    : [];

  return {
    inv,
    profile,
    intensity,
    active,
    clues,
    logs,
    whispers,
    flashes
  };
}

/**
 * Strict role-based projection:
 * - PL receives ONLY their perceived world, with ZERO meta leaks (no realText, no altered flag, no profile secrets).
 * - OB receives full real-vs-perceived comparison for all investigators (read-only).
 * - KP receives full editing controls + live comparison.
 */
export function buildViewForViewer(roomState, rawSnapshot, viewer) {
  const v = viewer || { role: 'pl', invId: '' };
  const hostCtx = extractHostContext(rawSnapshot);
  const role = /^(kp|ob|pl)$/.test(v.role) ? v.role : 'pl';

  if (role === 'pl') {
    const targetInv = hostCtx.investigators.find(i => i.id === v.invId) || hostCtx.investigators[0] || null;
    const targetId = targetInv ? targetInv.id : '';
    const cmp = buildRealityComparisonForTarget(roomState, hostCtx, targetId);
    const eff = cmp.active ? cmp.profile.effects : {
      textDistort: false,
      whisperCreep: false,
      vignettePulse: false,
      edgeShadows: false,
      phantomAudio: false,
      metaGlitch: false
    };

    // Merge real feed + injected whispers/system notices seamlessly so PL cannot tell them apart!
    const feed = [];
    for (const l of cmp.logs) {
      feed.push({
        id: l.id,
        t: l.t,
        kind: l.kind,
        byName: l.byName,
        text: l.perceivedText
      });
    }
    for (const w of cmp.whispers) {
      const d = new Date(w.ts || Date.now());
      const tt = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0') + ':' + String(d.getSeconds()).padStart(2, '0');
      feed.unshift({
        id: w.id,
        t: tt,
        kind: w.kind === 'system' ? 'sys' : 'whisper',
        byName: w.senderName,
        text: w.text
      });
    }

    return {
      role: 'pl',
      room: roomState.room,
      title: hostCtx.title,
      investigators: hostCtx.investigators.map(i => ({
        id: i.id,
        name: i.name,
        occupation: i.occupation,
        avatar: i.avatar,
        san: i.san,
        hp: i.hp,
        status: i.status
      })),
      me: targetInv,
      clues: cmp.clues.map(c => ({
        id: c.id,
        imgId: c.imgId,
        title: c.perceivedTitle,
        text: c.perceivedText
      })),
      feed: feed.slice(0, 50),
      sensory: {
        level: cmp.active ? cmp.intensity : 0,
        whisperCreep: !!eff.whisperCreep,
        vignettePulse: !!eff.vignettePulse,
        edgeShadows: !!eff.edgeShadows,
        phantomAudio: !!eff.phantomAudio,
        metaGlitch: !!eff.metaGlitch
      },
      flashes: cmp.flashes.map(f => ({ id: f.id, text: f.text, ts: f.ts }))
    };
  }

  // KP & OB both see full comparison across investigators
  const comparisons = {};
  for (const inv of hostCtx.investigators) {
    comparisons[inv.id] = buildRealityComparisonForTarget(roomState, hostCtx, inv.id);
  }

  return {
    role,
    room: roomState.room,
    title: hostCtx.title,
    investigators: hostCtx.investigators,
    npcs: hostCtx.npcs,
    clues: hostCtx.clues,
    logs: hostCtx.logs,
    comparisons,
    presets: MADNESS_PRESETS,
    whisperTemplates: WHISPER_TEMPLATES,
    defaultLexicon: DEFAULT_LEXICON
  };
}
