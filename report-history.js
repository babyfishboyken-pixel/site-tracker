/**
 * ============================================================================
 * site-tracker 共用模組：回報紀錄總表（report-history.js）
 * 供主總表（index.html）與工班回報頁（report.html）共用：
 *   - 呼叫 GAS GET action=getApprovedReports（mode=recent / mode=all / siteName=...）
 *   - 同時呈現「🟢 已核准」與「🟡 待審核」，嚴格排除「已駁回／已退回」
 *   - 初次開啟以 mode=recent 極速載入近 30 天並記憶體快取
 *   - 三種情境自動觸發完整歷史載入：選特定工地 / 選超過 30 天前日期 / 點擊「載入更早紀錄」
 *   - 頂部凍結篩選列 + 依日期分組時間軸卡片（無「複製此筆格式」按鈕）
 * ============================================================================
 */
(function (global) {
  'use strict';

  const WEEKDAYS = ['週日', '週一', '週二', '週三', '週四', '週五', '週六'];
  const RECENT_WINDOW_DAYS = 30;

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function pad2(n) {
    return String(n).padStart(2, '0');
  }

  function toIsoDate(d) {
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  }

  function getTodayIso() {
    return toIsoDate(new Date());
  }

  function getOffsetIso(daysDelta) {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() + daysDelta);
    return toIsoDate(d);
  }

  function formatDateHeader(isoDate) {
    if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) {
      return isoDate || '未標註日期';
    }
    const [y, m, day] = isoDate.split('-').map(Number);
    const d = new Date(y, m - 1, day);
    const wd = WEEKDAYS[d.getDay()] || '';
    return `${y}/${pad2(m)}/${pad2(day)}（${wd}）`;
  }

  function isDateOlderThanRecentWindow(isoDate) {
    if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return false;
    const cutoffIso = getOffsetIso(-RECENT_WINDOW_DAYS);
    return isoDate < cutoffIso;
  }

  /**
   * 從 timestamp / workDate 解析出標準 YYYY-MM-DD、HH:mm 與排序用時間戳毫秒
   */
  function parseRecordDateTime(rawTimestamp, rawWorkDate) {
    const tsStr = String(rawTimestamp || '').trim();
    const wdStr = String(rawWorkDate || '').trim();

    let dateObj = null;

    // 1. 支援 yyyy-MM-dd HH:mm:ss / yyyy/MM/dd HH:mm:ss / ISO 格式
    const fullMatch = tsStr.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[T\s]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
    if (fullMatch) {
      const y = Number(fullMatch[1]);
      const m = Number(fullMatch[2]);
      const d = Number(fullMatch[3]);
      const hh = Number(fullMatch[4] || 0);
      const mm = Number(fullMatch[5] || 0);
      const ss = Number(fullMatch[6] || 0);
      dateObj = new Date(y, m - 1, d, hh, mm, ss);
    } else if (tsStr) {
      const parsed = new Date(tsStr);
      if (!isNaN(parsed.getTime())) {
        dateObj = parsed;
      }
    }

    // 2. 若 timestamp 無法解析，退回解析 workDate（YYYY-MM-DD / YYYY/MM/DD / M/D）
    if (!dateObj && wdStr) {
      const wdFull = wdStr.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
      if (wdFull) {
        dateObj = new Date(Number(wdFull[1]), Number(wdFull[2]) - 1, Number(wdFull[3]), 0, 0, 0);
      } else {
        const mdMatch = wdStr.match(/^(\d{1,2})[-/](\d{1,2})$/);
        if (mdMatch) {
          const now = new Date();
          dateObj = new Date(now.getFullYear(), Number(mdMatch[1]) - 1, Number(mdMatch[2]), 0, 0, 0);
        }
      }
    }

    if (!dateObj || isNaN(dateObj.getTime())) {
      return {
        dateIso: getTodayIso(),
        timeHM: '',
        sortMs: 0
      };
    }

    const hasTime = /(\d{1,2}):(\d{2})/.test(tsStr) || tsStr.includes('T');
    return {
      dateIso: toIsoDate(dateObj),
      timeHM: hasTime ? `${pad2(dateObj.getHours())}:${pad2(dateObj.getMinutes())}` : '',
      sortMs: dateObj.getTime()
    };
  }

  function normalizeReviewState(raw) {
    const s = String(raw ?? '').trim().toLowerCase();
    if (!s) return 'approved';
    if (s.includes('駁回') || s.includes('退回') || s.includes('reject')) return 'rejected';
    if (s.includes('待審') || s.includes('pending')) return 'pending';
    return 'approved';
  }

  function normalizeWorkStatus(raw) {
    const s = String(raw ?? '').trim().toLowerCase();
    if (['done', 'partial', 'issue', 'exempt', 'none'].includes(s)) return s;
    if (s.includes('免') || s.includes('不必')) return 'exempt';
    if (s.includes('部分') || s.includes('跳戶') || s.includes('一半') || s.includes('未完')) return 'partial';
    if (s.includes('缺') || s.includes('待修') || s.includes('異常') || s.includes('補')) return 'issue';
    if (s.includes('未施')) return 'none';
    return 'done';
  }

  function getWorkStatusBadge(status) {
    switch (status) {
      case 'partial':
        return { text: '🟡 跳戶/部分', cls: 'bg-[#FFD700]/20 border-[#FFD700]/55 text-[#fde047]' };
      case 'issue':
        return { text: '🔴 缺料/待修', cls: 'bg-[#FF5252]/20 border-[#FF5252]/55 text-[#fca5a5]' };
      case 'exempt':
        return { text: '⬛ 不必施作', cls: 'bg-zinc-900 border-zinc-600 text-zinc-300' };
      case 'none':
        return { text: '⬜ 未施作', cls: 'bg-slate-800 border-slate-600 text-slate-300' };
      case 'done':
      default:
        return { text: '🟢 已完工', cls: 'bg-[#00FF00]/15 border-emerald-400/50 text-[#4ade80]' };
    }
  }

  function formatFloorCompact(floors, siteFloors) {
    if (global.ReportCard && typeof global.ReportCard.formatCompactFloors === 'function') {
      return global.ReportCard.formatCompactFloors(floors, siteFloors);
    }
    const unique = [...new Set((floors || []).map(f => String(f ?? '').trim()).filter(Boolean))];
    return unique.map(f => (/^\d+$/.test(f) ? `${f}F` : f)).join('、');
  }

  /**
   * 將後端回傳的原始明細列（支援扁平列或預分組物件）正規化並嚴格剔除「已駁回／已退回」
   */
  function normalizeRawRows(rawList) {
    if (!Array.isArray(rawList)) return [];
    const normalized = [];

    rawList.forEach(item => {
      if (!item || typeof item !== 'object') return;
      const reviewRaw = item.reviewStatus ?? item.auditStatus ?? item.approvalStatus ?? item.review ?? '';
      const reviewState = normalizeReviewState(reviewRaw);
      if (reviewState === 'rejected') return; // 嚴格排除已駁回／已退回

      const timestamp = String(item.timestamp || item.submittedAt || item.createdAt || '').trim();
      const workDate = String(item.workDate || item.date || '').trim();
      const reporter = String(item.reporter || item.worker || item.filledBy || '未署名').trim() || '未署名';
      const siteName = String(item.siteName || item.site || '').trim();
      const building = String(item.building || item.bldg || '').trim();
      const status = normalizeWorkStatus(item.status ?? item.workStatus ?? 'done');
      const note = String(item.note || item.remark || '').trim();
      const photoUrl = String(item.photoUrl || item.photo || '').trim();
      const dt = parseRecordDateTime(timestamp, workDate);

      let floorsArr = [];
      if (Array.isArray(item.floors)) {
        floorsArr = item.floors.map(f => String(f ?? '').trim()).filter(Boolean);
      } else if (typeof item.floors === 'string' && item.floors.trim() !== '') {
        floorsArr = item.floors.split(/[、,，]+/).map(f => f.trim()).filter(Boolean);
      } else if (item.floor !== undefined && item.floor !== null && String(item.floor).trim() !== '') {
        floorsArr = String(item.floor).split(/[、,，]+/).map(f => f.trim()).filter(Boolean);
      }

      let tasksArr = [];
      if (Array.isArray(item.tasks)) {
        tasksArr = item.tasks.map(t => String(t ?? '').trim()).filter(Boolean);
      } else if (typeof item.tasks === 'string' && item.tasks.trim() !== '') {
        tasksArr = item.tasks.split(/[、,，]+/).map(t => t.trim()).filter(Boolean);
      } else if (item.task !== undefined && item.task !== null && String(item.task).trim() !== '') {
        tasksArr = [String(item.task).trim()];
      }

      const safeFloors = floorsArr.length > 0 ? floorsArr : [''];
      const safeTasks = tasksArr.length > 0 ? tasksArr : [''];

      safeTasks.forEach(tName => {
        safeFloors.forEach(fName => {
          normalized.push({
            timestamp,
            dateIso: dt.dateIso,
            timeHM: dt.timeHM,
            sortMs: dt.sortMs,
            workDate,
            reviewState,
            reporter,
            siteName,
            building,
            floor: fName,
            task: tName,
            status,
            note,
            photoUrl
          });
        });
      });
    });

    return normalized;
  }

  /**
   * 依（時間戳記／日期 + 回報人 + 案場 + 棟別 + 審核狀態）分組為卡片，
   * 卡片內同工項同狀態自動合併連續樓層（如 15~11F）
   */
  function groupRecordsToCards(rows, sitesLookup) {
    const cardMap = new Map();
    const cards = [];

    rows.forEach(r => {
      const groupTimeKey = r.timestamp || `${r.dateIso}_${r.workDate}`;
      const cardKey = `${groupTimeKey}||${r.reporter}||${r.siteName}||${r.building}||${r.reviewState}`;
      if (!cardMap.has(cardKey)) {
        const card = {
          cardKey,
          timestamp: r.timestamp,
          dateIso: r.dateIso,
          timeHM: r.timeHM,
          sortMs: r.sortMs,
          workDate: r.workDate,
          reviewState: r.reviewState,
          reporter: r.reporter,
          siteName: r.siteName || '未命名案場',
          building: r.building || '',
          taskEntryMap: new Map(),
          taskEntries: [],
          notes: [],
          photoUrls: [],
          rawFloors: []
        };
        cardMap.set(cardKey, card);
        cards.push(card);
      }

      const card = cardMap.get(cardKey);
      if (r.sortMs > card.sortMs) card.sortMs = r.sortMs;
      if (r.photoUrl && !card.photoUrls.includes(r.photoUrl)) {
        card.photoUrls.push(r.photoUrl);
      }
      if (r.note && !card.notes.includes(r.note)) {
        card.notes.push(r.note);
      }
      if (r.floor) {
        card.rawFloors.push(r.floor);
      }

      const entryKey = `${r.task}||${r.status}`;
      if (!card.taskEntryMap.has(entryKey)) {
        const te = { task: r.task || '未指定工項', status: r.status, floors: [] };
        card.taskEntryMap.set(entryKey, te);
        card.taskEntries.push(te);
      }
      const te = card.taskEntryMap.get(entryKey);
      if (r.floor && !te.floors.includes(r.floor)) {
        te.floors.push(r.floor);
      }
    });

    const lookupArr = Array.isArray(sitesLookup) ? sitesLookup : [];
    cards.forEach(card => {
      const siteObj = lookupArr.find(s => s && s.name === card.siteName);
      const siteFloors = siteObj?.floors || null;
      card.taskEntries.forEach(te => {
        te.floorSummary = formatFloorCompact(te.floors, siteFloors);
      });
      card.noteText = card.notes.join('；');
      card.searchBlob = [
        card.siteName,
        card.building,
        card.reporter,
        card.workDate,
        card.dateIso,
        card.noteText,
        card.reviewState === 'pending' ? '待審核' : '已核准 已審核',
        ...card.taskEntries.map(te => `${te.task} ${te.floorSummary} ${te.floors.join(' ')} ${getWorkStatusBadge(te.status).text}`)
      ].join(' ').toLowerCase();
      delete card.taskEntryMap;
    });

    cards.sort((a, b) => {
      if (b.dateIso !== a.dateIso) return b.dateIso.localeCompare(a.dateIso);
      if (b.sortMs !== a.sortMs) return b.sortMs - a.sortMs;
      return a.siteName.localeCompare(b.siteName);
    });

    return cards;
  }

  /**
   * 建立一個獨立的「回報紀錄總表」控制器（可掛載於 Modal 內或獨立分頁中）
   */
  function createController(options) {
    const mountId = options.mountId;
    const getGasUrl = options.getGasUrl;
    const getSites = options.getSites || (() => []);
    const notify = options.notify || (() => {});
    const stickyTopClass = options.stickyTopClass || 'top-0';
    const uid = `rh_${Math.random().toString(36).slice(2, 8)}`;

    const state = {
      recentLoaded: false,
      recentRows: [],
      recentHasMore: false,
      allLoaded: false,
      allRows: [],
      siteCache: new Map(), // siteName -> normalizedRows[]
      optimisticRows: [],   // 剛於 report.html 送出尚未自後端重新拉取之待審核紀錄
      loading: false,
      loadingText: '',
      errorMsg: '',
      // 篩選條件
      siteFilter: '',       // '' = 全部工地
      quickRange: 'all',    // 'all' | 'today' | 'yesterday' | '7d' | 'custom'
      specificDate: '',     // YYYY-MM-DD
      keyword: ''
    };

    let fetchSeq = 0;

    function getMountEl() {
      return document.getElementById(mountId);
    }

    function ensureShellRendered() {
      const mount = getMountEl();
      if (!mount || mount.dataset.rhBound === uid) return;
      mount.dataset.rhBound = uid;

      mount.innerHTML = `
        <div class="flex flex-col min-h-0">
          <!-- 頂部凍結篩選列 -->
          <div class="sticky ${stickyTopClass} z-20 bg-slate-900/95 backdrop-blur border-b border-slate-800 px-3 py-2.5 space-y-2">
            <!-- 第一列：工地篩選下拉 + 重整按鈕 -->
            <div class="flex items-center gap-2">
              <select id="${uid}_siteSelect"
                class="flex-1 min-w-0 px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 focus:border-sky-400 focus:outline-none text-xs sm:text-sm font-bold text-white">
                <option value="">全部工地（預設近30天）</option>
              </select>
              <button type="button" id="${uid}_btnRefresh" title="重新載入紀錄"
                class="shrink-0 px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 active:scale-95 transition border border-slate-700 text-xs font-bold text-slate-200 flex items-center gap-1">
                <span>🔄</span><span class="hidden sm:inline">重整</span>
              </button>
            </div>

            <!-- 第二列：快捷時間膠囊（全部 / 今天 / 昨天 / 近 7 天） -->
            <div id="${uid}_quickBar" class="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
              <button type="button" data-qrange="all" class="rh-qbtn px-3 py-1.5 rounded-lg text-xs font-bold border whitespace-nowrap transition">全部</button>
              <button type="button" data-qrange="today" class="rh-qbtn px-3 py-1.5 rounded-lg text-xs font-bold border whitespace-nowrap transition">今天</button>
              <button type="button" data-qrange="yesterday" class="rh-qbtn px-3 py-1.5 rounded-lg text-xs font-bold border whitespace-nowrap transition">昨天</button>
              <button type="button" data-qrange="7d" class="rh-qbtn px-3 py-1.5 rounded-lg text-xs font-bold border whitespace-nowrap transition">近 7 天</button>
            </div>

            <!-- 第三列：指定日期選擇器（附清除鈕）＋ 關鍵字搜尋框 -->
            <div class="grid grid-cols-1 sm:grid-cols-12 gap-2">
              <div class="sm:col-span-5 flex items-center gap-1.5">
                <input type="date" id="${uid}_dateInput"
                  class="flex-1 min-w-0 px-2.5 py-1.5 rounded-xl bg-slate-950 border border-slate-700 focus:border-sky-400 focus:outline-none text-xs font-semibold text-white" />
                <button type="button" id="${uid}_btnClearDate"
                  class="hidden shrink-0 px-2.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11px] font-bold text-slate-300">
                  清除日期
                </button>
              </div>
              <div class="sm:col-span-7 relative flex items-center">
                <span class="absolute left-2.5 text-slate-500 text-xs pointer-events-none">🔍</span>
                <input type="search" id="${uid}_searchInput" placeholder="搜尋回報人、工項、樓層或備註..."
                  class="w-full pl-8 pr-3 py-1.5 rounded-xl bg-slate-950 border border-slate-700 focus:border-sky-400 focus:outline-none text-xs text-white placeholder-slate-500" />
              </div>
            </div>

            <!-- 精簡狀態與統計摘要列 -->
            <div id="${uid}_metaBar" class="flex items-center justify-between gap-2 text-[11px] text-slate-400 pt-0.5">
              <span>載入中...</span>
              <span></span>
            </div>
          </div>

          <!-- 時間軸卡片列表區 -->
          <div id="${uid}_listWrap" class="p-3 sm:p-4 space-y-4">
            <!-- 動態渲染日期群組與回報卡片 -->
          </div>
        </div>
      `;

      const siteSelect = document.getElementById(`${uid}_siteSelect`);
      const btnRefresh = document.getElementById(`${uid}_btnRefresh`);
      const quickBar = document.getElementById(`${uid}_quickBar`);
      const dateInput = document.getElementById(`${uid}_dateInput`);
      const btnClearDate = document.getElementById(`${uid}_btnClearDate`);
      const searchInput = document.getElementById(`${uid}_searchInput`);

      siteSelect.addEventListener('change', () => {
        state.siteFilter = siteSelect.value;
        handleSiteFilterChanged();
      });

      btnRefresh.addEventListener('click', () => {
        refreshCurrentScope(true);
      });

      quickBar.addEventListener('click', e => {
        const btn = e.target.closest('[data-qrange]');
        if (!btn) return;
        state.quickRange = btn.dataset.qrange;
        state.specificDate = '';
        dateInput.value = '';
        btnClearDate.classList.add('hidden');
        renderControlsAndList();
      });

      dateInput.addEventListener('change', () => {
        const picked = String(dateInput.value || '').trim();
        state.specificDate = picked;
        if (picked) {
          state.quickRange = 'custom';
          btnClearDate.classList.remove('hidden');
          handleSpecificDateChanged(picked);
        } else {
          state.quickRange = 'all';
          btnClearDate.classList.add('hidden');
          renderControlsAndList();
        }
      });

      btnClearDate.addEventListener('click', () => {
        state.specificDate = '';
        state.quickRange = 'all';
        dateInput.value = '';
        btnClearDate.classList.add('hidden');
        renderControlsAndList();
      });

      searchInput.addEventListener('input', () => {
        state.keyword = searchInput.value.trim();
        renderControlsAndList();
      });
    }

    async function fetchFromGas(paramsObj, labelText) {
      const gasUrl = typeof getGasUrl === 'function' ? getGasUrl() : '';
      if (!gasUrl) {
        state.errorMsg = '尚未設定 Google Apps Script 連線網址';
        state.loading = false;
        renderControlsAndList();
        return null;
      }

      const mySeq = ++fetchSeq;
      state.loading = true;
      state.loadingText = labelText || '載入回報紀錄中...';
      state.errorMsg = '';
      renderControlsAndList();

      const qs = new URLSearchParams({ action: 'getApprovedReports', ...paramsObj });
      const url = `${gasUrl}?${qs.toString()}`;

      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 15000);
        const res = await fetch(url, { signal: controller.signal });
        clearTimeout(timer);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const rawText = await res.text();
        let json;
        try {
          json = JSON.parse(rawText);
        } catch (_) {
          throw new Error('後端未回傳有效 JSON，請確認 Apps Script 已部署 action=getApprovedReports');
        }
        if (json.status && json.status !== 'ok') {
          throw new Error(json.message || '讀取回報紀錄失敗');
        }
        if (mySeq !== fetchSeq) return null; // 已有更新的請求取代

        const rawList = json.reports || json.records || json.items || json.data || [];
        const rows = normalizeRawRows(rawList);
        const hasMore = json.hasMore === undefined
          ? (paramsObj.mode === 'recent')
          : Boolean(json.hasMore);

        state.loading = false;
        state.errorMsg = '';
        return { rows, hasMore, rawJson: json };
      } catch (err) {
        if (mySeq !== fetchSeq) return null;
        console.error('ReportHistory fetch error:', err);
        state.loading = false;
        state.errorMsg = err?.name === 'AbortError'
          ? '載入逾時，請稍後點擊「重整」再試'
          : (err?.message || '無法載入回報紀錄，請檢查網路連線');
        renderControlsAndList();
        return null;
      }
    }

    async function loadRecent(force = false) {
      if (!force && (state.recentLoaded || state.allLoaded)) {
        renderControlsAndList();
        return;
      }
      const result = await fetchFromGas({ mode: 'recent' }, '極速載入近 30 天回報紀錄...');
      if (!result) return;
      state.recentLoaded = true;
      state.recentRows = result.rows;
      state.recentHasMore = result.hasMore;
      // 成功拉回後清理已被雲端包含的樂觀暫存
      pruneSyncedOptimisticRows(result.rows);
      renderControlsAndList();
    }

    async function loadAllHistory(force = false) {
      if (!force && state.allLoaded) {
        renderControlsAndList();
        return;
      }
      const result = await fetchFromGas({ mode: 'all' }, '正在載入全部歷史回報紀錄...');
      if (!result) return;
      state.allLoaded = true;
      state.allRows = result.rows;
      state.recentLoaded = true;
      state.recentHasMore = false;
      pruneSyncedOptimisticRows(result.rows);
      renderControlsAndList();
    }

    async function loadSiteHistory(siteName, force = false) {
      if (!siteName) return loadRecent(force);
      if (!force && (state.allLoaded || state.siteCache.has(siteName))) {
        renderControlsAndList();
        return;
      }
      const result = await fetchFromGas({ siteName }, `正在載入「${siteName}」全部歷史紀錄...`);
      if (!result) return;
      state.siteCache.set(siteName, result.rows);
      pruneSyncedOptimisticRows(result.rows);
      renderControlsAndList();
    }

    function pruneSyncedOptimisticRows(cloudRows) {
      if (state.optimisticRows.length === 0 || !Array.isArray(cloudRows) || cloudRows.length === 0) return;
      const cloudSigs = new Set(cloudRows.map(r => `${r.siteName}|${r.building}|${r.floor}|${r.task}|${r.reporter}|${r.workDate}`));
      state.optimisticRows = state.optimisticRows.filter(
        r => !cloudSigs.has(`${r.siteName}|${r.building}|${r.floor}|${r.task}|${r.reporter}|${r.workDate}`)
      );
    }

    function handleSiteFilterChanged() {
      const targetSite = state.siteFilter;
      if (targetSite) {
        // 情境 1：選取特定工地 → 自動抓取該工地全部歷史回報
        loadSiteHistory(targetSite, false);
      } else if (state.specificDate && isDateOlderThanRecentWindow(state.specificDate) && !state.allLoaded) {
        loadAllHistory(false);
      } else {
        loadRecent(false);
      }
    }

    function handleSpecificDateChanged(isoDate) {
      // 情境 2：日期選擇器挑選早於 30 天前的日期 → 自動請求 mode=all（除非已載入指定工地全部歷史或已載入全部）
      const coveredBySite = Boolean(state.siteFilter && state.siteCache.has(state.siteFilter));
      if (isDateOlderThanRecentWindow(isoDate) && !state.allLoaded && !coveredBySite) {
        loadAllHistory(false);
        return;
      }
      renderControlsAndList();
    }

    async function refreshCurrentScope(showSuccessToast = false) {
      if (state.allLoaded) {
        await loadAllHistory(true);
      } else if (state.siteFilter) {
        await loadSiteHistory(state.siteFilter, true);
      } else {
        await loadRecent(true);
      }
      if (showSuccessToast && !state.errorMsg) {
        notify('✅ 已更新最新回報紀錄');
      }
    }

    function getActiveBaseRows() {
      let base;
      if (state.allLoaded) {
        base = state.allRows;
      } else if (state.siteFilter && state.siteCache.has(state.siteFilter)) {
        base = state.siteCache.get(state.siteFilter);
      } else {
        base = state.recentRows;
      }
      if (state.optimisticRows.length === 0) return base;
      const merged = [...state.optimisticRows, ...base];
      return merged;
    }

    function getAllKnownSiteNames() {
      const names = [];
      const seen = new Set();
      const sitesArr = typeof getSites === 'function' ? getSites() : [];
      (sitesArr || []).forEach(s => {
        const n = String(s?.name || '').trim();
        if (n && !seen.has(n)) {
          seen.add(n);
          names.push(n);
        }
      });
      getActiveBaseRows().forEach(r => {
        if (r.siteName && !seen.has(r.siteName)) {
          seen.add(r.siteName);
          names.push(r.siteName);
        }
      });
      return names;
    }

    function filterCards(cards) {
      const todayIso = getTodayIso();
      const yesterdayIso = getOffsetIso(-1);
      const sevenDaysAgoIso = getOffsetIso(-6);
      const kwTokens = state.keyword
        ? state.keyword.toLowerCase().split(/\s+/).filter(Boolean)
        : [];

      return cards.filter(card => {
        if (state.siteFilter && card.siteName !== state.siteFilter) return false;

        if (state.specificDate) {
          if (card.dateIso !== state.specificDate) return false;
        } else if (state.quickRange === 'today') {
          if (card.dateIso !== todayIso) return false;
        } else if (state.quickRange === 'yesterday') {
          if (card.dateIso !== yesterdayIso) return false;
        } else if (state.quickRange === '7d') {
          if (card.dateIso < sevenDaysAgoIso) return false;
        }

        if (kwTokens.length > 0) {
          if (!kwTokens.every(tok => card.searchBlob.includes(tok))) return false;
        }
        return true;
      });
    }

    function renderSiteSelectOptions() {
      const selectEl = document.getElementById(`${uid}_siteSelect`);
      if (!selectEl) return;
      const allSiteNames = getAllKnownSiteNames();
      const defaultLabel = state.allLoaded ? '全部工地（已載入全部歷史）' : '全部工地（預設近30天）';
      const optsHtml = [
        `<option value="">${escapeHtml(defaultLabel)}</option>`,
        ...allSiteNames.map(n => `<option value="${escapeHtml(n)}">${escapeHtml(n)}</option>`)
      ].join('');
      selectEl.innerHTML = optsHtml;
      selectEl.value = state.siteFilter;
    }

    function renderQuickRangeButtons() {
      const bar = document.getElementById(`${uid}_quickBar`);
      if (!bar) return;
      bar.querySelectorAll('[data-qrange]').forEach(btn => {
        const active = !state.specificDate && btn.dataset.qrange === state.quickRange;
        btn.className = `rh-qbtn px-3 py-1.5 rounded-lg text-xs font-bold border whitespace-nowrap transition ${
          active
            ? 'bg-sky-500 border-sky-300 text-slate-950 shadow-sm'
            : 'bg-slate-800/90 border-slate-700 text-slate-300 hover:bg-slate-700'
        }`;
      });
    }

    function renderControlsAndList() {
      ensureShellRendered();
      renderSiteSelectOptions();
      renderQuickRangeButtons();

      const metaBar = document.getElementById(`${uid}_metaBar`);
      const listWrap = document.getElementById(`${uid}_listWrap`);
      if (!listWrap) return;

      const sitesLookup = typeof getSites === 'function' ? getSites() : [];
      const baseRows = getActiveBaseRows();
      const allCards = groupRecordsToCards(baseRows, sitesLookup);
      const filteredCards = filterCards(allCards);

      const approvedCount = filteredCards.filter(c => c.reviewState === 'approved').length;
      const pendingCount = filteredCards.filter(c => c.reviewState === 'pending').length;

      const scopeLabel = state.allLoaded
        ? '範圍：全部歷史'
        : (state.siteFilter && state.siteCache.has(state.siteFilter)
          ? `範圍：${state.siteFilter} 全部歷史`
          : '範圍：近 30 天');

      if (metaBar) {
        if (state.loading) {
          metaBar.innerHTML = `
            <span class="text-sky-300 font-semibold">⏳ ${escapeHtml(state.loadingText)}</span>
            <span>${escapeHtml(scopeLabel)}</span>
          `;
        } else {
          metaBar.innerHTML = `
            <span>共 <strong class="text-white">${filteredCards.length}</strong> 筆回報（🟢 已核准 ${approvedCount}・🟡 待審核 ${pendingCount}）</span>
            <span class="shrink-0">${escapeHtml(scopeLabel)}</span>
          `;
        }
      }

      if (state.loading && baseRows.length === 0) {
        listWrap.innerHTML = `
          <div class="py-14 flex flex-col items-center justify-center gap-3 text-center">
            <div class="w-9 h-9 rounded-full border-4 border-slate-700 border-t-sky-400 spin-loader"></div>
            <div class="text-xs font-bold text-sky-300">${escapeHtml(state.loadingText || '載入回報紀錄中...')}</div>
          </div>
        `;
        return;
      }

      if (state.errorMsg && baseRows.length === 0) {
        listWrap.innerHTML = `
          <div class="rounded-2xl bg-red-500/10 border border-red-500/40 p-6 text-center space-y-3">
            <div class="text-2xl">⚠️</div>
            <div class="text-xs sm:text-sm font-bold text-red-200">${escapeHtml(state.errorMsg)}</div>
            <button type="button" id="${uid}_btnErrRetry"
              class="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-bold text-white">
              🔄 重新載入
            </button>
          </div>
        `;
        const retryBtn = document.getElementById(`${uid}_btnErrRetry`);
        if (retryBtn) retryBtn.addEventListener('click', () => refreshCurrentScope(false));
        return;
      }

      const showLoadMoreBtn = Boolean(
        !state.allLoaded &&
        !(state.siteFilter && state.siteCache.has(state.siteFilter)) &&
        state.recentHasMore
      );

      if (filteredCards.length === 0) {
        listWrap.innerHTML = `
          <div class="py-12 px-4 text-center rounded-2xl border border-dashed border-slate-700 bg-slate-950/60 space-y-2">
            <div class="text-3xl">📜</div>
            <div class="text-sm font-bold text-slate-200">目前篩選條件下沒有符合的回報紀錄</div>
            <div class="text-xs text-slate-400">可切換工地、調整日期範圍或清除關鍵字條件</div>
            ${showLoadMoreBtn ? `
              <div class="pt-2">
                <button type="button" id="${uid}_btnLoadMoreEmpty"
                  class="px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-500 text-xs font-extrabold text-white shadow">
                  📂 載入更早紀錄（超過 30 天前）
                </button>
              </div>
            ` : ''}
          </div>
        `;
        const btnEmpty = document.getElementById(`${uid}_btnLoadMoreEmpty`);
        if (btnEmpty) btnEmpty.addEventListener('click', () => loadAllHistory(false));
        return;
      }

      // 依日期分組（由新到舊）
      const dayGroups = [];
      const dayMap = new Map();
      filteredCards.forEach(card => {
        if (!dayMap.has(card.dateIso)) {
          const dg = { dateIso: card.dateIso, cards: [] };
          dayMap.set(card.dateIso, dg);
          dayGroups.push(dg);
        }
        dayMap.get(card.dateIso).cards.push(card);
      });

      const timelineHtml = dayGroups.map(dg => {
        const cardsHtml = dg.cards.map(card => {
          const isPending = card.reviewState === 'pending';
          const reviewBadgeHtml = isPending
            ? '<span class="px-2 py-0.5 rounded-full bg-amber-500/20 border border-amber-400/60 text-amber-300 text-[11px] font-extrabold whitespace-nowrap">🟡 待審核</span>'
            : '<span class="px-2 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-400/60 text-emerald-300 text-[11px] font-extrabold whitespace-nowrap">🟢 已核准</span>';

          const taskRowsHtml = card.taskEntries.map(te => {
            const stInfo = getWorkStatusBadge(te.status);
            return `
              <div class="flex flex-wrap items-center justify-between gap-1.5 py-1.5 border-b border-slate-800/70 last:border-b-0">
                <span class="text-xs sm:text-sm font-extrabold text-white leading-snug">${escapeHtml(te.task)}</span>
                <div class="flex items-center gap-1.5 shrink-0 flex-wrap justify-end">
                  <span class="px-2 py-0.5 rounded-md border text-[11px] font-bold leading-tight ${stInfo.cls}">${stInfo.text}</span>
                  ${te.floorSummary ? `<span class="px-2 py-0.5 rounded-md bg-slate-800 border border-slate-700 font-mono text-[11px] font-extrabold text-sky-200 leading-tight">${escapeHtml(te.floorSummary)}</span>` : ''}
                </div>
              </div>
            `;
          }).join('');

          const photoHtml = card.photoUrls.length > 0
            ? card.photoUrls.map((url, idx) => `
                <a href="${escapeHtml(url)}" target="_blank" rel="noopener"
                  class="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/40 text-sky-300 text-[11px] font-bold">
                  <span>📷</span><span>照片${card.photoUrls.length > 1 ? ` #${idx + 1}` : ''}</span>
                </a>
              `).join('')
            : '';

          const noteHtml = card.noteText
            ? `<div class="mt-2 px-2.5 py-1.5 rounded-lg bg-slate-900/90 border border-slate-800 text-xs text-slate-200 leading-relaxed whitespace-pre-wrap break-words"><span class="text-slate-400 font-semibold">備註：</span>${escapeHtml(card.noteText)}</div>`
            : '';

          return `
            <article class="rounded-2xl bg-slate-950/90 border ${isPending ? 'border-amber-500/40' : 'border-slate-800'} p-3.5 shadow-md">
              <!-- 卡片頂部：案場 + 棟別 + 狀態徽章 + 時間 -->
              <div class="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-800/80">
                <div class="flex items-center gap-1.5 min-w-0 flex-wrap">
                  <span class="px-2 py-0.5 rounded-md bg-slate-800 border border-slate-700 text-xs font-extrabold text-white truncate max-w-[180px]">${escapeHtml(card.siteName)}</span>
                  ${card.building ? `<span class="px-2 py-0.5 rounded-md bg-sky-500/15 border border-sky-400/40 text-xs font-extrabold text-sky-300 shrink-0">${escapeHtml(card.building)}</span>` : ''}
                </div>
                <div class="flex items-center gap-1.5 shrink-0">
                  ${reviewBadgeHtml}
                  ${card.timeHM ? `<span class="font-mono text-[11px] font-semibold text-slate-400">${escapeHtml(card.timeHM)}</span>` : ''}
                </div>
              </div>

              <!-- 工項與彩色施工狀態 + 樓層標籤 -->
              <div class="mt-1">
                ${taskRowsHtml}
              </div>

              <!-- 底部：回報人（+ 施作日期若提供）與照片連結 -->
              <div class="mt-2 pt-2 border-t border-slate-800/70 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
                <div class="flex items-center gap-2 min-w-0 flex-wrap">
                  <span class="font-bold text-slate-200">👷 ${escapeHtml(card.reporter)}</span>
                  ${card.workDate ? `<span class="text-slate-500">施作日期：${escapeHtml(card.workDate)}</span>` : ''}
                </div>
                ${photoHtml ? `<div class="flex items-center gap-1.5 flex-wrap">${photoHtml}</div>` : ''}
              </div>

              <!-- 備註內容（無備註時完全不渲染、不佔空間） -->
              ${noteHtml}
            </article>
          `;
        }).join('');

        return `
          <section class="space-y-2.5">
            <div class="flex items-center gap-2 px-1">
              <span class="w-2.5 h-2.5 rounded-full bg-sky-400 ring-4 ring-sky-400/20 shrink-0"></span>
              <h4 class="text-xs sm:text-sm font-extrabold text-sky-200 tracking-wide">
                ${escapeHtml(formatDateHeader(dg.dateIso))}｜共 ${dg.cards.length} 筆回報
              </h4>
            </div>
            <div class="space-y-2.5 pl-1 border-l-2 border-slate-800 ml-1">
              ${cardsHtml}
            </div>
          </section>
        `;
      }).join('');

      const loadMoreHtml = showLoadMoreBtn
        ? `
          <div class="pt-2 pb-3 flex justify-center">
            <button type="button" id="${uid}_btnLoadMore" ${state.loading ? 'disabled' : ''}
              class="px-5 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 active:scale-[0.98] transition border border-sky-400/50 text-xs sm:text-sm font-extrabold text-sky-200 shadow flex items-center gap-1.5 ${state.loading ? 'opacity-60 cursor-not-allowed' : ''}">
              <span>📂</span><span>${state.loading ? '載入全部歷史中...' : '載入更早紀錄'}</span>
            </button>
          </div>
        `
        : '';

      const inlineErrHtml = state.errorMsg
        ? `<div class="rounded-xl bg-red-500/15 border border-red-500/50 px-3 py-2 text-xs text-red-200 font-semibold">⚠️ ${escapeHtml(state.errorMsg)}</div>`
        : '';

      listWrap.innerHTML = inlineErrHtml + timelineHtml + loadMoreHtml;

      const btnMore = document.getElementById(`${uid}_btnLoadMore`);
      if (btnMore) {
        btnMore.addEventListener('click', () => loadAllHistory(false));
      }
    }

    return {
      open(forceRefresh = false) {
        ensureShellRendered();
        if (forceRefresh) {
          refreshCurrentScope(false);
        } else if (state.siteFilter) {
          loadSiteHistory(state.siteFilter, false);
        } else if (state.allLoaded) {
          renderControlsAndList();
        } else {
          loadRecent(false);
        }
      },
      refresh(showToastFlag = false) {
        ensureShellRendered();
        return refreshCurrentScope(showToastFlag);
      },
      invalidateCache() {
        state.recentLoaded = false;
        state.allLoaded = false;
        state.siteCache.clear();
      },
      /**
       * 工班剛送出回報時即時寫入一筆樂觀「🟡 待審核」紀錄，
       * 讓使用者立刻切到「📜 歷史回報紀錄」分頁時 0 延遲看到該筆回報
       */
      injectPendingSubmission(draftPayload) {
        if (!draftPayload || !Array.isArray(draftPayload.blocks)) return;
        const now = new Date();
        const tsStr = `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())} ${pad2(now.getHours())}:${pad2(now.getMinutes())}:${pad2(now.getSeconds())}`;
        const rawList = draftPayload.blocks.map(b => ({
          timestamp: tsStr,
          reviewStatus: '待審核',
          reporter: draftPayload.reporter || '工班',
          workDate: draftPayload.workDate || '',
          siteName: b.siteName || '',
          building: b.building || '',
          floors: Array.isArray(b.floors) ? b.floors : [],
          tasks: Array.isArray(b.tasks) ? b.tasks : [],
          status: b.status || 'done',
          note: b.note || '',
          photoUrl: ''
        }));
        const injected = normalizeRawRows(rawList);
        state.optimisticRows = [...injected, ...state.optimisticRows];
        state.recentLoaded = false;
        state.allLoaded = false;
        state.siteCache.clear();
      }
    };
  }

  global.ReportHistory = {
    create: createController,
    normalizeRawRows,
    groupRecordsToCards
  };
})(window);
