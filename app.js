/* 迪士尼角色看圖選名 — 測驗邏輯（題庫在 questions.js） */
(function () {
  "use strict";

  var LEVELS = ["easy", "medium", "hard"];
  var LEVEL_LABEL = { easy: "簡單", medium: "中等", hard: "困難" };
  var MODES = ["easy", "medium", "hard", "mixed"];
  var ALL_MODES = MODES.concat(["survival"]);
  var MODE_LABEL = { easy: "簡單", medium: "中等", hard: "困難", mixed: "混合挑戰", survival: "生存模式" };
  var SURVIVAL_LIVES = 3;
  /* 生存模式難度比例（簡單／中等／困難），依題號決定 */
  var SURVIVAL_RAMP = [
    { until: 10, w: { easy: 0.80, medium: 0.15, hard: 0.05 } },
    { until: 25, w: { easy: 0.35, medium: 0.45, hard: 0.20 } },
    { until: 39, w: { easy: 0.10, medium: 0.45, hard: 0.45 } },
    { until: Infinity, w: { easy: 0.05, medium: 0.20, hard: 0.75 } }
  ];
  var QUESTIONS_PER_ROUND = 10;
  var STORAGE_KEY = "disneyQuiz.best.v1";
  var APP_VERSION = "11";  // 與 index.html 的 ?v= 、sw.js 快取名稱同步

  var $ = function (id) { return document.getElementById(id); };
  var screens = { start: $("screen-start"), quiz: $("screen-quiz"), result: $("screen-result") };

  var mode = "mixed";  // 目前選擇的模式：easy / medium / hard / mixed
  var quiz = [];       // 本次抽出的題目
  var index = 0;       // 目前題號
  var answers = [];    // 每題作答紀錄 { q, picked, correct }
  var streak = 0;      // 目前連續答對數
  var bestStreak = 0;  // 本輪最長連擊
  var lastQuizIds = {}; // 各模式上一輪抽到的角色
  var silSelected = false; // 開始畫面的「剪影模式」開關
  var silRound = false;    // 本輪是否為剪影模式
  var HINTS_PER_ROUND = 3; // 剪影模式每局可用的提示次數
  var hintsLeft = HINTS_PER_ROUND;
  var hintsUsed = 0;
  var qHintLevel = 0;      // 這一題已用的提示：0 無、1 顯示出處、2 再刪掉兩個錯誤選項
  var answered = false;    // 這一題是否已作答
  var lives = SURVIVAL_LIVES;   // 生存模式剩餘生命
  var survivalUsed = {};       // 生存模式本局已出過的角色 id
  var SIL_PREF_KEY = "disneyQuiz.silhouette.v1";

  /* 剪影圖：images/xxx.webp -> images/cutout/xxx.webp（去背後的透明圖，顯示時用 CSS 塗黑） */
  function silSrc(q) { return q.image.replace(/^images\//, "images/cutout/"); }
  function silAvailable(q) { return !q.noSilhouette; }
  function silBankSize() { return QUESTIONS.filter(silAvailable).length; }

  function shuffle(arr) {
    var a = arr.slice();
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }

  function show(name) {
    Object.keys(screens).forEach(function (k) { screens[k].hidden = k !== name; });
    window.scrollTo(0, 0);
  }

  /* forSil：剪影模式可用的角色（排除剪影無法辨識、標記 noSilhouette 的角色） */
  function bankOf(level, forSil) {
    return QUESTIONS.filter(function (q) { return q.difficulty === level && (!forSil || silAvailable(q)); });
  }

  function bankCount(level, forSil) {
    return bankOf(level, forSil).length;
  }

  /* ===== 最高分（localStorage，依模式分開記錄） ===== */
  function loadBests() {
    try {
      var raw = window.localStorage.getItem(STORAGE_KEY);
      var data = raw ? JSON.parse(raw) : {};
      return data && typeof data === "object" ? data : {};
    } catch (e) {
      return {};
    }
  }

  function saveBests(data) {
    try { window.localStorage.setItem(STORAGE_KEY, JSON.stringify(data)); } catch (e) { /* 無法儲存時略過 */ }
  }

  function getBest(m, forSil) {
    var b = loadBests()[forSil ? "sil:" + m : m];
    if (!b || typeof b.score !== "number") return null;
    return { score: b.score, streak: typeof b.streak === "number" ? b.streak : 0, total: b.total || QUESTIONS_PER_ROUND };
  }

  /* 回傳是否破紀錄（分數較高，或同分但最長連擊較長） */
  function updateBest(m, s, st, total, forSil) {
    var key = forSil ? "sil:" + m : m;
    var data = loadBests();
    var prev = data[key];
    var isNew = false;
    if (!prev || typeof prev.score !== "number") {
      isNew = s > 0; // 第一次遊玩且有得分才算新紀錄
      data[key] = { score: s, streak: st, total: total };
    } else if (s > prev.score || (s === prev.score && st > (prev.streak || 0))) {
      isNew = true;
      data[key] = { score: s, streak: Math.max(st, prev.streak || 0), total: total };
    } else if (st > (prev.streak || 0)) {
      data[key] = { score: prev.score, streak: st, total: prev.total || total };
    }
    saveBests(data);
    return isNew;
  }

  function renderStart() {
    var fs = silSelected;
    $("bank-total").textContent = fs ? silBankSize() : QUESTIONS.length;
    $("bank-counts").textContent = LEVELS.map(function (l) { return LEVEL_LABEL[l] + " " + bankCount(l, fs); }).join("、");
    $("sil-toggle").checked = fs;
    $("sil-toggle-wrap").classList.toggle("on", fs);
    ALL_MODES.forEach(function (m) {
      var bankEl = document.querySelector('[data-bank="' + m + '"]');
      var bestEl = document.querySelector('[data-best="' + m + '"]');
      var count = (m === "mixed" || m === "survival") ? (fs ? silBankSize() : QUESTIONS.length) : bankCount(m, fs);
      bankEl.textContent = "題庫 " + count + " 題";
      var best = getBest(m, fs);
      if (m === "survival") {
        bestEl.textContent = best ? "最高分 " + fmtScore(best.score) + "・最佳連擊 " + best.streak : "最高分：尚無紀錄";
      } else {
        bestEl.textContent = best ? "最高分 " + best.score + " / " + best.total + "・最佳連擊 " + best.streak : "最高分：尚無紀錄";
      }
    });
  }

  /* ===== 抽題 ===== */
  /* 從某個難度的題庫抽 n 題，盡量避免和同模式上一輪重複 */
  function pickFromLevel(level, n, avoid, forSil) {
    var pool = bankOf(level, forSil);
    var want = Math.min(n, pool.length);
    var fresh = pool.filter(function (q) { return avoid.indexOf(q.id) === -1; });
    var chosen = shuffle(fresh).slice(0, want);
    if (chosen.length < want) {
      var rest = shuffle(pool.filter(function (q) { return chosen.indexOf(q) === -1; }));
      chosen = chosen.concat(rest.slice(0, want - chosen.length));
    }
    return shuffle(chosen);
  }

  /* ===== 生存模式抽題 ===== */
  function survivalBank(forSil) {
    return QUESTIONS.filter(function (q) { return !forSil || silAvailable(q); });
  }

  function survivalWeights(n) {
    for (var i = 0; i < SURVIVAL_RAMP.length; i++) {
      if (n <= SURVIVAL_RAMP[i].until) return SURVIVAL_RAMP[i].w;
    }
    return SURVIVAL_RAMP[SURVIVAL_RAMP.length - 1].w;
  }

  /* 抽生存模式第 n 題：依題號的難度比例抽難度，再從該難度還沒出過的角色中隨機挑一個。
     同一局不重複；整個題庫都出過後才重新開始（極少發生）。 */
  function drawSurvivalQuestion(n, forSil) {
    var bank = survivalBank(forSil);
    var unused = bank.filter(function (q) { return !survivalUsed[q.id]; });
    if (!unused.length) {
      survivalUsed = {};
      unused = bank;
    }
    var w = survivalWeights(n);
    var avail = LEVELS.filter(function (l) { return unused.some(function (q) { return q.difficulty === l; }); });
    var total = avail.reduce(function (sum, l) { return sum + w[l]; }, 0);
    var r = Math.random() * total;
    var level = avail[avail.length - 1];
    for (var i = 0; i < avail.length; i++) {
      r -= w[avail[i]];
      if (r < 0) { level = avail[i]; break; }
    }
    var pool = unused.filter(function (q) { return q.difficulty === level; });
    var q = pool[Math.floor(Math.random() * pool.length)];
    survivalUsed[q.id] = true;
    return q;
  }

  /* 依模式抽題：單一難度抽 10 題；混合挑戰依 QUIZ_CONFIG（簡 3／中 4／困 3）並由易到難排列 */
  /* 預先抽好的題目依「模式＋是否剪影」分開存放 */
  function roundKey(m, forSil) { return forSil ? "sil:" + m : m; }

  function drawQuiz(m, forSil) {
    m = m || mode;
    forSil = !!forSil;
    var lk = roundKey(m, forSil);
    var avoid = lastQuizIds[lk] || [];
    var picked = [];
    if (m === "mixed") {
      LEVELS.forEach(function (level) {
        picked = picked.concat(pickFromLevel(level, QUIZ_CONFIG[level] || 0, avoid, forSil));
      });
    } else {
      picked = pickFromLevel(m, QUESTIONS_PER_ROUND, avoid, forSil);
    }
    lastQuizIds[lk] = picked.map(function (q) { return q.id; });
    return picked;
  }

  /* 挑 3 個干擾選項：一定和題目同一個分類（category：男生／女生／動物／無性別生物），
     優先同難度，不夠時再從相鄰難度、最後從其他難度補。名稱不重複。 */
  function buildOptions(q) {
    var others = QUESTIONS.filter(function (o) { return o.id !== q.id && o.category === q.category; });
    var li = LEVELS.indexOf(q.difficulty);
    var dist = function (o) { return Math.abs(LEVELS.indexOf(o.difficulty) - li); };
    var tiers = [
      others.filter(function (o) { return dist(o) === 0; }),
      others.filter(function (o) { return dist(o) === 1; }),
      others.filter(function (o) { return dist(o) >= 2; })
    ];
    var chosen = [];
    var names = {};
    names[q.name] = true;
    for (var t = 0; t < tiers.length && chosen.length < 3; t++) {
      var tier = shuffle(tiers[t]);
      for (var i = 0; i < tier.length && chosen.length < 3; i++) {
        if (!names[tier[i].name]) { names[tier[i].name] = true; chosen.push(tier[i]); }
      }
    }
    return shuffle([q].concat(chosen));
  }

  /* ===== 圖片預先載入 ===== */
  var imageCache = {};   // src -> { img: Image, ready: bool, promise: Promise }

  function preloadImage(src, highPriority) {
    if (imageCache[src]) return imageCache[src];
    var entry = { img: new Image(), ready: false, failed: false };
    if (highPriority && "fetchPriority" in entry.img) entry.img.fetchPriority = "high";
    entry.img.decoding = "async";
    entry.promise = new Promise(function (resolve) {
      var finish = function (failed) {
        entry.ready = true;
        entry.failed = !!failed;
        resolve(entry);
      };
      entry.img.onload = function () {
        // 先解碼完成再算載入完成，顯示時就不會有延遲
        if (entry.img.decode) entry.img.decode().then(function () { finish(false); }, function () { finish(false); });
        else finish(false);
      };
      entry.img.onerror = function () { finish(true); };
    });
    entry.img.src = src;
    imageCache[src] = entry;
    return entry;
  }

  function isImageReady(src) {
    var e = imageCache[src];
    return !!(e && e.ready && !e.failed);
  }

  /* 先載入第 1 題，其餘題目在背景載入 */
  function preloadQuizImages(list, forSil) {
    if (!list.length) return;
    // 剪影模式：先載第 1 題的剪影與原圖（原圖作答後才顯示），其餘題目的剪影接著載
    if (forSil) preloadImage(silSrc(list[0]), true);
    preloadImage(list[0].image, true);
    var rest = list.slice(1);
    if (forSil) rest.forEach(function (q) { preloadImage(silSrc(q), false); });
    rest.forEach(function (q) {
      var e = preloadImage(q.image, false);
      if ("fetchPriority" in e.img && e.img.fetchPriority !== "high") e.img.fetchPriority = "low";
    });
  }

  /* ===== 背景預載（頁面一開啟就開始，不必等按「開始」） ===== */
  var MAX_BG = 6;          // 背景同時下載的圖片數（瀏覽器對同一網站本來就約 6 條連線）
  var bgQueue = [];        // 等待下載的圖片網址（前面的先載）
  var bgActive = 0;
  var nextRound = {};      // 各模式「預先抽好」的下一輪題目

  function bgPump() {
    while (bgActive < MAX_BG && bgQueue.length) {
      var src = bgQueue.shift();
      if (imageCache[src]) continue;
      bgActive++;
      var e = preloadImage(src, false);
      if ("fetchPriority" in e.img) e.img.fetchPriority = "low";
      e.promise.then(function () { bgActive--; bgPump(); });
    }
  }

  /* 加入背景佇列；front 為 true 時插到最前面（保持傳入順序） */
  function bgEnqueue(srcs, front) {
    var seen = {};
    var fresh = srcs.filter(function (s) {
      if (imageCache[s] || seen[s] || bgQueue.indexOf(s) !== -1) return false;
      seen[s] = true;
      return true;
    });
    if (front) {
      var set = {};
      srcs.forEach(function (s) { set[s] = true; });
      bgQueue = fresh.concat(bgQueue.filter(function (s) { return !set[s]; }));
    } else {
      bgQueue = bgQueue.concat(fresh);
    }
    bgPump();
  }

  /* 預先抽好某模式的下一輪題目，並優先預載它的圖片 */
  function prepareRound(m, front, forSil) {
    var k = roundKey(m, forSil);
    nextRound[k] = drawQuiz(m, forSil);
    var srcs = nextRound[k].map(function (q) { return q.image; });
    if (forSil) srcs = nextRound[k].map(silSrc).concat(srcs);
    bgEnqueue(srcs, front);
  }

  /* 頁面載入後：先載每個模式第 1 題，再載各模式整輪，最後把整個題庫慢慢載入快取 */
  function warmUp() {
    MODES.forEach(function (m) {
      nextRound[m] = drawQuiz(m, false);
      nextRound[roundKey(m, true)] = drawQuiz(m, true);
    });
    var firsts = MODES.map(function (m) { return nextRound[m][0].image; });
    var rounds = [];
    MODES.forEach(function (m) { nextRound[m].forEach(function (q) { rounds.push(q.image); }); });
    var rest = shuffle(QUESTIONS).map(function (q) { return q.image; });
    var silRounds = [];
    MODES.forEach(function (m) { nextRound[roundKey(m, true)].forEach(function (q) { silRounds.push(silSrc(q)); }); });
    var silRest = shuffle(QUESTIONS.filter(silAvailable)).map(silSrc);
    if (silSelected) {
      // 剪影模式開著：剪影圖優先
      bgEnqueue(silRounds.concat(firsts).concat(rounds).concat(rest).concat(silRest), false);
    } else {
      bgEnqueue(firsts.concat(rounds).concat(rest).concat(silRounds).concat(silRest), false);
    }
  }

  function isSurvival() { return mode === "survival"; }

  function startQuiz(m) {
    if (m && ALL_MODES.indexOf(m) !== -1) mode = m;
    silRound = silSelected;
    lives = SURVIVAL_LIVES;
    if (isSurvival()) {
      survivalUsed = {};
      quiz = [drawSurvivalQuestion(1, silRound)];
      preloadQuizImages(quiz, silRound);
    } else {
      var k = roundKey(mode, silRound);
      quiz = nextRound[k] || drawQuiz(mode, silRound);
      nextRound[k] = null;
      preloadQuizImages(quiz, silRound);
      // 按下開始後，立刻為「再玩一次」預抽下一輪並在背景載入
      setTimeout(function () { prepareRound(mode, true, silRound); }, 0);
    }
    index = 0;
    answers = [];
    streak = 0;
    bestStreak = 0;
    hintsLeft = HINTS_PER_ROUND;
    hintsUsed = 0;
    show("quiz");
    renderQuestion();
  }

  /* 計分：答對 1 分；剪影模式用過提示才答對的題目只得 0.5 分 */
  function score() {
    return answers.reduce(function (sum, a) {
      if (!a.correct) return sum;
      return sum + (a.hints > 0 ? 0.5 : 1);
    }, 0);
  }

  function fmtScore(n) {
    return String(Math.round(n * 10) / 10);
  }

  /* ===== 剪影模式提示 ===== */
  function renderHint() {
    var area = $("hint-area");
    area.hidden = !silRound;
    if (!silRound) return;
    var btn = $("btn-hint");
    btn.textContent = "💡 提示（剩 " + hintsLeft + " 次）";
    btn.disabled = answered || hintsLeft <= 0 || qHintLevel >= 2;
    var film = $("hint-film");
    if (qHintLevel >= 1) {
      film.textContent = "出自《" + quiz[index].film + "》";
      film.hidden = false;
    } else {
      film.hidden = true;
      film.textContent = "";
    }
  }

  function useHint() {
    if (!silRound || answered || hintsLeft <= 0 || qHintLevel >= 2) return;
    var q = quiz[index];
    hintsLeft--;
    hintsUsed++;
    qHintLevel++;
    if (qHintLevel === 2) {
      // 刪掉兩個錯誤選項
      var wrong = shuffle(Array.prototype.filter.call($("q-options").querySelectorAll(".option"), function (b) {
        return b.dataset.id !== q.id && !b.disabled;
      }));
      wrong.slice(0, 2).forEach(function (b) {
        b.disabled = true;
        b.classList.add("eliminated");
      });
    }
    renderHint();
  }

  function renderLives() {
    var el = $("q-lives");
    el.hidden = !isSurvival();
    if (!isSurvival()) return;
    var html = "";
    for (var i = 0; i < SURVIVAL_LIVES; i++) {
      html += i < lives ? "❤️" : '<span class="lost">🖤</span>';
    }
    el.innerHTML = html;
    el.setAttribute("aria-label", "剩餘生命 " + lives + " 條");
  }

  function renderStreak() {
    var el = $("q-streak");
    if (streak >= 2) {
      el.textContent = "🔥 連擊 " + streak;
      el.hidden = false;
    } else {
      el.hidden = true;
    }
  }

  function renderQuestion() {
    var q = quiz[index];
    answered = false;
    qHintLevel = 0;
    $("q-progress").textContent = isSurvival() ? "第 " + (index + 1) + " 題" : "第 " + (index + 1) + " / " + quiz.length + " 題";
    var badge = $("q-difficulty");
    badge.textContent = "難度：" + LEVEL_LABEL[q.difficulty];
    badge.className = "badge " + q.difficulty;
    $("q-score").textContent = "目前得分 " + fmtScore(score());
    $("q-mode").textContent = "模式：" + MODE_LABEL[mode] + (silRound ? (isSurvival() ? "・🖤 剪影" : "・🖤 剪影模式") : "");
    renderStreak();
    renderLives();
    $("q-bar").style.width = (isSurvival() ? 0 : index / quiz.length * 100) + "%";

    showQuestionImage(q);

    var box = $("q-options");
    box.innerHTML = "";
    buildOptions(q).forEach(function (opt) {
      var b = document.createElement("button");
      b.type = "button";
      b.className = "option";
      b.dataset.id = opt.id;
      b.appendChild(document.createTextNode(opt.name));
      var small = document.createElement("small");
      small.textContent = opt.en;
      b.appendChild(small);
      b.addEventListener("click", function () { answer(opt, b); });
      box.appendChild(b);
    });

    $("q-feedback").hidden = true;
    $("btn-next").hidden = true;
    renderHint();
  }

  var imageToken = 0;   // 避免較慢載入的舊題圖片覆蓋新題

  function setImageLoading(loading) {
    var wrap = $("image-wrap");
    var img = $("q-image");
    wrap.classList.toggle("loading", loading);
    img.hidden = loading;
  }

  /* ===== 剪影模式的圖片顯示 ===== */
  function resetSilhouetteLayer() {
    var wrap = $("image-wrap");
    var sil = $("q-silhouette");
    wrap.classList.remove("sil-mode", "sil-pending", "sil-revealed");
    sil.hidden = true;
    sil.removeAttribute("src");
  }

  function showSilhouetteQuestion(q) {
    var token = ++imageToken;
    var wrap = $("image-wrap");
    var img = $("q-image");
    var sil = $("q-silhouette");
    var src = silSrc(q);
    // 換題時不要延續上一題亮出原圖的淡入淡出，直接回到剪影狀態
    wrap.classList.add("sil-noanim", "sil-mode", "sil-pending");
    wrap.classList.remove("sil-revealed");
    void wrap.offsetWidth;
    requestAnimationFrame(function () { requestAnimationFrame(function () { wrap.classList.remove("sil-noanim"); }); });
    preloadImage(q.image, false); // 原圖先在背景載好，作答後立刻亮出
    var entry = preloadImage(src, index === 0);
    sil.alt = "";
    img.alt = "第 " + (index + 1) + " 題的角色剪影";

    function showSil() {
      sil.src = src;
      sil.hidden = false;
      // 原圖放在剪影底下（透明），作答後淡入
      img.src = q.image;
      img.hidden = false;
      wrap.classList.remove("loading");
    }
    function fallbackOriginal() {
      // 剪影載入失敗時直接顯示原圖，題目仍可作答
      resetSilhouetteLayer();
      img.src = q.image;
      img.alt = "第 " + (index + 1) + " 題的角色圖片";
      img.hidden = false;
      wrap.classList.remove("loading");
    }

    if (isImageReady(src)) { showSil(); return; }
    sil.hidden = true;
    sil.removeAttribute("src");
    img.hidden = true;
    img.removeAttribute("src");
    wrap.classList.add("loading");
    $("image-placeholder").lastElementChild.textContent = "圖片載入中…";
    entry.promise.then(function (e) {
      if (token !== imageToken) return;
      if (e.failed) {
        var orig = preloadImage(q.image, true);
        orig.promise.then(function (o) {
          if (token !== imageToken) return;
          if (o.failed) { $("image-placeholder").lastElementChild.textContent = "圖片載入失敗"; return; }
          fallbackOriginal();
        });
        return;
      }
      showSil();
    });
  }

  /* 作答後：剪影淡出、原圖淡入 */
  function revealSilhouette(q) {
    if (!silRound) return;
    var token = imageToken;
    var wrap = $("image-wrap");
    if (!wrap.classList.contains("sil-mode")) return;
    var img = $("q-image");
    var entry = preloadImage(q.image, true);
    entry.promise.then(function (e) {
      if (token !== imageToken || e.failed) return;
      img.src = q.image;
      img.alt = "第 " + (index + 1) + " 題的角色圖片：" + q.name;
      img.hidden = false;
      wrap.classList.remove("sil-pending");
      wrap.classList.add("sil-revealed");
    });
  }

  /* 顯示這一題的圖片：已預載完成就立即顯示；否則先隱藏舊圖、顯示載入佔位，等新圖載入後才換上 */
  function showQuestionImage(q) {
    if (silRound) { showSilhouetteQuestion(q); return; }
    var token = ++imageToken;
    var img = $("q-image");
    var alt = "第 " + (index + 1) + " 題的角色圖片";
    var entry = preloadImage(q.image, index === 0);
    if (index === 0) img.setAttribute("fetchpriority", "high");
    else img.removeAttribute("fetchpriority");
    resetSilhouetteLayer();

    if (isImageReady(q.image)) {
      img.src = q.image;
      img.alt = alt;
      setImageLoading(false);
      return;
    }

    // 還沒載好：不顯示上一題的圖
    img.removeAttribute("src");
    img.alt = alt;
    setImageLoading(true);
    $("image-placeholder").lastElementChild.textContent = "圖片載入中…";
    entry.promise.then(function (e) {
      if (token !== imageToken) return;
      if (e.failed) {
        $("image-placeholder").lastElementChild.textContent = "圖片載入失敗";
        return;
      }
      img.src = q.image;
      setImageLoading(false);
    });
  }

  function answer(opt, btn) {
    var q = quiz[index];
    if (answered) return;
    answered = true;
    var correct = opt.id === q.id;
    answers.push({ q: q, picked: opt, correct: correct, hints: silRound ? qHintLevel : 0 });

    if (correct) {
      streak++;
      if (streak > bestStreak) bestStreak = streak;
    } else {
      streak = 0;
      if (isSurvival()) lives = Math.max(0, lives - 1);
    }
    renderLives();

    var buttons = $("q-options").querySelectorAll(".option");
    Array.prototype.forEach.call(buttons, function (b) {
      b.disabled = true;
      if (b.dataset.id === q.id) b.classList.add("correct");
      else if (b === btn) b.classList.add("wrong");
      else b.classList.add("dim");
    });

    var fb = $("q-feedback");
    fb.hidden = false;
    fb.className = "feedback " + (correct ? "ok" : "bad");
    $("fb-result").textContent = correct ? "✔ 答對了！" : "✘ 答錯了";
    var fbStreak = $("fb-streak");
    if (correct && streak >= 2) {
      fbStreak.textContent = "🔥 連續答對 " + streak + " 題！";
      fbStreak.hidden = false;
    } else if (!correct) {
      fbStreak.textContent = "連擊中斷";
      fbStreak.hidden = bestStreak < 2; // 本輪還沒有連擊過就不特別提示
    } else {
      fbStreak.hidden = true;
    }
    $("fb-answer").textContent = "正確答案：" + q.name + "（" + q.en + "）｜出處：" + q.film;
    $("fb-fact").textContent = "💡 " + q.fact;
    if (silRound && correct && qHintLevel > 0) {
      $("fb-result").textContent = "✔ 答對了！（用了提示，得 0.5 分）";
    }
    revealSilhouette(q);
    renderHint();
    $("q-score").textContent = "目前得分 " + fmtScore(score());
    renderStreak();

    var next = $("btn-next");
    if (isSurvival()) next.textContent = lives <= 0 ? "查看結果" : "下一題";
    else next.textContent = index + 1 < quiz.length ? "下一題" : "查看結果";
    next.hidden = false;
    next.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  function nextQuestion() {
    if (!answered) return; // 還沒作答不能跳題
    if (isSurvival()) {
      if (lives <= 0) { showResult(); return; }
      index++;
      if (index >= quiz.length) {
        var nq = drawSurvivalQuestion(index + 1, silRound);
        quiz.push(nq);
        preloadImage(nq.image, true);
        if (silRound) preloadImage(silSrc(nq), true);
      }
      renderQuestion();
      window.scrollTo(0, 0);
      return;
    }
    if (index + 1 < quiz.length) {
      index++;
      renderQuestion();
      window.scrollTo(0, 0);
    } else {
      showResult();
    }
  }

  function survivalComment(s) {
    if (s >= 40) return "太強了！你在生存模式撐過了最難的關卡！✨";
    if (s >= 25) return "很厲害！已經撐到難題變多的階段了！";
    if (s >= 12) return "不錯喔！再多撐幾題就能挑戰更難的角色。";
    if (s >= 5) return "還可以，多熟悉一些角色就能撐得更久！";
    return "沒關係，多玩幾次就能撐得更久！";
  }

  function comment(s, total) {
    var r = total ? s / total : 0;
    if (r === 1) return "太厲害了！全部答對，你是真正的迪士尼角色達人！✨";
    if (r >= 0.8) return "很棒！你對迪士尼角色非常熟悉！";
    if (r >= 0.6) return "不錯喔！再多看幾部經典動畫就能更上一層樓。";
    if (r >= 0.4) return "還可以，冷門角色比較難，再挑戰一次看看！";
    return "沒關係，多玩幾次就會越來越熟悉這些角色！";
  }

  function showResult() {
    var surv = isSurvival();
    var total = surv ? answers.length : quiz.length; // 生存模式：本局實際作答的題數
    var s = score();
    var isNew = updateBest(mode, s, bestStreak, total, silRound);

    $("r-mode").textContent = "模式：" + MODE_LABEL[mode] + (silRound ? "・🖤 剪影模式" : "");
    document.querySelector("#screen-result h2").textContent = surv ? "生存結束" : "測驗結束";
    $("r-score").textContent = fmtScore(s);
    $("r-total").textContent = total;
    $("r-total").hidden = surv; // 生存模式沒有固定題數，只顯示答對題數（分數）
    document.querySelector(".final-score").childNodes.forEach(function (n) {
      if (n.nodeType === 3 && n.textContent.indexOf("/") !== -1) n.textContent = surv ? "" : " / ";
    });
    $("r-reached-item").hidden = !surv;
    $("r-reached").textContent = "第 " + answers.length + " 題";
    $("r-stats").style.gridTemplateColumns = surv ? "repeat(2, 1fr)" : "";
    $("btn-replay").textContent = surv ? "再玩一次（生存模式）" : "再玩一次（同難度）";
    $("r-newrecord").hidden = !isNew;
    var rh = $("r-hints");
    rh.hidden = !silRound;
    rh.textContent = silRound ? "💡 使用提示：" + hintsUsed + " 次（共 " + HINTS_PER_ROUND + " 次）" : "";
    $("r-comment").textContent = surv ? survivalComment(s) : comment(s, total);
    $("r-streak").textContent = bestStreak;
    var best = getBest(mode, silRound);
    $("r-best").textContent = best ? (surv ? fmtScore(best.score) : fmtScore(best.score) + " / " + best.total) : "—";
    $("r-best-streak").textContent = best ? best.streak : "—";

    var bd = $("r-breakdown");
    bd.innerHTML = "";
    var levelsUsed = LEVELS.filter(function (level) {
      return answers.some(function (a) { return a.q.difficulty === level; });
    });
    bd.hidden = surv || levelsUsed.length < 2; // 單一難度模式不需要分難度統計
    levelsUsed.forEach(function (level) {
      var list = answers.filter(function (a) { return a.q.difficulty === level; });
      var li = document.createElement("li");
      var strong = document.createElement("strong");
      strong.textContent = fmtScore(list.reduce(function (sum, a) { return sum + (a.correct ? (a.hints > 0 ? 0.5 : 1) : 0); }, 0)) + " / " + list.length;
      li.appendChild(document.createTextNode(LEVEL_LABEL[level]));
      li.appendChild(strong);
      bd.appendChild(li);
    });

    var ol = $("r-list");
    ol.innerHTML = "";
    answers.forEach(function (a) {
      var li = document.createElement("li");
      var img = document.createElement("img");
      img.src = a.q.image;
      img.alt = a.q.name;
      img.loading = "lazy";
      img.decoding = "async";
      var div = document.createElement("div");
      var mark = document.createElement("span");
      mark.className = a.correct ? "mark-ok" : "mark-bad";
      mark.textContent = a.correct ? "✔ " : "✘ ";
      div.appendChild(mark);
      div.appendChild(document.createTextNode(a.q.name + "（" + a.q.en + "）"));
      var small = document.createElement("div");
      small.className = "small";
      small.textContent = LEVEL_LABEL[a.q.difficulty] + (a.correct ? "" : "｜你選了：" + a.picked.name);
      div.appendChild(small);
      li.appendChild(img);
      li.appendChild(div);
      ol.appendChild(li);
    });

    show("result");
  }

  function goToStart() {
    renderStart();
    show("start");
  }

  // 初始化
  renderStart();
  if (document.readyState === "complete") warmUp();
  else window.addEventListener("load", warmUp);

  // Service Worker：圖片快取優先，第二次造訪即使離線也能顯示（版本號與 index.html 的 ?v= 一致）
  if ("serviceWorker" in navigator && /^https?:$/.test(location.protocol)) {
    window.addEventListener("load", function () {
      navigator.serviceWorker.register("sw.js?v=" + APP_VERSION).catch(function () { /* 註冊失敗時略過，網站仍可正常使用 */ });
    });
  }

  // 剪影模式開關（記住上次的選擇）
  try { silSelected = window.localStorage.getItem(SIL_PREF_KEY) === "1"; } catch (e) { silSelected = false; }
  renderStart();
  $("sil-toggle").addEventListener("change", function () {
    silSelected = this.checked;
    try { window.localStorage.setItem(SIL_PREF_KEY, silSelected ? "1" : "0"); } catch (e) { /* 略過 */ }
    renderStart();
    if (silSelected) {
      var srcs = [];
      MODES.forEach(function (m) { (nextRound[roundKey(m, true)] || []).forEach(function (q) { srcs.push(silSrc(q)); }); });
      bgEnqueue(srcs.concat(shuffle(QUESTIONS.filter(silAvailable)).map(silSrc)), true);
    }
  });

  Array.prototype.forEach.call(document.querySelectorAll(".mode-btn"), function (btn) {
    btn.addEventListener("click", function () { startQuiz(btn.dataset.mode); });
  });
  $("btn-hint").addEventListener("click", useHint);
  $("btn-next").addEventListener("click", nextQuestion);
  $("btn-replay").addEventListener("click", function () { startQuiz(mode); });
  $("btn-change").addEventListener("click", goToStart);

  // 提供測試用
  window.__quizDebug = {
    drawQuiz: drawQuiz,
    buildOptions: buildOptions,
    isImageReady: isImageReady,
    getQuiz: function () { return quiz; },
    getLives: function () { return lives; },
    drawSurvivalQuestion: drawSurvivalQuestion,
    resetSurvival: function () { survivalUsed = {}; },
    survivalWeights: survivalWeights,
    getMode: function () { return mode; },
    isSilhouetteRound: function () { return silRound; },
    silSrc: silSrc,
    getBests: loadBests,
    getNextRound: function (m) { return nextRound[m]; },
    bgPending: function () { return bgQueue.length + bgActive; },
    cacheSize: function () { return Object.keys(imageCache).length; }
  };
})();
