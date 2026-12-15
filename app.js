/* 迪士尼角色看圖選名 — 測驗邏輯（題庫在 questions.js） */
(function () {
  "use strict";

  var LEVELS = ["easy", "medium", "hard"];
  var LEVEL_LABEL = { easy: "簡單", medium: "中等", hard: "困難" };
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

  var quiz = [];      // 本次抽出的題目
  var index = 0;      // 目前題號
  var answers = [];   // 每題作答紀錄 { q, picked, correct }
  var lastQuizIds = [];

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

  function bankCount(level) {
    return QUESTIONS.filter(function (q) { return q.difficulty === level; }).length;
  }

  /* 從題庫依難度抽題，並依 簡單 → 中等 → 困難 排列；盡量避免和上一輪抽到完全相同的角色 */
  function drawQuiz() {
    var picked = [];
    LEVELS.forEach(function (level) {
      var pool = QUESTIONS.filter(function (q) { return q.difficulty === level; });
      var want = Math.min(QUIZ_CONFIG[level] || 0, pool.length);
      var fresh = pool.filter(function (q) { return lastQuizIds.indexOf(q.id) === -1; });
      var chosen = shuffle(fresh).slice(0, want);
      if (chosen.length < want) {
        var rest = shuffle(pool.filter(function (q) { return chosen.indexOf(q) === -1; }));
        chosen = chosen.concat(rest.slice(0, want - chosen.length));
      }
      picked = picked.concat(shuffle(chosen));
    });
    lastQuizIds = picked.map(function (q) { return q.id; });
    return picked;
  }

  /* 挑 3 個干擾選項：優先同難度＋同類型，再同難度＋相近類型，再同難度，最後才用相鄰難度 */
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

  /* 先載入第 1 題，其餘題目在背景依序載入 */
  function preloadQuizImages(list) {
    if (!list.length) return;
    preloadImage(list[0].image, true);
    var rest = list.slice(1);
    rest.forEach(function (q) {
      var e = preloadImage(q.image, false);
      if ("fetchPriority" in e.img && e.img.fetchPriority !== "high") e.img.fetchPriority = "low";
    });
  }

  function startQuiz() {
    quiz = drawQuiz();
    preloadQuizImages(quiz);
    index = 0;
    answers = [];
    show("quiz");
    renderQuestion();
  }

  function score() {
    return answers.filter(function (a) { return a.correct; }).length;
  }

  function renderQuestion() {
    var q = quiz[index];
    $("q-progress").textContent = "第 " + (index + 1) + " / " + quiz.length + " 題";
    var badge = $("q-difficulty");
    badge.textContent = "難度：" + LEVEL_LABEL[q.difficulty];
    badge.className = "badge " + q.difficulty;
    $("q-score").textContent = "目前得分 " + score();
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
    $("fb-answer").textContent = "正確答案：" + q.name + "（" + q.en + "）｜出處：" + q.film;
    $("fb-fact").textContent = "💡 " + q.fact;
    $("q-score").textContent = "目前得分 " + score();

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
    $("r-score").textContent = s;
    $("r-total").textContent = total;
    $("r-comment").textContent = comment(s, total);

    var bd = $("r-breakdown");
    bd.innerHTML = "";
    LEVELS.forEach(function (level) {
      var list = answers.filter(function (a) { return a.q.difficulty === level; });
      if (!list.length) return;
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

  // 初始化
  var total = LEVELS.reduce(function (n, l) { return n + Math.min(QUIZ_CONFIG[l] || 0, bankCount(l)); }, 0);
  $("bank-total").textContent = QUESTIONS.length;
  $("bank-counts").textContent = LEVELS.map(function (l) { return LEVEL_LABEL[l] + " " + bankCount(l); }).join("、");
  $("quiz-total").textContent = total;

  $("btn-start").addEventListener("click", startQuiz);
  $("btn-next").addEventListener("click", nextQuestion);
  $("btn-restart").addEventListener("click", startQuiz);

  // 提供測試用
  window.__quizDebug = { drawQuiz: drawQuiz, buildOptions: buildOptions, isImageReady: isImageReady, getQuiz: function () { return quiz; } };
})();
