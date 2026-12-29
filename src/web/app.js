(function () {
  'use strict';

  const $ = id => document.getElementById(id);
  const qs = new URLSearchParams(location.search);

  const STATE = {
    info: null,
    kpToken: '',
    room: qs.get('room') || '',
    role: qs.get('role') || '',
    selectedInvId: qs.get('invId') || '',
    view: null,
    es: null,
    seenFlashIds: new Set(),
    shadowTimer: null,
    glitchTimer: null,
    audioCtx: null,
    audioNodes: null,
    audioUnlocked: false,
    audioMutedByUser: false,
    draftRules: [],
    mediaCache: new Map(),
    lastEditorKey: ''
  };

  function hydrateMediaImages(rootEl) {
    if (!rootEl) return;
    rootEl.querySelectorAll('img[data-media-id]').forEach(img => {
      const id = img.getAttribute('data-media-id');
      if (!id) return;
      if (STATE.mediaCache.has(id)) {
        const cached = STATE.mediaCache.get(id);
        if (cached) { img.src = cached; img.style.display = ''; }
        return;
      }
      STATE.mediaCache.set(id, '');
      fetch('./api/media/' + encodeURIComponent(id), { cache: 'force-cache' })
        .then(r => r.ok ? r.json() : null)
        .then(d => {
          if (d && d.ok && d.data) {
            STATE.mediaCache.set(id, d.data);
            document.querySelectorAll(`img[data-media-id="${CSS.escape(id)}"]`).forEach(el => {
              el.src = d.data;
              el.style.display = '';
            });
          }
        })
        .catch(() => {});
    });
  }

  function toast(msg) {
    const el = $('toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => el.classList.remove('show'), 2600);
  }

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  async function apiGet(path) {
    const headers = {};
    if (STATE.kpToken) headers['X-Madness-Kp-Token'] = STATE.kpToken;
    const res = await fetch(path, { headers, cache: 'no-store' });
    const data = await res.json();
    if (!res.ok || !data.ok) throw new Error(data.error || ('HTTP ' + res.status));
    return data;
  }

  async function apiPost(path, body) {
    const headers = { 'Content-Type': 'application/json' };
    if (STATE.kpToken) headers['X-Madness-Kp-Token'] = STATE.kpToken;
    const res = await fetch(path, { method: 'POST', headers, body: JSON.stringify(body || {}) });
    const data = await res.json();
    if (!res.ok || !data.ok) throw new Error(data.error || ('HTTP ' + res.status));
    return data;
  }

  function updateBranding() {
    if (STATE.role === 'kp') {
      document.title = '🌀 COC-MADNESS · 不可靠现实幻觉劫持台';
      $('brandIcon').textContent = '🌀';
      $('brandTitle').textContent = 'COC-MADNESS · 幻觉劫持控制台';
      $('brandSub').textContent = '跑团助手宿主插件 · KP 权威操控';
    } else if (STATE.role === 'ob') {
      document.title = '👁 现实 vs 幻觉对照 · 观察者视图';
      $('brandIcon').textContent = '👁';
      $('brandTitle').textContent = '现实 vs 幻觉 · 观察者对照';
      $('brandSub').textContent = '跑团助手宿主插件 · 只读旁观';
    } else {
      // PL sees zero-spoiler title & framing
      document.title = '🕯 现场证物与感知终端 · 跑团助手';
      $('brandIcon').textContent = '🕯';
      $('brandTitle').textContent = '现场证物与感知终端';
      $('brandSub').textContent = '跑团助手 · 实时联机同步';
    }
  }

  function renderRoleTabs() {
    const host = $('roleTabs');
    host.innerHTML = '';
    const allowed = STATE.info && STATE.info.kpAllowed
      ? [
          { key: 'kp', label: '🎭 KP 劫持台' },
          { key: 'ob', label: '👁 OB 对照' },
          { key: 'pl', label: '🔦 PL 体验预览' }
        ]
      : [
          { key: 'pl', label: '🔦 证物终端' },
          { key: 'ob', label: '👁 旁观视角' }
        ];

    // If URL explicitly locked to ?role=pl for a remote player, hide switcher so there's zero hint of OB/Madness!
    if (!(STATE.info && STATE.info.kpAllowed) && qs.get('role') === 'pl') {
      return;
    }

    for (const r of allowed) {
      const btn = document.createElement('button');
      btn.className = 'role-tab' + (STATE.role === r.key ? ' active' : '');
      btn.textContent = r.label;
      btn.onclick = () => {
        STATE.role = r.key;
        updateBranding();
        renderRoleTabs();
        connectStream();
      };
      host.appendChild(btn);
    }
  }

  function populateRooms() {
    const sel = $('roomSelect');
    const rooms = (STATE.info && Array.isArray(STATE.info.rooms)) ? STATE.info.rooms : [];
    const options = rooms.map(r => ({ value: r.room, label: `房间：${r.room}（${r.players || 0} 人）` }));
    options.push({ value: '__demo__', label: '演示房间：暴雪山庄（随时可试玩）' });

    if (!STATE.room) {
      STATE.room = rooms.length ? rooms[0].room : '__demo__';
    }
    if (!options.some(o => o.value === STATE.room)) {
      options.unshift({ value: STATE.room, label: `房间：${STATE.room}` });
    }

    sel.innerHTML = options.map(o => `<option value="${esc(o.value)}">${esc(o.label)}</option>`).join('');
    sel.value = STATE.room;
    sel.onchange = () => {
      STATE.room = sel.value;
      STATE.selectedInvId = '';
      connectStream();
    };
  }

  function connectStream() {
    if (STATE.es) {
      STATE.es.close();
      STATE.es = null;
    }
    clearSensoryEffects();
    const params = new URLSearchParams({
      room: STATE.room || '__demo__',
      role: STATE.role || 'pl',
      invId: STATE.selectedInvId || ''
    });
    if (STATE.role === 'kp' && STATE.kpToken) params.set('kpToken', STATE.kpToken);

    const es = new EventSource('./api/stream?' + params.toString());
    STATE.es = es;
    es.addEventListener('view', ev => {
      try {
        const view = JSON.parse(ev.data);
        STATE.view = view;
        renderCurrentView();
      } catch {}
    });
    es.onerror = () => {
      // EventSource automatically reconnects
    };
  }

  function renderCurrentView() {
    $('kpView').style.display = STATE.role === 'kp' ? '' : 'none';
    $('obView').style.display = STATE.role === 'ob' ? '' : 'none';
    $('plView').style.display = STATE.role === 'pl' ? '' : 'none';
    $('audioUnlockBtn').style.display = STATE.role === 'pl' ? '' : 'none';

    if (!STATE.view) return;
    if (STATE.role === 'kp') renderKpView(STATE.view);
    else if (STATE.role === 'ob') renderObView(STATE.view);
    else renderPlView(STATE.view);
  }

  // ==================== KP CONSOLE ====================
  function renderKpView(view) {
    $('kpScenarioTitle').textContent = view.title || '当前房间';
    const invs = view.investigators || [];
    if (!invs.length) {
      $('kpTargetList').innerHTML = '<div class="empty-tip">房间里还没有上阵调查员</div>';
      $('kpEditorEmpty').style.display = '';
      $('kpEditorBody').style.display = 'none';
      return;
    }
    if (!STATE.selectedInvId || !invs.some(i => i.id === STATE.selectedInvId)) {
      STATE.selectedInvId = invs[0].id;
    }

    const listEl = $('kpTargetList');
    listEl.innerHTML = invs.map(inv => {
      const cmp = (view.comparisons && view.comparisons[inv.id]) || null;
      const effInt = cmp ? cmp.intensity : 0;
      const active = cmp && cmp.active;
      const pct = Math.max(0, Math.min(100, Math.round((inv.san.cur / Math.max(1, inv.san.max)) * 100)));
      const insaneTag = inv.status.indInsane ? ' · 长期疯狂' : (inv.status.tempInsane ? ' · 临时疯狂' : '');
      return `
        <div class="target-item ${inv.id === STATE.selectedInvId ? 'active' : ''}" data-inv="${esc(inv.id)}">
          <div class="target-top">
            <span class="target-name">${inv.avatar ? `<img class="target-avatar" data-media-id="${esc(inv.avatar)}" style="display:none" alt="" />` : ''}${esc(inv.name)}</span>
            <span class="badge ${active ? 'mad' : ''}">${active ? ('🌀 劫持 ' + effInt + '%') : '清醒'}</span>
          </div>
          <div class="hint">SAN ${inv.san.cur}/${inv.san.max}${insaneTag}</div>
          <div class="san-bar"><div class="san-fill" style="width:${pct}%"></div></div>
        </div>
      `;
    }).join('');
    hydrateMediaImages(listEl);
    listEl.querySelectorAll('[data-inv]').forEach(el => {
      el.onclick = () => {
        STATE.selectedInvId = el.getAttribute('data-inv');
        STATE.lastEditorKey = '';
        renderKpView(STATE.view);
      };
    });

    // Shareable URLs
    const lan = (STATE.info && STATE.info.lanAddresses && STATE.info.lanAddresses[0])
      ? STATE.info.lanAddresses[0].url
      : location.origin;
    const base = lan + (STATE.info ? STATE.info.mountPath : '/plugins/coc-madness') + '/';
    $('sharePlUrl').value = `${base}?role=pl&room=${encodeURIComponent(STATE.room)}&invId=${encodeURIComponent(STATE.selectedInvId)}`;
    $('shareObUrl').value = `${base}?role=ob&room=${encodeURIComponent(STATE.room)}&invId=${encodeURIComponent(STATE.selectedInvId)}`;

    const cmp = view.comparisons[STATE.selectedInvId];
    if (!cmp || !cmp.inv) return;

    const inv = cmp.inv;
    const prof = cmp.profile;

    // Right-hand side live preview always updates cleanly
    $('kpPreviewStatus').textContent = cmp.active ? `🌀 幻觉生效中 (${cmp.intensity}%)` : '✅ 清醒中';
    $('kpPreviewStatus').className = 'badge ' + (cmp.active ? 'mad' : 'ok');
    renderComparisonStack($('kpLivePreview'), cmp);

    // Avoid clobbering focused inputs while KP is actively typing in the editor
    const editorBody = $('kpEditorBody');
    const editingNow = editorBody && document.activeElement && editorBody.contains(document.activeElement)
      && /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName);
    const editorKey = `${STATE.room}:${STATE.selectedInvId}:${JSON.stringify(prof)}:${(view.clues || []).map(c => c.id).join(',')}`;
    if (editingNow && STATE.lastEditorKey === editorKey) {
      return;
    }
    STATE.lastEditorKey = editorKey;

    $('kpEditorEmpty').style.display = 'none';
    $('kpEditorBody').style.display = '';
    $('kpEditingName').textContent = `目标：${inv.name}`;
    $('kpEditingStats').textContent = `职业：${inv.occupation || '未填写'} · SAN ${inv.san.cur}/${inv.san.max} · HP ${inv.hp.cur}/${inv.hp.max} · 实际生效强度 ${cmp.intensity}%`;

    $('cfgEnabled').checked = !!prof.enabled;
    $('cfgIntensity').value = prof.intensity;
    $('cfgIntensityVal').textContent = prof.intensity;
    $('cfgAutoSan').checked = !!prof.autoSan;
    $('cfgUseLexicon').checked = prof.useDefaultLexicon !== false;
    $('effTextDistort').checked = !!prof.effects.textDistort;
    $('effWhisperCreep').checked = !!prof.effects.whisperCreep;
    $('effVignettePulse').checked = !!prof.effects.vignettePulse;
    $('effEdgeShadows').checked = !!prof.effects.edgeShadows;
    $('effPhantomAudio').checked = !!prof.effects.phantomAudio;
    $('effMetaGlitch').checked = !!prof.effects.metaGlitch;

    // Presets
    const presets = view.presets || {};
    $('presetBtns').innerHTML = Object.values(presets).map(p =>
      `<button class="btn sm ${p.key === 'calm' ? 'ghost' : ''}" data-preset="${esc(p.key)}" title="${esc(p.desc)}">${esc(p.name)}</button>`
    ).join('');
    $('presetBtns').querySelectorAll('[data-preset]').forEach(btn => {
      btn.onclick = async () => {
        try {
          await apiPost('./api/kp/preset', {
            room: STATE.room,
            invId: STATE.selectedInvId,
            presetKey: btn.getAttribute('data-preset')
          });
          toast('已应用预设：' + btn.textContent);
        } catch (e) { toast(e.message); }
      };
    });

    // Replace rules
    STATE.draftRules = (prof.replaceRules || []).slice();
    renderRuleChips();

    // Whisper templates
    const tpls = view.whisperTemplates || [];
    $('whisperTplRow').innerHTML = tpls.map((t, idx) =>
      `<button class="btn sm ghost" data-tpl="${idx}">⚡ ${esc(t.label)}</button>`
    ).join('');
    $('whisperTplRow').querySelectorAll('[data-tpl]').forEach(b => {
      b.onclick = () => {
        const t = tpls[Number(b.getAttribute('data-tpl'))];
        if (!t) return;
        $('injKind').value = t.kind;
        $('injText').value = t.text;
        if (t.fromRole === 'teammate') {
          const mate = invs.find(x => x.id !== STATE.selectedInvId);
          $('injSenderCustom').value = mate ? mate.name : '神秘队友';
        } else if (t.fromRole === 'system') {
          $('injSenderCustom').value = '系统提示';
        } else {
          $('injSenderCustom').value = '深渊低语';
        }
      };
    });

    // Sender disguise dropdown
    const senderSel = $('injSenderPreset');
    const senderOpts = [
      { v: '', l: '选择伪装身份…' },
      ...invs.filter(x => x.id !== STATE.selectedInvId).map(x => ({ v: x.name, l: '伪装队友：' + x.name })),
      ...(view.npcs || []).map(n => ({ v: n.name, l: '伪装 NPC：' + n.name })),
      { v: '系统提示', l: '伪装系统提示' },
      { v: '未知低语', l: '未知低语' }
    ];
    senderSel.innerHTML = senderOpts.map(o => `<option value="${esc(o.v)}">${esc(o.l)}</option>`).join('');
    senderSel.onchange = () => {
      if (senderSel.value) $('injSenderCustom').value = senderSel.value;
    };

    // Injection history (with individual delete)
    const injs = prof.injections || [];
    $('injHistory').innerHTML = injs.length
      ? injs.slice().reverse().map(x =>
          `<div class="inj-item"><span><b>[${x.kind === 'flash' ? '⚡闪现' : (x.kind === 'system' ? '⚠假系统' : '💬伪密语')}] ${esc(x.senderName)}</b>：${esc(x.text)}</span><button class="inj-del" data-del-inj="${esc(x.id)}" title="撤回此条">×</button></div>`
        ).join('')
      : '<div class="hint">尚未向该调查员注入幻觉消息。</div>';
    $('injHistory').querySelectorAll('[data-del-inj]').forEach(btn => {
      btn.onclick = async () => {
        try {
          await apiPost('./api/kp/clear-injections', {
            room: STATE.room,
            invId: STATE.selectedInvId,
            injectionId: btn.getAttribute('data-del-inj')
          });
          toast('已撤回该条幻觉注入');
        } catch (e) { toast(e.message); }
      };
    });

    // Clue overrides
    const ovHost = $('clueOverrideList');
    const clues = view.clues || [];
    ovHost.innerHTML = clues.length
      ? clues.map(c => {
          const ov = prof.clueOverrides && prof.clueOverrides[c.id];
          const hasOv = !!(ov && ov.enabled);
          return `
            <div class="ov-card ${hasOv ? 'altered' : ''}" data-clue="${esc(c.id)}">
              <div class="row-between">
                <b>📜 ${esc(c.title)}</b>
                <span class="badge ${hasOv ? 'mad' : ''}">${hasOv ? '已定制假版本' : '跟随原版 / 词库'}</span>
              </div>
              <div class="ov-real"><b>真实正文：</b>${esc(c.text)}</div>
              <input class="ov-title" placeholder="篡改后的标题（留空则沿用原标题）" value="${esc(ov ? ov.fakeTitle : '')}" style="width:100%;margin-bottom:5px" />
              <textarea class="ov-text" rows="2" placeholder="输入仅让 ${esc(inv.name)} 看到的虚假线索内容……">${esc(ov ? ov.fakeText : '')}</textarea>
              <div class="ov-actions">
                ${hasOv ? '<button class="btn sm ghost ov-clear">还原真实线索</button>' : ''}
                <button class="btn sm primary ov-save">🌀 仅对此玩家生效</button>
              </div>
            </div>
          `;
        }).join('')
      : '<div class="hint">当前房间还没有已公开的线索。</div>';

    ovHost.querySelectorAll('.ov-card').forEach(card => {
      const cid = card.getAttribute('data-clue');
      const saveBtn = card.querySelector('.ov-save');
      const clearBtn = card.querySelector('.ov-clear');
      if (saveBtn) {
        saveBtn.onclick = async () => {
          try {
            await apiPost('./api/kp/clue-override', {
              room: STATE.room,
              invId: STATE.selectedInvId,
              clueId: cid,
              fakeTitle: card.querySelector('.ov-title').value,
              fakeText: card.querySelector('.ov-text').value,
              enabled: true
            });
            toast('已保存该玩家的专属虚假线索');
          } catch (e) { toast(e.message); }
        };
      }
      if (clearBtn) {
        clearBtn.onclick = async () => {
          try {
            await apiPost('./api/kp/clue-override', {
              room: STATE.room,
              invId: STATE.selectedInvId,
              clueId: cid,
              remove: true
            });
            toast('已还原为真实线索');
          } catch (e) { toast(e.message); }
        };
      }
    });
  }

  function renderRuleChips() {
    const host = $('ruleList');
    host.innerHTML = STATE.draftRules.length
      ? STATE.draftRules.map((r, i) =>
          `<span class="rule-chip">${esc(r.from)} → <b>${esc(r.to)}</b> <button data-rm-rule="${i}" title="移除">×</button></span>`
        ).join('')
      : '<span class="hint">暂无自定义替词规则。</span>';
    host.querySelectorAll('[data-rm-rule]').forEach(b => {
      b.onclick = () => {
        STATE.draftRules.splice(Number(b.getAttribute('data-rm-rule')), 1);
        renderRuleChips();
        saveCurrentProfile();
      };
    });
  }

  async function saveCurrentProfile() {
    if (!STATE.selectedInvId) return;
    try {
      await apiPost('./api/kp/target', {
        room: STATE.room,
        invId: STATE.selectedInvId,
        profile: {
          enabled: $('cfgEnabled').checked,
          autoSan: $('cfgAutoSan').checked,
          intensity: Number($('cfgIntensity').value) || 0,
          useDefaultLexicon: $('cfgUseLexicon').checked,
          effects: {
            textDistort: $('effTextDistort').checked,
            whisperCreep: $('effWhisperCreep').checked,
            vignettePulse: $('effVignettePulse').checked,
            edgeShadows: $('effEdgeShadows').checked,
            phantomAudio: $('effPhantomAudio').checked,
            metaGlitch: $('effMetaGlitch').checked
          },
          replaceRules: STATE.draftRules
        }
      });
      toast('已实时推送至目标玩家终端');
    } catch (e) {
      toast(e.message);
    }
  }

  function renderComparisonStack(host, cmp) {
    const blocks = [];
    for (const c of (cmp.clues || [])) {
      blocks.push(`
        <div class="cmp-card ${c.altered ? 'diff' : ''}">
          <div class="cmp-tag">📜 线索：${esc(c.perceivedTitle)} ${c.altered ? '· 🌀 已被篡改' : '· 原版'}</div>
          ${c.altered ? `<div class="cmp-old">真实：${esc(c.realText)}</div>` : ''}
          <div class="cmp-new">${esc(c.perceivedText)}</div>
        </div>
      `);
    }
    for (const w of (cmp.whispers || []).slice().reverse()) {
      blocks.push(`
        <div class="cmp-card diff">
          <div class="cmp-tag">🎭 幻觉注入（${esc(w.senderName)}）</div>
          <div class="cmp-new">${esc(w.text)}</div>
        </div>
      `);
    }
    for (const l of (cmp.logs || []).slice(0, 8)) {
      if (!l.altered) continue;
      blocks.push(`
        <div class="cmp-card diff">
          <div class="cmp-tag">💬 动态篡改 · ${esc(l.byName)}</div>
          <div class="cmp-old">真实：${esc(l.realText)}</div>
          <div class="cmp-new">所见：${esc(l.perceivedText)}</div>
        </div>
      `);
    }
    host.innerHTML = blocks.length ? blocks.join('') : '<div class="empty-tip">当前暂无可对比内容</div>';
  }

  // ==================== OB COMPARISON VIEW ====================
  function renderObView(view) {
    const invs = view.investigators || [];
    const sel = $('obTargetSelect');
    if (!invs.length) {
      $('obRealCol').innerHTML = '<div class="empty-tip">暂无上阵调查员</div>';
      $('obMadCol').innerHTML = '';
      return;
    }
    if (!STATE.selectedInvId || !invs.some(i => i.id === STATE.selectedInvId)) {
      STATE.selectedInvId = invs[0].id;
    }
    sel.innerHTML = invs.map(i => `<option value="${esc(i.id)}">${esc(i.name)}（SAN ${i.san.cur}/${i.san.max}）</option>`).join('');
    sel.value = STATE.selectedInvId;
    sel.onchange = () => {
      STATE.selectedInvId = sel.value;
      renderObView(STATE.view);
    };

    const cmp = view.comparisons[STATE.selectedInvId];
    if (!cmp) return;
    $('obStatusPill').textContent = cmp.active ? `🌀 正在经历幻觉（强度 ${cmp.intensity}%）` : '✅ 视角正常';
    $('obStatusPill').className = 'badge ' + (cmp.active ? 'mad' : 'ok');

    $('obRealCol').innerHTML = [
      ...(cmp.clues || []).map(c => `<div class="clue-card"><div class="clue-title">📜 ${esc(c.realTitle)}</div>${c.imgId ? `<img class="clue-photo" data-media-id="${esc(c.imgId)}" style="display:none" alt="" />` : ''}<div class="clue-body">${esc(c.realText)}</div></div>`),
      ...(cmp.logs || []).slice(0, 15).map(l => `<div class="feed-item"><div class="feed-meta"><span>${esc(l.byName)}</span><span>${esc(l.t)}</span></div><div class="feed-text">${esc(l.realText)}</div></div>`)
    ].join('') || '<div class="empty-tip">暂无内容</div>';

    $('obMadCol').innerHTML = [
      ...(cmp.whispers || []).slice().reverse().map(w => `<div class="cmp-card diff"><div class="cmp-tag">🎭 幻觉伪造消息 · ${esc(w.senderName)}</div><div class="cmp-new">${esc(w.text)}</div></div>`),
      ...(cmp.clues || []).map(c => `<div class="clue-card ${c.altered ? 'panel-mad' : ''}"><div class="clue-title">📜 ${esc(c.perceivedTitle)} ${c.altered ? '<span class="badge mad">被篡改</span>' : ''}</div>${c.imgId ? `<img class="clue-photo" data-media-id="${esc(c.imgId)}" style="display:none" alt="" />` : ''}<div class="clue-body">${esc(c.perceivedText)}</div></div>`),
      ...(cmp.logs || []).slice(0, 15).map(l => `<div class="feed-item ${l.altered ? 'panel-mad' : ''}"><div class="feed-meta"><span>${esc(l.byName)} ${l.altered ? '· 🌀篡改' : ''}</span><span>${esc(l.t)}</span></div><div class="feed-text">${esc(l.perceivedText)}</div></div>`)
    ].join('') || '<div class="empty-tip">暂无内容</div>';
    hydrateMediaImages($('obView'));
  }

  // ==================== PL UNRELIABLE REALITY VIEW ====================
  function renderPlView(view) {
    const invs = view.investigators || [];
    const sel = $('plInvSelect');
    sel.innerHTML = invs.map(i => `<option value="${esc(i.id)}">${esc(i.name)}</option>`).join('');
    if (view.me) {
      STATE.selectedInvId = view.me.id;
      sel.value = view.me.id;
      $('plMeName').textContent = view.me.name;
      $('plMeMeta').textContent = `${view.me.occupation || '调查员'} · SAN ${view.me.san.cur}/${view.me.san.max} · HP ${view.me.hp.cur}/${view.me.hp.max}`;
    }
    sel.onchange = () => {
      STATE.selectedInvId = sel.value;
      connectStream();
    };

    const clues = view.clues || [];
    $('plClueList').innerHTML = clues.length
      ? clues.map(c => `<div class="clue-card"><div class="clue-title">📜 ${esc(c.title)}</div>${c.imgId ? `<img class="clue-photo" data-media-id="${esc(c.imgId)}" style="display:none" alt="" />` : ''}<div class="clue-body">${esc(c.text)}</div></div>`).join('')
      : '<div class="empty-tip">守密人尚未公开任何证物</div>';
    hydrateMediaImages($('plClueList'));

    const feed = view.feed || [];
    $('plFeedList').innerHTML = feed.length
      ? feed.map(f => `
          <div class="feed-item ${f.kind === 'whisper' ? 'whisper' : (f.kind === 'sys' ? 'sys' : '')}">
            <div class="feed-meta"><span>${f.kind === 'whisper' ? '💬 悄悄话 · ' : ''}${esc(f.byName)}</span><span>${esc(f.t)}</span></div>
            <div class="feed-text">${esc(f.text)}</div>
          </div>
        `).join('')
      : '<div class="empty-tip">等待房间同步最新动态…</div>';

    applySensoryEffects(view.sensory || {}, view.flashes || []);
  }

  function clearSensoryEffects() {
    $('vignetteLayer').classList.remove('active');
    $('vignetteLayer').style.opacity = '0';
    $('shadowLayer').innerHTML = '';
    document.body.classList.remove('creep-mode');
    clearInterval(STATE.shadowTimer);
    clearInterval(STATE.glitchTimer);
    STATE.shadowTimer = null;
    STATE.glitchTimer = null;
    stopPhantomAudio();
  }

  function applySensoryEffects(sensory, flashes) {
    const level = Number(sensory.level) || 0;
    const vig = $('vignetteLayer');
    if (level > 0 && sensory.vignettePulse) {
      const hi = Math.min(0.92, 0.25 + (level / 100) * 0.65);
      const lo = Math.max(0.08, hi * 0.38);
      const dur = Math.max(1.0, 3.0 - (level / 100) * 1.8).toFixed(2) + 's';
      vig.style.setProperty('--vig-hi', hi.toFixed(2));
      vig.style.setProperty('--vig-lo', lo.toFixed(2));
      vig.style.setProperty('--pulse-dur', dur);
      vig.classList.add('active');
    } else {
      vig.classList.remove('active');
      vig.style.opacity = '0';
    }

    document.body.classList.toggle('creep-mode', level > 0 && !!sensory.whisperCreep);

    // Peripheral fleeting shadow silhouettes (vanish when cursor gets near)
    if (level > 0 && sensory.edgeShadows) {
      if (!STATE.shadowTimer) {
        const spawnShadow = () => {
          const layer = $('shadowLayer');
          if (!layer) return;
          const el = document.createElement('div');
          el.className = 'shadow-entity';
          const glyphs = ['👁', '👤', '✋', '🕷', '🕳'];
          el.textContent = glyphs[Math.floor(Math.random() * glyphs.length)];
          const side = Math.random() < 0.5 ? 'left' : 'right';
          el.style[side] = Math.round(4 + Math.random() * 28) + 'px';
          el.style.top = Math.round(12 + Math.random() * 76) + '%';
          el.style.opacity = '0';
          el.onmouseenter = () => { el.style.opacity = '0'; el.style.transform = 'scale(0.6)'; setTimeout(() => el.remove(), 180); };
          layer.appendChild(el);
          requestAnimationFrame(() => { el.style.opacity = String(Math.min(0.75, 0.25 + level / 160)); });
          setTimeout(() => { el.style.opacity = '0'; setTimeout(() => el.remove(), 260); }, 1800 + Math.random() * 1400);
        };
        STATE.shadowTimer = setInterval(spawnShadow, Math.max(2400, 7200 - level * 42));
      }
    } else {
      clearInterval(STATE.shadowTimer);
      STATE.shadowTimer = null;
      $('shadowLayer').innerHTML = '';
    }

    // Meta glitch jolt
    if (level > 0 && sensory.metaGlitch) {
      if (!STATE.glitchTimer) {
        STATE.glitchTimer = setInterval(() => {
          document.body.classList.remove('glitch-pulse');
          void document.body.offsetWidth;
          document.body.classList.add('glitch-pulse');
        }, Math.max(4500, 12000 - level * 65));
      }
    } else {
      clearInterval(STATE.glitchTimer);
      STATE.glitchTimer = null;
    }

    // Phantom Web Audio subtle low drone
    if (level > 0 && sensory.phantomAudio && STATE.audioUnlocked) {
      startPhantomAudio(level);
    } else {
      stopPhantomAudio();
    }

    // Trigger unseen flash scares once
    for (const f of flashes) {
      if (!f || !f.id || STATE.seenFlashIds.has(f.id)) continue;
      STATE.seenFlashIds.add(f.id);
      if (Date.now() - (f.ts || 0) < 25000) {
        triggerFlash(f.text);
      }
    }
  }

  function triggerFlash(text) {
    const layer = $('flashLayer');
    $('flashText').textContent = text;
    layer.style.display = 'flex';
    layer.style.animation = 'none';
    void layer.offsetWidth;
    layer.style.animation = '';
    clearTimeout(triggerFlash._t);
    triggerFlash._t = setTimeout(() => { layer.style.display = 'none'; }, 1500);
  }

  function startPhantomAudio(level) {
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      if (!STATE.audioCtx) STATE.audioCtx = new AC();
      if (STATE.audioCtx.state === 'suspended') STATE.audioCtx.resume();
      if (!STATE.audioNodes) {
        const osc = STATE.audioCtx.createOscillator();
        const lfo = STATE.audioCtx.createOscillator();
        const lfoGain = STATE.audioCtx.createGain();
        const master = STATE.audioCtx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.value = 46;
        const filter = STATE.audioCtx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.value = 115;
        lfo.frequency.value = 0.28;
        lfoGain.gain.value = 0.018;
        master.gain.value = 0.012;
        lfo.connect(lfoGain);
        lfoGain.connect(master.gain);
        osc.connect(filter);
        filter.connect(master);
        master.connect(STATE.audioCtx.destination);
        osc.start();
        lfo.start();
        STATE.audioNodes = { osc, lfo, master };
      }
      STATE.audioNodes.master.gain.value = Math.min(0.06, 0.008 + (level / 100) * 0.045);
    } catch {}
  }

  function stopPhantomAudio() {
    if (STATE.audioNodes) {
      try { STATE.audioNodes.osc.stop(); STATE.audioNodes.lfo.stop(); } catch {}
      STATE.audioNodes = null;
    }
  }

  function bindStaticHandlers() {
    $('cfgIntensity').oninput = () => { $('cfgIntensityVal').textContent = $('cfgIntensity').value; };
    $('saveProfileBtn').onclick = saveCurrentProfile;
    $('cfgEnabled').onchange = saveCurrentProfile;

    $('addRuleBtn').onclick = () => {
      const from = $('ruleFrom').value.trim();
      const to = $('ruleTo').value.trim();
      if (!from || !to) return toast('请填写原词和替换词');
      STATE.draftRules.push({ from, to });
      $('ruleFrom').value = '';
      $('ruleTo').value = '';
      renderRuleChips();
      saveCurrentProfile();
    };

    $('sendInjBtn').onclick = async () => {
      const text = $('injText').value.trim();
      if (!text) return toast('请输入要注入的幻觉内容');
      try {
        await apiPost('./api/kp/inject', {
          room: STATE.room,
          invId: STATE.selectedInvId,
          kind: $('injKind').value,
          senderName: $('injSenderCustom').value.trim() || $('injSenderPreset').value || '未知声音',
          text
        });
        $('injText').value = '';
        toast('⚡ 已实时注入目标玩家终端');
      } catch (e) { toast(e.message); }
    };

    $('clearInjBtn').onclick = async () => {
      try {
        await apiPost('./api/kp/clear-injections', { room: STATE.room, invId: STATE.selectedInvId });
        toast('已清空该玩家的注入记录');
      } catch (e) { toast(e.message); }
    };

    const copyInput = async id => {
      const v = $(id).value;
      try { await navigator.clipboard.writeText(v); toast('链接已复制'); }
      catch { $(id).select(); document.execCommand('copy'); toast('链接已复制'); }
    };
    $('copyPlUrlBtn').onclick = () => copyInput('sharePlUrl');
    $('copyObUrlBtn').onclick = () => copyInput('shareObUrl');

    $('resetAllBtn').onclick = async () => {
      try {
        await apiPost('./api/kp/reset-all', { room: STATE.room });
        STATE.lastEditorKey = '';
        toast('🌅 已解除本房间所有玩家的幻觉状态');
      } catch (e) { toast(e.message); }
    };

    $('audioUnlockBtn').onclick = () => {
      STATE.audioUnlocked = !STATE.audioUnlocked;
      STATE.audioMutedByUser = !STATE.audioUnlocked;
      $('audioUnlockBtn').textContent = STATE.audioUnlocked ? '🔊 声音已开' : '🔇 声音已关';
      if (STATE.role === 'pl' && STATE.view) applySensoryEffects(STATE.view.sensory || {}, []);
    };

    // Quietly unlock phantom Web Audio on first user interaction in PL view (unless explicitly muted)
    const autoUnlock = () => {
      if (STATE.role !== 'pl' || STATE.audioMutedByUser || STATE.audioUnlocked) return;
      STATE.audioUnlocked = true;
      $('audioUnlockBtn').textContent = '🔊 声音已开';
      if (STATE.view) applySensoryEffects(STATE.view.sensory || {}, []);
    };
    window.addEventListener('pointerdown', autoUnlock, { passive: true });
    window.addEventListener('keydown', autoUnlock, { passive: true });
  }

  async function init() {
    if (location.protocol === 'file:') {
      $('hostBlock').style.display = 'flex';
      return;
    }
    try {
      const info = await apiGet('./api/info');
      if (info.hostId !== 'LAN-coc-tool') throw new Error('invalid host');
      STATE.info = info;
      STATE.kpToken = info.kpToken || qs.get('kpToken') || '';
      if (!STATE.role) STATE.role = info.kpAllowed ? 'kp' : 'pl';
      if (STATE.role === 'kp' && !info.kpAllowed) STATE.role = 'pl';
    } catch {
      $('hostBlock').style.display = 'flex';
      return;
    }

    bindStaticHandlers();
    updateBranding();
    renderRoleTabs();
    populateRooms();
    connectStream();
  }

  init();
})();
