/* 迪士尼角色看圖選名 — 測驗邏輯（題庫在 questions.js） */
(function () {
  "use strict";

  var LEVELS = ["easy", "medium", "hard"];
  var LEVEL_LABEL = { easy: "簡單", medium: "中等", hard: "困難" };
  var MODES = ["easy", "medium", "hard", "mixed"];
  var MODE_LABEL = { easy: "簡單", medium: "中等", hard: "困難", mixed: "混合挑戰" };
  var QUESTIONS_PER_ROUND = 10;
  var STORAGE_KEY = "disneyQuiz.best.v1";
  var APP_VERSION = "6";  // 與 index.html 的 ?v= 、sw.js 快取名稱同步

  // 相近的角色類型：同類型不夠時，從這些類型補干擾選項，避免干擾選項太明顯
  var SIMILAR_GROUPS = {
    princess: ["human"],
    human: ["princess"],
    animal: ["mouse", "duck", "creature"],
    mouse: ["animal", "duck"],
    duck: ["animal", "mouse"],
    creature: ["animal"],
    villain: ["human", "creature", "animal"]
  };

  var $ = function (id) { return document.getElementById(id); };
  var screens = { start: $("screen-start"), quiz: $("screen-quiz"), result: $("screen-result") };

  var mode = "mixed";  // 目前選擇的模式：easy / medium / hard / mixed
  var quiz = [];       // 本次抽出的題目
  var index = 0;       // 目前題號
  var answers = [];    // 每題作答紀錄 { q, picked, correct }
  var streak = 0;      // 目前連續答對數
  var bestStreak = 0;  // 本輪最長連擊
  var lastQuizIds = {}; // 各模式上一輪抽到的角色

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

  function bankOf(level) {
    return QUESTIONS.filter(function (q) { return q.difficulty === level; });
  }

  function bankCount(level) {
    return bankOf(level).length;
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

  function getBest(m) {
    var b = loadBests()[m];
    if (!b || typeof b.score !== "number") return null;
    return { score: b.score, streak: typeof b.streak === "number" ? b.streak : 0, total: b.total || QUESTIONS_PER_ROUND };
  }

  /* 回傳是否破紀錄（分數較高，或同分但最長連擊較長） */
  function updateBest(m, s, st, total) {
    var data = loadBests();
    var prev = data[m];
    var isNew = false;
    if (!prev || typeof prev.score !== "number") {
      isNew = s > 0; // 第一次遊玩且有得分才算新紀錄
      data[m] = { score: s, streak: st, total: total };
    } else if (s > prev.score || (s === prev.score && st > (prev.streak || 0))) {
      isNew = true;
      data[m] = { score: s, streak: Math.max(st, prev.streak || 0), total: total };
    } else if (st > (prev.streak || 0)) {
      data[m] = { score: prev.score, streak: st, total: prev.total || total };
    }
    saveBests(data);
    return isNew;
  }

  function renderStart() {
    $("bank-total").textContent = QUESTIONS.length;
    $("bank-counts").textContent = LEVELS.map(function (l) { return LEVEL_LABEL[l] + " " + bankCount(l); }).join("、");
    MODES.forEach(function (m) {
      var bankEl = document.querySelector('[data-bank="' + m + '"]');
      var bestEl = document.querySelector('[data-best="' + m + '"]');
      var count = m === "mixed" ? QUESTIONS.length : bankCount(m);
      bankEl.textContent = "題庫 " + count + " 題";
      var best = getBest(m);
      bestEl.textContent = best ? "最高分 " + best.score + " / " + best.total + "・最佳連擊 " + best.streak : "最高分：尚無紀錄";
    });
  }

  /* ===== 抽題 ===== */
  /* 從某個難度的題庫抽 n 題，盡量避免和同模式上一輪重複 */
  function pickFromLevel(level, n, avoid) {
    var pool = bankOf(level);
    var want = Math.min(n, pool.length);
    var fresh = pool.filter(function (q) { return avoid.indexOf(q.id) === -1; });
    var chosen = shuffle(fresh).slice(0, want);
    if (chosen.length < want) {
      var rest = shuffle(pool.filter(function (q) { return chosen.indexOf(q) === -1; }));
      chosen = chosen.concat(rest.slice(0, want - chosen.length));
    }
    return shuffle(chosen);
  }

  /* 依模式抽題：單一難度抽 10 題；混合挑戰依 QUIZ_CONFIG（簡 3／中 4／困 3）並由易到難排列 */
  function drawQuiz(m) {
    m = m || mode;
    var avoid = lastQuizIds[m] || [];
    var picked = [];
    if (m === "mixed") {
      LEVELS.forEach(function (level) {
        picked = picked.concat(pickFromLevel(level, QUIZ_CONFIG[level] || 0, avoid));
      });
    } else {
      picked = pickFromLevel(m, QUESTIONS_PER_ROUND, avoid);
    }
    lastQuizIds[m] = picked.map(function (q) { return q.id; });
    return picked;
  }

  /* 挑 3 個干擾選項：優先同難度＋同類型，再同難度＋相近類型，再同難度，最後才用相鄰難度（同類型優先）。不重複。 */
  function buildOptions(q) {
    var others = QUESTIONS.filter(function (o) { return o.id !== q.id; });
    var li = LEVELS.indexOf(q.difficulty);
    var near = function (o) { return Math.abs(LEVELS.indexOf(o.difficulty) - li) <= 1; };
    var similar = SIMILAR_GROUPS[q.group] || [];
    var tiers = [
      others.filter(function (o) { return o.difficulty === q.difficulty && o.group === q.group; }),
      others.filter(function (o) { return o.difficulty === q.difficulty && similar.indexOf(o.group) !== -1; }),
      others.filter(function (o) { return o.difficulty === q.difficulty; }),
      others.filter(function (o) { return near(o) && (o.group === q.group || similar.indexOf(o.group) !== -1); }),
      others.filter(near),
      others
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
  function preloadQuizImages(list) {
    if (!list.length) return;
    preloadImage(list[0].image, true);
    var rest = list.slice(1);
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
  function prepareRound(m, front) {
    nextRound[m] = drawQuiz(m);
    bgEnqueue(nextRound[m].map(function (q) { return q.image; }), front);
  }

  /* 頁面載入後：先載每個模式第 1 題，再載各模式整輪，最後把整個題庫慢慢載入快取 */
  function warmUp() {
    MODES.forEach(function (m) { nextRound[m] = drawQuiz(m); });
    var firsts = MODES.map(function (m) { return nextRound[m][0].image; });
    var rounds = [];
    MODES.forEach(function (m) { nextRound[m].forEach(function (q) { rounds.push(q.image); }); });
    var rest = shuffle(QUESTIONS).map(function (q) { return q.image; });
    bgEnqueue(firsts.concat(rounds).concat(rest), false);
  }

  function startQuiz(m) {
    if (m && MODES.indexOf(m) !== -1) mode = m;
    quiz = nextRound[mode] || drawQuiz(mode);
    nextRound[mode] = null;
    preloadQuizImages(quiz);
    // 按下開始後，立刻為「再玩一次」預抽下一輪並在背景載入
    setTimeout(function () { prepareRound(mode, true); }, 0);
    index = 0;
    answers = [];
    streak = 0;
    bestStreak = 0;
    show("quiz");
    renderQuestion();
  }

  function score() {
    return answers.filter(function (a) { return a.correct; }).length;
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
    $("q-progress").textContent = "第 " + (index + 1) + " / " + quiz.length + " 題";
    var badge = $("q-difficulty");
    badge.textContent = "難度：" + LEVEL_LABEL[q.difficulty];
    badge.className = "badge " + q.difficulty;
    $("q-score").textContent = "目前得分 " + score();
    $("q-mode").textContent = "模式：" + MODE_LABEL[mode];
    renderStreak();
    $("q-bar").style.width = (index / quiz.length * 100) + "%";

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
  }

  var imageToken = 0;   // 避免較慢載入的舊題圖片覆蓋新題

  function setImageLoading(loading) {
    var wrap = $("image-wrap");
    var img = $("q-image");
    wrap.classList.toggle("loading", loading);
    img.hidden = loading;
  }

  /* 顯示這一題的圖片：已預載完成就立即顯示；否則先隱藏舊圖、顯示載入佔位，等新圖載入後才換上 */
  function showQuestionImage(q) {
    var token = ++imageToken;
    var img = $("q-image");
    var alt = "第 " + (index + 1) + " 題的角色圖片";
    var entry = preloadImage(q.image, index === 0);
    if (index === 0) img.setAttribute("fetchpriority", "high");
    else img.removeAttribute("fetchpriority");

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
    var correct = opt.id === q.id;
    answers.push({ q: q, picked: opt, correct: correct });

    if (correct) {
      streak++;
      if (streak > bestStreak) bestStreak = streak;
    } else {
      streak = 0;
    }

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
    $("q-score").textContent = "目前得分 " + score();
    renderStreak();

    var next = $("btn-next");
    next.textContent = index + 1 < quiz.length ? "下一題" : "查看結果";
    next.hidden = false;
    next.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  function nextQuestion() {
    if (index + 1 < quiz.length) {
      index++;
      renderQuestion();
      window.scrollTo(0, 0);
    } else {
      showResult();
    }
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
    var total = quiz.length;
    var s = score();
    var isNew = updateBest(mode, s, bestStreak, total);

    $("r-mode").textContent = "模式：" + MODE_LABEL[mode];
    $("r-score").textContent = s;
    $("r-total").textContent = total;
    $("r-newrecord").hidden = !isNew;
    $("r-comment").textContent = comment(s, total);
    $("r-streak").textContent = bestStreak;
    var best = getBest(mode);
    $("r-best").textContent = best ? best.score + " / " + best.total : "—";
    $("r-best-streak").textContent = best ? best.streak : "—";

    var bd = $("r-breakdown");
    bd.innerHTML = "";
    var levelsUsed = LEVELS.filter(function (level) {
      return answers.some(function (a) { return a.q.difficulty === level; });
    });
    bd.hidden = levelsUsed.length < 2; // 單一難度模式不需要分難度統計
    levelsUsed.forEach(function (level) {
      var list = answers.filter(function (a) { return a.q.difficulty === level; });
      var li = document.createElement("li");
      var strong = document.createElement("strong");
      strong.textContent = list.filter(function (a) { return a.correct; }).length + " / " + list.length;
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

  Array.prototype.forEach.call(document.querySelectorAll(".mode-btn"), function (btn) {
    btn.addEventListener("click", function () { startQuiz(btn.dataset.mode); });
  });
  $("btn-next").addEventListener("click", nextQuestion);
  $("btn-replay").addEventListener("click", function () { startQuiz(mode); });
  $("btn-change").addEventListener("click", goToStart);

  // 提供測試用
  window.__quizDebug = {
    drawQuiz: drawQuiz,
    buildOptions: buildOptions,
    isImageReady: isImageReady,
    getQuiz: function () { return quiz; },
    getMode: function () { return mode; },
    getBests: loadBests,
    getNextRound: function (m) { return nextRound[m]; },
    bgPending: function () { return bgQueue.length + bgActive; },
    cacheSize: function () { return Object.keys(imageCache).length; }
  };
})();
