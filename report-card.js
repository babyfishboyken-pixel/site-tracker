/**
 * report-card.js
 * 共用「工程進度彙整圖卡繪製與原生分享模組」
 * 供 report.html（工班回報預覽／送出）與 index.html（工務審核卡片／核准完成）共用。
 */
(function (global) {
  'use strict';

  const DEFAULT_FLOOR_ORDER = [
    '1', '隔層', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12', '13', '14', '15', 'R'
  ];

  const STATUS_META = {
    done: { label: '已完工', color: '#15803d', bg: '#dcfce7', border: '#86efac' },
    partial: { label: '僅做一半', color: '#b45309', bg: '#fef3c7', border: '#fcd34d' },
    issue: { label: '缺料待修', color: '#dc2626', bg: '#fee2e2', border: '#fca5a5' },
    log: { label: '免追蹤紀錄', color: '#6d28d9', bg: '#ede9fe', border: '#c4b5fd' },
    none: { label: '未施作', color: '#475569', bg: '#f1f5f9', border: '#cbd5e1' }
  };

  function getStatusMeta(status) {
    const key = String(status || 'done').trim().toLowerCase();
    return STATUS_META[key] || STATUS_META.done;
  }

  /**
   * 將樓層陣列由高樓層往低樓層排序，並把連續數字樓層合併為精簡區間（例如 5~2F）
   */
  function formatCompactFloors(floors, siteFloorsOrder) {
    if (!Array.isArray(floors) || floors.length === 0) return '';
    const order = Array.isArray(siteFloorsOrder) && siteFloorsOrder.length > 0
      ? siteFloorsOrder
      : DEFAULT_FLOOR_ORDER;

    const unique = [...new Set(floors.map(f => String(f ?? '').trim()).filter(Boolean))];
    unique.sort((a, b) => {
      const ia = order.indexOf(a);
      const ib = order.indexOf(b);
      if (ia >= 0 && ib >= 0) return ib - ia;
      const na = parseInt(a, 10);
      const nb = parseInt(b, 10);
      if (!isNaN(na) && !isNaN(nb)) return nb - na;
      return b.localeCompare(a);
    });

    const tokens = [];
    let i = 0;
    while (i < unique.length) {
      const cur = unique[i];
      if (!/^\d+$/.test(cur)) {
        tokens.push(cur);
        i++;
        continue;
      }
      const startNum = parseInt(cur, 10);
      let endNum = startNum;
      let j = i + 1;
      while (j < unique.length && /^\d+$/.test(unique[j]) && parseInt(unique[j], 10) === endNum - 1) {
        endNum = parseInt(unique[j], 10);
        j++;
      }
      tokens.push(startNum !== endNum ? `${startNum}~${endNum}F` : `${startNum}F`);
      i = j;
    }
    return tokens.join('、');
  }

  function findSiteFloors(siteName, sitesLookup) {
    if (!Array.isArray(sitesLookup)) return DEFAULT_FLOOR_ORDER;
    const found = sitesLookup.find(s => s && s.name === siteName);
    return Array.isArray(found?.floors) && found.floors.length > 0 ? found.floors : DEFAULT_FLOOR_ORDER;
  }

  /**
   * 將展開後的單筆列陣列（例如待審核或已核准列）自動彙整回精簡區塊：
   * 1) 同案場＋棟別＋工項＋狀態＋備註 → 合併樓層（如 5~2F）
   * 2) 同案場＋棟別＋樓層區間＋狀態＋備註 → 合併工項清單
   */
  function rowsToCardBlocks(rows, sitesLookup) {
    if (!Array.isArray(rows) || rows.length === 0) return [];

    // Pass 1：合併同工項的不同樓層
    const byTaskMap = new Map();
    rows.forEach(r => {
      const siteName = String(r.siteName || '').trim();
      const building = String(r.building || '').trim();
      const task = String(r.task || '').trim();
      const status = String(r.status || 'done').trim();
      const note = String(r.note || '').trim();
      const floor = String(r.floor ?? '').trim();
      const key = [siteName, building, task, status, note].join('||');
      if (!byTaskMap.has(key)) {
        byTaskMap.set(key, { siteName, building, task, status, note, floors: floor ? [floor] : [] });
      } else if (floor) {
        byTaskMap.get(key).floors.push(floor);
      }
    });

    // Pass 2：合併同樓層區間的不同工項
    const bySpanMap = new Map();
    byTaskMap.forEach(item => {
      const siteFloors = findSiteFloors(item.siteName, sitesLookup);
      const floorSummary = formatCompactFloors(item.floors, siteFloors);
      const key = [item.siteName, item.building, floorSummary, item.status, item.note].join('||');
      if (!bySpanMap.has(key)) {
        bySpanMap.set(key, {
          siteName: item.siteName,
          building: item.building,
          floors: [...item.floors],
          floorSummary,
          tasks: item.task ? [item.task] : [],
          status: item.status,
          note: item.note
        });
      } else {
        const existing = bySpanMap.get(key);
        if (item.task && !existing.tasks.includes(item.task)) {
          existing.tasks.push(item.task);
        }
      }
    });

    return Array.from(bySpanMap.values());
  }

  function wrapText(ctx, text, maxWidth) {
    const lines = [];
    let current = '';
    for (const ch of String(text || '')) {
      const test = current + ch;
      if (ctx.measureText(test).width > maxWidth && current) {
        lines.push(current);
        current = ch;
      } else {
        current = test;
      }
    }
    if (current) lines.push(current);
    return lines.length > 0 ? lines : [''];
  }

  function drawRoundedRect(ctx, x, y, w, h, r) {
    const radius = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.arcTo(x + w, y, x + w, y + h, radius);
    ctx.arcTo(x + w, y + h, x, y + h, radius);
    ctx.arcTo(x, y + h, x, y, radius);
    ctx.arcTo(x, y, x + w, y, radius);
    ctx.closePath();
  }

  /**
   * 將出工點名紀錄轉為彙整圖卡專用簡潔字串：
   * - 全員為全天／加班 → 「全員上班」
   * - 只要有人休息或半天 → 僅列出「XX休假、XX半天」，其餘不寫
   * - 無出工紀錄 → 回傳空字串（圖卡隱藏該列）
   */
  function formatAttendanceSummary(input) {
    if (!input) return '';
    if (typeof input === 'string') return input.trim();
    const list = Array.isArray(input)
      ? input
      : (Array.isArray(input.records) ? input.records : []);
    if (list.length === 0) return '';

    const exceptions = [];
    let validCount = 0;
    list.forEach(rec => {
      if (!rec) return;
      const name = String(rec.workerName || rec.name || '').trim();
      if (!name) return;
      validCount++;
      const rawSt = String(rec.status || 'full').trim().toLowerCase();
      if (rawSt === 'off' || rawSt === '休息' || rawSt === '休假' || rawSt === '0') {
        exceptions.push(`${name}休假`);
      } else if (rawSt === 'half' || rawSt === '半天' || rawSt === '0.5') {
        exceptions.push(`${name}半天`);
      }
      // full / 全天 / overtime / 加班 均視為正常上班，不另外列出
    });

    if (validCount === 0) return '';
    return exceptions.length === 0 ? '全員上班' : exceptions.join('、');
  }

  /**
   * 繪製高解析度、白底黑字、手機易讀的工程進度彙整圖卡，回傳 HTMLCanvasElement
   */
  function renderCardCanvas(payload) {
    const {
      title = '工程施工進度彙整單',
      badgeText = '',
      accentColor = '#0f172a',
      siteHeaderBg = '#f1f5f9',
      siteHeaderText = '#0f172a',
      workDate = '',
      reporter = '',
      footerText = '',
      attendanceText = '',
      attendance = null,
      blocks = [],
      sitesLookup = []
    } = payload || {};

    const resolvedAttendanceText = String(attendanceText || '').trim() || formatAttendanceSummary(attendance);

    const width = 1080;
    const padX = 68;
    const contentWidth = width - padX * 2;
    const fontFamily = '"Noto Sans TC", "PingFang TC", "Microsoft JhengHei", sans-serif';

    const measureCanvas = document.createElement('canvas');
    const mCtx = measureCanvas.getContext('2d');

    // 依案場分組維持填寫順序
    const groupedBySite = [];
    const siteMap = new Map();
    blocks.forEach(b => {
      const siteName = String(b.siteName || '未指定案場').trim();
      const siteFloors = findSiteFloors(siteName, sitesLookup);
      const floorSummary = b.floorSummary || formatCompactFloors(b.floors || [], siteFloors);
      const tasks = Array.isArray(b.tasks) ? b.tasks.filter(Boolean) : (b.task ? [b.task] : []);

      if (!siteMap.has(siteName)) {
        const g = { siteName, entries: [] };
        siteMap.set(siteName, g);
        groupedBySite.push(g);
      }
      siteMap.get(siteName).entries.push({
        building: String(b.building || '').trim(),
        floorSummary,
        tasks,
        status: b.status || 'done',
        note: String(b.note || '').trim()
      });
    });

    const drawOps = [];
    let y = 76;

    drawOps.push({ type: 'header', y, title, badgeText, workDate, reporter });
    y += 174;

    if (groupedBySite.length === 0) {
      drawOps.push({ type: 'empty', y, text: '（目前無進度明細）' });
      y += 90;
    } else {
      groupedBySite.forEach(group => {
        drawOps.push({ type: 'siteHeader', y, text: `【${group.siteName}】` });
        y += 72;

        group.entries.forEach(entry => {
          const isMiscLog = entry.status === 'log' || entry.building === '免追蹤' || (entry.tasks.length === 1 && entry.tasks[0] === '零星工作紀錄');
          const statusMeta = getStatusMeta(isMiscLog ? 'log' : entry.status);
          const taskText = entry.tasks.join('、');
          const headline = isMiscLog
            ? '零星工作紀錄'
            : `${entry.building}　${entry.floorSummary}`;

          mCtx.font = `700 34px ${fontFamily}`;
          const taskLines = isMiscLog
            ? wrapText(mCtx, `工作內容：${entry.note || '（未填寫工作內容）'}`, contentWidth - 40)
            : wrapText(mCtx, `工項：${taskText}`, contentWidth - 40);

          let noteLines = [];
          if (!isMiscLog && entry.note) {
            mCtx.font = `500 28px ${fontFamily}`;
            noteLines = wrapText(mCtx, `備註：${entry.note}`, contentWidth - 40);
          }

          drawOps.push({
            type: 'item',
            y,
            headline,
            statusMeta,
            taskLines,
            noteLines
          });

          y += 56; // 棟別樓層 + 狀態標籤列
          y += taskLines.length * 46 + 10;
          if (noteLines.length > 0) {
            y += noteLines.length * 38 + 10;
          }
          y += 26; // 項目分隔間距
        });

        y += 18;
      });
    }

    if (resolvedAttendanceText) {
      mCtx.font = `700 30px ${fontFamily}`;
      const attLines = wrapText(mCtx, `出工紀錄：${resolvedAttendanceText}`, contentWidth - 40);
      const boxH = attLines.length * 42 + 28;
      drawOps.push({
        type: 'attendance',
        y: y + 4,
        boxH,
        lines: attLines
      });
      y += boxH + 26;
    }

    const now = new Date();
    const nowStr = `${now.getFullYear()}/${String(now.getMonth() + 1).padStart(2, '0')}/${String(now.getDate()).padStart(2, '0')} ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    const finalFooter = footerText || `產生時間：${nowStr}　｜　工地施工進度看板`;
    drawOps.push({ type: 'footer', y: y + 12, text: finalFooter });

    const totalHeight = Math.max(y + 108, 480);

    // 正式繪製高對比白底黑字圖卡
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = totalHeight;
    const ctx = canvas.getContext('2d');

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, totalHeight);

    // 頂部識別色條
    ctx.fillStyle = accentColor;
    ctx.fillRect(0, 0, width, 20);

    // 外圍細框
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 3;
    ctx.strokeRect(20, 36, width - 40, totalHeight - 56);

    drawOps.forEach(op => {
      if (op.type === 'header') {
        ctx.fillStyle = '#0f172a';
        ctx.font = `900 46px ${fontFamily}`;
        ctx.fillText(op.title, padX, op.y + 40);

        if (op.badgeText) {
          ctx.font = `800 26px ${fontFamily}`;
          const tw = ctx.measureText(op.badgeText).width;
          const bw = tw + 34;
          const bh = 44;
          const bx = width - padX - bw;
          const by = op.y + 2;
          ctx.fillStyle = accentColor;
          drawRoundedRect(ctx, bx, by, bw, bh, 22);
          ctx.fill();
          ctx.fillStyle = '#ffffff';
          ctx.fillText(op.badgeText, bx + 17, by + 31);
        }

        ctx.fillStyle = '#334155';
        ctx.font = `700 32px ${fontFamily}`;
        const metaParts = [];
        if (op.workDate) metaParts.push(`施作日期：${op.workDate}`);
        if (op.reporter) metaParts.push(`填寫人：${op.reporter}`);
        ctx.fillText(metaParts.join('　　'), padX, op.y + 102);

        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(padX, op.y + 132);
        ctx.lineTo(width - padX, op.y + 132);
        ctx.stroke();
      } else if (op.type === 'empty') {
        ctx.fillStyle = '#64748b';
        ctx.font = `600 32px ${fontFamily}`;
        ctx.fillText(op.text, padX, op.y + 40);
      } else if (op.type === 'siteHeader') {
        ctx.fillStyle = siteHeaderBg;
        drawRoundedRect(ctx, padX, op.y, contentWidth, 56, 12);
        ctx.fill();
        ctx.fillStyle = siteHeaderText;
        ctx.font = `900 36px ${fontFamily}`;
        ctx.fillText(op.text, padX + 18, op.y + 40);
      } else if (op.type === 'item') {
        // 第一列：棟別 + 精簡樓層（左側）與 狀態膠囊（右側）
        ctx.fillStyle = '#0f172a';
        ctx.font = `900 36px ${fontFamily}`;
        ctx.fillText(`• ${op.headline}`, padX + 4, op.y + 36);

        const st = op.statusMeta;
        ctx.font = `800 28px ${fontFamily}`;
        const stTextWidth = ctx.measureText(st.label).width;
        const pillW = stTextWidth + 32;
        const pillH = 42;
        const pillX = width - padX - pillW;
        const pillY = op.y + 4;
        ctx.fillStyle = st.bg;
        ctx.strokeStyle = st.border;
        ctx.lineWidth = 2;
        drawRoundedRect(ctx, pillX, pillY, pillW, pillH, 21);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = st.color;
        ctx.fillText(st.label, pillX + 16, pillY + 30);

        // 第二段：工項文字
        let curY = op.y + 84;
        ctx.fillStyle = '#1e293b';
        ctx.font = `700 34px ${fontFamily}`;
        op.taskLines.forEach(line => {
          ctx.fillText(line, padX + 32, curY);
          curY += 46;
        });

        // 第三段：備註（若有）
        if (op.noteLines && op.noteLines.length > 0) {
          curY += 4;
          ctx.fillStyle = '#475569';
          ctx.font = `500 28px ${fontFamily}`;
          op.noteLines.forEach(line => {
            ctx.fillText(line, padX + 32, curY);
            curY += 38;
          });
        }

        // 虛線分隔
        ctx.strokeStyle = '#e2e8f0';
        ctx.lineWidth = 2;
        ctx.setLineDash([8, 6]);
        ctx.beginPath();
        ctx.moveTo(padX, curY - 12);
        ctx.lineTo(width - padX, curY - 12);
        ctx.stroke();
        ctx.setLineDash([]);
      } else if (op.type === 'attendance') {
        ctx.fillStyle = '#f8fafc';
        ctx.strokeStyle = '#cbd5e1';
        ctx.lineWidth = 2;
        drawRoundedRect(ctx, padX, op.y, contentWidth, op.boxH, 12);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = '#1e293b';
        ctx.font = `700 30px ${fontFamily}`;
        let attY = op.y + 42;
        op.lines.forEach(line => {
          ctx.fillText(line, padX + 20, attY);
          attY += 42;
        });
      } else if (op.type === 'footer') {
        ctx.strokeStyle = '#cbd5e1';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(padX, op.y - 24);
        ctx.lineTo(width - padX, op.y - 24);
        ctx.stroke();

        ctx.fillStyle = '#64748b';
        ctx.font = `500 24px ${fontFamily}`;
        ctx.fillText(op.text, padX, op.y + 14);
      }
    });

    return canvas;
  }

  function renderCardDataUrl(payload) {
    return renderCardCanvas(payload).toDataURL('image/png');
  }

  function canvasToPngBlob(canvas) {
    return new Promise((resolve, reject) => {
      if (!canvas) {
        reject(new Error('找不到圖卡畫布'));
        return;
      }
      if (canvas.toBlob) {
        canvas.toBlob(blob => {
          if (blob) resolve(blob);
          else reject(new Error('轉換圖片 Blob 失敗'));
        }, 'image/png');
      } else {
        try {
          const dataUrl = canvas.toDataURL('image/png');
          const bin = atob(dataUrl.split(',')[1]);
          const arr = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
          resolve(new Blob([arr], { type: 'image/png' }));
        } catch (err) {
          reject(err);
        }
      }
    });
  }

  function resolveCanvas(canvasOrPayload) {
    if (canvasOrPayload instanceof HTMLCanvasElement) return canvasOrPayload;
    return renderCardCanvas(canvasOrPayload);
  }

  /**
   * 透過 Blob URL 觸發標準檔案下載，將圖卡儲存至手機或電腦本機
   */
  async function saveCardToDevice(canvasOrPayload, fileName, notifyFn) {
    const canvas = resolveCanvas(canvasOrPayload);
    const blob = await canvasToPngBlob(canvas);
    const safeName = fileName || '工程進度彙整圖卡.png';
    const blobUrl = URL.createObjectURL(blob);

    const a = document.createElement('a');
    a.href = blobUrl;
    a.download = safeName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);

    setTimeout(() => URL.revokeObjectURL(blobUrl), 2000);
    if (typeof notifyFn === 'function') {
      notifyFn('💾 已儲存彙整圖卡至本機（若手機未自動存入相簿，亦可長按圖片儲存）');
    }
  }

  /**
   * 呼叫手機瀏覽器原生 Web Share API（navigator.share({ files: [file] })）
   * 讓使用者自行選擇任何已安裝的應用程式分享；若瀏覽器不支援則自動提示並改為下載圖片。
   */
  async function shareCardImage(canvasOrPayload, options) {
    const {
      fileName = '工程進度彙整圖卡.png',
      title = '工程施工進度彙整圖卡',
      text = '',
      notifyFn
    } = options || {};

    const canvas = resolveCanvas(canvasOrPayload);
    const blob = await canvasToPngBlob(canvas);
    const file = new File([blob], fileName, { type: 'image/png' });

    const shareData = text ? { files: [file], title, text } : { files: [file], title };

    const canNativeFileShare = Boolean(
      navigator.share &&
      typeof navigator.canShare === 'function' &&
      navigator.canShare({ files: [file] })
    );

    if (canNativeFileShare) {
      try {
        await navigator.share(shareData);
        if (typeof notifyFn === 'function') {
          notifyFn('✅ 已開啟系統分享選單');
        }
        return { shared: true, fallbackDownloaded: false };
      } catch (err) {
        if (err && err.name === 'AbortError') {
          return { shared: false, cancelled: true };
        }
        // 其他錯誤則降級改為下載圖片
      }
    }

    if (typeof notifyFn === 'function') {
      notifyFn('ℹ️ 目前瀏覽器不支援直接檔案分享，已自動切換為儲存至本機');
    }
    await saveCardToDevice(canvas, fileName, null);
    return { shared: false, fallbackDownloaded: true };
  }

  global.ReportCard = {
    formatCompactFloors,
    formatAttendanceSummary,
    rowsToCardBlocks,
    renderCardCanvas,
    renderCardDataUrl,
    canvasToPngBlob,
    saveCardToDevice,
    shareCardImage
  };
})(window);
