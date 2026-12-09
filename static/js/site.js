(() => {
"use strict";

const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const $  = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

/* =====================================================================
   Media slots. Every figure holds a real <video>/<img> plus a labeled
   placeholder. The asset reveals itself once it loads, so missing files
   degrade to a caption instead of a broken frame.
   ===================================================================== */
$$("[data-slot]").forEach((el) => {
  const frame = el.closest(".frame");
  const ready = () => frame && frame.classList.add("loaded");
  if (el.tagName === "IMG") {
    if (el.complete && el.naturalWidth > 0) ready();
    el.addEventListener("load", ready);
  } else {
    /* Metadata is the right threshold: it means the file exists and decodes.
       Waiting for loadeddata strands the placeholder on top of a perfectly
       good video, because preload="metadata" is not obliged to fetch a frame
       and Safari often stops at HAVE_METADATA until the clip is played. */
    if (el.readyState >= 1) ready();
    el.addEventListener("loadedmetadata", ready);
    el.addEventListener("loadeddata", ready);
    if (reduceMotion && el.hasAttribute("autoplay")) {
      el.removeAttribute("autoplay");
      el.setAttribute("controls", "");
      el.pause();
    }
  }
});

/* =====================================================================
   Teaser. Each mode frame in panel (B) of the figure is a hotspot that
   swaps in the clip of the robot executing that mode. Pointer hover drives
   it on desktop, tap pins it on touch, and the clips stay unfetched until
   the pointer reaches the figure.
   ===================================================================== */
(() => {
  const stage = $("[data-teaser]");
  if (!stage) return;
  const spots = $$(".mode-hotspot", stage);
  if (!spots.length) return;

  let active = null;   // hotspot currently showing its clip
  let pinned = null;   // hotspot held open by a tap or click

  const hide = (btn) => {
    btn.classList.remove("is-active", "is-playing");
    btn.setAttribute("aria-pressed", "false");
    const v = $("video", btn);
    if (v) { v.pause(); if (v.readyState >= 1) v.currentTime = 0; }
    if (active === btn) active = null;
    if (pinned === btn) pinned = null;
  };

  const show = (btn) => {
    if (active === btn) return;
    if (active) hide(active);
    active = btn;
    btn.classList.add("is-active");
    btn.setAttribute("aria-pressed", "true");
    const v = $("video", btn);
    if (!v) return;
    /* Hold the clip hidden until it has a frame, so a cold fetch never
       punches a blank rectangle into the figure. */
    const reveal = () => { if (active === btn) btn.classList.add("is-playing"); };
    if (v.readyState >= 2) reveal();
    else v.addEventListener("loadeddata", reveal, { once: true });
    if (v.readyState >= 1) v.currentTime = 0;   /* seeking a cold element restarts its fetch */
    const played = v.play();
    if (played) played.catch(() => {});
  };

  /* Fetch the clips once the pointer reaches the figure, so the page does not
     pay for them up front but the first hover still lands on a buffered video.
     Raising preload is enough to start it; calling load() on top of that aborts
     the fetch it just kicked off and can leave the element in an error state. */
  stage.addEventListener("pointerenter", () => {
    spots.forEach((btn) => {
      const v = $("video", btn);
      if (v) v.preload = "auto";
    });
  }, { once: true });

  spots.forEach((btn) => {
    btn.setAttribute("aria-pressed", "false");
    btn.addEventListener("pointerenter", (e) => {
      if (e.pointerType !== "touch") show(btn);
    });
    btn.addEventListener("pointerleave", (e) => {
      if (e.pointerType !== "touch" && pinned !== btn) hide(btn);
    });
    btn.addEventListener("click", () => {
      if (pinned === btn) hide(btn);
      else { show(btn); pinned = btn; }
    });
    btn.addEventListener("focus", () => show(btn));
    btn.addEventListener("blur", () => { if (pinned !== btn) hide(btn); });
  });

  document.addEventListener("click", (e) => {
    if (pinned && !stage.contains(e.target)) hide(pinned);
  });
})();

/* Links to files that may not be committed yet stay disabled until the file exists. */
$$("[data-needs-file]").forEach((a) => {
  a.setAttribute("aria-disabled", "true");
  fetch(a.getAttribute("href"), { method: "HEAD" })
    .then((r) => { if (r.ok) a.removeAttribute("aria-disabled"); })
    .catch(() => {});
});

/* Side-by-side comparisons play from a common start frame. */
$$("[data-sync]").forEach((fig) => {
  const vids = $$("video", fig);
  const btn = $(".play-both", fig);
  if (!btn) return;
  btn.addEventListener("click", () => {
    vids.forEach((v) => { v.currentTime = 0; v.play().catch(() => {}); });
  });
});

/* =====================================================================
   Segmented controls
   ===================================================================== */
function wireSeg(seg, onChange) {
  const buttons = $$("button", seg);
  const select = (b) => {
    buttons.forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
    onChange(b.dataset.val);
  };
  buttons.forEach((b) => b.addEventListener("click", () => select(b)));
  seg.addEventListener("keydown", (e) => {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    e.preventDefault();
    const i = buttons.findIndex((b) => b.getAttribute("aria-pressed") === "true");
    const j = (i + (e.key === "ArrowRight" ? 1 : -1) + buttons.length) % buttons.length;
    select(buttons[j]);
    buttons[j].focus();
  });
}

/* =====================================================================
   Bar rows, shared by every chart on the page
   ===================================================================== */
const BAR_SCALE = 0.8; // leaves room for the value label at the end of a full bar

function makeRow(name, ours) {
  const row = document.createElement("div");
  row.className = "bar-row" + (ours ? " ours" : "");
  row.setAttribute("role", "listitem");
  row.innerHTML =
    `<span class="bar-name">${name}</span>` +
    `<span class="bar-track"><span class="bar-fill"></span><span class="bar-val"></span></span>`;
  return row;
}

function setRow(row, value, max, label, emptyLabel = "not applicable") {
  const fill = $(".bar-fill", row);
  const val = $(".bar-val", row);
  if (value == null) {
    fill.style.width = "0%";
    val.style.left = "0%";
    val.innerHTML = `<small>${emptyLabel}</small>`;
    return;
  }
  const pct = Math.max(0, Math.min(100, (value / max) * 100)) * BAR_SCALE;
  fill.style.width = `${pct}%`;
  val.style.left = `calc(${pct}% + 0.45rem)`;
  val.innerHTML = label;
}

/* =====================================================================
   Main results (Tables I-III). Means over 50 trials per method per task:
   success rate and OOD carry binomial standard errors; time, intent
   progress, and operator interactions carry standard deviations.
   ===================================================================== */
const METHODS = [
  { key: "compass", name: "COMPASS (ours)",           group: null,                        ours: true },
  { key: "itps_pt", name: "ITPS (point)",             group: "Policy steering" },
  { key: "itps_tr", name: "ITPS (partial traj.)",     group: "Policy steering" },
  { key: "iid_tr",  name: "i.i.d. (traj. metric)",    group: "Preview, other samplers" },
  { key: "iid_out", name: "i.i.d. (outcome metric)",  group: "Preview, other samplers" },
  { key: "pg_out",  name: "PG (output space)",        group: "Preview, other samplers" },
  { key: "pg_ee",   name: "PG (EE positions)",        group: "Preview, other samplers" },
  { key: "base",    name: "Base (no input)",          group: "No operator input" },
];

// [mean, spread]. sr and ood in percent, ip in [0,1], oi in inputs/episode, time in seconds.
const RESULTS = {
  blockstack: {
    compass: { sr: [82, 5], time: [40.2, 2.1],  ip: [0.95, 0.13], oi: [2.2, 0.7],  ood: [0, 0] },
    itps_pt: { sr: [48, 7], time: [43.9, 2.3],  ip: [0.81, 0.25], oi: [8.4, 2.0],  ood: [8, 4] },
    itps_tr: { sr: [6, 3],  time: [47.9, 11.5], ip: [0.72, 0.23], oi: [9.4, 2.9],  ood: [14, 5] },
    iid_tr:  { sr: [16, 5], time: [39.1, 2.0],  ip: [0.62, 0.28], oi: [0.9, 0.9],  ood: [0, 0] },
    iid_out: { sr: [20, 6], time: [40.7, 2.9],  ip: [0.65, 0.27], oi: [0.8, 0.8],  ood: [0, 0] },
    pg_out:  { sr: [42, 7], time: [41.0, 4.4],  ip: [0.79, 0.25], oi: [1.6, 1.0],  ood: [0, 0] },
    pg_ee:   { sr: [48, 7], time: [39.6, 2.5],  ip: [0.79, 0.25], oi: [1.6, 1.0],  ood: [0, 0] },
    base:    { sr: [6, 3],  time: [37.4, 3.1],  ip: [0.57, 0.23], oi: null,        ood: [0, 0] },
  },
  mealassist: {
    compass: { sr: [84, 5], time: [189, 43], ip: [0.98, 0.09], oi: [5.2, 1.4],  ood: [2, 2] },
    itps_pt: { sr: [26, 6], time: [245, 71], ip: [0.69, 0.32], oi: [10.6, 6.1], ood: [28, 6] },
    itps_tr: { sr: [44, 7], time: [203, 57], ip: [0.70, 0.36], oi: [11.5, 6.5], ood: [30, 6] },
    iid_tr:  { sr: [0, 0],  time: null,      ip: [0.59, 0.27], oi: [1.9, 1.1],  ood: [2, 2] },
    iid_out: { sr: [6, 3],  time: [197, 51], ip: [0.66, 0.24], oi: [2.0, 1.3],  ood: [0, 0] },
    pg_out:  { sr: [34, 7], time: [171, 43], ip: [0.75, 0.29], oi: [2.1, 1.0],  ood: [8, 4] },
    pg_ee:   { sr: [50, 7], time: [177, 29], ip: [0.78, 0.30], oi: [2.2, 1.1],  ood: [4, 3] },
    base:    { sr: [0, 0],  time: null,      ip: [0.51, 0.24], oi: null,        ood: [2, 2] },
  },
  snackpack: {
    compass: { sr: [88, 5], time: [110, 9],  ip: [0.98, 0.05], oi: [6.4, 1.3],  ood: [2, 2] },
    itps_pt: { sr: [26, 6], time: [144, 17], ip: [0.80, 0.15], oi: [13.3, 3.8], ood: [34, 7] },
    itps_tr: { sr: [36, 7], time: [143, 17], ip: [0.83, 0.16], oi: [14.1, 3.3], ood: [14, 5] },
    iid_tr:  { sr: [18, 6], time: [132, 13], ip: [0.75, 0.19], oi: [2.0, 1.8],  ood: [2, 2] },
    iid_out: { sr: [26, 6], time: [129, 16], ip: [0.80, 0.18], oi: [2.2, 2.0],  ood: [2, 2] },
    pg_out:  { sr: [22, 6], time: [123, 14], ip: [0.80, 0.16], oi: [3.2, 1.7],  ood: [6, 3] },
    pg_ee:   { sr: [48, 7], time: [123, 11], ip: [0.87, 0.14], oi: [4.6, 1.7],  ood: [2, 2] },
    base:    { sr: [0, 0],  time: null,      ip: [0.59, 0.18], oi: null,        ood: [2, 2] },
  },
};

const METRICS = {
  sr: {
    max: () => 100,
    fmt: (m, s) => `${m}% <small>&plusmn;${s}</small>`,
    note: "Fraction of episodes whose trajectory realizes the assigned intent. Higher is better.",
  },
  ip: {
    max: () => 1,
    fmt: (m, s) => `${m.toFixed(2)} <small>&plusmn;${s.toFixed(2)}</small>`,
    note: "Fraction of the intent's verifiable requirements realized as intended, a dense counterpart to success rate. Higher is better.",
  },
  oi: {
    max: () => 15,
    fmt: (m, s) => `${m.toFixed(1)} <small>&plusmn;${s.toFixed(1)}</small>`,
    note: "Operator inputs per episode. COMPASS uses about one per decision point. The other preview methods use even fewer, but because their previews offer little worth selecting.",
  },
  ood: {
    max: () => 35,
    fmt: (m, s) => `${m}% <small>&plusmn;${s}</small>`,
    note: "Fraction of episodes ended by an unrecoverable behavior outside the policy's training distribution. Lower is better.",
  },
  time: {
    max: (task) => ({ blockstack: 60, mealassist: 300, snackpack: 180 }[task]),
    fmt: (m, s) => `${m}s <small>&plusmn;${s}</small>`,
    note: "Success-conditioned completion time. Policy steering runs longer because the operator keeps issuing corrections; among the rest, times are similar.",
  },
};

(() => {
  const chart = $("#main-chart");
  if (!chart) return;
  const state = { task: "blockstack", metric: "sr" };
  const barsEl = $(".bars", chart);
  const noteEl = $(".chart-note", chart);
  const rows = {};

  let lastGroup;
  METHODS.forEach((m) => {
    if (m.group && m.group !== lastGroup) {
      const g = document.createElement("div");
      g.className = "bar-group-label";
      g.textContent = m.group;
      barsEl.appendChild(g);
    }
    lastGroup = m.group;
    const row = makeRow(m.name, m.ours);
    barsEl.appendChild(row);
    rows[m.key] = row;
  });

  const render = () => {
    const metric = METRICS[state.metric];
    noteEl.textContent = metric.note;
    const max = metric.max(state.task);
    METHODS.forEach((m) => {
      const d = RESULTS[state.task][m.key][state.metric];
      const empty = state.metric === "time" ? "no successful episodes" : "not applicable";
      setRow(rows[m.key], d ? d[0] : null, max, d ? metric.fmt(d[0], d[1]) : "", empty);
    });
  };

  $$(".seg", chart).forEach((seg) =>
    wireSeg(seg, (v) => { state[seg.dataset.group] = v; render(); })
  );
  render();
})();

/* =====================================================================
   Faithfulness of the exposed mode sets (Table IV)
   ===================================================================== */
(() => {
  const grid = $("#modes-chart .modes-grid");
  if (!grid) return;

  const rows = [
    { name: "i.i.d. (traj.)",   valid: 1.4, rare: 0.02, spurious: 0.0 },
    { name: "i.i.d. (outcome)", valid: 1.9, rare: 0.06, spurious: 0.1 },
    { name: "PG (output)",      valid: 2.8, rare: 0.31, spurious: 2.7 },
    { name: "PG (EE)",          valid: 3.1, rare: 0.38, spurious: 1.2 },
    { name: "COMPASS",          valid: 4.6, rare: 0.72, spurious: 0.4, ours: true },
  ];
  const panels = [
    { key: "valid",    title: "Valid modes",      hint: "Distinct executable behaviors offered. Higher is better.", max: 5, fmt: (x) => x.toFixed(1) },
    { key: "rare",     title: "Rare-mode recall", hint: "Fraction of low-frequency modes offered. Higher is better.", max: 1, fmt: (x) => x.toFixed(2) },
    { key: "spurious", title: "Spurious modes",   hint: "Offered entries that misread the scene. Lower is better.", max: 3, fmt: (x) => x.toFixed(1) },
  ];

  panels.forEach((p) => {
    const col = document.createElement("div");
    col.innerHTML = `<h4>${p.title}</h4><p class="hint">${p.hint}</p><div class="bars" role="list"></div>`;
    const list = $(".bars", col);
    rows.forEach((m) => {
      const row = makeRow(m.name, m.ours);
      list.appendChild(row);
      setRow(row, m[p.key], p.max, p.fmt(m[p.key]));
    });
    grid.appendChild(col);
  });
})();

/* =====================================================================
   Ablations: predictor input (Table V) and repulsion schedule (Figure 5)
   ===================================================================== */
(() => {
  const wrap = $("#ablation-charts");
  if (!wrap) return;

  // Each row carries its own axis maximum, so counts and fractions can sit in
  // the same panel without rescaling either of them.
  const charts = [
    {
      title: "What the outcome predictor reads",
      hint: "MealAssist decision points. Predicting an outcome from the one-step clean estimate rather than from the noised chunk.",
      rows: [
        {
          name: "One-step clean estimate",
          vals: [["Valid modes", 2.9, 5, "2.9"], ["Rare-mode recall", 0.34, 1, "0.34"]],
        },
        {
          name: "Noised chunk (ours)", ours: true,
          vals: [["Valid modes", 4.6, 5, "4.6"], ["Rare-mode recall", 0.72, 1, "0.72"]],
        },
      ],
    },
    {
      title: "When repulsion targets are committed",
      hint: "MealAssist at a matched sample budget. Repelling co-samples in-batch within one pass rather than repelling across passes from fully denoised modes.",
      rows: [
        {
          name: "In-batch, single pass",
          vals: [["Success rate", 54, 100, "54%"], ["Intent progress", 0.71, 1, "0.71"]],
        },
        {
          name: "Across passes (ours)", ours: true,
          vals: [["Success rate", 84, 100, "84%"], ["Intent progress", 0.98, 1, "0.98"]],
        },
      ],
    },
  ];

  charts.forEach((c) => {
    const box = document.createElement("div");
    box.className = "chart";
    box.innerHTML = `<h4>${c.title}</h4><p class="hint">${c.hint}</p><div class="bars" role="list"></div>`;
    const list = $(".bars", box);
    c.rows.forEach((r) => {
      const head = document.createElement("div");
      head.className = "bar-subhead" + (r.ours ? " ours" : "");
      head.textContent = r.name;
      list.appendChild(head);
      r.vals.forEach(([metricName, value, max, display]) => {
        const row = makeRow(metricName, r.ours);
        list.appendChild(row);
        setRow(row, value, max, display);
      });
    });
    wrap.appendChild(box);
  });
})();

/* =====================================================================
   Full episodes: tabs and the decision-point timeline
   ===================================================================== */
(() => {
  const wrap = $(".episodes");
  if (!wrap) return;

  wireSeg($(".seg", wrap), (id) => {
    $$(".episode", wrap).forEach((ep) => {
      const on = ep.id === id;
      ep.hidden = !on;
      if (!on) { const v = $("video", ep); if (v) v.pause(); }
    });
  });

  $$(".episode", wrap).forEach((ep) => {
    const video = $("video", ep);
    const ticks = $$(".timeline button", ep);
    const times = ticks.map((b) => parseFloat(b.dataset.t));
    const mark = (i) => ticks.forEach((b, j) => b.setAttribute("aria-current", String(i === j)));

    ticks.forEach((b, i) => b.addEventListener("click", () => {
      if (!video) return;
      video.currentTime = times[i];
      video.play().catch(() => {});
      mark(i);
    }));

    if (video) {
      video.addEventListener("timeupdate", () => {
        let i = -1;
        for (let j = 0; j < times.length; j++) if (video.currentTime >= times[j]) i = j;
        if (i >= 0) mark(i);
      });
    }
  });
})();

/* =====================================================================
   Method figure explorer.

   The method slides are the same drawing with pieces left out, so each
   group is a mask over a bright copy of the full figure and lighting a
   group up is just fading its layer in. Two ways in:

     key -> figure   taking a group lights its elements
     figure -> key   pointing at an element names every group it is in,
                     since the parts share inputs and most elements are
                     drawn by more than one slide

   Membership comes from method_hit.png, where each pixel holds a 4-bit
   mask of the groups that drew it. Reading it needs a canvas, so if that
   read fails the key still works and only the reverse direction is lost.
   ===================================================================== */
(() => {
  const root = document.querySelector("[data-mfx]");
  if (!root) return;

  const figure = root.querySelector("[data-mfx-figure]");
  const panel = root.querySelector("[data-mfx-panel]");
  const idle = root.querySelector("[data-mfx-idle]");
  const hint = root.querySelector("[data-mfx-hint]");
  const layers = new Map();
  const cards = new Map();
  const buttons = new Map();

  root.querySelectorAll(".mfx-layer").forEach((el) => layers.set(el.dataset.group, el));
  root.querySelectorAll(".mfx-card").forEach((el) => cards.set(el.dataset.group, el));
  root.querySelectorAll(".mfx-keys button").forEach((el) => {
    buttons.set(el.dataset.group, el);
    el.setAttribute("aria-pressed", "false");
  });

  const ORDER = ["1", "2", "3", "4"];
  const DEFAULT_HINT = hint ? hint.textContent : "";

  // Which groups are showing, and whether a click pinned them there.
  let shown = [];
  let pinned = null;

  const show = (groups, note) => {
    const next = ORDER.filter((g) => groups.includes(g));
    if (next.join() !== shown.join()) {
      shown = next;
      layers.forEach((el, g) => el.classList.toggle("is-on", next.includes(g)));
      cards.forEach((el, g) => { el.hidden = !next.includes(g); });
      buttons.forEach((el, g) => el.setAttribute("aria-pressed", String(next.includes(g))));
      if (idle) idle.hidden = next.length > 0;
      panel.classList.toggle("is-multi", next.length > 1);
      root.classList.toggle("is-active", next.length > 0);
      panel.scrollTop = 0;
      panel.classList.toggle("has-more", panel.scrollHeight > panel.clientHeight + 1);
    }
    if (hint) hint.textContent = note || DEFAULT_HINT;
  };

  const clear = () => { if (!pinned) show([], ""); };

  // ---- key -> figure ----
  buttons.forEach((button, group) => {
    const enter = () => { if (!pinned) show([group], ""); };
    button.addEventListener("pointerenter", enter);
    button.addEventListener("focus", enter);
    button.addEventListener("pointerleave", clear);
    button.addEventListener("blur", clear);
    button.addEventListener("click", () => {
      pinned = pinned === group ? null : group;
      show(pinned ? [pinned] : [group], pinned ? "Pinned. Click again to release" : "");
    });
  });

  root.querySelector("[data-mfx-keys]").addEventListener("pointerleave", clear);

  // ---- figure -> key, via the membership map ----
  const hit = new Image();
  hit.decoding = "sync";
  hit.src = "static/images/method_hit.png";

  hit.addEventListener("load", () => {
    const canvas = document.createElement("canvas");
    canvas.width = hit.naturalWidth;
    canvas.height = hit.naturalHeight;
    let data;
    try {
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      ctx.drawImage(hit, 0, 0);
      data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    } catch (err) {
      return; // canvas read blocked; the key on the right still works
    }

    // Groups drawn at a point, searched outward a little so thin arrows are
    // reachable by a cursor that is a few pixels off.
    const at = (u, v) => {
      const cx = Math.round(u * (canvas.width - 1));
      const cy = Math.round(v * (canvas.height - 1));
      const reach = Math.max(4, Math.round(canvas.width * 0.007));
      for (let r = 0; r <= reach; r += 2) {
        for (let dy = -r; dy <= r; dy += Math.max(1, r)) {
          for (let dx = -r; dx <= r; dx += Math.max(1, r)) {
            const x = cx + dx, y = cy + dy;
            if (x < 0 || y < 0 || x >= canvas.width || y >= canvas.height) continue;
            const bits = Math.round(data[(y * canvas.width + x) * 4] / 16);
            if (bits) return ORDER.filter((g) => bits >> (Number(g) - 1) & 1);
          }
        }
      }
      return [];
    };

    let queued = false, pending = null;
    const apply = () => {
      queued = false;
      if (!pending || pinned) return;
      const groups = at(pending.u, pending.v);
      if (!groups.length) { show([], "Nothing here \u2014 try a box or an arrow"); return; }
      show(groups, groups.length > 1
        ? `In ${groups.length} parts \u2014 both listed on the right`
        : "");
    };

    figure.addEventListener("pointermove", (event) => {
      if (event.pointerType === "touch") return;
      const box = figure.getBoundingClientRect();
      pending = {
        u: (event.clientX - box.left) / box.width,
        v: (event.clientY - box.top) / box.height,
      };
      if (!queued) { queued = true; requestAnimationFrame(apply); }
    });
    figure.addEventListener("pointerleave", () => { pending = null; clear(); });

    // Touch has no hover, so a tap reads the diagram and pins what it finds.
    figure.addEventListener("click", (event) => {
      const box = figure.getBoundingClientRect();
      const groups = at((event.clientX - box.left) / box.width,
                        (event.clientY - box.top) / box.height);
      pinned = null;
      if (!groups.length) { show([], ""); return; }
      show(groups, groups.length > 1 ? `In ${groups.length} parts` : "");
    });

    if (hint) hint.textContent = DEFAULT_HINT;
  });
})();

/* =====================================================================
   Section nav. The rail's dots fill in as the reader descends and the
   narrow-screen strip underlines the same section, both driven by the
   section whose top most recently passed the reading line, so no entry
   is ever left unselected.
   ===================================================================== */
(() => {
  const items = $$(".progress-item");
  if (!items.length) return;

  const fill = $(".progress-line-fill");
  const strip = $(".strip-nav ol");
  const stripLinks = $$(".strip-nav a");

  const targets = items
    .map((item, i) => {
      const id = $("a", item).getAttribute("href").slice(1);
      return { item, id, el: document.getElementById(id), strip: stripLinks[i] };
    })
    .filter((t) => t.el);

  let queued = false;
  let last = null;

  const update = () => {
    queued = false;
    const line = window.scrollY + window.innerHeight * 0.3;
    let index = 0;
    targets.forEach((t, i) => { if (t.el.offsetTop <= line) index = i; });
    if (window.scrollY + window.innerHeight >= document.body.scrollHeight - 4) {
      index = targets.length - 1;
    }
    if (index === last) return;
    last = index;

    targets.forEach((t, i) => {
      t.item.classList.toggle("active", i === index);
      t.item.classList.toggle("passed", i < index);
      if (t.strip) {
        if (i === index) t.strip.setAttribute("aria-current", "true");
        else t.strip.removeAttribute("aria-current");
      }
    });

    const active = targets[index].item;
    if (fill) fill.style.height = Math.max(0, active.offsetTop + active.offsetHeight / 2 - 18) + "px";

    // Keep the current entry visible by scrolling the strip itself, never the page.
    if (strip && strip.scrollWidth > strip.clientWidth + 1) {
      const li = targets[index].strip.parentElement;
      strip.scrollLeft = Math.max(0, li.offsetLeft - (strip.clientWidth - li.offsetWidth) / 2);
    }
  };

  const onScroll = () => { if (!queued) { queued = true; requestAnimationFrame(update); } };
  window.addEventListener("scroll", onScroll, { passive: true });
  window.addEventListener("resize", () => { last = null; onScroll(); });
  update();
})();

})();
