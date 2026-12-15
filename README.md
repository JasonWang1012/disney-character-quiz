# 迪士尼角色看圖選名測驗

一個純 HTML / CSS / JavaScript 的靜態網頁小測驗，不需要任何建置步驟。

## 玩法

- 題庫共 60 個迪士尼角色（簡單 20、中等 20、困難 20）。
- 每次開始測驗，會從題庫隨機抽出 10 題：簡單 3 題、中等 4 題、困難 3 題，並依難度由簡單排到困難。
- 每題顯示一張角色圖片，下方有四個名字選項（附英文原名），選項每次隨機排序。
- 干擾選項會優先從題庫中「同難度、同類型」的角色挑選（例如公主配公主、老鼠配老鼠），避免重複或太容易排除。
- 點選後立刻顯示對錯、正確答案與一句角色小知識，再按「下一題」。
- 結束後顯示總分、各難度得分與評語，並可展開查看本次題目與答案。
- 按「重新開始」會重新抽題。

## 檔案

| 檔案 | 說明 |
| --- | --- |
| `index.html` | 網頁結構 |
| `style.css` | 樣式（手機友善） |
| `app.js` | 抽題、選項、計分等測驗邏輯 |
| `questions.js` | **題庫**，日後增修角色請改這個檔 |
| `images/` | 角色圖片（相對路徑，不使用外部連結） |

## 如何新增或修改題目

1. 把角色圖片放進 `images/`。
2. 在 `questions.js` 的 `QUESTIONS` 陣列加入一筆：

```js
{ id: "unique_id", name: "中文名", en: "English Name", film: "出處作品",
  difficulty: "easy", image: "images/xxx.webp", group: "princess",
  fact: "一句角色小知識" }
```

- `difficulty`：`"easy"`（簡單）、`"medium"`（中等）、`"hard"`（困難）。
- `group`：角色類型，用來挑干擾選項，可用 `princess`、`human`、`animal`、`duck`、`mouse`、`creature`、`villain`。
- 每次抽題數量可在 `questions.js` 最下方的 `QUIZ_CONFIG` 調整。

## 在本機開啟

直接用瀏覽器打開 `index.html` 即可，或在資料夾中執行：

```bash
python3 -m http.server 8000
```

再開啟 http://localhost:8000/ 。

## 版權說明

角色圖片來源為 Disney Fandom Wiki，圖片版權屬 Disney（The Walt Disney Company）。本網頁僅供個人學習使用，不作任何商業用途。本網頁與 Disney 無任何隸屬或合作關係。
