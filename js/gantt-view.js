// ★12/3（v6.19）：ガントチャート。大きめのカテゴリ → タスク（→ 手順）で期間と進み具合を見る
// 手順の期間は日の割り当て（PLAN.days[].plan）から計算する。日付を手で持たないので、
// 計画をずらしてもここは直さなくてよい。
import * as store from "./storage.js?v=37";
import { el, fmtDate, todayIso } from "./utils.js?v=37";
import { PLAN } from "./data.js?v=37";

const DAY = 86400000;
const toMs = (iso) => Date.parse(`${iso}T00:00:00Z`);
const round1 = (n) => Math.round(n * 10) / 10;

// 手順ID → {first, last}（日の割り当てで最初と最後に出る日）
function stepSpans() {
  const spans = {};
  for (const d of PLAN.days) {
    for (const p of d.plan || []) {
      const s = spans[p.id] || (spans[p.id] = { first: d.date, last: d.date });
      if (d.date < s.first) s.first = d.date;
      if (d.date > s.last) s.last = d.date;
    }
  }
  return spans;
}

// 計画の行（カテゴリとタスク）を組み立てる。手順の無いタスクは落とす
export function ganttRows() {
  const spans = stepSpans();
  const byId = Object.fromEntries(PLAN.steps.map((s) => [s.id, s]));
  const cats = [];
  for (const g of PLAN.gantt || []) {
    const tasks = [];
    for (const t of g.tasks) {
      const steps = t.steps
        .map((id) => byId[id])
        .filter((s) => s && s.tier === "コア" && spans[s.id]);
      if (!steps.length) continue;
      const from = steps.map((s) => spans[s.id].first).sort()[0];
      const to = steps.map((s) => spans[s.id].last).sort().at(-1);
      const h = round1(steps.reduce((a, s) => a + s.h, 0));
      const doneH = round1(
        steps.filter((s) => store.isStepDone(s.id)).reduce((a, s) => a + s.h, 0)
      );
      tasks.push({
        name: t.name,
        from,
        to,
        h,
        doneH,
        steps: steps.map((s) => ({
          id: s.id,
          name: s.todo,
          from: spans[s.id].first,
          to: spans[s.id].last,
          h: s.h,
          done: store.isStepDone(s.id),
        })),
      });
    }
    if (!tasks.length) continue;
    const phase = (PLAN.phases || []).find((p) => p.key === g.key);
    cats.push({
      key: g.key,
      name: g.name,
      deadline: phase ? phase.deadline : null,
      from: tasks.map((t) => t.from).sort()[0],
      to: tasks.map((t) => t.to).sort().at(-1),
      h: round1(tasks.reduce((a, t) => a + t.h, 0)),
      doneH: round1(tasks.reduce((a, t) => a + t.doneH, 0)),
      tasks,
    });
  }
  return cats;
}

const WD_MS = (ms) => (new Date(ms).getUTCDay() + 6) % 7; // 0=月
const mondayOf = (ms) => ms - WD_MS(ms) * DAY;
const isoOf = (ms) => new Date(ms).toISOString().slice(0, 10);
const md = (ms) => {
  const d = new Date(ms);
  return `${d.getUTCMonth() + 1}/${d.getUTCDate()}`;
};
const range2 = (a, b) => (a === b ? fmtDate(a) : `${fmtDate(a)}〜${fmtDate(b)}`);

export function renderGantt(root, filters, rerender) {
  root.replaceChildren();
  root.appendChild(el("h2", { text: "ガントチャート" }));

  const cats = ganttRows();
  const ev = PLAN.evening;
  const after = PLAN.afterPlan || [];
  const planFirst = PLAN.days[0].date;
  const planEnd = PLAN.days.at(-1).date;
  const wide = filters.range === "next";
  const todayMs = toMs(todayIso());

  // ---- 目盛り：週表示は1日8px（1週56px）。次の計画までは月表示で1日2px ----
  const dayPx = wide ? 2 : 8;
  const weekMode = !wide;
  let startMs;
  if (filters.range === "all") startMs = mondayOf(toMs(planFirst));
  else {
    // 先週の月曜から（計画の範囲に収める）
    const s0 = mondayOf(todayMs) - 7 * DAY;
    startMs = Math.min(Math.max(s0, mondayOf(toMs(planFirst))), mondayOf(toMs(planEnd)));
  }
  const endMs = toMs(wide && after.length ? after.at(-1).to : planEnd) + DAY;
  const days = Math.round((endMs - startMs) / DAY);
  const trackW = days * dayPx;
  const x = (iso) => Math.round(((toMs(iso) - startMs) / DAY) * dayPx);
  const inRange = (from, to) => toMs(to) + DAY > startMs && toMs(from) < endMs;

  // ---- 操作 ----
  const rangeSel = el("select", {
    class: "gantt-range",
    attrs: { "aria-label": "表示する期間" },
    children: [
      ["plan", "週ごと：先週〜6/27"],
      ["all", "週ごと：この計画の全部（9/10〜）"],
      ["next", "月ごと：次の計画まで（〜2028年）"],
    ].map(([v, t]) => {
      const o = el("option", { text: t, attrs: { value: v } });
      if (v === filters.range) o.selected = true;
      return o;
    }),
  });
  rangeSel.addEventListener("change", () => {
    filters.range = rangeSel.value;
    rerender();
  });
  const stepBox = el("input", { attrs: { type: "checkbox", class: "gantt-steps" } });
  stepBox.checked = !!filters.steps;
  stepBox.addEventListener("change", () => {
    filters.steps = stepBox.checked;
    rerender();
  });
  const allBtn = el("button", { class: "gantt-toggle-all", text: "全部ひらく", attrs: { type: "button" } });
  allBtn.addEventListener("click", () => {
    filters.closed = [];
    rerender();
  });
  const noneBtn = el("button", { class: "gantt-toggle-none", text: "全部とじる", attrs: { type: "button" } });
  noneBtn.addEventListener("click", () => {
    filters.closed = [...cats.map((c) => c.key), "ev", "after"];
    rerender();
  });
  root.appendChild(
    el("div", {
      class: "gantt-controls",
      children: [
        rangeSel,
        el("label", { children: [stepBox, el("span", { text: " 手順ごとに出す" })] }),
        allBtn,
        noneBtn,
      ],
    })
  );
  root.appendChild(
    el("p", {
      class: "muted",
      text:
        "縦線は週の区切り（月曜）、棒の右の数字が期間です。赤い線が今日、点線が締切。" +
        "カテゴリの行を押すと開いたり閉じたりできます。棒の濃い部分は終わった手順の時間です。",
    })
  );

  // ---- 見出し（月の行＋週の行） ----
  const monthCells = [];
  {
    const d = new Date(startMs);
    d.setUTCDate(1);
    let prevY = null;
    while (d.getTime() < endMs) {
      const ms = Math.max(d.getTime(), startMs);
      const y = d.getUTCFullYear();
      const label = prevY === null || y !== prevY ? `${y}年${d.getUTCMonth() + 1}月` : `${d.getUTCMonth() + 1}月`;
      const next = new Date(d);
      next.setUTCMonth(next.getUTCMonth() + 1);
      const visiblePx = ((Math.min(next.getTime(), endMs) - ms) / DAY) * dayPx;
      if (visiblePx < 80) {
        d.setUTCMonth(d.getUTCMonth() + 1);
        continue; // 端で少ししか見えない月は名前を出さない（隣と重なるため）
      }
      prevY = y;
      monthCells.push(
        el("span", {
          class: "gantt-month",
          text: label,
          attrs: { style: `left:${Math.round(((ms - startMs) / DAY) * dayPx)}px` },
        })
      );
      d.setUTCMonth(d.getUTCMonth() + 1);
    }
  }
  const weekCells = [];
  const gridLines = [];
  if (weekMode) {
    for (let ms = startMs; ms < endMs; ms += 7 * DAY) {
      const left = Math.round(((ms - startMs) / DAY) * dayPx);
      const wk = PLAN.days.find((d) => d.date === isoOf(ms))?.week;
      weekCells.push(
        el("span", {
          class: "gantt-week",
          attrs: { style: `left:${left}px;width:${7 * dayPx}px`, title: wk != null ? `${wk}週目` : "" },
          text: md(ms),
        })
      );
      gridLines.push(el("i", { class: "gantt-vline", attrs: { style: `left:${left}px` } }));
    }
  } else {
    const d = new Date(startMs);
    d.setUTCDate(1);
    d.setUTCMonth(d.getUTCMonth() + 1);
    while (d.getTime() < endMs) {
      gridLines.push(
        el("i", { class: "gantt-vline", attrs: { style: `left:${Math.round(((d.getTime() - startMs) / DAY) * dayPx)}px` } })
      );
      d.setUTCMonth(d.getUTCMonth() + 1);
    }
  }

  const rows = [];
  rows.push(
    el("div", {
      class: "gantt-row gantt-head",
      children: [
        el("div", { class: "gantt-label", text: weekMode ? "週の始まり（月曜）" : "" }),
        el("div", {
          class: "gantt-track",
          children: [
            el("div", { class: "gantt-months", children: monthCells }),
            weekMode ? el("div", { class: "gantt-weeks", children: weekCells }) : null,
          ],
        }),
      ],
    })
  );

  const closed = new Set(filters.closed || []);
  const bar = (cls, from, to, ratio, title, dateText) => {
    const left = x(from);
    const w = Math.max(4, x(isoOf(toMs(to) + DAY)) - left);
    const nearEnd = left + w > trackW - 90;
    return [
      el("div", {
        class: `gantt-bar ${cls}`,
        attrs: { style: `left:${left}px;width:${w}px`, title },
        children:
          ratio != null
            ? [el("div", { class: "gantt-fill", attrs: { style: `width:${Math.round(ratio * 100)}%` } })]
            : [],
      }),
      dateText
        ? el("span", {
            text: dateText,
            class: `gantt-date${nearEnd && left < 160 ? " inside" : ""}`,
            attrs: {
              style: !nearEnd
                ? `left:${left + w + 6}px`
                : left >= 160
                  ? `right:${trackW - left + 6}px`
                  : `left:${left + 6}px`,
            },
          })
        : null,
    ];
  };

  const catRow = (key, label, sub, bars) => {
    const isClosed = closed.has(key);
    const row = el("div", {
      class: `gantt-row gantt-cat${isClosed ? " closed" : ""}`,
      attrs: { "data-key": key, role: "button", tabindex: "0", "aria-expanded": String(!isClosed) },
      children: [
        el("div", {
          class: "gantt-label",
          children: [
            el("span", { class: "gantt-caret", text: isClosed ? "▸" : "▾" }),
            el("strong", { text: label }),
            sub ? el("span", { class: "gantt-sub", text: sub }) : null,
          ],
        }),
        el("div", { class: "gantt-track", children: bars }),
      ],
    });
    const toggle = () => {
      if (closed.has(key)) closed.delete(key);
      else closed.add(key);
      filters.closed = [...closed];
      rerender();
    };
    row.addEventListener("click", toggle);
    row.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        toggle();
      }
    });
    return row;
  };
  const taskRow = (cls, label, sub, bars) =>
    el("div", {
      class: `gantt-row ${cls}`,
      children: [
        el("div", {
          class: "gantt-label",
          attrs: { title: label },
          children: [
            el("span", { class: "gantt-name", text: label }),
            sub ? el("span", { class: "gantt-sub", text: sub }) : null,
          ],
        }),
        el("div", { class: "gantt-track", children: bars }),
      ],
    });

  for (const c of cats) {
    if (!inRange(c.from, c.to)) continue;
    rows.push(
      catRow(
        c.key,
        c.name,
        `${c.deadline ? `締切 ${fmtDate(c.deadline)}・` : ""}${c.doneH}/${c.h}h`,
        bar(`cat-${c.key}`, c.from, c.to, c.h ? c.doneH / c.h : 0, `${c.name} ${c.from}〜${c.to}`, range2(c.from, c.to))
      )
    );
    if (closed.has(c.key)) continue;
    for (const t of c.tasks) {
      if (!inRange(t.from, t.to)) continue;
      const done = t.doneH >= t.h;
      rows.push(
        taskRow(
          `gantt-task${done ? " done" : ""}`,
          t.name,
          `${t.h}h`,
          bar(`cat-${c.key} task`, t.from, t.to, t.h ? t.doneH / t.h : 0, `${t.name} ${t.from}〜${t.to}`, range2(t.from, t.to))
        )
      );
      if (!filters.steps) continue;
      for (const s of t.steps) {
        rows.push(
          taskRow(
            `gantt-step${s.done ? " done" : ""}`,
            `${s.done ? "✓ " : ""}${s.name}`,
            `${s.h}h`,
            bar(`cat-${c.key} step`, s.from, s.to, s.done ? 1 : 0, s.name, range2(s.from, s.to))
          )
        );
      }
    }
  }

  // ---- 夜の枠（日の割り当ては持たない。順番だけ） ----
  if (ev && inRange(ev.from, planEnd)) {
    rows.push(
      catRow(
        "ev",
        "夜の枠",
        `${ev.weekdays.join("・")} ${ev.time} ${(ev.slots || []).map((x) => `${x.minutes}分`).join("→") || `${ev.minutes}分`}`,
        bar("cat-ev", ev.from, (ev.sessions || []).at(-1)?.date || planEnd, null, "夜の枠", `${fmtDate(ev.from)}〜${fmtDate((ev.sessions || []).at(-1)?.date || planEnd)}・朝の達成率には数えない`)
      )
    );
    if (!closed.has("ev")) {
      // 講座ごと（独習JSは周ごと）に、最初と最後の回の日付で棒にする
      const groups = [];
      for (const ss of ev.sessions || []) {
        let g = groups.at(-1);
        if (!g || g.course !== ss.course) groups.push((g = { course: ss.course, items: [] }));
        g.items.push(ss);
      }
      groups.forEach((g, gi) => {
        const from = g.items[0].date;
        const to = g.items.at(-1).date;
        if (!inRange(from, to)) return;
        const doneNote = `${g.items.filter((x) => store.isEveningDone(x.id)).length}/${g.items.length}回`;
        rows.push(
          taskRow(
            "gantt-task",
            `${"①②③④⑤⑥⑦⑧⑨"[gi] || gi + 1} ${g.course}`,
            doneNote,
            bar("cat-ev task", from, to, null, g.course, range2(from, to))
          )
        );
        if (!filters.steps) return;
        for (const ss of g.items) {
          rows.push(
            taskRow(
              "gantt-step",
              `第${ss.no}回 ${ss.what.join(" ／ ")}`,
              (store.isEveningDone(ss.id) ? "✓ " : "") + (ss.minutes ? `${ss.minutes}分` : ""),
              bar("cat-ev step", ss.date, ss.date, store.isEveningDone(ss.id) ? 1 : 0, ss.what.join(" ／ "), `${fmtDate(ss.date)}（${ss.wd}）`)
            )
          );
        }
      });
    }
  }

  // ---- 次の計画（6/27より後） ----
  if (wide && after.length) {
    rows.push(
      catRow(
        "after",
        "次の計画（6/27より後）",
        "1つずつ",
        bar("cat-after", after[0].from, after.at(-1).to, null, "次の計画", `${after[0].when.replace(/〜.*/, "")}〜`)
      )
    );
    if (!closed.has("after")) {
      for (const a of after) {
        rows.push(taskRow("gantt-task", a.what, "", bar("cat-after task", a.from, a.to, null, a.how, a.when)));
      }
    }
  }

  // ---- 重ねる線：週の区切り・年末年始・締切・今日（名前は見出しの3段目に出す） ----
  const overlay = [...gridLines];
  const marks = [];
  const mark = (cls, left, text) =>
    marks.push(el("span", { class: `gantt-mark ${cls}`, text, attrs: { style: `left:${left}px` } }));
  const rest = PLAN.days.filter((d) => d.rest).map((d) => d.date);
  if (rest.length && inRange(rest[0], rest.at(-1))) {
    const l = x(rest[0]);
    overlay.push(
      el("div", {
        class: "gantt-band",
        attrs: { style: `left:${l}px;width:${x(isoOf(toMs(rest.at(-1)) + DAY)) - l}px` },
      })
    );
    mark("band", l, "年末年始");
  }
  for (const c of cats) {
    if (!c.deadline || !inRange(c.deadline, c.deadline)) continue;
    overlay.push(
      el("div", {
        class: "gantt-deadline",
        attrs: { style: `left:${x(isoOf(toMs(c.deadline) + DAY))}px` },
      })
    );
    mark("deadline", x(isoOf(toMs(c.deadline) + DAY)), `締切 ${fmtDate(c.deadline)}`);
  }
  if (todayMs >= startMs && todayMs < endMs) {
    overlay.push(
      el("div", {
        class: "gantt-today",
        attrs: { style: `left:${x(todayIso()) + Math.round(dayPx / 2)}px`, title: `今日 ${fmtDate(todayIso())}` },
      })
    );
    mark("today", x(todayIso()) + Math.round(dayPx / 2), `今日 ${fmtDate(todayIso())}`);
  }

  rows[0].querySelector(".gantt-track").appendChild(el("div", { class: "gantt-marks", children: marks }));
  const chart = el("div", {
    class: "gantt",
    attrs: { style: `--track:${trackW}px` },
    children: [...rows, el("div", { class: "gantt-overlay", children: overlay })],
  });
  if (after.length && !wide) {
    root.appendChild(el("div", { class: "gantt-scroll", children: [chart] }));
    root.appendChild(
      el("p", {
        class: "muted gantt-after-note",
        text: `6/27より後（${after.map((a) => a.what).join(" → ")}）は「月ごと：次の計画まで」を選ぶと出ます。`,
      })
    );
  } else {
    root.appendChild(el("div", { class: "gantt-scroll", children: [chart] }));
  }
}
