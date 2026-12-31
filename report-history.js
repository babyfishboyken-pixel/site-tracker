/**
 * ============================================================================
 * site-tracker 共用模組：回報紀錄總表（report-history.js）
 * 供主總表（index.html）與工班回報頁（report.html）共用：
 *   - 呼叫 GAS GET action=getApprovedReports（mode=recent / mode=all / siteName=...）
 *   - 同時呈現「🟢 已核准」與「🟡 待審核」，嚴格排除「已駁回／已退回」
 *   - 初次開啟以 mode=recent 極速載入近 30 天並記憶體快取
 *   - 三種情境自動觸發完整歷史載入：選特定工地 / 選超過 30 天前日期 / 點擊「載入更早紀錄」
 *   - 深色客製化工地選單 ＋ 放大鏡工地搜尋 Icon（無原生白色 select）
 *   - 單排精簡篩選列：全部 / 本月 / 本週 ＋ 同排右側精巧月曆小 Icon
 *   - 輕量 HTML/CSS 簽認單排版（嚴格依序：樓層 → 項目 → 狀態）＋ 按需 Canvas 補下載 PNG 圖卡
 * ============================================================================
 */
(function (global) {
  'use strict';

  const WEEKDAYS = ['週日', '週一', '週二', '週三', '週四', '週五', '週六'];
  const RECENT_WINDOW_DAYS = 30;

  // 與工班回報頁「再添一筆」同款低飽和柔和循環配色（霧藍灰 / 淡鼠尾草綠 / 淺暖米灰 / 淡薰衣草灰 / 淺霧青）
  // 同一工作日之所有圖卡同色，不同工作日依序切換不同柔和底色與左側微色條
  const DAY_GROUP_THEMES = [
    { bg: '#111a2b', headerBg: '#162238', footerBg: '#0d1524', border: '#263850', accent: '#628bb8', badgeBg: 'rgba(98, 139, 184, 0.2)', badgeBorder: 'rgba(128, 169, 212, 0.5)', badgeText: '#c3dcf5' },
    { bg: '#111f1c', headerBg: '#162925', footerBg: '#0d1916', border: '#24413a', accent: '#5d9986', badgeBg: 'rgba(93, 153, 134, 0.2)', badgeBorder: 'rgba(125, 186, 166, 0.5)', badgeText: '#c1e5d8' },
    { bg: '#1e1b16', headerBg: '#27231c', footerBg: '#16130f', border: '#40382c', accent: '#a89270', badgeBg: 'rgba(168, 146, 112, 0.2)', badgeBorder: 'rgba(196, 174, 140, 0.5)', badgeText: '#e6d8c0' },
    { bg: '#191625', headerBg: '#221d33', footerBg: '#13101d', border: '#373050', accent: '#8c7eb8', badgeBg: 'rgba(140, 126, 184, 0.2)', badgeBorder: 'rgba(168, 154, 212, 0.5)', badgeText: '#d6cef2' },
    { bg: '#101d23', headerBg: '#152730', footerBg: '#0c161b', border: '#223e4a', accent: '#5896a8', badgeBg: 'rgba(88, 150, 168, 0.2)', badgeBorder: 'rgba(120, 182, 200, 0.5)', badgeText: '#bee0eb' }
  ];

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

  function getThisMonthStartIso() {
    const d = new Date();
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-01`;
  }

  function getThisWeekMondayIso() {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    const day = d.getDay(); // 0 = 週日, 1 = 週一, ..., 6 = 週六
    const diffToMon = day === 0 ? -6 : 1 - day;
    d.setDate(d.getDate() + diffToMon);
    return toIsoDate(d);
  }

  function formatShortMD(isoDate) {
    if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return isoDate || '';
    const [, m, day] = isoDate.split('-');
    return `${m}/${day}`;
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
   * 從 timestamp 與 workDate 解析日期與排序權重：
   * - 優先以「施作日期（workDate）」作為主要分組日期（dateIso）與由近到遠排序依據
   * - 支援 YYYY-MM-DD / YYYY/MM/DD（含可選時間）、M/D、M-D、M月D日（跨年自動推算正確年份）
   * - 若該筆未填施作日期，自動退回以送出時間（timestamp）日期為準
   */
  function parseRecordDateTime(rawTimestamp, rawWorkDate) {
    const tsStr = String(rawTimestamp || '').trim();
    const wdStr = String(rawWorkDate || '').trim();

    let tsDateObj = null;
    const tsFullMatch = tsStr.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[T\s]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
    if (tsFullMatch) {
      tsDateObj = new Date(
        Number(tsFullMatch[1]),
        Number(tsFullMatch[2]) - 1,
        Number(tsFullMatch[3]),
        Number(tsFullMatch[4] || 0),
        Number(tsFullMatch[5] || 0),
        Number(tsFullMatch[6] || 0)
      );
    } else if (tsStr) {
      const parsed = new Date(tsStr);
      if (!isNaN(parsed.getTime())) {
        tsDateObj = parsed;
      }
    }

    let workDateObj = null;
    if (wdStr) {
      const wdFull = wdStr.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[T\s]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
      if (wdFull) {
        workDateObj = new Date(
          Number(wdFull[1]),
          Number(wdFull[2]) - 1,
          Number(wdFull[3]),
          Number(wdFull[4] || 0),
          Number(wdFull[5] || 0),
          Number(wdFull[6] || 0)
        );
      } else {
        const mdMatch = wdStr.match(/^(\d{1,2})\s*[-/月]\s*(\d{1,2})\s*日?$/);
        if (mdMatch) {
          const refDate = tsDateObj || new Date();
          const refYear = refDate.getFullYear();
          const m = Number(mdMatch[1]);
          const d = Number(mdMatch[2]);
          let candidate = new Date(refYear, m - 1, d, 0, 0, 0);
          const diffDays = (candidate.getTime() - refDate.getTime()) / (24 * 60 * 60 * 1000);
          if (diffDays > 90) {
            candidate = new Date(refYear - 1, m - 1, d, 0, 0, 0);
          } else if (diffDays < -275) {
            candidate = new Date(refYear + 1, m - 1, d, 0, 0, 0);
          }
          if (!isNaN(candidate.getTime())) {
            workDateObj = candidate;
          }
        } else {
          const parsedWd = new Date(wdStr);
          if (!isNaN(parsedWd.getTime())) {
            workDateObj = parsedWd;
          }
        }
      }
    }

    const primaryObj = workDateObj || tsDateObj;
    if (!primaryObj || isNaN(primaryObj.getTime())) {
      return {
        dateIso: getTodayIso(),
        timeHM: '',
        workSortMs: 0,
        sortMs: 0
      };
    }

    const hasTsTime = Boolean(tsDateObj) && (/(\d{1,2}):(\d{2})/.test(tsStr) || tsStr.includes('T'));
    const workSortMs = workDateObj ? workDateObj.getTime() : primaryObj.getTime();
    const submitSortMs = tsDateObj ? tsDateObj.getTime() : workSortMs;

    return {
      dateIso: toIsoDate(primaryObj),
      timeHM: hasTsTime ? `${pad2(tsDateObj.getHours())}:${pad2(tsDateObj.getMinutes())}` : '',
      workSortMs,
      sortMs: submitSortMs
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
    if (s === 'log' || s.includes('零星') || s.includes('免追蹤')) return 'log';
    if (['done', 'partial', 'issue', 'exempt', 'none'].includes(s)) return s;
    if (s.includes('免') || s.includes('不必')) return 'exempt';
    if (s.includes('部分') || s.includes('跳戶') || s.includes('一半') || s.includes('未完')) return 'partial';
    if (s.includes('缺') || s.includes('待修') || s.includes('異常') || s.includes('補')) return 'issue';
    if (s.includes('未施')) return 'none';
    return 'done';
  }

  function getLightWorkStatusPill(status) {
    switch (status) {
      case 'log':
        return { text: '免追蹤紀錄', cls: 'bg-[#ede9fe] border-[#c4b5fd] text-[#6d28d9]' };
      case 'partial':
        return { text: '跳戶/部分', cls: 'bg-[#fef3c7] border-[#fcd34d] text-[#b45309]' };
      case 'issue':
        return { text: '缺料/待修', cls: 'bg-[#fee2e2] border-[#fca5a5] text-[#dc2626]' };
      case 'exempt':
        return { text: '不必施作', cls: 'bg-[#f4f4f5] border-[#a1a1aa] text-[#3f3f46]' };
      case 'none':
        return { text: '未施作', cls: 'bg-[#f1f5f9] border-[#cbd5e1] text-[#475569]' };
      case 'done':
      default:
        return { text: '已完工', cls: 'bg-[#dcfce7] border-[#86efac] text-[#15803d]' };
    }
  }

  function isMiscLogBlock(blk) {
    if (!blk) return false;
    const st = String(blk.status || '').trim().toLowerCase();
    const bldg = String(blk.building || '').trim();
    const tasks = Array.isArray(blk.tasks) ? blk.tasks : [];
    return st === 'log' || bldg === '免追蹤' || (tasks.length === 1 && tasks[0] === '零星工作紀錄');
  }

  function formatFloorCompact(floors, siteFloors) {
    if (global.ReportCard && typeof global.ReportCard.formatCompactFloors === 'function') {
      return global.ReportCard.formatCompactFloors(floors, siteFloors);
    }
    const unique = [...new Set((floors || []).map(f => String(f ?? '').trim()).filter(Boolean))];
    return unique.map(f => (/^\d+$/.test(f) ? `${f}F` : f)).join('、');
  }

  /**
   * 拆分並正規化「施作日期」與「實際備註文字」，避免備註中重複顯示施作日期或「備註：」前綴
   */
  function parseHistoryWorkDateAndNote(rawWorkDate, rawNote) {
    let workDate = String(rawWorkDate || '').trim();
    let note = String(rawNote || '').trim();

    // 1. 若 workDate 含有「M/D(備註)」格式，拆分日期與括號內實際備註
    const wdParen = workDate.match(/^([^(（]+?)\s*[（(](.+)[）)]$/);
    if (wdParen) {
      workDate = wdParen[1].trim();
      const extracted = wdParen[2].trim();
      if (extracted && !note) {
        note = extracted;
      }
    }

    // 2. 若 note 開頭或單獨包含「施作日期：...」字樣，拆分日期並自備註剔除以免重複顯示
    if (note) {
      const dateInNoteMatch = note.match(/^(?:施作日期|施工日期)\s*[:：]\s*(\d{4}[-/]\d{1,2}[-/]\d{1,2}|\d{1,2}[-/]\d{1,2})(?:\s*[｜|,，；;\s]\s*|\s*$)/);
      if (dateInNoteMatch) {
        if (!workDate) {
          workDate = dateInNoteMatch[1].trim();
        }
        note = note.slice(dateInNoteMatch[0].length).trim();
      }
      // 若 note 仍殘留前導「備註：」前綴則去除，統一由渲染層補上單一「備註：」
      note = note.replace(/^備註\s*[:：]\s*/, '').trim();
    }

    return { workDate, note };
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
      const rawWorkDate = String(item.workDate || item.date || item.work_date || item['施作日期'] || '').trim();
      const rawNote = String(item.note || item.remark || '').trim();
      const { workDate, note } = parseHistoryWorkDateAndNote(rawWorkDate, rawNote);
      const reporter = String(item.reporter || item.worker || item.filledBy || '未署名').trim() || '未署名';
      const siteName = String(item.siteName || item.site || '').trim();
      const building = String(item.building || item.bldg || '').trim();
      const status = normalizeWorkStatus(item.status ?? item.workStatus ?? 'done');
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
      const effectiveStatus = (status === 'log' || building === '免追蹤' || safeTasks.every(t => t === '零星工作紀錄'))
        ? 'log'
        : status;

      safeTasks.forEach(tName => {
        safeFloors.forEach(fName => {
          normalized.push({
            timestamp,
            dateIso: dt.dateIso,
            timeHM: dt.timeHM,
            workSortMs: dt.workSortMs,
            sortMs: dt.sortMs,
            workDate,
            reviewState,
            reporter,
            siteName,
            building,
            floor: fName,
            task: tName,
            status: effectiveStatus,
            note,
            photoUrl
          });
        });
      });
    });

    return normalized;
  }

  /**
   * 依（時間戳記／日期 + 施作日期 + 回報人 + 案場 + 審核狀態）分組為白底正式紀錄單卡片，
   * 卡片內採兩階段彙總：
   *   1) 同「棟別＋工項＋施工狀態」先合併連續樓層區間（如 15~2F、15~11F、9~3F）
   *   2) 再依同「棟別＋樓層區間＋施工狀態」自動將多項工項合併為同一彙總區塊（頓號串接）
   */
  function groupRecordsToCards(rows, sitesLookup) {
    const cardMap = new Map();
    const cards = [];

    rows.forEach(r => {
      const groupTimeKey = r.timestamp || `${r.dateIso}_${r.workDate}`;
      const cardKey = `${groupTimeKey}||${r.workDate}||${r.reporter}||${r.siteName}||${r.reviewState}`;
      if (!cardMap.has(cardKey)) {
        const card = {
          cardKey,
          timestamp: r.timestamp,
          dateIso: r.dateIso,
          timeHM: r.timeHM,
          workSortMs: r.workSortMs,
          sortMs: r.sortMs,
          workDate: r.workDate,
          reviewState: r.reviewState,
          reporter: r.reporter,
          siteName: r.siteName || '未命名案場',
          buildings: [],
          building: r.building || '',
          taskEntryMap: new Map(),
          taskEntries: [],
          mergedBlocks: [],
          notes: [],
          photoUrls: [],
          rawFloors: [],
          rawRows: []
        };
        cardMap.set(cardKey, card);
        cards.push(card);
      }

      const card = cardMap.get(cardKey);
      card.rawRows.push(r);
      if (r.workSortMs > card.workSortMs) card.workSortMs = r.workSortMs;
      if (r.sortMs > card.sortMs) card.sortMs = r.sortMs;
      if (r.building && !card.buildings.includes(r.building)) {
        card.buildings.push(r.building);
        if (!card.building) card.building = r.building;
      }
      if (r.photoUrl && !card.photoUrls.includes(r.photoUrl)) {
        card.photoUrls.push(r.photoUrl);
      }
      if (r.note && !card.notes.includes(r.note)) {
        card.notes.push(r.note);
      }
      if (r.floor) {
        card.rawFloors.push(r.floor);
      }

      // Pass 1：與 report-card.js rowsToCardBlocks 100% 對齊，依「棟別 + 工項 + 施工狀態 + 備註」合併樓層
      const entryKey = `${r.building || ''}||${r.task || ''}||${r.status}||${r.note || ''}`;
      if (!card.taskEntryMap.has(entryKey)) {
        const te = {
          building: r.building || '',
          task: r.task || '未指定工項',
          status: r.status,
          note: r.note || '',
          floors: []
        };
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

      // Pass 2：優先共用 ReportCard.rowsToCardBlocks（確保網頁白底卡片與下載 PNG 彙總與備註 100% 一致）
      if (global.ReportCard && typeof global.ReportCard.rowsToCardBlocks === 'function') {
        card.mergedBlocks = global.ReportCard.rowsToCardBlocks(card.rawRows, lookupArr).map(b => ({
          building: String(b.building || '').trim(),
          floorSummary: String(b.floorSummary || '').trim(),
          floors: Array.isArray(b.floors) ? [...b.floors] : [],
          status: b.status || 'done',
          tasks: Array.isArray(b.tasks) ? [...b.tasks] : [],
          note: String(b.note || '').trim()
        }));
      } else {
        const mergedMap = new Map();
        const mergedBlocks = [];
        card.taskEntries.forEach(te => {
          te.floorSummary = formatFloorCompact(te.floors, siteFloors);
          const mKey = `${te.building}||${te.floorSummary}||${te.status}||${te.note || ''}`;
          if (!mergedMap.has(mKey)) {
            const blk = {
              building: te.building,
              floorSummary: te.floorSummary,
              floors: [...te.floors],
              status: te.status,
              tasks: [],
              note: te.note || ''
            };
            mergedMap.set(mKey, blk);
            mergedBlocks.push(blk);
          }
          const blk = mergedMap.get(mKey);
          if (te.task && !blk.tasks.includes(te.task)) {
            blk.tasks.push(te.task);
          }
        });
        card.mergedBlocks = mergedBlocks;
      }

      card.building = card.buildings.join('、') || card.building;
      card.noteText = card.notes.join('；');
      delete card.taskEntryMap;
    });

    // 依「施作日期（dateIso / workSortMs）」為主由近到遠排序；同施作日期內再依送出時間（sortMs）由新到舊排序
    cards.sort((a, b) => {
      if (b.dateIso !== a.dateIso) return b.dateIso.localeCompare(a.dateIso);
      if (b.workSortMs !== a.workSortMs) return b.workSortMs - a.workSortMs;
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
      siteMenuOpen: false,
      siteSearchTerm: '',
      quickRange: 'all',    // 'all' | 'month' | 'week' | 'custom'
      specificDate: '',     // YYYY-MM-DD
      renderedCards: [],    // 供按需「📥 下載圖卡」點擊對應
      attendanceByDate: {}  // YYYY-MM-DD -> 出工紀錄摘要字串
    };

    function resolveCardAttendanceText(card) {
      if (!card) return '';
      if (card.attendanceText) return String(card.attendanceText).trim();
      const map = state.attendanceByDate || {};
      if (card.dateIso && map[card.dateIso]) return String(map[card.dateIso]).trim();
      return '';
    }

    let fetchSeq = 0;
    let docListenersBound = false;

    function getMountEl() {
      return document.getElementById(mountId);
    }

    function openSiteDropdown(focusSearch = false) {
      state.siteMenuOpen = true;
      renderSitePickerUI();
      if (focusSearch) {
        const input = document.getElementById(`${uid}_siteSearchInput`);
        if (input) {
          setTimeout(() => {
            try { input.focus(); } catch (_) {}
          }, 25);
        }
      }
    }

    function closeSiteDropdown() {
      if (!state.siteMenuOpen) return;
      state.siteMenuOpen = false;
      renderSitePickerUI();
    }

    function ensureShellRendered() {
      const mount = getMountEl();
      if (!mount || mount.dataset.rhBound === uid) return;
      mount.dataset.rhBound = uid;

      mount.innerHTML = `
        <div class="flex flex-col min-h-0">
          <!-- 頂部凍結篩選列（深色客製化工地選單 + 放大鏡搜尋 + 月曆 Icon / 全部・本月・本週 + 重新整理） -->
          <div class="sticky ${stickyTopClass} z-20 bg-slate-900/95 backdrop-blur border-b border-slate-800 px-3 py-2.5 space-y-2">
            <!-- 第一列：深色客製化工地選單 ＋ 放大鏡搜尋 Icon ＋ 月曆小 Icon -->
            <div id="${uid}_sitePickerWrap" class="relative flex items-center gap-1.5">
              <button type="button" id="${uid}_siteTrigger" aria-haspopup="listbox" aria-expanded="false"
                class="flex-1 min-w-0 h-9 px-3 rounded-xl bg-[#0f172a] hover:bg-[#1e293b] border border-slate-700 focus:border-sky-400 focus:outline-none text-xs sm:text-sm font-bold text-white flex items-center justify-between gap-2 transition text-left">
                <span id="${uid}_siteTriggerLabel" class="truncate">全部工地（預設近30天）</span>
                <svg id="${uid}_siteChevron" class="w-4 h-4 text-slate-400 shrink-0 transition-transform duration-150" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                  <polyline points="6 9 12 15 18 9"></polyline>
                </svg>
              </button>

              <!-- 放大鏡搜尋工地 Icon 按鈕 -->
              <button type="button" id="${uid}_btnSiteSearch" title="搜尋工地" aria-label="搜尋工地"
                class="shrink-0 w-9 h-9 rounded-xl bg-[#1e293b] hover:bg-slate-700 active:scale-95 transition border border-slate-700 text-sky-300 flex items-center justify-center">
                <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round">
                  <circle cx="11" cy="11" r="7"></circle>
                  <line x1="21" y1="21" x2="16.65" y2="16.65"></line>
                </svg>
              </button>

              <!-- 月曆小 Icon（選定日期後高亮顯示日期並附 ✕ 清除） -->
              <div class="shrink-0 flex items-center">
                <div id="${uid}_calPill" class="h-9 flex items-center rounded-xl border border-slate-700 bg-[#1e293b] text-slate-200 transition overflow-hidden">
                  <div id="${uid}_calTriggerWrap" title="選擇指定日期"
                    class="relative w-9 h-9 flex items-center justify-center cursor-pointer hover:bg-slate-700/80 transition">
                    <svg class="w-4 h-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                      <rect x="3" y="4" width="18" height="18" rx="2" ry="2"></rect>
                      <line x1="16" y1="2" x2="16" y2="6"></line>
                      <line x1="8" y1="2" x2="8" y2="6"></line>
                      <line x1="3" y1="10" x2="21" y2="10"></line>
                    </svg>
                    <span id="${uid}_calDateText" class="hidden font-mono text-xs font-extrabold whitespace-nowrap"></span>
                    <input type="date" id="${uid}_dateInput" aria-label="選擇指定日期"
                      class="absolute inset-0 w-full h-full opacity-0 cursor-pointer" />
                  </div>
                  <button type="button" id="${uid}_btnClearDate" title="清除指定日期" aria-label="清除指定日期"
                    class="hidden h-9 px-2 text-xs font-extrabold border-l border-sky-400/40 hover:bg-sky-400/20 transition leading-none">
                    ✕
                  </button>
                </div>
              </div>

              <!-- 深色客製化工地選單彈出層 -->
              <div id="${uid}_siteDropdown" role="listbox"
                class="hidden absolute left-0 right-0 top-full mt-1.5 z-40 rounded-2xl bg-[#0f172a] border border-slate-700/90 shadow-2xl overflow-hidden">
                <div class="p-2 border-b border-slate-800 bg-[#1e293b]/80">
                  <div class="relative flex items-center">
                    <svg class="w-3.5 h-3.5 text-slate-400 absolute left-2.5 pointer-events-none" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                      <circle cx="11" cy="11" r="7"></circle>
                      <line x1="21" y1="21" x2="16.65" y2="16.65"></line>
                    </svg>
                    <input type="search" id="${uid}_siteSearchInput" placeholder="輸入關鍵字篩選工地..." autocomplete="off"
                      class="w-full pl-8 pr-7 py-1.5 rounded-xl bg-[#0f172a] border border-slate-700 focus:border-sky-400 focus:outline-none text-xs font-semibold text-white placeholder-slate-500" />
                    <button type="button" id="${uid}_btnClearSiteSearch" aria-label="清除工地搜尋"
                      class="hidden absolute right-1.5 w-5 h-5 rounded-full bg-slate-800 hover:bg-slate-700 text-slate-300 text-[10px] font-bold flex items-center justify-center">✕</button>
                  </div>
                </div>
                <div id="${uid}_siteOptionList" class="max-h-60 overflow-y-auto p-1.5 space-y-1">
                  <!-- 動態選項 -->
                </div>
              </div>
            </div>

            <!-- 第二列：左側「全部 / 本月 / 本週」快捷膠囊 ＋ 右側重新整理按鈕 -->
            <div class="flex items-center justify-between gap-2">
              <div id="${uid}_quickBar" class="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                <button type="button" data-qrange="all" class="rh-qbtn px-3 py-1.5 rounded-lg text-xs font-bold border whitespace-nowrap transition">全部</button>
                <button type="button" data-qrange="month" class="rh-qbtn px-3 py-1.5 rounded-lg text-xs font-bold border whitespace-nowrap transition">本月</button>
                <button type="button" data-qrange="week" class="rh-qbtn px-3 py-1.5 rounded-lg text-xs font-bold border whitespace-nowrap transition">本週</button>
              </div>

              <!-- 重新整理按鈕 -->
              <button type="button" id="${uid}_btnRefresh" title="重新載入紀錄" aria-label="重新載入紀錄"
                class="shrink-0 px-2.5 sm:px-3 py-1.5 rounded-lg bg-slate-800/90 hover:bg-slate-700 active:scale-95 transition border border-slate-700 text-xs font-bold text-slate-200 flex items-center gap-1 whitespace-nowrap">
                <span>🔄</span><span>重整</span>
              </button>
            </div>

            <!-- 精簡狀態與統計摘要列 -->
            <div id="${uid}_metaBar" class="flex items-center justify-between gap-2 text-[11px] text-slate-400 pt-0.5">
              <span>載入中...</span>
              <span></span>
            </div>
          </div>

          <!-- 時間軸簽認單卡片列表區 -->
          <div id="${uid}_listWrap" class="p-3 sm:p-4 space-y-4">
            <!-- 動態渲染日期群組與簽認單卡片 -->
          </div>
        </div>
      `;

      const sitePickerWrap = document.getElementById(`${uid}_sitePickerWrap`);
      const siteTrigger = document.getElementById(`${uid}_siteTrigger`);
      const btnSiteSearch = document.getElementById(`${uid}_btnSiteSearch`);
      const siteSearchInput = document.getElementById(`${uid}_siteSearchInput`);
      const btnClearSiteSearch = document.getElementById(`${uid}_btnClearSiteSearch`);
      const siteOptionList = document.getElementById(`${uid}_siteOptionList`);
      const btnRefresh = document.getElementById(`${uid}_btnRefresh`);
      const quickBar = document.getElementById(`${uid}_quickBar`);
      const dateInput = document.getElementById(`${uid}_dateInput`);
      const btnClearDate = document.getElementById(`${uid}_btnClearDate`);
      const listWrap = document.getElementById(`${uid}_listWrap`);

      siteTrigger.addEventListener('click', () => {
        if (state.siteMenuOpen) {
          closeSiteDropdown();
        } else {
          openSiteDropdown(false);
        }
      });

      btnSiteSearch.addEventListener('click', () => {
        openSiteDropdown(true);
      });

      siteSearchInput.addEventListener('input', () => {
        state.siteSearchTerm = siteSearchInput.value.trim();
        renderSitePickerOptions();
      });

      btnClearSiteSearch.addEventListener('click', () => {
        state.siteSearchTerm = '';
        siteSearchInput.value = '';
        renderSitePickerOptions();
        try { siteSearchInput.focus(); } catch (_) {}
      });

      siteOptionList.addEventListener('click', e => {
        const optBtn = e.target.closest('[data-site-opt]');
        if (!optBtn) return;
        const nextSite = optBtn.dataset.siteOpt;
        state.siteFilter = nextSite;
        state.siteSearchTerm = '';
        siteSearchInput.value = '';
        state.siteMenuOpen = false;
        handleSiteFilterChanged();
      });

      btnRefresh.addEventListener('click', () => {
        closeSiteDropdown();
        refreshCurrentScope(true);
      });

      quickBar.addEventListener('click', e => {
        const btn = e.target.closest('[data-qrange]');
        if (!btn) return;
        state.quickRange = btn.dataset.qrange;
        state.specificDate = '';
        dateInput.value = '';
        renderControlsAndList();
      });

      // 桌機版點擊透明 dateInput 時主動呼叫 showPicker() 確保一點即展開日曆；手機版走原生點選
      dateInput.addEventListener('click', () => {
        if (typeof dateInput.showPicker === 'function') {
          try { dateInput.showPicker(); } catch (_) {}
        }
      });

      dateInput.addEventListener('change', () => {
        const picked = String(dateInput.value || '').trim();
        state.specificDate = picked;
        if (picked) {
          state.quickRange = 'custom';
          handleSpecificDateChanged(picked);
        } else {
          state.quickRange = 'all';
          renderControlsAndList();
        }
      });

      btnClearDate.addEventListener('click', () => {
        state.specificDate = '';
        state.quickRange = 'all';
        dateInput.value = '';
        renderControlsAndList();
      });

      // 事件委派：點擊卡片底部「📥 下載圖卡」才按需繪製 Canvas 並下載 PNG
      listWrap.addEventListener('click', e => {
        const dlBtn = e.target.closest('[data-download-card-idx]');
        if (!dlBtn) return;
        const idx = Number(dlBtn.dataset.downloadCardIdx);
        if (!isNaN(idx)) {
          downloadHistoryCard(idx, dlBtn);
        }
      });

      if (!docListenersBound) {
        docListenersBound = true;
        document.addEventListener('pointerdown', e => {
          if (!state.siteMenuOpen) return;
          if (sitePickerWrap && !sitePickerWrap.contains(e.target)) {
            closeSiteDropdown();
          }
        });
        document.addEventListener('keydown', e => {
          if (e.key === 'Escape' && state.siteMenuOpen) {
            closeSiteDropdown();
          }
        });
      }
    }

    async function downloadHistoryCard(cardIdx, btnEl) {
      const card = state.renderedCards[cardIdx];
      if (!card) return;
      if (!global.ReportCard || typeof global.ReportCard.renderCardCanvas !== 'function') {
        notify('⚠️ 找不到圖卡繪製模組，請重新整理網頁');
        return;
      }

      const origHtml = btnEl ? btnEl.innerHTML : '';
      if (btnEl) {
        btnEl.disabled = true;
        btnEl.innerHTML = '<span>⏳</span><span>產生中...</span>';
      }

      try {
        const sitesLookup = typeof getSites === 'function' ? getSites() : [];
        const blocks = typeof global.ReportCard.rowsToCardBlocks === 'function'
          ? global.ReportCard.rowsToCardBlocks(card.rawRows || [], sitesLookup)
          : (card.mergedBlocks || []).map(blk => ({
              siteName: card.siteName,
              building: blk.building,
              floors: blk.floors || [],
              floorSummary: blk.floorSummary,
              tasks: blk.tasks || [],
              status: blk.status,
              note: blk.note || ''
            }));

        const isPending = card.reviewState === 'pending';
        const isMiscCard = (card.mergedBlocks || []).length > 0 && card.mergedBlocks.every(isMiscLogBlock);
        const workDateLabel = card.workDate || formatShortMD(card.dateIso) || card.dateIso;
        const footerTime = card.timestamp || `${card.dateIso}${card.timeHM ? ' ' + card.timeHM : ''}`;

        const canvas = global.ReportCard.renderCardCanvas({
          title: isMiscCard
            ? (isPending ? '零星工作紀錄單（待確認）' : '零星工作紀錄單')
            : (isPending ? '工程進度待審核紀錄單' : '工程進度正式核准紀錄單'),
          badgeText: isMiscCard
            ? (isPending ? '待確認歸檔' : '已歸檔紀錄')
            : (isPending ? '待審核確認' : '已核准入表'),
          accentColor: isPending ? '#d97706' : (isMiscCard ? '#7c3aed' : '#059669'),
          siteHeaderBg: isMiscCard ? '#f5f3ff' : '#ecfdf5',
          siteHeaderText: isMiscCard ? '#5b21b6' : '#065f46',
          workDate: workDateLabel,
          reporter: card.reporter,
          attendanceText: resolveCardAttendanceText(card),
          footerText: `回報時間：${footerTime}　｜　工地立面進度看板`,
          blocks,
          sitesLookup
        });

        const safeSite = (card.siteName || '工地').replace(/[\\/:*?"<>|\s]+/g, '');
        const safeBldg = isMiscCard ? '' : (card.building || '').replace(/[\\/:*?"<>|\s]+/g, '');
        const safeDate = (card.dateIso || getTodayIso()).replace(/[^0-9-]/g, '');
        const safeReporter = (card.reporter || '工班').replace(/[\\/:*?"<>|\s]+/g, '');
        const prefix = isMiscCard ? '零星紀錄' : (isPending ? '施工回報' : '核准進度');
        const fileName = `${prefix}_${safeDate}_${safeSite}${safeBldg ? '_' + safeBldg : ''}_${safeReporter}.png`;

        await global.ReportCard.saveCardToDevice(canvas, fileName, notify);
      } catch (err) {
        console.error('downloadHistoryCard error:', err);
        notify('❌ 產生圖卡失敗，請稍後再試');
      } finally {
        if (btnEl) {
          btnEl.disabled = false;
          btnEl.innerHTML = origHtml;
        }
      }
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
        if (json.attendanceByDate && typeof json.attendanceByDate === 'object') {
          Object.assign(state.attendanceByDate, json.attendanceByDate);
        }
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
      return [...state.optimisticRows, ...base];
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
      const monthStartIso = getThisMonthStartIso();
      const weekMondayIso = getThisWeekMondayIso();

      return cards.filter(card => {
        if (state.siteFilter && card.siteName !== state.siteFilter) return false;

        if (state.specificDate) {
          if (card.dateIso !== state.specificDate) return false;
        } else if (state.quickRange === 'month') {
          if (card.dateIso < monthStartIso) return false;
        } else if (state.quickRange === 'week') {
          if (card.dateIso < weekMondayIso) return false;
        }

        return true;
      });
    }

    function renderSitePickerOptions() {
      const optionList = document.getElementById(`${uid}_siteOptionList`);
      const btnClearSearch = document.getElementById(`${uid}_btnClearSiteSearch`);
      if (!optionList) return;

      const kw = state.siteSearchTerm.toLowerCase();
      if (btnClearSearch) {
        btnClearSearch.classList.toggle('hidden', !kw);
      }

      const defaultLabel = state.allLoaded ? '全部工地（已載入全部歷史）' : '全部工地（預設近30天）';
      const allSiteNames = getAllKnownSiteNames();
      const filteredSites = kw
        ? allSiteNames.filter(n => n.toLowerCase().includes(kw))
        : allSiteNames;

      const items = [];
      if (!kw || defaultLabel.toLowerCase().includes(kw) || '全部'.includes(kw)) {
        const isSelected = state.siteFilter === '';
        items.push(`
          <button type="button" data-site-opt="" role="option" aria-selected="${isSelected}"
            class="w-full px-3 py-2 rounded-xl text-left text-xs sm:text-sm font-bold flex items-center justify-between gap-2 border transition ${
              isSelected
                ? 'bg-sky-500/20 border-sky-400/70 text-sky-200'
                : 'bg-[#1e293b]/50 hover:bg-[#1e293b] border-transparent text-slate-200'
            }">
            <span class="truncate">${escapeHtml(defaultLabel)}</span>
            ${isSelected ? '<span class="text-sky-400 font-black shrink-0">✓</span>' : ''}
          </button>
        `);
      }

      filteredSites.forEach(siteName => {
        const isSelected = state.siteFilter === siteName;
        items.push(`
          <button type="button" data-site-opt="${escapeHtml(siteName)}" role="option" aria-selected="${isSelected}"
            class="w-full px-3 py-2 rounded-xl text-left text-xs sm:text-sm font-bold flex items-center justify-between gap-2 border transition ${
              isSelected
                ? 'bg-sky-500/20 border-sky-400/70 text-sky-200'
                : 'bg-[#1e293b]/40 hover:bg-[#1e293b] border-transparent text-slate-200'
            }">
            <span class="truncate">${escapeHtml(siteName)}</span>
            ${isSelected ? '<span class="text-sky-400 font-black shrink-0">✓</span>' : ''}
          </button>
        `);
      });

      if (items.length === 0) {
        optionList.innerHTML = `
          <div class="py-5 text-center text-xs text-slate-400">找不到符合「${escapeHtml(state.siteSearchTerm)}」的工地</div>
        `;
      } else {
        optionList.innerHTML = items.join('');
      }
    }

    function renderSitePickerUI() {
      const labelEl = document.getElementById(`${uid}_siteTriggerLabel`);
      const triggerEl = document.getElementById(`${uid}_siteTrigger`);
      const chevronEl = document.getElementById(`${uid}_siteChevron`);
      const dropdownEl = document.getElementById(`${uid}_siteDropdown`);

      const defaultLabel = state.allLoaded ? '全部工地（已載入全部歷史）' : '全部工地（預設近30天）';
      if (labelEl) {
        labelEl.textContent = state.siteFilter || defaultLabel;
      }
      if (triggerEl) {
        triggerEl.setAttribute('aria-expanded', state.siteMenuOpen ? 'true' : 'false');
        triggerEl.classList.toggle('border-sky-400', state.siteMenuOpen);
        triggerEl.classList.toggle('border-slate-700', !state.siteMenuOpen);
      }
      if (chevronEl) {
        chevronEl.style.transform = state.siteMenuOpen ? 'rotate(180deg)' : '';
      }
      if (dropdownEl) {
        dropdownEl.classList.toggle('hidden', !state.siteMenuOpen);
      }
      if (state.siteMenuOpen) {
        renderSitePickerOptions();
      }
    }

    function renderQuickRangeAndCalendar() {
      const bar = document.getElementById(`${uid}_quickBar`);
      if (bar) {
        bar.querySelectorAll('[data-qrange]').forEach(btn => {
          const active = !state.specificDate && btn.dataset.qrange === state.quickRange;
          btn.className = `rh-qbtn px-3 py-1.5 rounded-lg text-xs font-bold border whitespace-nowrap transition ${
            active
              ? 'bg-sky-500 border-sky-300 text-slate-950 shadow-sm'
              : 'bg-slate-800/90 border-slate-700 text-slate-300 hover:bg-slate-700'
          }`;
        });
      }

      const calPill = document.getElementById(`${uid}_calPill`);
      const calTriggerWrap = document.getElementById(`${uid}_calTriggerWrap`);
      const calDateText = document.getElementById(`${uid}_calDateText`);
      const btnClearDate = document.getElementById(`${uid}_btnClearDate`);
      const dateInput = document.getElementById(`${uid}_dateInput`);

      const hasDate = Boolean(state.specificDate);
      if (dateInput && dateInput.value !== state.specificDate) {
        dateInput.value = state.specificDate;
      }
      if (calPill) {
        calPill.className = `h-9 flex items-center rounded-xl border transition overflow-hidden ${
          hasDate
            ? 'bg-sky-500/20 border-sky-400 text-sky-200 shadow-sm'
            : 'bg-[#1e293b] border-slate-700 text-slate-200'
        }`;
      }
      if (calTriggerWrap) {
        calTriggerWrap.className = hasDate
          ? 'relative h-9 flex items-center gap-1 px-2.5 cursor-pointer hover:bg-sky-400/15 transition'
          : 'relative w-9 h-9 flex items-center justify-center cursor-pointer hover:bg-slate-700/80 transition';
      }
      if (calDateText) {
        calDateText.textContent = hasDate ? formatShortMD(state.specificDate) : '';
        calDateText.classList.toggle('hidden', !hasDate);
      }
      if (btnClearDate) {
        btnClearDate.classList.toggle('hidden', !hasDate);
      }
    }

    function renderControlsAndList() {
      ensureShellRendered();
      renderSitePickerUI();
      renderQuickRangeAndCalendar();

      const metaBar = document.getElementById(`${uid}_metaBar`);
      const listWrap = document.getElementById(`${uid}_listWrap`);
      if (!listWrap) return;

      const sitesLookup = typeof getSites === 'function' ? getSites() : [];
      const baseRows = getActiveBaseRows();
      const allCards = groupRecordsToCards(baseRows, sitesLookup);
      const filteredCards = filterCards(allCards);
      state.renderedCards = filteredCards;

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
            <div class="text-xs text-slate-400">可切換工地、調整時間範圍或清除指定日期</div>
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

      // 依日期分組（由新到舊），同時紀錄每張卡片於 state.renderedCards 的平面索引
      const dayGroups = [];
      const dayMap = new Map();
      filteredCards.forEach((card, flatIdx) => {
        if (!dayMap.has(card.dateIso)) {
          const dg = { dateIso: card.dateIso, items: [] };
          dayMap.set(card.dateIso, dg);
          dayGroups.push(dg);
        }
        dayMap.get(card.dateIso).items.push({ card, flatIdx });
      });

      const timelineHtml = dayGroups.map((dg, dayIdx) => {
        const dayTheme = DAY_GROUP_THEMES[dayIdx % DAY_GROUP_THEMES.length];

        const cardsHtml = dg.items.map(({ card, flatIdx }) => {
          const isPending = card.reviewState === 'pending';
          const isMiscCard = (card.mergedBlocks || []).length > 0 && card.mergedBlocks.every(isMiscLogBlock);
          const topBarColor = isPending ? '#d97706' : (isMiscCard ? '#7c3aed' : '#059669');
          const docTitle = isMiscCard
            ? (isPending ? '零星工作紀錄單（待確認）' : '零星工作紀錄單')
            : (isPending ? '工程進度待審核紀錄單' : '工程進度正式核准紀錄單');
          const badgeLabel = isMiscCard
            ? (isPending ? '待確認歸檔' : '已歸檔紀錄')
            : (isPending ? '待審核確認' : '已核准入表');
          const siteBannerBg = isMiscCard ? '#f5f3ff' : '#ecfdf5';
          const siteBannerColor = isMiscCard ? '#5b21b6' : '#065f46';

          const displayWorkDate = card.workDate || formatShortMD(card.dateIso) || card.dateIso;
          const footerTime = card.timestamp || `${card.dateIso}${card.timeHM ? ' ' + card.timeHM : ''}`;

          // 依「棟別 ＋ 樓層 ＋ 施工狀態 ＋ 備註」彙總合併之明細區塊，排版與備註呈現 100% 對齊 report-card.js
          const blocksHtml = (card.mergedBlocks || []).map(blk => {
            const isMiscBlk = isMiscLogBlock(blk);
            const stPill = getLightWorkStatusPill(isMiscBlk ? 'log' : blk.status);
            const blkNote = String(blk.note || '').trim();
            if (isMiscBlk) {
              return `
                <div class="py-2 border-b border-dashed border-slate-200 last:border-b-0">
                  <div class="flex items-center justify-between gap-2">
                    <div class="text-[13px] sm:text-sm font-black text-[#0f172a] leading-tight">
                      • 零星工作紀錄
                    </div>
                    <span class="px-2.5 py-0.5 rounded-full border text-[11px] font-extrabold leading-tight whitespace-nowrap shrink-0 ${stPill.cls}">
                      ${stPill.text}
                    </span>
                  </div>
                  <div class="mt-0.5 pl-3.5 text-xs sm:text-[13px] font-bold text-[#1e293b] leading-snug whitespace-pre-wrap break-words">
                    工作內容：${escapeHtml(blkNote || '（未填寫工作內容）')}
                  </div>
                </div>
              `;
            }
            const headlineText = [blk.building, blk.floorSummary].filter(Boolean).join('　');
            const taskJoined = (blk.tasks || []).join('、');
            return `
              <div class="py-2 border-b border-dashed border-slate-200 last:border-b-0">
                <div class="flex items-center justify-between gap-2">
                  <div class="text-[13px] sm:text-sm font-black text-[#0f172a] leading-tight break-words">
                    • ${escapeHtml(headlineText || '未指定樓層')}
                  </div>
                  <span class="px-2.5 py-0.5 rounded-full border text-[11px] font-extrabold leading-tight whitespace-nowrap shrink-0 ${stPill.cls}">
                    ${stPill.text}
                  </span>
                </div>
                <div class="mt-0.5 pl-3.5 text-xs sm:text-[13px] font-bold text-[#1e293b] leading-snug break-words">
                  工項：${escapeHtml(taskJoined || '未指定工項')}
                </div>
                ${blkNote ? `
                  <div class="mt-0.5 pl-3.5 text-[11px] sm:text-xs font-medium text-[#475569] leading-snug whitespace-pre-wrap break-words">
                    備註：${escapeHtml(blkNote)}
                  </div>
                ` : ''}
              </div>
            `;
          }).join('');

          const photoHtml = card.photoUrls.length > 0
            ? card.photoUrls.map((url, idx) => `
                <a href="${escapeHtml(url)}" target="_blank" rel="noopener"
                  class="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-sky-50 hover:bg-sky-100 border border-sky-200 text-sky-700 text-[11px] font-bold">
                  <span>📷</span><span>照片${card.photoUrls.length > 1 ? ` #${idx + 1}` : ''}</span>
                </a>
              `).join('')
            : '';

          return `
            <article class="rounded-2xl bg-white border border-slate-200 shadow-md overflow-hidden">
              <!-- 1. 頂部 5px 實心狀態色條（已核准 #059669 / 零星紀錄 #7c3aed / 待審核 #d97706） -->
              <div style="height: 5px; background-color: ${topBarColor};"></div>

              <!-- 白底正式紀錄單主體（精簡緊湊內距，對齊匯出圖卡比例） -->
              <div class="px-3.5 py-3 sm:px-4 sm:py-3.5">
                <!-- 2. 單據標題與填寫資訊區 -->
                <div class="flex items-center justify-between gap-2">
                  <h5 class="text-[15px] sm:text-base font-black text-[#0f172a] tracking-tight leading-snug">
                    ${docTitle}
                  </h5>
                  <span style="background-color: ${topBarColor};"
                    class="px-2.5 py-0.5 rounded-full text-[11px] font-extrabold text-white whitespace-nowrap shrink-0">
                    ${badgeLabel}
                  </span>
                </div>

                <div class="mt-1 flex flex-wrap items-center gap-x-4 gap-y-0.5 text-xs sm:text-[13px] font-bold text-[#334155]">
                  <span>施作日期：${escapeHtml(displayWorkDate)}</span>
                  <span>填寫人：${escapeHtml(card.reporter)}</span>
                </div>

                <!-- 深色實線分隔線（1.5px solid #1e293b） -->
                <div class="mt-2" style="border-bottom: 1.5px solid #1e293b;"></div>

                <!-- 3. 案場名稱橫幅（一般進度淺薄荷綠 #ecfdf5 / 零星紀錄淺紫 #f5f3ff） -->
                <div class="mt-2.5 px-2.5 py-1 rounded-lg flex items-center justify-between gap-2" style="background-color: ${siteBannerBg}; color: ${siteBannerColor};">
                  <div class="text-xs sm:text-sm font-black tracking-wide truncate">【${escapeHtml(card.siteName)}】</div>
                  ${isMiscCard ? '<span class="text-[10px] font-extrabold px-1.5 py-0.5 rounded bg-white/80 border border-violet-200 text-violet-700 shrink-0">不計入總表</span>' : ''}
                </div>

                <!-- 4. 依「棟別 ＋ 樓層 ＋ 施工狀態 ＋ 備註」彙總合併之工項明細 -->
                <div class="mt-0.5">
                  ${blocksHtml}
                </div>

                ${(() => {
                  const attText = resolveCardAttendanceText(card);
                  if (!attText) return '';
                  return `<div class="mt-2 px-2.5 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-xs font-bold text-slate-800 leading-relaxed">出工紀錄：${escapeHtml(attText)}</div>`;
                })()}

                <!-- 5. 底部資訊列與淺色系「📥 下載圖卡」按鈕 -->
                <div class="mt-1.5 pt-2 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2">
                  <div class="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-[#64748b] font-medium min-w-0">
                    <span class="font-mono">回報時間：${escapeHtml(footerTime)}</span>
                    ${photoHtml}
                  </div>
                  <button type="button" data-download-card-idx="${flatIdx}"
                    class="shrink-0 px-2.5 py-1 rounded-lg bg-slate-50 hover:bg-slate-100 active:scale-95 transition border border-slate-300 text-[11px] font-extrabold text-slate-700 flex items-center gap-1 shadow-sm">
                    <span>📥</span><span>下載圖卡</span>
                  </button>
                </div>
              </div>
            </article>
          `;
        }).join('');

        return `
          <section class="space-y-2.5">
            <div class="flex items-center gap-2 px-1">
              <span class="w-2.5 h-2.5 rounded-full shrink-0" style="background-color: ${dayTheme.accent}; box-shadow: 0 0 0 4px ${dayTheme.badgeBg};"></span>
              <h4 class="text-xs sm:text-sm font-extrabold tracking-wide" style="color: ${dayTheme.badgeText};">
                ${escapeHtml(formatDateHeader(dg.dateIso))}｜共 ${dg.items.length} 筆回報
              </h4>
            </div>
            <div class="space-y-3 pl-2 border-l-2 ml-1" style="border-color: ${dayTheme.border};">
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
        if (draftPayload.attendance && global.ReportCard && typeof global.ReportCard.formatAttendanceSummary === 'function') {
          const attSummary = global.ReportCard.formatAttendanceSummary(draftPayload.attendance);
          const attDateIso = String(draftPayload.attendance.dateIso || '').trim() || (injected[0]?.dateIso || '');
          if (attSummary && attDateIso) {
            state.attendanceByDate[attDateIso] = attSummary;
          }
        }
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
