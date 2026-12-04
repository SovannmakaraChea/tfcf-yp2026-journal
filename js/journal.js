/* TFCF Youth Program 2026 — scroll journal engine (plain JS, no library, works from file://)
   - entries reveal with IntersectionObserver (CSS transitions)
   - three pinned scenes are scrubbed by scroll with a soft glide: cover, NYCU plane, camp buses
   - prefers-reduced-motion: no scrubbing, scenes shown as still final pages */
(function () {
  "use strict";

  var doc = document.documentElement;
  var RM = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (RM) doc.classList.add("rm");

  var SVGNS = "http://www.w3.org/2000/svg";
  function el(tag, attrs, parent) {
    var n = document.createElementNS(SVGNS, tag);
    for (var k in attrs) n.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(n);
    return n;
  }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function seg(p, a, b) { return clamp((p - a) / (b - a), 0, 1); }
  function easeIO(t) { return t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; }
  function easeO(t) { return 1 - Math.pow(1 - t, 3); }
  function easeI(t) { return t * t * t; }

  // Catmull-Rom -> cubic bezier path string
  function smooth(pts, closed) {
    var n = pts.length, d = "M" + pts[0][0].toFixed(1) + " " + pts[0][1].toFixed(1);
    var last = closed ? n : n - 1;
    for (var i = 0; i < last; i++) {
      var p0 = pts[closed ? (i - 1 + n) % n : Math.max(i - 1, 0)];
      var p1 = pts[i], p2 = pts[(i + 1) % n];
      var p3 = pts[closed ? (i + 2) % n : Math.min(i + 2, n - 1)];
      var c1x = p1[0] + (p2[0] - p0[0]) / 6, c1y = p1[1] + (p2[1] - p0[1]) / 6;
      var c2x = p2[0] - (p3[0] - p1[0]) / 6, c2y = p2[1] - (p3[1] - p1[1]) / 6;
      d += "C" + c1x.toFixed(1) + " " + c1y.toFixed(1) + " " + c2x.toFixed(1) + " " + c2y.toFixed(1) + " " + p2[0].toFixed(1) + " " + p2[1].toFixed(1);
    }
    return d + (closed ? "Z" : "");
  }

  // seeded random (same drawing every visit)
  var seed = 7;
  function rnd() { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; }

  var VW = window.innerWidth, VH = window.innerHeight;

  /* =========================================================
     Reveal: months + entries
     ========================================================= */
  var revealEls = document.querySelectorAll(".month, .entry");
  if (RM || !("IntersectionObserver" in window)) {
    revealEls.forEach(function (n) { n.classList.add("in"); });
  } else {
    var io = new IntersectionObserver(function (list) {
      list.forEach(function (e) {
        if (e.isIntersecting) { e.target.classList.add("in"); io.unobserve(e.target); }
      });
    }, { rootMargin: "0px 0px -12% 0px", threshold: 0.08 });
    revealEls.forEach(function (n) { io.observe(n); });
  }

  /* =========================================================
     Scene helpers: beats (captions) and cards (activities)
     ========================================================= */
  function Beats(root) {
    this.items = [].map.call(root.querySelectorAll(".beat .b"), function (b) {
      return { el: b, a: parseFloat(b.dataset.in), b: parseFloat(b.dataset.out) };
    });
  }
  Beats.prototype.update = function (p) {
    this.items.forEach(function (it) {
      var fi = it.a <= 0 ? 1 : seg(p, it.a, it.a + .025);
      var fo = it.b >= 1 ? 0 : seg(p, it.b - .025, it.b);
      var o = Math.min(fi, 1 - fo);
      var y = (1 - fi) * 14 - fo * 14;
      it.el.style.opacity = o.toFixed(3);
      it.el.style.transform = "translate3d(0," + y.toFixed(1) + "px,0)";
    });
  };

  // Photo wall: after the arrival, polaroids land one by one until they cover the whole screen
  // Aim a cropped photo (object-fit: cover) at its people: data-fy = where the faces are
  // (0 top .. 1 bottom of the photo). The faces land a little above the middle of the frame.
  var FACE_AT = 0.42;
  function aim(img, frameAspect) {
    var fy = parseFloat(img.dataset.fy), fx = parseFloat(img.dataset.fx || "0.5");
    if (isNaN(fy)) return;
    var set = function () {
      var ia = img.naturalWidth / img.naturalHeight; if (!ia) return;
      var x = 0.5, y = 0.5, v;
      if (ia < frameAspect) { v = ia / frameAspect; y = v >= 1 ? 0.5 : (fy - FACE_AT * v) / (1 - v); }
      else { v = frameAspect / ia; x = v >= 1 ? 0.5 : (fx - 0.5 * v) / (1 - v); }
      img.style.objectPosition = (clamp(x, 0, 1) * 100).toFixed(1) + "% " + (clamp(y, 0, 1) * 100).toFixed(1) + "%";
    };
    if (img.complete && img.naturalWidth) set(); else img.addEventListener("load", set, { once: true });
  }

  function Cards(root, stage) {
    var box = root.querySelector(".cards");
    this.box = box;
    this.from = parseFloat(box.dataset.from);
    this.cards = [].slice.call(box.querySelectorAll(".card"));
    this.stage = stage;
    seed = 41;
    this.jit = this.cards.map(function () { return [rnd() - .5, rnd() - .5, (rnd() - .5) * 11]; });
    this.layout();
  }
  Cards.prototype.layout = function () {
    var w = this.stage.clientWidth, h = this.stage.clientHeight, n = this.cards.length;
    var phone = w < 760;
    var cols = phone ? 3 : 4, rows = Math.ceil(n / cols);
    var top = phone ? 118 : 128, side = 6, bottom = 8;
    var cellW = (w - side * 2) / cols, cellH = (h - top - bottom) / rows;
    var cw = cellW * 1.05, ch = cellH * 1.05, capH = phone ? 22 : 30;
    var pw = cw - 12, ph = Math.max(40, ch - capH - 16);
    this.box.style.setProperty("--pa", (pw / ph).toFixed(3));
    [].forEach.call(this.box.querySelectorAll("img.ph"), function (im) { aim(im, pw / ph); });
    this.box.style.setProperty("--cw", cw.toFixed(1) + "px");
    var slots = [];
    for (var i = 0; i < n; i++) {
      var c = i % cols, r = Math.floor(i / cols), jt = this.jit[i];
      // centre the last row when it is not full
      var inRow = Math.min(cols, n - r * cols), off = (cols - inRow) * cellW / 2;
      var x = side + off + cellW * (c + .5) + jt[0] * cellW * .12 - w / 2;
      var y = top + cellH * (r + .5) + jt[1] * cellH * .1 - h / 2;
      var lim = w / 2 - cw / 2 - 6;
      x = clamp(x, -lim, lim);
      slots.push({ x: x, y: y, rot: jt[2] });
    }
    this.slots = slots;
    this.cards.forEach(function (c) { c.style.marginTop = (-ch / 2).toFixed(1) + "px"; });
    this.h = h; this.w = w;
  };
  Cards.prototype.update = function (p) {
    var n = this.cards.length, L = (1 - this.from) / (n + 0.6), h = this.h, self = this;
    this.cards.forEach(function (c, i) {
      var a = self.from + i * L;
      var t = seg(p, a, a + L * 1.4), e = easeO(t);
      var sl = self.slots[i];
      var x = lerp(sl.x * 0.25, sl.x, e);
      var y = lerp(h * 0.85, sl.y, e);
      var s = t <= 0 ? 1.3 : lerp(1.3, 1, easeIO(t));
      var rot = lerp(sl.rot + 16, sl.rot, e);
      c.style.opacity = t > 0 ? Math.min(1, t * 4).toFixed(3) : "0";
      c.style.transform = "translate3d(" + x.toFixed(1) + "px," + y.toFixed(1) + "px,0) rotate(" + rot.toFixed(2) + "deg) scale(" + s.toFixed(3) + ")";
      c.style.zIndex = String(10 + i);
    });
  };

  // Postcards: pinned photos that come in and out with the scene, placed away from the plane's path and the road
  function Pins(root, stage) {
    this.stage = stage;
    this.items = [].map.call(root.querySelectorAll(".pin"), function (el) {
      return { el: el, a: parseFloat(el.dataset.in), b: parseFloat(el.dataset.out),
        ph: el.dataset.p.split(",").map(Number), lp: el.dataset.l.split(",").map(Number) };
    });
    this.layout();
  }
  Pins.prototype.layout = function () {
    var w = this.stage.clientWidth, h = this.stage.clientHeight, lap = w >= 900;
    this.items.forEach(function (it) {
      var q = lap ? it.lp : it.ph;
      it.x = q[0] / 100 * w - it.el.offsetWidth / 2;
      it.y = q[1] / 100 * h - it.el.offsetHeight / 2;
      it.r = q[2];
      var im = it.el.querySelector("img"); if (im) aim(im, 4 / 3);
    });
  };
  Pins.prototype.update = function (p) {
    this.items.forEach(function (it) {
      var fi = it.a <= 0 ? 1 : seg(p, it.a, it.a + .04), fo = seg(p, it.b - .04, it.b);
      var o = Math.min(fi, 1 - fo), e = easeO(fi);
      var y = it.y + (1 - e) * 60 + fo * -30, rot = it.r + (1 - e) * 10;
      it.el.style.opacity = o.toFixed(3);
      it.el.style.transform = "translate3d(" + it.x.toFixed(1) + "px," + y.toFixed(1) + "px,0) rotate(" + rot.toFixed(2) + "deg) scale(" + lerp(1.15, 1, e).toFixed(3) + ")";
    });
  };

  function aspectBox(cx, cy, S, w, h) {
    var a = w / h, vw, vh;
    if (a < 1) { vw = S; vh = S / a; } else { vh = S; vw = S * a; }
    return [cx - vw / 2, cy - vh / 2, vw, vh];
  }
  function setVB(svg, b) { svg.setAttribute("viewBox", b[0].toFixed(1) + " " + b[1].toFixed(1) + " " + b[2].toFixed(1) + " " + b[3].toFixed(1)); }
  function fitSpan(bw, bh, w, h) { var a = w / h; return a < 1 ? Math.max(bw, bh * a) : Math.max(bh, bw / a); }

  // top-down bus (faces +x)
  function drawBus(parent, color, roof, num) {
    var g = el("g", { class: "bus" }, parent);
    el("rect", { x: -58, y: -19, width: 124, height: 46, rx: 11, fill: "#000", opacity: .16 }, g); // shadow
    el("rect", { x: -64, y: -26, width: 6, height: 10, rx: 2, fill: "#2a2a2a" }, g);
    el("rect", { x: -64, y: 16, width: 6, height: 10, rx: 2, fill: "#2a2a2a" }, g);
    el("rect", { x: -62, y: -23, width: 124, height: 46, rx: 11, fill: color, stroke: "#23211e", "stroke-width": 3 }, g);
    el("rect", { x: 40, y: -18, width: 14, height: 36, rx: 4, fill: "#33424f" }, g);           // windscreen
    el("rect", { x: -50, y: -15, width: 84, height: 30, rx: 6, fill: roof }, g);               // roof panel
    for (var i = 0; i < 5; i++) el("rect", { x: -46 + i * 16, y: -21, width: 11, height: 4, rx: 1.5, fill: "#cfe3ee", opacity: .9 }, g);
    for (var j = 0; j < 5; j++) el("rect", { x: -46 + j * 16, y: 17, width: 11, height: 4, rx: 1.5, fill: "#cfe3ee", opacity: .9 }, g);
    el("circle", { cx: 59, cy: -15, r: 3.2, fill: "#ffe9a6" }, g);
    el("circle", { cx: 59, cy: 15, r: 3.2, fill: "#ffe9a6" }, g);
    var t = el("text", { x: -8, y: 9, "text-anchor": "middle", "font-family": "Caveat, cursive", "font-weight": 700, "font-size": 26, fill: "#23211e" }, g);
    t.textContent = num;
    return g;
  }

  /* =========================================================
     Scene 1: the cover opens
     ========================================================= */
  var cover = document.getElementById("cover");
  var bookCover = cover.querySelector(".book-cover");
  var book = cover.querySelector(".book");
  function updateCover(p) {
    var t = easeIO(seg(p, 0.04, 0.62));
    bookCover.style.transform = "rotateY(" + (-t * 178).toFixed(2) + "deg)";
    bookCover.style.opacity = t > 0.96 ? String(Math.max(0, 1 - (t - 0.96) * 25)) : "1";
    var lift = seg(p, 0.62, 1);
    book.style.transform = "translate3d(0," + (-lift * 6).toFixed(1) + "%,0) scale(" + (1 + t * 0.03 - lift * 0.04).toFixed(3) + ")";
  }

  /* =========================================================
     Scene 2: NYCU — plane takes off in Taiwan, lands in Cambodia
     ========================================================= */
  var nycu = document.getElementById("nycu");
  var map = document.getElementById("map");
  var nyStage = nycu.querySelector(".sticky-stage");
  function P(lon, lat) { return [(lon - 96) * 40, (28 - lat) * 40]; } // sheet 1200 x 880
  var LAND = {
    main: [[60, 45], [121.4, 45], [121.0, 28], [120.6, 27.3], [120.2, 26.6], [119.6, 26.0], [119.5, 25.4], [118.9, 24.9], [118.2, 24.5], [117.6, 23.9], [116.8, 23.3], [116.0, 22.9], [115.0, 22.7], [114.3, 22.4], [113.6, 22.2], [113.0, 22.0], [112.0, 21.7], [111.0, 21.4], [110.4, 21.2], [110.2, 20.5], [110.0, 20.3], [109.7, 20.9], [109.6, 21.6], [108.6, 21.6], [108.0, 21.5], [107.4, 21.1], [106.7, 20.6], [106.2, 19.9], [105.8, 19.3], [105.6, 18.7], [106.2, 18.1], [106.6, 17.4], [107.2, 16.8], [108.0, 16.2], [108.4, 15.4], [108.9, 14.6], [109.2, 13.6], [109.3, 12.7], [109.2, 11.8], [108.8, 11.3], [108.1, 10.9], [107.4, 10.5], [106.8, 10.4], [106.6, 9.9], [106.2, 9.4], [105.5, 8.8], [105.0, 8.6], [104.8, 9.2], [104.9, 9.9], [104.6, 10.3], [104.2, 10.5], [103.7, 10.5], [103.4, 10.8], [103.1, 11.2], [103.0, 11.7], [102.8, 12.2], [102.3, 12.4], [101.7, 12.7], [101.0, 12.7], [100.9, 13.3], [100.6, 13.5], [100.1, 13.4], [99.95, 12.8], [99.9, 12.2], [99.6, 11.4], [99.3, 10.6], [99.2, 9.8], [99.3, 9.2], [99.9, 8.9], [100.2, 8.3], [100.4, 7.5], [100.6, 7.0], [101.2, 6.8], [101.6, 6.3], [102.6, 5.6], [103.4, 4.2], [103.6, 1.5], [101.5, 2.4], [100.6, 4.0], [100.3, 5.6], [100.1, 6.5], [99.7, 7.0], [99.3, 7.6], [98.4, 7.9], [98.3, 8.6], [98.6, 9.6], [98.5, 10.5], [98.7, 11.5], [98.6, 12.5], [98.0, 13.5], [97.7, 14.8], [97.6, 16.0], [97.0, 16.5], [96.0, 16.8], [94.5, 19.5], [60, 20]],
    hainan: [[108.6, 19.2], [108.7, 18.5], [109.5, 18.2], [110.1, 18.4], [110.6, 19.1], [111.0, 19.7], [110.6, 20.1], [110.0, 20.1], [109.2, 20.0], [108.7, 19.6]],
    taiwan: [[121.0, 25.3], [121.6, 25.3], [122.0, 25.0], [121.9, 24.5], [121.6, 23.8], [121.4, 23.0], [121.0, 22.3], [120.8, 21.9], [120.6, 22.3], [120.2, 22.8], [120.1, 23.3], [120.2, 24.0], [120.6, 24.6]],
    luzon: [[120.6, 18.5], [121.2, 18.6], [122.2, 18.5], [122.3, 17.2], [122.0, 16.2], [121.6, 15.8], [121.6, 15.0], [121.9, 14.2], [122.6, 14.2], [123.3, 13.8], [124.1, 13.0], [124.0, 12.6], [123.3, 12.9], [122.5, 13.4], [121.8, 13.8], [121.2, 13.6], [120.7, 14.0], [120.6, 14.5], [120.9, 14.7], [120.5, 15.2], [120.1, 15.8], [119.8, 16.3], [120.3, 16.6], [120.4, 17.5]],
    borneo: [[109, -2], [109.6, 1.8], [111, 2.0], [114, 4.5], [115.3, 6.0], [116.0, 6.4], [116.7, 7.0], [117.3, 6.8], [118.0, 6.0], [119, 5], [119.5, -2]],
    cambodia: [[102.35, 13.6], [102.9, 14.25], [103.7, 14.4], [104.5, 14.4], [105.2, 14.35], [105.6, 14.1], [106.2, 14.5], [106.8, 14.3], [107.5, 14.7], [107.6, 13.9], [107.5, 12.8], [107.6, 12.3], [106.9, 11.95], [106.4, 11.7], [106.0, 11.1], [105.1, 10.95], [104.45, 10.42], [104.2, 10.5], [103.7, 10.5], [103.4, 10.8], [103.1, 11.2], [102.92, 11.65], [102.75, 12.2], [102.5, 12.6], [102.6, 13.1]]
  };
  var TPE = P(121.23, 25.08), PNH = P(104.84, 11.55);
  var mapParts = {};
  (function buildMap() {
    var defs = el("defs", {}, map);
    var mk = el("mask", { id: "trailMask", maskUnits: "userSpaceOnUse", x: -200, y: -200, width: 1600, height: 1300 }, defs);
    // sheet with shadow
    var sheet = el("g", {}, map);
    el("rect", { x: -2400, y: -1800, width: 6000, height: 4600, fill: "#dbe6e4" }, sheet);
    // sea marks
    seed = 11;
    for (var i = 0; i < 150; i++) {
      var x = -500 + rnd() * 2200, y = -400 + rnd() * 1700;
      el("path", { d: "M" + x.toFixed(0) + " " + y.toFixed(0) + "q6 -5 12 0t12 0", fill: "none", stroke: "#9fb8b8", "stroke-width": 1.6, "stroke-linecap": "round", opacity: .7 }, sheet);
    }
    // grid
    for (var lon = 82; lon <= 140; lon += 4) { var a = P(lon, 28); el("line", { x1: a[0], y1: -1800, x2: a[0], y2: 2800, stroke: "#7c9696", "stroke-width": 1, "stroke-dasharray": "2 8", opacity: .6 }, sheet); }
    for (var lat = -20; lat <= 60; lat += 4) { var b = P(96, lat); el("line", { x1: -2400, y1: b[1], x2: 3600, y2: b[1], stroke: "#7c9696", "stroke-width": 1, "stroke-dasharray": "2 8", opacity: .6 }, sheet); }
    function land(pts, fill, closed) {
      return el("path", { d: smooth(pts.map(function (q) { return P(q[0], q[1]); }), closed !== false), fill: fill, stroke: "#23211e", "stroke-width": 2.4, "stroke-linejoin": "round" }, sheet);
    }
    land(LAND.main, "#f4ecd8"); land(LAND.hainan, "#f4ecd8"); land(LAND.luzon, "#f4ecd8"); land(LAND.borneo, "#f4ecd8");
    mapParts.cam = land(LAND.cambodia, "#f2c46d");
    mapParts.cam.setAttribute("stroke-dasharray", "7 4");
    mapParts.tw = land(LAND.taiwan, "#9cc6e4");
    // labels
    mapParts.labels = [];
    function label(txt, lon, lat, size, color, anchor, weight) {
      var q = P(lon, lat);
      var t = el("text", { x: q[0], y: q[1], "font-family": "Caveat, cursive", "font-size": size, "font-weight": weight || 700, fill: color, "text-anchor": anchor || "middle", "letter-spacing": 1 }, sheet);
      t.textContent = txt; mapParts.labels.push(t); return t;
    }
    label("CHINA", 108.5, 25.2, 34, "#8a8172");
    label("LAOS", 103.2, 18.6, 26, "#8a8172");
    label("THAILAND", 100.7, 16.1, 26, "#8a8172");
    label("VIETNAM", 105.4, 21.2, 24, "#8a8172");
    label("South China Sea", 115.2, 13.6, 34, "#5f7f86", "middle", 600);
    label("TAIWAN", 120.9, 21.2, 30, "#1f5d8c");
    label("CAMBODIA", 105.3, 13.15, 30, "#9b5a12");
    // runways
    function runway(pt, ang) {
      var g = el("g", { transform: "translate(" + pt[0] + " " + pt[1] + ") rotate(" + ang + ")" }, sheet);
      el("rect", { x: -6, y: -7, width: 44, height: 14, rx: 3, fill: "#55524c" }, g);
      el("line", { x1: 0, y1: 0, x2: 34, y2: 0, stroke: "#fff", "stroke-width": 1.4, "stroke-dasharray": "4 4" }, g);
    }
    // route: short runway roll at Taiwan, arc over the sea, approach into Phnom Penh
    var rw = [TPE[0] - 30, TPE[1] + 13];
    var appr = [PNH[0] + 34, PNH[1] - 6];
    var routeD = "M" + TPE[0] + " " + TPE[1] + " L" + rw[0] + " " + rw[1] +
      " C" + (rw[0] - 120) + " " + (rw[1] + 60) + " " + (P(111, 13.2)[0]) + " " + (P(111, 13.2)[1]) + " " + (appr[0] + 120) + " " + (appr[1] - 10) +
      " S" + (appr[0] + 30) + " " + (appr[1] - 4) + " " + appr[0] + " " + appr[1] + " L" + PNH[0] + " " + PNH[1];
    var angTW = Math.atan2(rw[1] - TPE[1], rw[0] - TPE[0]) * 180 / Math.PI;
    var angKH = Math.atan2(PNH[1] - appr[1], PNH[0] - appr[0]) * 180 / Math.PI;
    runway(TPE, angTW); runway([appr[0] + (appr[0] - PNH[0]) * 0.2, appr[1] + (appr[1] - PNH[1]) * 0.2], angKH);
    // city dots
    el("circle", { cx: PNH[0], cy: PNH[1] + 18, r: 5, fill: "#c4473a", stroke: "#23211e", "stroke-width": 1.5 }, sheet);
    var pp = el("text", { x: PNH[0] - 16, y: PNH[1] + 50, "font-family": "Caveat, cursive", "font-size": 22, "font-weight": 700, fill: "#23211e", "text-anchor": "end" }, sheet); pp.textContent = "Phnom Penh"; mapParts.labels.push(pp);
    // trail (dashed, revealed by mask)
    mapParts.route = el("path", { d: routeD, fill: "none", stroke: "none" }, map);
    mapParts.L = mapParts.route.getTotalLength();
    mapParts.maskPath = el("path", { d: routeD, fill: "none", stroke: "#fff", "stroke-width": 10, "stroke-dasharray": mapParts.L + " " + mapParts.L, "stroke-dashoffset": mapParts.L }, mk);
    el("path", { d: routeD, fill: "none", stroke: "#c4473a", "stroke-width": 3, "stroke-dasharray": "10 9", "stroke-linecap": "round", mask: "url(#trailMask)" }, map);
    // compass doodle
    var cpz = P(118.6, 11.4), cg = el("g", { transform: "translate(" + cpz[0] + " " + cpz[1] + ")", opacity: .75 }, map);
    el("circle", { r: 34, fill: "none", stroke: "#23211e", "stroke-width": 1.5 }, cg);
    el("path", { d: "M0 -44 L8 0 L0 44 L-8 0Z", fill: "#23211e" }, cg);
    var nn = el("text", { x: 0, y: -50, "text-anchor": "middle", "font-family": "Caveat, cursive", "font-size": 22, "font-weight": 700, fill: "#23211e" }, cg); nn.textContent = "N";
    // clouds (drift during the flight)
    mapParts.clouds = el("g", { opacity: 0 }, map);
    seed = 3;
    for (var c = 0; c < 6; c++) {
      var cx = 600 + rnd() * 380, cy = 230 + rnd() * 220, s = .7 + rnd() * .8;
      var cg2 = el("g", { transform: "translate(" + cx.toFixed(0) + " " + cy.toFixed(0) + ") scale(" + s.toFixed(2) + ")" }, mapParts.clouds);
      [[0, 0, 34], [30, 6, 26], [-30, 8, 24], [10, 18, 26]].forEach(function (q) { el("circle", { cx: q[0], cy: q[1], r: q[2], fill: "#fff", opacity: .85 }, cg2); });
    }
    // plane + shadow
    var planeD = "M62 0C62-6 52-8 42-8L-48-7C-58-6-63-3-63 0C-63 3-58 6-48 7L42 8C52 8 62 6 62 0Z M18-7L-14-64L-28-64L-12-7Z M18 7L-14 64L-28 64L-12 7Z M-42-6L-58-26L-65-26L-58-5Z M-42 6L-58 26L-65 26L-58 5Z";
    mapParts.shadow = el("path", { d: planeD, fill: "#000", opacity: .22 }, map);
    var pg = el("g", {}, map);
    el("path", { d: planeD, fill: "#fbfaf6", stroke: "#23211e", "stroke-width": 3, "stroke-linejoin": "round" }, pg);
    el("path", { d: "M-40 -2.5L40 -2.5L40 2.5L-40 2.5Z", fill: "#1f5d8c" }, pg);
    el("path", { d: "M50 -5C55 -4 57 -2 57 0C57 2 55 4 50 5Z", fill: "#33424f" }, pg);
    mapParts.plane = pg;
    // bbox of route for camera
    var xs = [TPE[0], PNH[0], P(111, 13.2)[0]], ys = [TPE[1], PNH[1], P(111, 13.2)[1]];
    // frame for the flight: all of Cambodia (west tip 102.35E, south coast 10.4N) and all of Taiwan (east 122E, north 25.3N)
    var a0 = P(101.7, 25.9), a1 = P(122.6, 9.7);
    mapParts.bb = { x0: a0[0], x1: a1[0], y0: a0[1], y1: a1[1] };
    void xs; void ys;
  })();
  var nyBeats = new Beats(nycu), nyCards = new Cards(nycu, nyStage), nyPins = new Pins(nycu, nyStage);
  var nyStamp = nycu.querySelector(".stamp");
  var nyVeil = document.createElement("div");
  nyVeil.style.cssText = "position:absolute;inset:0;background:#f7f1e3;opacity:0;z-index:3;pointer-events:none";
  nyStage.insertBefore(nyVeil, nyStage.querySelector(".cards"));

  // a map label shows only when it is fully inside the view (no cut words at the screen edge)
  function fitLabels(vb) {
    var m = vb[2] * 0.015;
    mapParts.labels.forEach(function (t) {
      if (!t._bb) { try { t._bb = t.getBBox(); } catch (e) { return; } }
      var b = t._bb;
      var inside = b.x >= vb[0] + m && b.y >= vb[1] + m && b.x + b.width <= vb[0] + vb[2] - m && b.y + b.height <= vb[1] + vb[3] - m;
      var o = inside ? "1" : "0";
      if (t._o !== o) { t._o = o; t.style.opacity = o; }
    });
  }
  function planeAt(t) {
    var L = mapParts.L, s = clamp(t, 0, 1) * L;
    var a = mapParts.route.getPointAtLength(s);
    var b = mapParts.route.getPointAtLength(Math.min(L, s + 2));
    var c = mapParts.route.getPointAtLength(Math.max(0, s - 2));
    return { x: a.x, y: a.y, ang: Math.atan2(b.y - c.y, b.x - c.x) * 180 / Math.PI };
  }
  function updateNycu(p) {
    var w = nyStage.clientWidth, h = nyStage.clientHeight;
    // plane progress along the route
    var roll = seg(p, 0.08, 0.17), cruise = seg(p, 0.17, 0.47), land = seg(p, 0.47, 0.56);
    var t = roll < 1 ? easeI(roll) * 0.07 : cruise < 1 ? 0.07 + easeIO(cruise) * 0.86 : 0.93 + easeO(land) * 0.07;
    var alt = clamp(seg(p, 0.12, 0.2) - seg(p, 0.45, 0.535), 0, 1);
    alt = easeIO(alt);
    var pl = planeAt(t);
    var sc = lerp(0.36, 0.72, alt);
    mapParts.plane.setAttribute("transform", "translate(" + pl.x.toFixed(1) + " " + pl.y.toFixed(1) + ") rotate(" + pl.ang.toFixed(1) + ") scale(" + sc.toFixed(3) + ")");
    mapParts.shadow.setAttribute("transform", "translate(" + (pl.x + alt * 26).toFixed(1) + " " + (pl.y + alt * 34).toFixed(1) + ") rotate(" + pl.ang.toFixed(1) + ") scale(" + (sc * (1 - alt * .12)).toFixed(3) + ")");
    mapParts.shadow.setAttribute("opacity", (0.24 - alt * 0.1).toFixed(3));
    mapParts.maskPath.setAttribute("stroke-dashoffset", (mapParts.L * (1 - t)).toFixed(1));
    mapParts.clouds.setAttribute("opacity", (Math.min(seg(p, 0.18, 0.25), 1 - seg(p, 0.42, 0.5)) * 0.9).toFixed(3));
    mapParts.clouds.setAttribute("transform", "translate(" + (-p * 160).toFixed(1) + " " + (p * 60).toFixed(1) + ")");
    // camera
    var bb = mapParts.bb, full = fitSpan(bb.x1 - bb.x0, bb.y1 - bb.y0, w, h);
    var mid = [(bb.x0 + bb.x1) / 2, (bb.y0 + bb.y1) / 2];
    var near = w < 760 ? 340 : 380;
    var k1 = easeIO(seg(p, 0.1, 0.27)), k2 = easeIO(seg(p, 0.43, 0.56)), k3 = easeIO(seg(p, 0.58, 0.68));
    var cx = lerp(lerp(TPE[0] - 30, mid[0], k1), PNH[0] + 10, k2);
    var cy = lerp(lerp(TPE[1] + 10, mid[1], k1), PNH[1] + 10, k2);
    var S = lerp(lerp(near, full, k1), near, k2);
    S = lerp(S, near * 1.5, k3);
    cy = lerp(cy, PNH[1] + 40, k3);
    var vb = aspectBox(cx, cy, S, w, h);
    setVB(map, vb);
    fitLabels(vb);
    // stamp
    var st = seg(p, 0.535, 0.565), stOut = seg(p, 0.6, 0.63);
    nyStamp.style.opacity = (Math.min(st * 1.5, 1) * (1 - stOut)).toFixed(3);
    nyStamp.style.transform = "scale(" + lerp(2.2, 1, easeO(st)).toFixed(3) + ") rotate(-14deg)";
    nyVeil.style.opacity = (seg(p, 0.6, 0.68) * 0.62).toFixed(3);
    nyBeats.update(p);
    nyCards.update(p);
    nyPins.update(p);
  }

  /* =========================================================
     Scene 3: camp — three buses drive down the road to camp
     ========================================================= */
  var camp = document.getElementById("camp");
  var road = document.getElementById("road");
  var cStage = camp.querySelector(".sticky-stage");
  var C = {};
  (function buildRoad() {
    var ROAD = [[520, -420], [520, -150], [500, 150], [330, 450], [360, 760], [650, 1000], [700, 1300], [450, 1600], [300, 1900], [420, 2200], [520, 2420]];
    var roadD = smooth(ROAD, false);
    // ground
    el("rect", { x: -3000, y: -3000, width: 7000, height: 9000, fill: "#e9e7cf" }, road);
    // hatch dots of grass
    seed = 21;
    var grass = el("g", { stroke: "#b9bf93", "stroke-width": 2, "stroke-linecap": "round", opacity: .8 }, road);
    for (var i = 0; i < 260; i++) {
      var gx = -400 + rnd() * 1800, gy = -400 + rnd() * 3500;
      el("path", { d: "M" + gx.toFixed(0) + " " + gy.toFixed(0) + "l-3 -8M" + (gx + 5).toFixed(0) + " " + gy.toFixed(0) + "l1 -9M" + (gx + 10).toFixed(0) + " " + gy.toFixed(0) + "l4 -7" }, grass);
    }
    // rice fields
    [[-260, 120, 420, 260], [700, 300, 520, 300], [-300, 1050, 480, 300], [880, 1500, 460, 340], [-240, 2000, 420, 300], [760, 2050, 420, 260]].forEach(function (f) {
      var g = el("g", {}, road);
      el("rect", { x: f[0], y: f[1], width: f[2], height: f[3], rx: 10, fill: "#cfdca4", stroke: "#23211e", "stroke-width": 2.4 }, g);
      for (var k = 1; k < 7; k++) el("line", { x1: f[0] + 12, y1: f[1] + k * f[3] / 7, x2: f[0] + f[2] - 12, y2: f[1] + k * f[3] / 7, stroke: "#9fb46a", "stroke-width": 2, "stroke-dasharray": "6 7" }, g);
    });
    // river with a bridge
    var riverY = 1160;
    el("path", { d: "M-600 " + (riverY + 40) + " C-200 " + (riverY - 60) + " 200 " + (riverY + 120) + " 600 " + riverY + " S1200 " + (riverY - 40) + " 1700 " + (riverY + 30), fill: "none", stroke: "#23211e", "stroke-width": 92, "stroke-linecap": "round" }, road);
    el("path", { d: "M-600 " + (riverY + 40) + " C-200 " + (riverY - 60) + " 200 " + (riverY + 120) + " 600 " + riverY + " S1200 " + (riverY - 40) + " 1700 " + (riverY + 30), fill: "none", stroke: "#a9cbd8", "stroke-width": 86, "stroke-linecap": "round" }, road);
    seed = 5;
    for (var r = 0; r < 26; r++) {
      var rx = -500 + rnd() * 2100, ry = riverY - 20 + rnd() * 50 + (rx > 600 ? -20 : 20);
      el("path", { d: "M" + rx.toFixed(0) + " " + ry.toFixed(0) + "q7 -5 14 0t14 0", fill: "none", stroke: "#f2f7f8", "stroke-width": 2, "stroke-linecap": "round" }, road);
    }
    // road
    el("path", { d: roadD, fill: "none", stroke: "#23211e", "stroke-width": 92, "stroke-linecap": "round", "stroke-linejoin": "round" }, road);
    el("path", { d: roadD, fill: "none", stroke: "#8d877c", "stroke-width": 84, "stroke-linecap": "round", "stroke-linejoin": "round" }, road);
    el("path", { d: roadD, fill: "none", stroke: "#f7f1e3", "stroke-width": 4, "stroke-dasharray": "22 20" }, road);
    // trees (top-down blobs), kept off the road
    C.path = el("path", { d: roadD, fill: "none", stroke: "none" }, road);
    C.L = C.path.getTotalLength();
    var samples = [];
    for (var s = 0; s <= C.L; s += 40) { var q = C.path.getPointAtLength(s); samples.push([q.x, q.y]); }
    function nearRoad(x, y, d) { for (var i = 0; i < samples.length; i++) { var dx = samples[i][0] - x, dy = samples[i][1] - y; if (dx * dx + dy * dy < d * d) return true; } return false; }
    function nearRiver(y) { return Math.abs(y - riverY) < 90; }
    var trees = el("g", {}, road);
    seed = 9;
    var placed = 0, tries = 0;
    while (placed < 150 && tries < 3000) {
      tries++;
      var tx = -420 + rnd() * 1840, ty = -500 + rnd() * 2950;
      if (nearRoad(tx, ty, 95) || nearRiver(ty)) continue;
      if (ty > 2330 && Math.abs(tx - 520) < 470) continue; // keep the campsite clear
      var tr = 22 + rnd() * 22, shade = ["#7fa36a", "#6f9a5d", "#8bb072", "#5f8a52"][Math.floor(rnd() * 4)];
      var tg = el("g", { transform: "translate(" + tx.toFixed(0) + " " + ty.toFixed(0) + ")" }, trees);
      el("circle", { cx: 6, cy: 8, r: tr, fill: "#000", opacity: .12 }, tg);
      el("circle", { r: tr, fill: shade, stroke: "#23211e", "stroke-width": 2.4 }, tg);
      el("circle", { cx: -tr * .3, cy: -tr * .3, r: tr * .35, fill: "#fff", opacity: .18 }, tg);
      placed++;
    }
    // bridge where road crosses the river
    var bestS = 0, bestD = 1e9;
    for (var b = 0; b <= C.L; b += 4) { var bp = C.path.getPointAtLength(b); var dd = Math.abs(bp.y - (riverY + 10)); if (dd < bestD) { bestD = dd; bestS = b; } }
    var b1 = C.path.getPointAtLength(bestS - 2), b2 = C.path.getPointAtLength(bestS + 2), bc = C.path.getPointAtLength(bestS);
    var ba = Math.atan2(b2.y - b1.y, b2.x - b1.x) * 180 / Math.PI;
    var bg = el("g", { transform: "translate(" + bc.x.toFixed(1) + " " + bc.y.toFixed(1) + ") rotate(" + ba.toFixed(1) + ")" }, road);
    el("rect", { x: -80, y: -50, width: 160, height: 100, rx: 4, fill: "#b98d5a", stroke: "#23211e", "stroke-width": 2.4 }, bg);
    for (var pl = -70; pl <= 70; pl += 14) el("line", { x1: pl, y1: -50, x2: pl, y2: 50, stroke: "#8c6438", "stroke-width": 2 }, bg);
    el("rect", { x: -84, y: -56, width: 168, height: 8, rx: 3, fill: "#6d4c2a" }, bg);
    el("rect", { x: -84, y: 48, width: 168, height: 8, rx: 3, fill: "#6d4c2a" }, bg);
    // campsite
    var cs = el("g", {}, road);
    el("ellipse", { cx: 520, cy: 2700, rx: 450, ry: 330, fill: "#dcd6ad", stroke: "#23211e", "stroke-width": 2.4, "stroke-dasharray": "10 8" }, cs);
    // parking strip
    el("rect", { x: 340, y: 2430, width: 360, height: 170, rx: 14, fill: "#a59f92", stroke: "#23211e", "stroke-width": 2.4 }, cs);
    for (var ps = 0; ps < 3; ps++) el("line", { x1: 360 + ps * 160, y1: 2450, x2: 360 + ps * 160, y2: 2580, stroke: "#f7f1e3", "stroke-width": 4 }, cs);
    // tents (top-down)
    [[300, 2720, -20, "#e0874f"], [420, 2820, 10, "#4f8fbf"], [640, 2830, -8, "#e7b84a"], [760, 2720, 18, "#c4473a"], [520, 2900, 0, "#6c9e63"]].forEach(function (t) {
      var g = el("g", { transform: "translate(" + t[0] + " " + t[1] + ") rotate(" + t[2] + ")" }, cs);
      el("path", { d: "M-46 -34 L46 -34 L58 34 L-58 34Z", fill: "#000", opacity: .12, transform: "translate(5 7)" }, g);
      el("path", { d: "M-46 -34 L0 -34 L0 34 L-58 34Z", fill: t[3], stroke: "#23211e", "stroke-width": 2.4, "stroke-linejoin": "round" }, g);
      el("path", { d: "M0 -34 L46 -34 L58 34 L0 34Z", fill: t[3], stroke: "#23211e", "stroke-width": 2.4, "stroke-linejoin": "round", opacity: .82 }, g);
    });
    // campfire
    var fire = el("g", { transform: "translate(530 2740)" }, cs);
    for (var lg = 0; lg < 6; lg++) { var la = lg * 60; el("rect", { x: 30, y: -9, width: 40, height: 18, rx: 8, fill: "#9a6b3f", stroke: "#23211e", "stroke-width": 2, transform: "rotate(" + la + ")" }, fire); }
    el("circle", { r: 30, fill: "#5b4c3b", stroke: "#23211e", "stroke-width": 2.4 }, fire);
    C.flame = el("path", { d: "M0 -26 C14 -10 18 4 0 20 C-18 4 -14 -10 0 -26Z", fill: "#f0a23b", stroke: "#23211e", "stroke-width": 2 }, fire);
    el("path", { d: "M0 -12 C7 -4 8 4 0 12 C-8 4 -7 -4 0 -12Z", fill: "#ffe08a" }, fire);
    // sign
    var sg = el("g", { transform: "translate(830 2380) rotate(-6)" }, road);
    el("rect", { x: -6, y: 0, width: 12, height: 70, fill: "#6d4c2a" }, sg);
    el("rect", { x: -90, y: -50, width: 180, height: 60, rx: 8, fill: "#c99c63", stroke: "#23211e", "stroke-width": 2.6 }, sg);
    var stx = el("text", { x: 0, y: -10, "text-anchor": "middle", "font-family": "Caveat, cursive", "font-weight": 700, "font-size": 38, fill: "#23211e" }, sg); stx.textContent = "CAMP →";
    // buses (3)
    C.buses = [drawBus(road, "#2f79b0", "#5c9ac8", "1"), drawBus(road, "#e7b84a", "#f1cf7c", "2")];
    C.slots = [[600, 2515], [440, 2515]];
    C.end = C.path.getPointAtLength(C.L);
    // the first stretch of the road is above the screen at the start
    C.startS = C.L * 0.105;
  })();
  var cBeats = new Beats(camp), cCards = new Cards(camp, cStage), cPins = new Pins(camp, cStage);
  var cVeil = document.createElement("div");
  cVeil.style.cssText = "position:absolute;inset:0;background:#f7f1e3;opacity:0;z-index:3;pointer-events:none";
  cStage.insertBefore(cVeil, cStage.querySelector(".cards"));

  function busPose(d) {
    var GAP = 150, PARK = 260;
    return function (i) {
      var di = d - i * GAP;
      if (di <= C.L) {
        var s = Math.max(0, di);
        var a = C.path.getPointAtLength(s), b = C.path.getPointAtLength(Math.min(C.L, s + 3)), c = C.path.getPointAtLength(Math.max(0, s - 3));
        return { x: a.x, y: a.y, ang: Math.atan2(b.y - c.y, b.x - c.x) * 180 / Math.PI, moving: true };
      }
      var u = easeIO(clamp((di - C.L) / PARK, 0, 1));
      var p0 = [C.end.x, C.end.y], sl = C.slots[i], p1 = [sl[0] * 0.6 + p0[0] * 0.4, p0[1] + 20];
      var x = (1 - u) * (1 - u) * p0[0] + 2 * (1 - u) * u * p1[0] + u * u * sl[0];
      var y = (1 - u) * (1 - u) * p0[1] + 2 * (1 - u) * u * p1[1] + u * u * sl[1];
      var dx = 2 * (1 - u) * (p1[0] - p0[0]) + 2 * u * (sl[0] - p1[0]);
      var dy = 2 * (1 - u) * (p1[1] - p0[1]) + 2 * u * (sl[1] - p1[1]);
      var ang = Math.atan2(dy, dx) * 180 / Math.PI;
      if (u > 0.98 || (Math.abs(dx) + Math.abs(dy)) < 1e-3) ang = 90;
      return { x: x, y: y, ang: ang, moving: u < 1 };
    };
  }
  function updateCamp(p) {
    var w = cStage.clientWidth, h = cStage.clientHeight;
    var drive = easeIO(seg(p, 0.08, 0.6));
    var GAP = 150, PARK = 260;
    var d = lerp(C.startS, C.L + PARK + GAP, drive);
    var pose = busPose(d);
    var lead = null;
    C.buses.forEach(function (g, i) {
      var q = pose(i);
      var bob = q.moving && drive > 0 && drive < 1 ? Math.sin((d - i * GAP) / 18) * 1.2 : 0;
      g.setAttribute("transform", "translate(" + q.x.toFixed(1) + " " + q.y.toFixed(1) + ") rotate(" + (q.ang + bob).toFixed(2) + ") scale(.95)");
      lead = lead ? { x: (lead.x + q.x) / 2, y: (lead.y + q.y) / 2 } : q;
    });
    // camera follows the middle bus, then pulls back over the campsite
    var phone = w < 760;
    var S = phone ? 640 : 760;
    var k = easeIO(seg(p, 0.5, 0.64));
    var cx = lerp(lerp(520, lead.x, 0.55), 520, k);
    var cy = lerp(lead.y + (phone ? 60 : 30), 2650, k);
    var Sfull = fitSpan(1000, 640, w, h);
    S = lerp(S, Sfull, k);
    setVB(road, aspectBox(cx, cy, S, w, h));
    C.flame.setAttribute("transform", "scale(" + (1 + Math.sin(p * 120) * 0.08).toFixed(3) + ")");
    cVeil.style.opacity = (seg(p, 0.64, 0.72) * 0.6).toFixed(3);
    cBeats.update(p);
    cCards.update(p);
    cPins.update(p);
  }

  /* =========================================================
     Scroll driver with a soft glide
     ========================================================= */
  var scenes = [
    { el: cover, fn: updateCover, cur: 0, tgt: 0 },
    { el: nycu, fn: updateNycu, cur: 0, tgt: 0 },
    { el: camp, fn: updateCamp, cur: 0, tgt: 0 }
  ];
  var ribbon = document.querySelector(".ribbon");
  var tab = document.querySelector(".month-tab");
  var marks = [].slice.call(document.querySelectorAll("[data-month]"));
  var geo = [];

  function measure() {
    mapParts.labels.forEach(function (t) { t._bb = null; });
    VW = window.innerWidth; VH = window.innerHeight;
    var y = window.pageYOffset;
    scenes.forEach(function (s) {
      var r = s.el.getBoundingClientRect();
      s.top = r.top + y; s.len = Math.max(1, r.height - VH);
    });
    geo = marks.map(function (m) { return { name: m.dataset.month, top: m.getBoundingClientRect().top + y }; });
    nyCards.layout(); cCards.layout(); nyPins.layout(); cPins.layout();
  }

  var running = false, last = 0, lastTab = "";
  function targets() {
    var y = window.pageYOffset;
    scenes.forEach(function (s) { s.tgt = clamp((y - s.top) / s.len, 0, 1); });
    var max = Math.max(1, doc.scrollHeight - VH);
    ribbon.style.transform = "scaleY(" + (y / max).toFixed(4) + ")";
    var name = "";
    for (var i = 0; i < geo.length; i++) if (geo[i].top < y + VH * 0.3) name = geo[i].name;
    if (y < scenes[0].top + scenes[0].len * 0.9) name = "";
    for (var j = 1; j < scenes.length; j++) if (y > scenes[j].top - VH * 0.5 && y < scenes[j].top + scenes[j].len + VH * 0.3) name = "";
    if (name !== lastTab) {
      lastTab = name;
      if (name) { tab.textContent = name; tab.classList.add("on"); } else tab.classList.remove("on");
    }
  }
  function frame(now) {
    var dt = last ? Math.min(64, now - last) : 16.7; last = now;
    var k = 1 - Math.pow(1 - 0.14, dt / 16.7);
    var busy = false;
    scenes.forEach(function (s) {
      var diff = s.tgt - s.cur;
      if (Math.abs(diff) > 0.00015) { s.cur += diff * k; busy = true; } else s.cur = s.tgt;
      // only draw scenes near the screen
      var y = window.pageYOffset;
      if (y > s.top - VH * 1.2 && y < s.top + s.len + VH * 1.2) s.fn(s.cur);
    });
    if (busy) requestAnimationFrame(frame); else { running = false; last = 0; }
  }
  function kick() { targets(); if (!running) { running = true; requestAnimationFrame(frame); } }

  if (RM) {
    // calm version: scenes rest on their final frame, no scrubbing
    var still = function () {
      measure();
      updateCover(1); updateNycu(0.585); updateCamp(0.66);
      // calm version shows the whole flight on one still map
      var bbr = mapParts.bb, vbr = aspectBox((bbr.x0 + bbr.x1) / 2, (bbr.y0 + bbr.y1) / 2, fitSpan(bbr.x1 - bbr.x0, bbr.y1 - bbr.y0, nyStage.clientWidth, nyStage.clientHeight), nyStage.clientWidth, nyStage.clientHeight);
      setVB(map, vbr); fitLabels(vbr);
      [].forEach.call(document.querySelectorAll(".scene .beat .b"), function (b, i) { b.style.opacity = b.dataset.in === "0" ? "1" : "0"; b.style.transform = "none"; });
      document.querySelectorAll(".scene").forEach(function (sc) {
        var v = sc.querySelector(".sticky-stage > div[style*='inset']"); if (v) v.style.opacity = "0";
      });
      nyStamp.style.opacity = "1"; nyStamp.style.transform = "rotate(-14deg)";
    };
    window.addEventListener("load", still);
    window.addEventListener("resize", still);
    still();
    return;
  }

  measure();
  scenes.forEach(function (s) { s.cur = s.tgt; });
  targets();
  scenes.forEach(function (s) { s.cur = s.tgt; s.fn(s.cur); });
  window.addEventListener("scroll", kick, { passive: true });
  window.addEventListener("resize", function () { measure(); kick(); });
  window.addEventListener("load", function () { measure(); kick(); });
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { measure(); kick(); });
  // lazy photos change the page height: measure again whenever it changes
  if ("ResizeObserver" in window) {
    var lastH = 0;
    new ResizeObserver(function () {
      var hh = doc.scrollHeight;
      if (Math.abs(hh - lastH) > 2) { lastH = hh; measure(); kick(); }
    }).observe(document.body);
  }
})();
