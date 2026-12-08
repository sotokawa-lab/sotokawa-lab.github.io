// 研究が1本増えるたびに暫定値（点線）を出し直す図（架空の検査X）
// A：検査の結果を知らずに判定／B：直前の暫定値に一部沿って判定。AとBは同じ対象者
// 母集団：検査値は対数正規分布（中央値150秒、対数SD 0.45）、不可の確率は ln(秒) のロジスティック関数（中点220秒、尺度0.30）
(function () {
  const fig = document.getElementById('forest-fig');
  if (!fig) return;

  const MU = Math.log(150), SD = 0.45, MID = Math.log(220), SLOPE = 0.30;
  const MIN = 100, MAX = 260, K = 15, N = 150, BOOT = 400;
  const TRUE_CUT = 167;   // 母集団でYouden指数が最大になる点

  const $ = (id) => document.getElementById(id);
  const inCut = $('forest-c0'), inW = $('forest-w'), playBtn = $('forest-play');

  // 種を指定できる乱数（同じ種なら同じ図になる）
  function rng(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function makeStudy(seed) {
    const r = rng(seed);
    const people = [];
    for (let i = 0; i < N; i++) {
      const z = Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r());
      const x = Math.exp(MU + SD * z);
      const truth = r() < 1 / (1 + Math.exp(-(Math.log(x) - MID) / SLOPE)) ? 1 : 0;
      people.push({ x, truth, u: r() });
    }
    people.sort((p, q) => p.x - q.x);
    return { seed, people };
  }

  // 値の昇順に並んだ対象者（重み付き）から、Youden指数が最大の点（複数あれば中央）を返す
  function youden(xs, ys, weight) {
    let pos = 0, neg = 0;
    for (let i = 0; i < N; i++) {
      if (ys[i]) pos += weight[i]; else neg += weight[i];
    }
    if (!pos || !neg) return null;
    let tp = pos, fp = neg, best = -9, cuts = [], prev = -1;
    for (let i = 0; i < N; i++) {
      if (!weight[i]) continue;
      if (prev >= 0) {
        const j = tp / pos - fp / neg;
        const c = (xs[prev] + xs[i]) / 2;
        if (j > best + 1e-12) { best = j; cuts = [c]; } else if (j >= best - 1e-12) cuts.push(c);
      }
      if (ys[i]) tp -= weight[i]; else fp -= weight[i];
      prev = i;
    }
    const m = cuts.length >> 1;
    return cuts.length % 2 ? cuts[m] : (cuts[m - 1] + cuts[m]) / 2;
  }

  function analyse(study, consulted, w) {
    const xs = study.people.map((p) => p.x);
    const ys = study.people.map((p) => (p.u < w ? (p.x > consulted ? 1 : 0) : p.truth));
    const est = youden(xs, ys, new Array(N).fill(1));
    const r = rng(study.seed ^ 0x5A5A5A5A);
    const boot = [];
    const weight = new Array(N);
    for (let b = 0; b < BOOT; b++) {
      weight.fill(0);
      for (let i = 0; i < N; i++) weight[Math.floor(r() * N)]++;
      const c = youden(xs, ys, weight);
      if (c !== null) boot.push(c);
    }
    boot.sort((p, q) => p - q);
    return { est, lo: boot[Math.floor(0.025 * boot.length)], hi: boot[Math.ceil(0.975 * boot.length) - 1] };
  }

  // 研究1は最初の報告（値は指定）。2本目以降は直前の暫定値を参考にし、暫定値は全研究の平均に更新する
  function series(studies, first, w) {
    const rows = [{ est: first, lo: first, hi: first, pooled: first }];
    let sum = first;
    studies.forEach((s, i) => {
      const r = analyse(s, rows[i].pooled, w);
      sum += r.est;
      r.pooled = sum / (i + 2);
      rows.push(r);
    });
    return rows;
  }

  const pct = (v) => ((Math.min(MAX, Math.max(MIN, v)) - MIN) / (MAX - MIN)) * 100;
  const sec = (v) => Math.round(v);
  const el = (tag, cls) => {
    const node = document.createElement(tag);
    node.className = cls;
    return node;
  };

  // 行と点線を作る
  function build(id) {
    const plot = $(id);
    const rows = [];
    for (let k = 0; k < K; k++) {
      const row = el('div', 'fig-row compact' + (k === 0 ? ' first' : ''));
      const name = el('span', 'name');
      name.textContent = '研究' + (k + 1);
      const track = el('div', 'fig-track');
      const ci = el('i', 'fig-ci'), dot = el('i', 'fig-dot'), trail = el('i', 'fig-trail');
      track.append(ci, trail, dot);
      row.append(name, track);
      plot.appendChild(row);
      rows.push({ row, ci, dot, trail, name });
    }
    const over = el('div', 'forest-over');
    const line = el('i', 'forest-prov');
    over.appendChild(line);
    plot.appendChild(over);
    return { rows, line };
  }

  const plotA = build('forest-a'), plotB = build('forest-b');
  let draws = 0, studies = [], dataA = [], dataB = [], shown = 1, timer = null;

  function draw(plot, data) {
    plot.rows.forEach((o, k) => {
      const r = data[k];
      o.row.classList.toggle('off', k >= shown);
      o.ci.style.left = pct(r.lo) + '%';
      o.ci.style.width = (pct(r.hi) - pct(r.lo)) + '%';
      o.dot.style.left = pct(r.est) + '%';
      o.trail.style.left = pct(r.pooled) + '%';
      o.row.title = o.name.textContent + 'の値：' + sec(r.est) + '秒／この時点の暫定値：' + sec(r.pooled) + '秒';
    });
    plot.line.style.left = pct(data[shown - 1].pooled) + '%';
  }

  function render() {
    draw(plotA, dataA);
    draw(plotB, dataB);
    const a = sec(dataA[shown - 1].pooled), b = sec(dataB[shown - 1].pooled);
    $('forest-a-now').textContent = a + '秒';
    $('forest-b-now').textContent = b + '秒';
    $('forest-count').textContent = '研究 ' + shown + ' / ' + K + ' 本';
    $('forest-add').disabled = shown >= K;

    let text;
    if (shown === 1) {
      text = '最初の暫定値は' + a + '秒です。研究を追加すると、点線が動きます。';
    } else {
      text = '研究' + shown + '本の時点で、点線はAが' + a + '秒、Bが' + b + '秒です。真のカットオフ値は' + TRUE_CUT + '秒です。';
      if (Number(inW.value) === 0) text += '暫定値に頼らなければ、AとBは同じになります。';
      else if (shown >= 8) {
        text += Math.abs(b - TRUE_CUT) - Math.abs(a - TRUE_CUT) >= 4
          ? '同じ本数を重ねても、Bの点線は直線に近づきにくくなっています。'
          : 'この条件では、AとBに大きな差は出ていません。';
      }
    }
    $('forest-summary').textContent = text;
  }

  function stop() {
    clearInterval(timer);
    timer = null;
    playBtn.textContent = '自動で進める';
  }

  function play() {
    if (timer) { stop(); return; }
    if (shown >= K) { shown = 1; render(); }
    playBtn.textContent = '止める';
    timer = setInterval(() => {
      shown++;
      render();
      if (shown >= K) stop();
    }, 800);
  }

  function recompute() {
    const first = Number(inCut.value), w = Number(inW.value) / 100;
    $('forest-c0-out').textContent = first + '秒';
    $('forest-w-out').textContent = inW.value + '%';
    dataA = series(studies, first, 0);
    dataB = series(studies, first, w);
    render();
  }

  function newStudies() {
    studies = [];
    // 初期表示の種は、結果が多数回の試行の中央値に近いものを選んでいる（A 約168秒、B 約154秒）
    for (let k = 1; k < K; k++) studies.push(makeStudy(2126 + draws * 100 + k));
    recompute();
  }

  let touched = false;
  fig.addEventListener('pointerdown', () => { touched = true; });
  fig.addEventListener('keydown', () => { touched = true; });

  fig.style.setProperty('--ref', pct(TRUE_CUT) + '%');
  inCut.addEventListener('input', recompute);
  inW.addEventListener('input', recompute);
  fig.querySelectorAll('[data-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const [first, w] = btn.dataset.preset.split(',');
      inCut.value = first;
      inW.value = w;
      recompute();
    });
  });
  $('forest-add').addEventListener('click', () => { stop(); shown = Math.min(K, shown + 1); render(); });
  playBtn.addEventListener('click', play);
  $('forest-reset').addEventListener('click', () => { stop(); shown = 1; render(); });
  $('forest-redraw').addEventListener('click', () => { draws++; newStudies(); });

  newStudies();

  // 図が画面に入ったら一度だけ再生する（動きを減らす設定では最初から全部を表示）
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches || !('IntersectionObserver' in window)) {
    shown = K;
    render();
  } else {
    const seen = new IntersectionObserver((entries) => {
      if (!entries.some((e) => e.isIntersecting)) return;
      seen.disconnect();
      if (!touched) play();
    }, { threshold: 0.5 });
    seen.observe(fig.querySelector('.forest-cols'));
  }
})();
