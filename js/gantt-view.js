// ★12/3（v6.19）：ガントチャート。大きめのカテゴリ → タスク（→ 手順）で期間と進み具合を見る
// 手順の期間は日の割り当て（PLAN.days[].plan）から計算する。日付を手で持たないので、
// 計画をずらしてもここは直さなくてよい。
import * as store from "./storage.js?v=28";
import { el, fmtDate, todayIso } from "./utils.js?v=28";
import { PLAN } from "./data.js?v=28";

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

function monthTicks(start, end) {
  const ticks = [];
  const d = new Date(start);
  d.setUTCDate(1);
  if (d.getTime() < start) d.setUTCMonth(d.getUTCMonth() + 1);
  while (d.getTime() <= end) {
    ticks.push({ ms: d.getTime(), m: d.getUTCMonth() + 1, y: d.getUTCFullYear() });
    d.setUTCMonth(d.getUTCMonth() + 1);
  }
  return ticks;
}

export function renderGantt(root, filters, rerender) {
  root.replaceChildren();
  root.appendChild(el("h2", { text: "ガントチャート" }));

  const cats = ganttRows();
  const ev = PLAN.evening;
  const after = PLAN.afterPlan || [];
  const planFirst = PLAN.days[0].date;
  const planEnd = PLAN.days.at(-1).date;
  // 「この計画」は今月の頭から。済んだ期間を省いて、これからの分を広く見せる
  const thisMonth = `${todayIso().slice(0, 7)}-01`;
  const nearStart = thisMonth > planFirst && thisMonth < planEnd ? thisMonth : planFirst;
  const wide = filters.range === "next";
  const rangeStart = toMs(filters.range === "all" ? planFirst : nearStart);
  const rangeEnd = toMs(wide && after.length ? after.at(-1).to : planEnd) + DAY;
  const span = rangeEnd - rangeStart;
  const pct = (iso) =>
    Math.min(100, Math.max(0, ((toMs(iso) - rangeStart) / span) * 100));
  const width = (a, b) => Math.max(0.6, pct(b) + (DAY / span) * 100 - pct(a));

  // ---- 操作 ----
  const rangeSel = el("select", {
    class: "gantt-range",
    attrs: { "aria-label": "表示する期間" },
    children: [
      ["plan", "この計画（今月〜6/27）"],
      ["all", "この計画の全部（9/10〜）"],
      ["next", "次の計画まで（〜2028年）"],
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
        "カテゴリの行を押すと、タスクを開いたり閉じたりできます。棒の濃い部分は終わった手順の時間です。" +
        "期間は日の割り当てから出しているので、計画をずらすと自動で動きます。",
    })
  );

  // ---- 本体 ----
  const rows = [];
  const header = el("div", {
    class: "gantt-row gantt-head",
    children: [
      el("div", { class: "gantt-label", text: "" }),
      el("div", {
        class: "gantt-track",
        children: monthTicks(rangeStart, rangeEnd).map((t) => {
          const left = ((t.ms - rangeStart) / span) * 100;
          return el("span", {
            class: "gantt-tick",
            text: t.m === 1 || wide ? `${String(t.y).slice(2)}/${t.m}` : `${t.m}月`,
            attrs: { style: `left:${left}%` },
          });
        }),
      }),
    ],
  });
  rows.push(header);

  const closed = new Set(filters.closed || []);
  const bar = (cls, from, to, ratio, title) =>
    el("div", {
      class: `gantt-bar ${cls}`,
      attrs: { style: `left:${pct(from)}%;width:${width(from, to)}%`, title },
      children:
        ratio != null
          ? [el("div", { class: "gantt-fill", attrs: { style: `width:${Math.round(ratio * 100)}%` } })]
          : [],
    });
  const inRange = (from, to) => toMs(to) + DAY > rangeStart && toMs(from) < rangeEnd;

  const catRow = (key, label, sub, barNode) => {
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
        el("div", { class: "gantt-track", children: [barNode] }),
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
  const taskRow = (cls, label, sub, barNode) =>
    el("div", {
      class: `gantt-row ${cls}`,
      children: [
        el("div", {
          class: "gantt-label",
          children: [
            el("span", { text: label }),
            sub ? el("span", { class: "gantt-sub", text: sub }) : null,
          ],
        }),
        el("div", { class: "gantt-track", children: [barNode] }),
      ],
    });

  for (const c of cats) {
    if (!inRange(c.from, c.to)) continue;
    const ratio = c.h ? c.doneH / c.h : 0;
    rows.push(
      catRow(
        c.key,
        c.name,
        `${fmtDate(c.from)}〜${fmtDate(c.to)}${c.deadline ? `・締切 ${fmtDate(c.deadline)}` : ""}・${c.doneH}/${c.h}h`,
        bar(`cat-${c.key}`, c.from, c.to, ratio, `${c.name} ${c.from}〜${c.to}`)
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
          `${fmtDate(t.from)}〜${fmtDate(t.to)}・${t.h}h`,
          bar(`cat-${c.key} task`, t.from, t.to, t.h ? t.doneH / t.h : 0, `${t.name} ${t.from}〜${t.to}`)
        )
      );
      if (!filters.steps) continue;
      for (const s of t.steps) {
        rows.push(
          taskRow(
            `gantt-step${s.done ? " done" : ""}`,
            `${s.done ? "✓ " : ""}${s.name}`,
            `${fmtDate(s.from)}${s.to !== s.from ? `〜${fmtDate(s.to)}` : ""}・${s.h}h`,
            bar(`cat-${c.key} step`, s.from, s.to, s.done ? 1 : 0, s.name)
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
        `${ev.weekdays.join("・")} ${ev.time} ${ev.minutes}分・朝の達成率には数えない`,
        bar("cat-ev", ev.from, planEnd, null, "夜の枠")
      )
    );
    if (!closed.has("ev")) {
      ev.items.forEach((it, i) => {
        rows.push(
          taskRow(
            "gantt-task gantt-seq",
            `${"①②③④⑤⑥⑦⑧⑨"[i] || i + 1} ${it.title}`,
            i === 0 ? `${fmtDate(ev.from)}から・順番に` : "前が終わったら",
            el("div", { class: "gantt-seq-note", text: it.why })
          )
        );
      });
    }
  }

  // ---- 次の計画（6/27より後） ----
  if (wide && after.length) {
    rows.push(
      catRow(
        "after",
        "次の計画（6/27より後）",
        "1つずつ。日の割り当ては6/27の後に作る",
        bar("cat-after", after[0].from, after.at(-1).to, null, "次の計画")
      )
    );
    if (!closed.has("after")) {
      for (const a of after) {
        rows.push(
          taskRow("gantt-task", a.what, a.when, bar("cat-after task", a.from, a.to, null, a.how))
        );
      }
    }
  } else if (after.length) {
    rows.push(
      el("p", {
        class: "muted gantt-after-note",
        text: `6/27より後（${after.map((a) => a.what).join(" → ")}）は「次の計画まで」を選ぶと出ます。`,
      })
    );
  }

  // 今日の線
  const t = todayIso();
  const chart = el("div", { class: "gantt", children: rows });
  if (toMs(t) >= rangeStart && toMs(t) < rangeEnd) {
    chart.appendChild(
      el("div", {
        class: "gantt-today",
        attrs: { style: `--today:${pct(t) / 100}`, title: `今日 ${fmtDate(t)}` },
      })
    );
  }
  root.appendChild(el("div", { class: "gantt-scroll", children: [chart] }));
}
