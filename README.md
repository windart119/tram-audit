# TRAM Audit 審核工具（網頁版）

審核承辦商 tree risk assessment 提交質素：Inventory Excel、相片紀錄、Form 1、Form 2。

**線上使用：** https://windart119.github.io/tram-audit/

整個網站係靜態頁，檔案只喺你嘅瀏覽器內處理，**唔會上傳到任何伺服器**。

## 功能

1. **Inventory Excel**：樹種中英對照、大樹分流、status、Form2 remedial、yellow reinspection、預計完成日期
2. **相片紀錄**：F1／F2／F3（如有標籤）；否則用 Form 1 Tree Overview 交叉核對
3. **Form 1**：Executive Summary／樹種分布對照 inventory
4. **Form 2**（可多份）：對照 inventory、occupancy、條件剔選與相片、風險欄位；巡查人員時間表與間隔

## 使用方法

1. 用 Chrome 或 Edge 打開 https://windart119.github.io/tram-audit/
2. 按「選擇資料夾…」揀成個提交資料夾，或分別揀 Inventory Excel、Form 1 PDF、多份 Form 2 PDF，以及可選嘅相片資料夾
3. 按「開始審核並下載 Excel」
4. 瀏覽器會下載一份審核報告（工作表同桌面免安裝版一致）

## 私隱

- 唔使登入
- 唔會把你嘅 Excel／PDF／相片傳到伺服器
- 樹種對照表同 PDF／Excel 解讀程式庫都一併放喺網站內

## 技術

- SheetJS（Excel 讀寫）
- PDF.js（PDF 文字擷取，排版近似 pdftotext -layout）
- 純前端，GitHub Pages 託管

## 本地預覽

    python3 -m http.server 8080
    # 然後打開 http://127.0.0.1:8080/

## 備註

供 Fung Fung／windart119 內部審核流程使用。倉庫不含 sample 提交檔案。
