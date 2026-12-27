# AI Creator Detect

手機優先嘅 Instagram 帳號同相片證據分析工具。網站用繁體中文，報告時間用香港時間。

## 本機運行

```sh
npm ci
npm test
npm run build
npm run preview
```

將 `dist/` 放喺 HTTPS 靜態網站嘅根目錄或子目錄。開發可用 `npm run dev`。Service Worker 只喺正式 build 啟用。

## 使用

貼上 Instagram 連結或揀圖片，再開始分析。喺報告嘅原始來源展開圖片，可核對 OCR 原文、改正文字同分類。只有你撳「保存報告」先會寫入本機 IndexedDB。原相唔會寫入資料庫。列印選單可以儲存為 PDF。

第一次有網絡時打開網站，等待設定頁顯示離線首頁已準備好，再完成一次圖片分析，等瀏覽器快取呢部裝置用到嘅分析資源。清除網站資料會清除紀錄同資源。

分析使用本機提供嘅 [Tesseract.js](https://github.com/naptha/tesseract.js)、[Tesseract.js Core](https://github.com/naptha/tesseract.js-core)、[英語及繁中語言資料](https://github.com/naptha/tessdata) 同 [Content Authenticity Initiative C2PA Web SDK](https://github.com/contentauth/c2pa-js)。版本同相依套件由 `package-lock.json` 鎖定。

## 判斷限制

只貼連結無法核實帳號身份。OCR 同外部結果係供核對嘅線索，網站按證據強度及來源關係出報告。C2PA 只適用於匯入檔案，並使用 SDK 本機信任驗證。社交平台轉存、截圖、重新壓縮同裁剪可能改變或移除原始資料。

第一版按匯入資料整理證據，沒有視覺 AI 模型，亦不會直接讀取 Instagram 頁面。外部偵測結果由使用者提供，僅供核對相應圖片。C2PA 沒有內置正式信任清單。SDK 回傳 `Valid` 表示驗證通過但簽署信任未核實，只有 `Trusted` 且無驗證衝突先會顯示已驗證來源。

貼上個人頁連結後，可加入「補充證據」。填寫 HTTPS 來源、必要原文或描述同獨立來源組別，再按實際核對情況確認。轉載同一原始來源請填同一組別。五級帳號判斷取決於符合條件嘅已確認證據。截圖辨識字眼留作待核實線索。

保存報告時，IndexedDB 會儲存結論、來源識別資料、必要辨識摘錄同你填寫嘅補充證據。完整辨識文字、座標、原圖同原始檔名只留喺今次分析。舊版已存報告可以重新保存以套用新格式，或者由紀錄頁刪除。清除瀏覽器網站資料後，報告可能無法恢復。

提交前用 `git diff --cached --name-only` 逐項核對，確保私人樣本、報告及瀏覽器測試輸出冇被加入。

Chrome 已安裝嘅環境可先開啟 `npm run preview`，再用 `node tests/browser-review.mjs /絕對路徑/node_modules/puppeteer-core` 檢查個案隔離、補充證據、清空暫存及 IndexedDB 寫入。
