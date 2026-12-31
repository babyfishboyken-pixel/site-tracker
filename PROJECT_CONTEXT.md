# site-tracker 專案架構與開發規範（PROJECT_CONTEXT）

> [!CAUTION]
> **最高開發原則（硬性規範）**
> **未經我確認，不得修改既有的 Apps Script API 網址與試算表欄位索引順序。**
> - 不得變更 `localStorage` 中 `facade_gas_url` 的讀取/儲存邏輯，亦不得擅自改寫或覆蓋既有的 Google Apps Script 部署網址（`/exec`）。
> - 不得更動 Google 試算表對應的欄位索引順序、預設工項順序（`DEFAULT_TASKS`）、預設樓層順序（`DEFAULT_FLOORS`）以及既有 API 請求/回應欄位名稱。

---

## 1. 專案目錄與檔案總覽

目前 `site-tracker` 是一個**純前端單頁式 PWA（Progressive Web App）**，無建置工具（無 bundler），直接以原生 HTML / Vanilla JS 搭配 Tailwind CSS CDN 運作：

| 檔案 | 用途說明 |
| :--- | :--- |
| `index.html` | 工務端主看板 SPA（立面色塊看板、可展開具名標籤與三層聯動凍結二維對照矩陣熱力圖、統一分享彈窗含棟別／工項篩選矩陣圖卡與唯讀連結、`?readonly=1` 唯讀檢視模式、圖卡化待審核回報中心、📜 回報紀錄總表檢視視窗） |
| `report.html` | 工班專用極簡回報頁（單一固定入口、頂部「📝 填寫回報｜📌 零星紀錄｜📜 歷史紀錄」三分頁切換；「📝 填寫回報」與「📌 零星紀錄」兩個分頁共用同一個「👷 今日出工點名」區塊，切換分頁即時連動狀態，支援 `加班／全天／半天／休息` 四狀態、預設全員全天、同日覆蓋防重，且送出一般進度或零星紀錄皆自動夾帶寫入 `每日出工紀錄`；「📌 零星紀錄」供填寫不須追蹤進度之工地工作紀錄，僅填地點＋工作內容＋選填照片並記住常用地點 `worker_misc_sites_v1`，由工務過目後僅歸檔至歷史紀錄、絕不寫入立面總表；一般回報含案場連動自選、隱私隔離、免施作工項反灰鎖定、已完工樓層低調「已完」標記與送出前重疊確認彈窗、動態新增工地案場含相似名稱防呆、三欄工項按鈕網格含虛線「＋ 新增施工工項」彈窗與 `worker_custom_sites_tasks_v1` 本機自訂持久化即選、多筆區塊低飽和柔和循環背景色與左側微色條、兩段式預覽圖卡、防連點唯一單號 `submissionId`、20 秒高可靠度送出與 `worker_report_draft` 本機草稿暫存重送） |
| `attendance/index.html`（舊網址 `attendance.html` 自動導向） | 獨立工班出工與月底薪資結算 PWA（獨立子目錄 `attendance/`＋專屬 `attendance/manifest.json`＋獨立 `attendance/sw.js`，徹底避開與 `工地進度` PWA Scope 衝突，支援手機獨立安裝成第 3 顆 App；支援月曆 1～31 號出勤矩陣、點格補登／修改、師傅名冊與手動日薪管理、基本工數 `全天1／加班1／半天0.5／休息0` ＋獨立統計「加班 X 天」、手動填入加班費與扣款、個人白底 PNG 薪資對帳圖卡匯出／LINE 分享與 CSV 匯出） |
| `report-card.js` | 共用進度彙整圖卡繪製（HTML5 Canvas 白底黑字、自動合併連續樓層如 `5~2F`、支援紫色「免追蹤零星工作紀錄單」排版、底部獨立一列顯示「出工紀錄」：`formatAttendanceSummary` 全員全天／加班顯示「全員上班」，有人休假／半天僅列「XX休假、XX半天」，無紀錄自動隱藏）與原生雙軌匯出模組（Web Share API 檔案分享 + Blob 下載） |
| `report-history.js` | 共用「回報紀錄總表」模組（供 `index.html` 與 `report.html` 共用：呼叫 `action=getApprovedReports`、`mode=recent` 近 30 天極速載入與記憶體快取、選工地／選超過 30 天前日期／載入更早紀錄三情境自動拉取完整歷史、深色客製化工地選單＋放大鏡工地搜尋＋月曆小 Icon、全部／本月／本週＋重整鈕、純白底正式紀錄單排版含 5px 狀態色條與淺薄荷綠／淺紫零星紀錄案場橫幅、依「棟別＋樓層＋施工狀態＋備註」自動彙總合併工項、底部同步呈現當日「出工紀錄」列並於按需補下載 PNG 圖卡一致顯示，顯示已核准與待審核並嚴格排除已駁回） |
| `manifest.json` | 工務主看板 PWA 設定檔（青綠／深藍主題、`id` / `start_url` / `scope: "./index.html"`、`icon.svg`） |
| `manifest-report.json` | 工班回報頁獨立 PWA 設定檔（醒目橘色主題 `#ea580c`、`start_url` / `scope: "./report.html"`、`icon-report.svg`，支援手機同時安裝成獨立桌面 App） |
| `attendance/manifest.json`、`attendance/sw.js` | 出工與薪資結算專屬獨立 PWA 設定檔與 Service Worker（`id: "/site-tracker/attendance/"`、`start_url` / `scope: "./"`、快取 `site-attendance-tracker-v1`、`../icon-attendance.svg`） |
| `sw.js` | 主看板 PWA Service Worker（`site-facade-tracker-v41`，僅清理 `site-facade-tracker-*` 舊快取，不干擾 `attendance/sw.js`） |
| `icon.svg` | 主看板 512×512 向量圖示（深藍底色 `#0f172a` 搭配三棟大樓與四色進度色塊） |
| `icon-report.svg` | 工班回報頁 512×512 向量圖示（醒目橘色漸層底色 `#f97316 → #c2410c` 搭配進度記事板） |
| `icon-attendance.svg` | 出工薪資頁 512×512 向量圖示（深藍綠漸層底色 `#0f172a → #064e3b` 搭配出勤日曆勾選圖示） |
| `gas/程式碼.gs`、`gas/imageai.gs` | 本機後端 Google Apps Script 完整基準檔（Single Source of Truth，已列入 `.gitignore` 僅供本機同步管理，絕不推上公開 GitHub） |
| `.gitignore` | 排除 `gas/`、`*.gs` 後端檔案與系統暫存檔，避免金鑰或私人資料推送至公開 GitHub 倉庫 |

---

## 2. 前端立面格子畫面結構

整體採深色高對比工地介面（背景 `#0b1120`、文字 `#f8fafc`、`pb-24`），由上至下分為四大區塊與四個彈窗（Modal）：

### 2.1 頂部固定導覽列（`<header>`，`sticky top-0 z-30`）
1. **品牌與同步狀態列（`#syncStatusBar`）**
   - 標題：`工地立面進度看板`
   - 狀態燈號（`#syncDot`）與文字（`#syncText`），透過 `updateSyncUI(state, text)` 控制四種狀態：
     - `connected`：`#00FF00` 亮綠點（已連線並顯示最後同步時間 `HH:mm`）
     - `syncing`：`bg-sky-400` 搭配 `.syncing` 呼吸動畫（同步或寫入中）
     - `error`：`bg-red-500` 紅點（同步/寫回失敗）
     - `offline`（預設）：`bg-amber-400` 琥珀點（本機離線模式）
2. **右側操作按鈕**
   - `🔄 同步`（`#btnRefresh` → `syncFromCloud()`）
   - `☁️ 雲端同步`（`#btnCloudConfig` → `openCloudModal()`）
   - `⚙️`（系統管理與離線備份 → `openMenuModal()`）
3. **第 1 層精簡膠囊快捷工具列（標題列正下方）**
   - 三顆精簡膠囊按鈕橫向並排，節省垂直空間：
     - `🏗️ 案場管理`（`#btnSiteManage` → 開啟獨立 `#siteManageModal`）
     - `🔔 待審核回報`（`#btnPendingReports` + `#pendingCountBadge` → 開啟 `#pendingModal`）
     - `📜 回報紀錄`（`#btnReportHistory` → 開啟 `#reportHistoryModal`，已移除舊版「上傳進度截圖」按鈕與視窗）
4. **第 2 層工地檢索放大鏡 ＋ 醒目多工地分頁列（`#btnSiteSearch` ＋ `#siteTabsContainer`）**
   - 最左側固定配置緊湊方形放大鏡快捷按鈕（`#btnSiteSearch`，無文字純圖示），點擊彈出「快速查找工地」搜尋視窗（`#siteSearchModal`）並自動聚焦鍵盤；即時關鍵字過濾案場，點選即切換並自動將分頁列捲動至該案場位置。
   - 右側為多工地分頁列，支援橫向捲動（`overflow-x-auto no-scrollbar`）與單手點擊（詳見第 3 節）。
5. **第 3 層凍結隨行控制列（納入 `<header id="mainStickyHeader" class="sticky top-0 z-30">` 內）**
   - 包含「視角切換列（`🎯 全工項總覽熱力圖`／`▦ 單一工項立面`、`📐 切換條狀熱力圖`、`☑️ 顯示工項`、`🛠️ 工項管理`）」與「狀態畫筆按鈕列（`#brushToolbar`）」，上下捲動各棟各樓層時始終固定於畫面上方方便單手切換；並移除畫筆列下方重複的顏色圖例說明文字（匯出 PNG 分享圖卡仍完整保留五色圖例）。

### 2.2 控制面板與狀態畫筆互動機制
1. **視角切換（`viewMode`）、顯示工項篩選（`overviewVisibleTasksMap`）與熱力圖矩陣開關（`overviewSubMode`）**
   - 網頁載入預設視角為 **`🎯 全工項總覽熱力圖`**（排左側第一位，`viewMode = 'overview'`，`#modeOverviewBtn`），且優先進入 **`📐 工項對照矩陣`**（`overviewSubMode = 'matrix'`）；右側第二位為 **`▦ 單一工項立面`**（`viewMode = 'single'`，`#modeSingleBtn`）。
   - 工具列右側於「切換條狀熱力圖／矩陣」與「🛠️ 工項管理」正中間提供 **`☑️ 顯示工項`** 按鈕（`#btnFilterOverviewTasks`），開啟 `#overviewTaskFilterModal` 勾選本機顯示工項（附全選／全不選／確認套用），並依案場獨立持久化存入 `localStorage['site_tracker_visible_tasks_<siteName>']`（含當時已知工項集合 `known`，重新整理或切換案場自動還原；若試算表新增工項預設自動顯示、已刪除舊工項自動忽略，完全不影響試算表原始資料）。
   - `🎯 全工項總覽熱力圖` 支援兩種子模式，由視角列右側 `#btnToggleMatrixMode` 一鍵切換，且均**移除各樓層的 `X/X 項` 計數文字**：
     - **二維工項對照矩陣（`overviewSubMode = 'matrix'`，預設）**：單欄滿版寬度，採**三層聯動垂直凍結表頭**（透過 `ResizeObserver` 動態計算 `--sticky-header-h` 與 `--sticky-bldg-h`，搭配外層 `overflow-x: clip` 與雙層橫向同步捲動容器 `.matrix-head-scroll` ⇄ `.matrix-body-scroll`）：主操作列 → 各棟橫標（下滑至下一棟自動頂替切換） → 直排中文工項表頭列緊密貼合；左側樓層欄（`R`～`1F`）與左上角 `樓層` 格採 `position: sticky; left: 0` 不透明深色凍結（長按樓層名稱開啟 `#batchExemptModal` 批次免施作）。**多棟水平滑動即時連動**：同一案場底下所有棟別之 `.matrix-h-scroll` 共用 `matrixScrollLeftMap.get(siteName)` 與 `activeMatrixScroller`＋`rAF` 來源鎖定機制，任一棟左右滑動（含慣性與滾輪）即無抖動同步帶動其餘各棟，重繪或篩選後維持一致水平對位。**表頭長按拖移排序（`setupMatrixHeaderDragSort`）**：直排工項標題格支援 400ms 長按（微震回饋、`>8px` 位移取消防誤觸；400ms 內輕點亮整欄座標）啟動懸浮放大陰影卡片與垂直虛線排入框（`.matrix-col-drag-placeholder`）、其餘欄位 `200ms` 平滑讓位與左右邊緣自動水平捲動，放開後透過 `mergeReorderedVisibleTasks()` 在部分篩選狀態下嚴格保留隱藏工項原相對位置，同步重繪全棟並呼叫 `queueSyncTaskOrderToCloud`（`action: 'reorderTasks'`）寫回試算表。有備註之色塊右上角顯示高對比藍色角落小標記（`.note-corner-mark`）。在檢視鎖定／唯讀模式下輕點任一資料格觸發**十字座標微光高亮**（二次點擊還原）；**長按 400ms** 任一資料格（含檢視鎖定與 `?readonly=1` 唯讀模式）一律開啟輕量化「儲存格備註」彈窗（`#cellNoteModal`），僅呈現座標標題與備註檢視／編輯；切換畫筆後則支援單點蓋章／同格再點還原。
     - **條狀熱力圖（`overviewSubMode = 'bars'`）**：依目前顯示工項篩選呈現各樓層微型色塊列；點擊任一樓層即在卡片內部展開具名狀態膠囊（綠底附日期／黃底／紅底／黑底斜線免施作／灰底；有備註者附藍色小點標記），膠囊同步套用狀態畫筆單點蓋章／還原，以及 400ms 長按開啟輕量化「儲存格備註」彈窗（`#cellNoteModal`），再次點擊樓層列即收合。
2. **唯讀分享模式（`?site=案場名稱&readonly=1`）**
   - 載入時解析 `URLSearchParams`：若帶 `site` 則自動切換至該案場；若帶 `readonly=1` 則頂部顯示 `🔒 唯讀檢視模式` 徽章，並隱藏所有編輯與管理按鈕（`🏗️ 案場管理`、`🔔 待審核回報`、`📷 上傳進度截圖`、`☁️ 雲端同步`、`⚙️`、`#brushToolbar` 狀態畫筆按鈕列、`🛠️ 工項管理`）且停用所有點擊與長按編輯，僅保留純檢視與 `🔄 同步` 功能；訪客裝置若無本機 `facade_gas_url` 則以唯讀記憶體預設網址即時拉取進度（不覆蓋 `localStorage`）。
3. **狀態畫筆按鈕列（`#brushToolbar`，凍結於頂部、唯讀模式自動隱藏）**
   - 適用全三種視角（工項對照矩陣資料格、單一工項立面樓層列、條狀熱力圖展開後工項膠囊），提供 6 顆單手畫筆按鈕：`🔒 檢視鎖定`（預設選中）、`🟢 已完工`、`🟡 跳戶`、`🔴 缺料/待修`、`⬜ 未施作`、`⬛╱ 不必施作`。
   - **檢視鎖定零誤觸**：選中 `🔒 檢視鎖定`（或唯讀模式）時，單次輕點不改動進度（矩陣模式下僅切換十字座標高亮）；在全工項總覽熱力圖（矩陣格子／條狀熱力圖膠囊）**長按 400ms** 開啟輕量化 `#cellNoteModal` 純備註彈窗（唯讀模式純文字檢視「無備註／備註內容」＋關閉鈕，一般模式可編輯並呼叫背景佇列 `updateCell` 保留原狀態與日期寫回試算表）；單一工項立面（非唯讀）長按仍開啟 `#floorModal`（皆附 `user-select: none`、`window.getSelection()?.removeAllRanges()` 與 `450ms` 放開穿透防護）。
   - **0 秒樂觀更新 ＋ 同格再點還原（`cellPrevStateMap`）＋ 單一封包打包交件（`action: 'packagedBatchWrite'`，`localStorage['site_tracker_offline_queue_v1']`）**：
     - 畫筆點擊（單格／整層批次免施作）與工班待審核「核准展開各格／退回」各自配發唯一 `itemId` 持久化存入 `localStorage`；**待審核徽章維持「1 張回報單 = 1 筆」**，而**頂部狀態列顯示實際待寫入總格數**（`☁️ 背景寫入中（剩 X 筆）...`／離線 `📴 離線暫存中（剩 X 筆）`，全數清空恢復 `🟢 已連線 Google 試算表`）。
     - **單一封包打包發射（Single Packaged Handoff）**：在 **600ms 防抖窗口**內將所有待寫入的畫筆修改與工班審核合併成單一 JSON 封包，透過單一次 `POST`（`text/plain;charset=utf-8` 避開 CORS）送達雲端 `packagedBatchWrite` 接力寫完；未發射前同格抵銷回基準狀態直接取消，離線時完整保留原 `itemId` 待恢復連線瞬間整包補傳（雲端 `雲端寫入緩衝區` 依 `itemId` 自動去重）。
     - **試算表原始工項字串嚴格對齊（`canonicalSheetTasksMap`）**：每次 `getAll` 強制以試算表原始工項名稱作為唯一基準，改名或排序即時同步更新本地與佇列，打包寫入一律透過 `resolveCanonicalTaskName()` 容錯解析後傳送精準試算表工項名稱。
     - **瀏覽狀態持久化（`site_tracker_view_state_v1`）**：即時記錄目前案場、視角模式（熱力圖／單一工項）、顯示樣式（矩陣／條狀）、單一工項與捲動高度（`scrollY`），F5 或下拉重整載入雲端完成後自動還原原本畫面與捲動位置。
     - **超過 6 小時舊暫存防誤覆蓋**：網頁重開偵測到 `site_tracker_offline_queue_v1` 內有超過 6 小時未上傳任務時，暫停自動送出並彈出 `#staleQueueConfirmModal` 詢問「立即補傳／捨棄舊暫存」。
     - **部分成功即銷案、審核單自動瘦身與開頁紅色警報**：收到後端 `{ status: 'ok', succeededIds, failedCells, failedReports }` 後立即把已寫入的 `succeededIds` 從 `localStorage` 刪除（成功 99 筆絕不重傳）；若工班回報部分寫入失敗，僅回滾失敗格位並將後端瘦身後的審核單（只剩失敗項目，備註含 `部分寫入失敗`）顯示回待審核清單並跳紅色警報。載入待審核清單時只要偵測到備註含 `部分寫入失敗`，自動為卡片加上醒目紅色邊框與 `🚨 前次寫入失敗（待重審）` 紅色標籤、高亮待審核按鈕，並於開啟看板時主動跳出頂部紅色通知提醒。
     - 監聽 `online`/`offline` 自動恢復整包補傳與切換狀態列、佇列未空時暫停 `syncFromCloud` 覆蓋並監聽 `beforeunload` 攔截誤關。
4. **單一工項快選列（`#taskSelectorSection` → `#taskSelectorBar`）**
   - 僅於切換為 `▦ 單一工項立面` 時顯示於凍結頂部列下方。

### 2.3 主畫面：建築立面色塊剖面圖（`<main>` → `#facadeGrid`）
- **響應式格線**：`grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4`，每棟建築（`site.buildings`）為一張獨立卡片。
- **單棟卡片結構**：
  - 頂部標題列：棟別標籤（如 `A棟`）、當前工項名稱（或 `全工項進度`）、右側固定標示 `頂層 ↑`。
  - 樓層垂直排列：`flex flex-col gap-1.5`。
  - **樓層渲染順序**：取 `[...site.floors].reverse()`，**由上往下呈現**（`R` → `15` → ... → `2` → `隔層` → `1`）。
  - **樓層文字格式化**：純數字樓層（`/^\d+$/`）自動補 `F`（例如 `15` → `15F`），非純數字（如 `隔層`、`R`）原樣顯示。
- **兩種視角的樓層格子（`.floor-card`）內容**：
  1. **單一工項模式（`single`）**：
     - 單列橫向按鈕：左側顯示樓層（`w-10 font-mono font-bold`），右側顯示 `rec.date`（無日期則顯示預設狀態文字）。
     - 點擊觸發 `handleFloorClick(bldg, floor)`。
  2. **全工項總覽熱力圖模式（`overview`）**：
     - 雙列按鈕：上方為樓層與 `${fDone}/${site.tasks.length} 項`（若有異常加註 `(⚠️${fIssue})`）；下方為一排 `flex-1 h-2 rounded-[1px]` 微型色塊（`miniBlocks`），依 `site.tasks` 順序對應各工項狀態。
     - 點擊直接觸發 `openFloorModal(bldg, floor)`。

### 2.4 狀態色塊定義與狀態循環順序
所有狀態統一使用以下五種代碼與配色（前四種參與單點循環，`exempt` 須透過 400ms 長按狀態選單或批次免施作彈窗設定／解除，並完全排除完成率分母與分子）：

| 狀態值 (`status`) | 中文意義 | 卡片背景色 / 邊框 / 文字 | 狀態循環順序（單點切換） |
| :--- | :--- | :--- | :--- |
| `'none'`（或未建立該 key） | 未施作 | `bg-slate-800/90` / `border-slate-700` / `text-slate-300` | 1. `none` → `done` |
| `'done'` | 已完工 | `bg-[#00FF00]` / `border-emerald-300` / `text-slate-950` | 2. `done` → `partial` |
| `'partial'` | 跳戶/部分 | `bg-[#FFD700]` / `border-amber-200` / `text-slate-950` | 3. `partial` → `issue` |
| `'issue'` | 缺料/待修 | `bg-[#FF5252]` / `border-red-300` / `text-white` | 4. `issue` → `none`（刪除該樓層 key） |
| `'exempt'` | 不必施作 | `.cell-exempt`（純黑 `#09090b` ＋ 灰色對角斜線 `╱` `#71717a` / 邊框 `#3f3f46`） | 單點不覆蓋（提示長按修改）；長按選單或樓層批次設定可直選／清除 |

### 2.5 彈窗（Modals）與提示元件
- **`#cellNoteModal`（輕量化儲存格備註彈窗 — 檢視／編輯兩段式）**：於全工項總覽熱力圖（矩陣格子／條狀膠囊）長按 400ms 開啟（含檢視鎖定與 `?readonly=1` 唯讀模式），僅顯示座標標題（如 `A棟 12F｜馬桶施打`）與備註內容，移除所有狀態按鈕、日期選擇器與照片區塊。開啟時預設為**純檢視模式**（不渲染 `<textarea>`、嚴禁 `.focus()` 防止手機鍵盤自動彈出，以 `white-space: pre-wrap` 純文字呈現備註或淡色「尚無備註」），一般／鎖定模式底部顯示「✏️ 編輯／關閉」（唯讀模式僅顯示「關閉」）；點擊「✏️ 編輯」才切換為 `<textarea>` 並聚焦，底部切換為「儲存備註／取消」（取消退回純檢視並還原修改；儲存則保留原施工狀態與原日期並透過統一背景佇列 `updateCell` 同步）。另設開啟後 **350ms 遮罩背景防誤觸保護**，避免長按放開手指誤關彈窗。
- **`#floorModal`（樓層詳情與單手更新抽屜）**：
  - 手機版貼底抽屜（`items-end rounded-t-2xl`），桌機版置中彈窗（`sm:items-center sm:rounded-2xl max-h-[88vh]`）。
  - 內含施工日期輸入框（`#modalDateInput`，預設為今日 `M/D`）與備註輸入框（`#modalNoteInput`）。
  - 下方 `#modalTaskList` 為 2 欄格線（`grid-cols-2 gap-2`），列出該樓層全部 `site.tasks`，點擊單一工項呼叫 `cycleModalTask(task)` 循環狀態、更新本機並寫回雲端。
- **`#cloudModal`（雲端同步設定）**：輸入與儲存 `gasUrl`（驗證開頭須為 `https://script.google.com/`），提供「清除連線」與「儲存並立即同步」。
- **`#siteManageModal`（獨立案場管理彈窗）**：由頂部第 1 層 `🏗️ 案場管理` 開啟，顯示目前檢視案場名稱並整合「📤 分享進度（矩陣圖卡／唯讀連結）」、「＋ 新增工地案場（自訂棟數／樓層／工項）」、「✏️ 修改案場名稱」、「📦 封存完工案場」，下方附「📦 已封存（已完工）案場（共 X 場）」摺疊清單與各案場 `♻️ 還原至看板` 按鈕。
- **`#shareProgressModal`（統一分享案場進度彈窗）**：整合兩項分享功能：
  - **功能 A（📊 立面進度矩陣圖卡）**：預覽圖上方提供「選擇棟別（已選 X / Y 棟，附全選／取消全選，預設全選）」與「勾選要匯出的工項（已選 X / Y 項，附全選／全不選／僅選目前工項，預設全選）」雙重複選篩選區塊，任一勾選異動即時重繪 HTML5 Canvas 2x 高解析深色進度圖卡（僅渲染勾選棟別與工項，並依勾選範圍精準重算總完成率 `%` 與各棟／每層完成數；少數工項 1～5 項自動放大欄寬與精簡畫布寬度並顯示日期；棟別或工項未選時提示並禁用匯出鈕），提供 `📲 傳送至 LINE / 分享圖片` 與 `💾 下載圖卡 PNG`。
  - **功能 B（🔒 唯讀進度看板連結）**：自動產生 `${origin}${pathname}?site=${encodeURIComponent(site.name)}&readonly=1` 並提供一鍵複製。
- **`#manageTasksModal`（工項管理彈窗）**：頂部整合「＋ 新增施工工項」（開啟 `#addTaskModal`），每列移除舊置頂／上下移按鈕，改為 **Pointer Events 長按 0.3 秒（300ms、位移 >8px 取消防捲動誤觸）微震浮起拖曳排序**：浮起卡片放大 `scale(1.03)` 帶立體陰影跟隨手指、原目標位置顯示藍色虛線放置框、周圍工項套用 `transition: transform 200ms cubic-bezier(0.2, 0, 0, 1)` 平滑推開讓位（貼近上下邊緣自動捲動清單）；放開後平滑落入虛線框、立即更新本地順序並於背景自動呼叫 `action: 'reorderTasks'` 寫回試算表（含連續拖曳 latest-wins 佇列與失敗重試鈕），另保留各列改名與刪除（含紅色二次確認）。
- **`#overviewTaskFilterModal`（全工項熱力圖選擇顯示工項彈窗）**：供檢視時自由勾選熱力圖顯示工項（附全選／全不選／確認套用），純前端過濾不影響試算表資料。
- **`#siteSearchModal`（快速查找工地彈窗）**：由分頁列最左側放大鏡按鈕開啟並自動聚焦鍵盤，即時過濾案場清單，點選即切換案場並自動捲動分頁列至目標案場。
- **`#addTaskModal`（新增工項，`z-[55]`）**：可自 `#manageTasksModal` 內開啟，呼叫後端 `addTask` 於目前案場全棟別插入新工項列，成功後透過 `syncNewTaskToSiteAllBuildings()` 同步寫入前端全棟別並刷新介面。
- **`#menuModal`（系統管理與離線備份）**：專責系統與備份功能，包含匯出全部案場 JSON 備份（`工地進度備份_M-D.json`）、匯入 JSON 還原、複製工班專用回報連結（`report.html`）。
- **`#batchExemptModal`（單一樓層批次設定不必施作彈窗）**：於工項對照矩陣長按左側樓層名稱（如 `R`、`隔層`、`1F`）開啟，多選勾選該樓層免施作工項並一次批次寫回試算表。
- **`#toast`**：底部浮動訊息提示，顯示 2.6 秒後自動隱藏。

---

## 3. 案場分頁切換方式

### 3.1 狀態變數
- `sites`：所有案場資料陣列。啟動時優先讀取 `localStorage.getItem('facade_sites_v2')`，若無則使用內建的 `INITIAL_SITES`（預設含 `櫻花中山之櫻`）。
- `activeSiteIdx`：目前啟用的案場陣列索引，預設為 `0`。
- `selectedTask`：目前選中的工項名稱，預設為 `'銅門施打'`。

### 3.2 分頁渲染與完成率計算
- `renderSiteTabs()` 走訪 `sites`，為每個案場產生按鈕並綁定 `onclick="switchSite(${idx})"`。
- 每個分頁標籤上同時顯示案場名稱與全案完成率百分比 `calcSiteCompletion(site)`（全站案場分頁、各棟矩陣、單一工項與分享圖卡皆一致排除 `status === 'exempt'`）：
  - 分母：所有非 `'exempt'` 格數
  - 分子：`status === 'done'` 的格數
  - 計算：`total === 0 ? 0 : Math.round((done / total) * 100)`
- 啟用分頁樣式：`bg-emerald-500/20 border-emerald-400 text-emerald-300`，徽章為 `bg-emerald-500 text-slate-950`。

### 3.3 切換與同步時的分頁保持機制
- **手動切換（`switchSite(idx)`）**：
  1. 更新 `activeSiteIdx = idx`。
  2. 檢查新案場的 `tasks` 是否包含目前的 `selectedTask`；若不包含，則自動回退為 `sites[activeSiteIdx].tasks[0] || '銅門施打'`。
  3. 呼叫 `renderAll()` 重新渲染分頁列、工項快選列與立面格線。
- **雲端同步後保持分頁（`syncFromCloud()`）**：
  1. 同步前先記住 `prevName = sites[activeSiteIdx]?.name`。
  2. 以雲端回傳的 `json.sites` 覆蓋 `sites`。
  3. 以名稱比對找回原本案場索引（`sites.findIndex(s => s.name === prevName)`），若不存在則切回 `0`。
  4. 同樣檢查並回退 `selectedTask` 後重繪。
- **動態新增案場（`openCreateSiteModal()` → `createSite`）**：
  - 於頂部第 1 層 `🏗️ 案場管理` 獨立視窗內開啟動態新增案場彈窗，可自訂案場名稱、總棟數（1～8 棟）、各棟獨立名稱／地上總樓層數／特殊層（`隔層`、`R`、`R2`）及複選施工工項（自動彙整所有案場不重複工項並支援新增自訂工項）。
  - 送出後呼叫後端 `createSite` 動態建立相容 `parseSiteSheet(sheet)` 的試算表分頁，成功後重新同步並自動呼叫 `promoteSiteToFront(siteName)` 置頂切換。

### 3.4 最近更新案場自動置頂核心規格（不可遺漏）
- **持久化排序記憶**：使用 `localStorage['site_tracker_recent_order']` 儲存案場名稱陣列（最新更新的案場在索引 `0`）。
- **重新載入／雲端同步還原順序（`applyRecentSiteOrder`）**：頁面啟動與每次 `syncFromCloud()`（`getAll`）載入案場後，皆先依 `site_tracker_recent_order` 重排分頁；尚未出現在紀錄中的案場維持試算表原本順序排在後方。
- **統一置頂函式（`promoteSiteToFront(siteName)`）**：將目標案場移至 `sites[0]`、更新 `site_tracker_recent_order`、即時重繪分頁列，並自動將 `#siteTabsContainer` 橫向捲動軸拉回最左側（`scrollLeft = 0`）。
- **必須觸發置頂的四種寫入入口**：
  1. **手動修改進度**：單點蓋章（`handleFloorClick`）與樓層詳情抽屜修改（`cycleModalTask`）寫回成功後。
  2. **新增施工工項**：`confirmAddTask()` 新增並同步成功後。
  3. **AI 截圖確認寫入**：`confirmApplyAiUpdates()` 寫入成功後，依寫入順序置頂（一次更新多案場時，最後寫入的排第一位）。
  4. **工班待審核核准寫入**：`approveSelectedPendingReports()` 核准並寫入總表成功後，將核准案場置頂（最後寫入的排第一位）。

---

## 4. PWA 快取機制與離線資料保存

### 4.1 Web App Manifest（`manifest.json`）與 iOS Meta
- 顯示模式：`display: "standalone"`，起始頁 `./index.html`，螢幕方向 `portrait-primary`。
- 主題色 / 背景色：`#0f172a`。
- 圖示：`icon.svg`（`sizes: "any"`, `type: "image/svg+xml"`, `purpose: "any maskable"`）。
- `index.html` 同時配置 `apple-mobile-web-app-capable`、`apple-mobile-web-app-status-bar-style="black-translucent"` 與 `apple-touch-icon` 以支援 iOS 加入主畫面。

### 4.2 Service Worker 快取策略（`sw.js`）
- **註冊時機**：`index.html` 在 `window` `load` 事件後呼叫 `navigator.serviceWorker.register('./sw.js')`。
- **快取版本常數**：`CACHE_NAME = 'site-facade-tracker-v40'`（納管主看板與回報頁；`attendance/` 獨立由 `attendance/sw.js` 的 `site-attendance-tracker-v1` 管理，兩套 SW 各自依前綴清理舊快取互不干擾）。
- **預快取清單（`ASSETS`）**：`['./', './index.html', './report.html', './attendance.html', './report-card.js', './report-history.js', './manifest.json', './manifest-report.json', './manifest-attendance.json', './icon.svg', './icon-report.svg', './icon-attendance.svg']`。
- **生命週期**：
  - `install`：開啟 `CACHE_NAME` 並 `cache.addAll(ASSETS)`，隨即呼叫 `self.skipWaiting()` 立即接管。
  - `activate`：刪除所有名稱不等於 `CACHE_NAME` 的舊快取，並呼叫 `self.clients.claim()` 立即控制已開啟頁面。
- **攔截策略（`fetch` — Network-First + Cache Fallback）**：
  1. **非 `GET` 請求直接放行**（例如對 Apps Script 的 `POST` 寫入）。
  2. **包含 `script.google.com` 的請求直接放行不快取**，確保雲端試算表同步永遠取得最新資料。
  3. 其餘 `GET` 請求優先走網路 `fetch(event.request)`；當離線或網路異常時（`.catch`），改由 `caches.match(event.request)` 回傳離線快取。
- **已知離線限制**：Tailwind CSS 目前透過 `https://cdn.tailwindcss.com` 外部 CDN 載入且未列入 `ASSETS` 預快取；若在完全無網路且瀏覽器無 HTTP 快取的狀態下開啟，樣式可能會失效。

### 4.3 本機資料持久化（`localStorage`）
| Key | 儲存內容 | 更新時機 |
| :--- | :--- | :--- |
| `facade_sites_v2` | 完整 `sites` 陣列的 JSON 字串 | 每次點擊更新格位、新增工項、新增案場、JSON 匯入、雲端同步成功時 |
| `facade_gas_url` | Google Apps Script Web App 網址（`/exec`） | 雲端設定 Modal 儲存或清除連線時 |
| `site_tracker_recent_order` | 最近更新案場名稱排序陣列（JSON） | 任一進度寫入／新增工項／AI 寫入／工班核准成功觸發 `promoteSiteToFront()` 時 |
| `facade_archived_sites_v1` | 已封存（已完工）案場名稱陣列（JSON） | `syncFromCloud()` 收到 `archivedSites` 或執行封存／還原案場時 |
| `worker_report_draft` | 工班端尚未成功送出之完整回報草稿（含 `submissionId` 與照片 Base64） | `report.html` 點擊送出前立即寫入；僅於後端回傳成功時清除 |
| `site_tracker_offline_queue_v1` | 工務端統一斷網持久化背景佇列（合併 `updateCell` 與 `resolveWorkerReport` 及回滾基準快照） | 每次畫筆修改／工班審核入列、執行完成、離線暫存或捨棄舊暫存時同步寫入／清除 |
| `site_tracker_visible_tasks_<siteName>` | 各案場熱力圖「顯示工項」勾選篩選持久化設定（含 `{ selected, known }`） | 於 `#overviewTaskFilterModal` 點擊確認套用，或案場／工項更名刪除時同步更新 |
| `site_tracker_view_state_v1` | 工務端目前瀏覽狀態（案場、視角、矩陣／條狀模式、單一工項、`scrollY`；雙寫 `sessionStorage` + `localStorage`） | 切換案場、視角、工項、捲動頁面或離開前自動儲存，重整載入完成後自動還原 |
| `worker_custom_sites_tasks_v1` | 工班端自訂新增之工地與工項持久化清單（自動與雲端清單合併去重） | 工班於 `report.html` 新增工地／工項或送出回報時立即寫入，確保「再填一筆」立即可選 |
| `worker_misc_sites_v1` | 工班端「📌 零星紀錄」常用免追蹤地點清單（最多保留最近 12 筆） | 送出免追蹤零星工作紀錄成功後自動記憶，供下次 1 鍵帶入 |
| `worker_roster_names_v1` | `report.html` 每日出工點名快取之啟用師傅姓名清單（嚴格不含日薪） | `getWorkerRoster&mode=names` 同步成功時寫入 |
| `attendance_adjustments_v1` | `attendance.html` 各月份各師傅手動加減項（加班費／津貼、借支／扣款、結算備註） | 於 `attendance.html` 輸入加減項或備註時即時儲存 |

---

## 5. 串接 Google Sheets（Apps Script API）雙向同步資料格式

> [!IMPORTANT]
> **再次重申：未經我確認，不得修改既有的 Apps Script API 網址與試算表欄位索引順序。**
>
> **後端協作規範（Single Source of Truth）**：
> - `gas/程式碼.gs` 與 `gas/imageai.gs` 是本專案後端的唯一基準來源（Single Source of Truth），已納入 `.gitignore` 排除於 Git 之外，避免寫死的試算表 ID、Email 或金鑰外洩至公開 GitHub。
> - 往後任何需要修改後端的任務，必須直接修改 `gas/` 底下對應的完整 `.gs` 檔案，不再只輸出零碎的局部增量片段讓使用者手動對行號貼上。
> - 每次修改完成後，回覆中必須明確列出有異動與未變動的 `.gs` 檔名（例如：「本次已更新 `gas/imageai.gs`，`gas/程式碼.gs` 未變動」），方便使用者直接全選複製貼回雲端 Apps Script 並建立新版本部署。
> - 嚴禁隨意更動、刪除或遺漏既有未要求修改的函式；前端所有讀寫亦須嚴格依循下方協定。

### 5.1 連線與初始化規則
- 網址由使用者於 `#cloudModal` 輸入並存於 `localStorage['facade_gas_url']`（前端僅驗證 `val.startsWith('https://script.google.com/')`）；另於 `report.html` 依使用者確認內建 `DEFAULT_GAS_URL` 作為無自訂值時的預設連線網址，使工班開頁即自動連線免手動設定。
- 頁面載入完成後，若 `gasUrl` 有值，自動呼叫 `syncFromCloud()` 進行一次全量拉取。

### 5.2 前端案場資料結構（`Site` Schema）
```json
{
  "name": "櫻花中山之櫻",
  "buildings": ["A棟", "B棟", "C棟"],
  "floors": ["1", "隔層", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12", "13", "14", "15", "R"],
  "tasks": [
    "外窗拆紙", "外窗施打", "外牆排煙罩", "室內窗拆紙", "落地窗拆紙",
    "三合一門拆紙", "落地窗施打", "三合一門外施打", "三合一門內施打", "廁所窗施打",
    "銅門施打", "浴室木門施打", "木門腳施打", "浴缸", "馬桶施打",
    "臉盆下崁施打", "室內排煙罩", "淋浴門檻"
  ],
  "data": {
    "A棟": {
      "銅門施打": {
        "11": { "status": "done", "date": "12/5" },
        "12": { "status": "partial", "date": "12/5(缺A2戶)" }
      }
    }
  }
}
```
- **固定預設順序（對應試算表結構，未經確認禁止變動）**：
  - `DEFAULT_FLOORS`（17 層，由低至高儲存，畫面反轉顯示）：
    `["1", "隔層", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12", "13", "14", "15", "R"]`
  - `DEFAULT_TASKS`（18 項，嚴格順序）：
    1. `外窗拆紙`  2. `外窗施打`  3. `外牆排煙罩`  4. `室內窗拆紙`  5. `落地窗拆紙`  6. `三合一門拆紙`
    7. `落地窗施打`  8. `三合一門外施打`  9. `三合一門內施打`  10. `廁所窗施打`  11. `銅門施打`  12. `浴室木門施打`
    13. `木門腳施打`  14. `浴缸`  15. `馬桶施打`  16. `臉盆下崁施打`  17. `室內排煙罩`  18. `淋浴門檻`
- **未施作格位表示法**：當狀態切回 `'none'` 時，前端直接 `delete site.data[bldg][task][floor]`。

### 5.3 雲端讀取 API（Google Sheets → 前端）
- **函式**：`syncFromCloud()`
- **請求**：`GET ${gasUrl}?action=getAll`
- **預期回傳 JSON 格式**：
  ```json
  {
    "status": "ok",
    "sites": [
      {
        "name": "工地分頁名稱",
        "buildings": ["A棟", "B棟", "C棟"],
        "floors": ["1", "隔層", "2", "...", "15", "R"],
        "tasks": ["外窗拆紙", "..."],
        "data": {
          "<building>": {
            "<task>": {
              "<floor>": {
                "status": "done | partial | issue",
                "date": "M/D 或 M/D(備註)"
              }
            }
          }
        }
      }
    ]
  }
  ```
- **驗證條件**：必須同時滿足 `json.status === 'ok'`、`Array.isArray(json.sites)` 且 `json.sites.length > 0`，才會覆寫本機 `sites` 並寫入 `localStorage`。

### 5.4 雲端寫入 API — 更新單一儲存格（前端 → Google Sheets）
- **函式**：`pushCellToCloud(siteName, building, task, floor, status, date, note)`
- **請求**：
  - Method：`POST`
  - URL：`${gasUrl}`
  - Fetch 選項：`mode: 'no-cors'`、`headers: { 'Content-Type': 'application/json' }`
- **Request Body JSON**：
  ```json
  {
    "action": "updateCell",
    "siteName": "櫻花中山之櫻",
    "building": "A棟",
    "task": "銅門施打",
    "floor": "11",
    "status": "done",
    "date": "12/5",
    "note": "缺A2戶"
  }
  ```
- **欄位傳值規則**：
  - `status`：`'done'` | `'partial'` | `'issue'` | `'exempt'` | `'none'`
  - 當 `status === 'exempt'`（不必施作）時：後端 `updateSheetCell` 寫入 `'╱'`、背景 `#18181b`、字色 `#9ca3af`、置中對齊；讀取端 `parseSiteSheet` 遇 `'╱'`／`'免'` 或深黑灰底色（`#18181b` / `#000000`）即回傳 `status: 'exempt'`。
  - 當 `status === 'none'`（清除格位）時：`date` 傳 `""`、`note` 傳 `""`，後端清空文字並還原背景與字色。
  - **快速單點模式（`handleFloorClick`）**：`date` 傳今日 `M/D`（如 `"12/6"`），`note` 固定傳 `""`。
  - **詳情抽屜模式（`cycleModalTask`）**：`date` 與 `note` 在 POST payload 中為**分開欄位**；但在本機 `site.data` 顯示快取中，會合併寫入 `date` 欄位為 `${dateVal}(${noteVal})`（無備註時僅存 `dateVal`）。

### 5.5 雲端寫入 API — 新增施工項目（前端 → Google Sheets）
- **函式**：`confirmAddTask()`、`approvePendingGroup()`（工班待審核自動新增）與 `confirmApplyAiUpdates()`
- **請求**：
  - Method：`POST`
  - URL：`${gasUrl}`
  - Fetch 選項：`headers: { 'Content-Type': 'text/plain;charset=utf-8' }`、`redirect: 'follow'`（透過 `postGasJsonWithRetry` 讀取回應 JSON）
- **Request Body JSON**：
  ```json
  {
    "action": "addTask",
    "siteName": "櫻花中山之櫻",
    "taskName": "玄關大理石門檻"
  }
  ```
- **對應試算表行為（新版 `handleAddTask_`，已解除「取代『補』」限制）**：掃描該案場分頁所有棟別區塊，跳過已存在同名工項的棟別，對其餘棟別**由下往上**（最後一棟往第一棟）在該棟最後一項工項正下方（若有 `'補'` 列則插在 `'補'` 列正上方）以 `insertRowAfter` 插入新列，複製上一列框線／字型／對齊與列高、清空樓層格內容與底色並於第 1 欄填入新工項名稱；前端成功後立即同步寫入該案場全棟別。

### 5.6 雲端截圖備份與 AI 辨識 API（前端 → Google Apps Script → Drive + Gemini）
- **函式**：`handleProgressImageSelected(event)`
- **前端壓縮**：使用 Canvas 將原圖長邊等比縮放至 `2048px` 並轉為 `image/jpeg`（品質 `0.85`）Base64。
- **請求**：
  - Method：`POST`
  - URL：`${gasUrl}`（延用既有 Apps Script 網址，不更動）
  - Fetch 選項：`headers: { 'Content-Type': 'text/plain;charset=utf-8' }`、`redirect: 'follow'`（使用 CORS simple request 避免 `OPTIONS` preflight，使前端可直接讀取回傳 JSON）。
- **Request Body JSON**：
  ```json
  {
    "action": "analyzeProgressImage",
    "imageBase64": "<JPEG Base64 字串>",
    "mimeType": "image/jpeg",
    "originalFileName": "progress.jpg",
    "activeSiteName": "櫻花中山之櫻",
    "todayMD": "12/6",
    "sitesContext": [
      { "name": "櫻花中山之櫻", "buildings": ["A棟", "B棟", "C棟"], "floors": ["..."], "tasks": ["..."] }
    ]
  }
  ```
- **預期回傳 JSON 格式**：
  ```json
  {
    "status": "ok",
    "backup": {
      "folderName": "工地進度照片備份",
      "fileName": "2026-12-06_235500_櫻花中山之櫻.jpg",
      "fileId": "...",
      "fileUrl": "https://drive.google.com/file/d/.../view"
    },
    "summary": "辨識摘要文字",
    "items": [
      {
        "siteName": "櫻花中山之櫻",
        "building": "A棟",
        "floor": "11",
        "task": "銅門施打",
        "status": "done",
        "date": "12/6",
        "note": ""
      }
    ]
  }
  ```
- **防呆確認與寫回**：前端於 `#aiConfirmModal` 將結果分為「✅ 已對齊試算表既有工項（預設勾選）」與「⚠️ 試算表尚未建立／不確定的新工項（預設略過，提供『略過』、『對應至既有工項』、『自動新增為新工項（取代「補」欄）並寫入』三選一）」，按下「確認寫入」後依序呼叫既有 `addTask`（若需新增）與 `pushCellToCloud()`（`action: "updateCell"`）寫回試算表並即時更新立面格子。
- **AI 判讀規則（GAS `temperature: 0`）**：由上往下樓層區間（如 `13~6`）無標註未完成全數為 `done`；若標註 `(未完成)` 則前段 `13~7` 為 `done`，僅最後一層 `6` 為 `partial`；無法對應的工項放入 `unmatchedItems`。
- **金鑰安全隔離**：`GEMINI_API_KEY` 僅存放於 Google Apps Script 指令碼屬性（Script Properties），嚴禁寫入任何前端檔案。

### 5.7 工班回報待審核區 API（模式 C：`report.html` ⇄ `工班回報待審核` ⇄ `index.html`）
- **工班送出回報**：`POST ${gasUrl}`（`Content-Type: text/plain;charset=utf-8`）
  - Body：`{ action: "submitWorkerReport", submissionId, reporter, workDate, blocks: [{ siteName, building, floors, floorSummary, tasks, status, note, imageBase64, mimeType }] }`
  - 後端自動建立 `工班回報待審核` 工作表（11 欄：`時間戳記、審核狀態、填寫人、施作日期、案場、棟別、樓層、工項、回報狀態、備註、照片雲端連結`），有附照片時每區塊僅備份一次至「工地進度照片備份」並共用連結；若傳入 `submissionId` 則以 `CacheService.getScriptCache()` **6 小時（`21600` 秒）防重複寫入機制**避免冷啟動／逾時重送產生雙筆重複紀錄（重複時直接回傳 `{ status: 'ok', deduplicated: true }`）。
  - 前端採兩段式流程與高可靠度送出確認（保留標準 `fetch` 讀取 JSON 回傳、不使用 `no-cors`）：**先點擊「👁️ 預覽彙整圖卡」**（產生唯一 `submissionId` 並繪製高解析白底黑字圖卡，重開預覽或逾時重試皆沿用同一組 `currentSubmissionId`）；點擊「✅ 確認無誤並送出」瞬間鎖定按鈕、文字切為 `⏳ 資料傳送中，請勿關閉視窗...` 並寫入 `localStorage['worker_report_draft']`；單次請求逾時放寬至 **`20000ms`（20 秒）**避免 Apps Script 冷啟動與轉址誤判，遇斷線或逾時自動間隔 `1.5 秒` 重試最多 `2 次`；確認成功後清除草稿並同步清空 `currentSubmissionId`（重置表單時亦清空，確保下一筆新回報不會被誤擋）；若重試仍失敗則保留本機草稿並於頁面頂部顯示醒目 `📤 尚有 1 筆未送出的暫存回報（走到有訊號處點此重送）` 橫幅。
- **讀取待審核清單**：`GET ${gasUrl}?action=getPendingReports`
  - 回傳所有 `審核狀態 === "待審核"` 的列及其 1-based `rowNumber`；工務端依相同 `(時間戳記 + 填寫人)` 分組並透過 `report-card.js` 即時渲染成待審核預覽圖卡（附「📷 檢視現場照片」連結），支援「✏️ 編輯（儲存後即時重繪圖卡）」、「✅ 核准並寫入總表」與「❌ 退回／略過」。
- **讀取歷史回報紀錄總表（`getApprovedReports`）**：`GET ${gasUrl}?action=getApprovedReports`
  - 支援參數：`mode=recent`（初次開啟近 30 天極速載入並暫存記憶體）、`mode=all`（挑選早於 30 天前日期或點擊「載入更早紀錄」時拉取完整歷史）、`siteName=<工地名>`（工地篩選下拉選擇特定工地時拉取該工地全部歷史）。
  - 由共用模組 `report-history.js` 同時服務主總表（`index.html` 的 `#reportHistoryModal`）與工班回報頁（`report.html` 頂部 `📜 歷史回報紀錄` 分頁）：呈現「🟢 已核准」與「🟡 待審核」並嚴格排除「已駁回／已退回」，**時間軸分組與排序優先以「施作日期（`workDate`）」為主由近到遠**（同施作日再依送出時間由新到舊，無施作日期則退回送出日期）。頂部凍結篩選列第一排採**深色客製化工地選單**（取代原生白色 `<select>`）搭配右側**放大鏡搜尋工地 Icon**與**月曆小 Icon**（選定日期高亮顯示 `MM/DD` 與 `✕` 清除鈕）；第二排為 **`全部`／`本月`／`本週`** 快捷膠囊與右側 **`🔄 重整`** 按鈕。下方回報卡片全面改採與匯出圖卡（`report-card.js`）完全一致之**精簡緊湊純白底正式紀錄單排版**（頂部 5px 實心翡翠綠 `#059669`／琥珀黃 `#d97706` 色條、標題 `工程進度正式核准紀錄單`／`工程進度待審核紀錄單` 與實心狀態徽章、`施作日期／填寫人` 與深色 1.5px 分隔線、淺薄荷綠 `#ecfdf5` 案場橫幅），共用 `ReportCard.rowsToCardBlocks` 彙總同「**棟別 ＋ 樓層 ＋ 施工狀態 ＋ 備註**」區塊並統一透過 `parseHistoryWorkDateAndNote()` 拆分日期與實際備註（有備註時直接呈現於該組 `工項：...` 正下方 `#475569` 縮排純文字、無備註完全隱藏），底部呈現 `回報時間` 與淺色系按需 **`📥 下載圖卡`** 按鈕。
- **單一封包雲端接力寫入 API（`packagedBatchWrite`）**：`POST ${gasUrl}`（`Content-Type: text/plain;charset=utf-8`）
  - Body：`{ action: "packagedBatchWrite", packageId, sentAt, items: [{ itemId, kind, reportId, rowNumber, siteName, building, floor, task, status, date, note }], tasksToCreate: [{ siteName, taskName }], reports: [{ itemId, reportId, decision, reporter, workDate, timestamp, allRowNumbers, cellItemIds }] }`
  - 後端自動維護隱藏分頁 **`雲端寫入緩衝區`** 進行 `itemId` 去重與處理登記，單次流程內寫入所有案場總表；若工班回報部分失敗，自動將已成功列標記 `已核准`、將失敗列瘦身保留為 `待審核` 並於備註寫入 `[部分寫入失敗：已寫入 X 筆，僅剩此 Y 筆未寫入（原因：...）]`，且只要有任何失敗即自動透過 `MailApp.sendEmail` 寄發 Gmail 失敗警報信。
- **工務審核決議（舊單筆相容 API）**：`POST ${gasUrl}`（`Content-Type: text/plain;charset=utf-8`）
  - Body：`{ action: "resolveWorkerReport", decision: "approved" | "rejected", rowNumbers: [2, 3, ...] }`
  - **斷線自動重試機制（`postGasJsonWithRetry`）**：核准過程中的 `addTask`、`updateCell` 與 `resolveWorkerReport` 皆設定單次逾時上限 `6 秒`，遇斷線或逾時自動間隔 `1 秒` 重試、最多重試 `2 次`（共最多嘗試 `3 次`）；寫入過程鎖定按鈕並即時更新進度（`寫入中 (i/N)...`／`訊號不穩，重試中 (i/N)...`）。
  - **嚴格「100% 網路成功才結案」防呆**：寫入迴圈中任一格重試 2 次仍因網路錯誤或逾時失敗時，**立刻中止迴圈且絕不呼叫 `resolveWorkerReport` 消單**，保留該筆為待審核狀態並跳出明確提示視窗告知已寫入前 X 格、待訊號穩定再重按核准補齊；若全部網路請求皆成功、僅極少數儲存格回傳 `not_found`，則照常結案避免卡死，並跳出提醒清單列出未找到的樓層／工項供手動確認。
  - **待審核偵測新工項與一鍵自動新增**：審核卡片自動比對工班填寫的工項與案場既有 `tasks`，遇總表尚未建立的工項時標示 `⚠️ 總表尚未建立此工項`，預設勾選 `➕ 自動在該案場全棟別新增此工項並寫入總表`（同時提供「對應至既有工項」下拉或取消勾選略過）；核准時針對同案場相同新工項僅呼叫一次 `addTask`（含重試）並即時透過 `syncNewTaskToSiteAllBuildings()` 更新前端全棟別快取與預覽圖卡，成功後再接續寫入各樓層 `updateCell`，最後觸發 `promoteSiteToFront()` 案場置頂並跳出正式核准圖卡視窗。

### 5.8 案場與工項管理 API（`createSite` / `renameSite` / `archiveSite` / `unarchiveSite` / `renameTask` / `deleteTask` / `reorderTasks`）
- **統一請求方式**：`POST ${gasUrl}`（`Content-Type: text/plain;charset=utf-8`、`redirect: 'follow'`，透過 `postGasJsonWithRetry` 讀取回應 JSON）。
- **動態新增工地案場（`createSite`）**：`{ action: "createSite", siteName, buildings: [{ name, maxFloor, hasMezzanine, hasR, hasR2, floors }], tasks: [...] }`
  - `index.html`（工務主看板）與 `report.html`（工班回報頁）皆支援此動態建表彈窗；`report.html` 額外內建「相似名稱部分重疊防呆確認」（如現有「中福薪窩成家」而輸入「中福」時跳出二次確認），建立成功後自動重新載入最新案場並直接選取新案場供工班立刻填報（維持隱私隔離、不顯示完工百分比）。
  - 後端檢查 `siteName` 與 `'[已完工] ' + siteName` 未重複後建立新工作表，依既定 `parseSiteSheet(sheet)` 格式寫入第 1 列總表標題、各棟標題列、樓層表頭列（`'項目'` + `'1'` + 選配 `'隔層'` + `'2'..maxFloor` + 選配 `'R'`/`'R2'`）、工項列＋每棟 3 列 `'補'` 預留欄、棟間空列、框線與凍結第一欄；建立成功後主看板端重新拉取並置頂切換。
- **修改案場名稱（`renameSite`）**：`{ action: "renameSite", oldName, newName }`
  - 後端檢查新名稱未重複後呼叫 `sheet.setName(newName)`；若存在 `工班回報待審核` 分頁，同步將 `審核狀態 === '待審核'` 且 `案場 === oldName` 的列更新為 `newName`。前端同步更新 `sites`、`site_tracker_recent_order` 與記憶體待審核卡片。
- **封存完工案場（`archiveSite`）與還原封存案場（`unarchiveSite`）**：
  - `archiveSite`：`{ action: "archiveSite", siteName }` — 後端將分頁更名為 `'[已完工] ' + siteName` 並呼叫 `sheet.hideSheet()` 隱藏保存（**絕不物理刪除資料**）；`getAll` 自動將以 `[已完工]` 開頭或隱藏且非系統分頁的工作表整理為 `archivedSites`（去除 `'[已完工] '` 前綴）隨 `sites` 一併回傳。
  - `unarchiveSite`：`{ action: "unarchiveSite", siteName }` — 後端尋找 `'[已完工] ' + siteName`（或對應隱藏分頁），確認無同名衝突後呼叫 `sheet.setName(siteName)` 與 `sheet.showSheet()`；前端重新同步並自動置頂切換檢視該案場。
- **修改工項名稱（`renameTask`）**：`{ action: "renameTask", siteName, oldTaskName, newTaskName }`
  - 後端掃描該工作表所有棟別區塊，將所有等於 `oldTaskName` 的工項儲存格改為 `newTaskName`，完整保留右側所有樓層進度狀態與備註。
- **刪除施工工項（`deleteTask`）**：`{ action: "deleteTask", siteName, taskName }`
  - 前端若偵測該工項已有進度紀錄，強制跳出紅色二次確認警告（須勾選確認框才可刪除）；後端掃描該工作表所有棟別區塊，清空該工項列右側所有樓層進度儲存格（含內容與底色），並將工項名稱儲存格還原為 `'補'`，維持表格列數結構不位移供日後 `＋ 工項` 重複使用。
- **調整工項排序（`reorderTasks`）**：`{ action: "reorderTasks", siteName, orderedTasks: [...] }`
  - 後端掃描該工作表內每一個棟別區塊，批次讀取非 `'補'` 工項列的儲存格值（`getValues`）、底色（`getBackgrounds`）、字色（`getFontColors`）與備註（`getNotes`），依 `orderedTasks` 重排寫回原區域並保持 `'補'` 預留列位於該棟最下方；前端儲存後重新同步，主看板與工班回報頁即套用最新工項順序。

---

## 6. 後續開發注意事項

1. **禁止破壞既有關聯協定**：
   - **未經我確認，不得修改既有的 Apps Script API 網址與試算表欄位索引順序。**
   - 保持 `POST` 請求使用 `mode: 'no-cors'`（因 Google Apps Script Web App 跨網域 POST 預設不支援 CORS preflight；修改 headers 或 mode 需同步確認後端設定）。
   - 保持 `sw.js` 中對 `script.google.com` 與非 `GET` 請求不快取的排除條件。
2. **本機快取相容性與核心體驗**：
   - 若調整前端資料結構，須相容既有 `localStorage['facade_sites_v2']` 與 `localStorage['site_tracker_recent_order']` 格式，避免更新後遺失現場本機紀錄或最近更新置頂順序。
   - 後續若再新增任何會寫入進度或工項的入口，**必須**呼叫 `promoteSiteToFront(siteName)` 維持最近更新案場自動置頂行為。
   - 若修改 `index.html`、`report.html`、`manifest.json` 或 `icon.svg` 且需強制客戶端更新快取，應同步遞增 `sw.js` 內的 `CACHE_NAME` 版本號。
3. **潛在邊界與細節提醒**：
   - `index.html` 中按鈕事件目前採內嵌字串拼接（如 `onclick="selectTask('${t}')"`），後續若工項或棟別名稱可能包含單引號/特殊字元，建議改為 `data-*` 屬性搭配事件委派以防 HTML 屬性跳脫問題。
   - 因 `POST` 使用 `no-cors`，瀏覽器無法讀取回應內容判斷遠端寫入是否成功；目前採樂觀更新（先寫本機再非同步推雲端），未來若要強化離線重送佇列（Retry Queue），應沿用相同的 `updateCell` / `addTask` payload 格式。
