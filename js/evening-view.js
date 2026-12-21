// ★12/21（v6.29）：「夜の枠」タブ。月・火・木の夜の回の予定と、やった回（済）・教材ごとの進み具合を見る。
// 朝の達成率・日次ログには数えない（ルール16）。済は回ID（教材キー@最初の単位）で持ち、
// 進み具合は「済にした回がカバーした単位」の和で出すので、回の割り方が変わっても残る。
import { PLAN } from "./data.js?v=37";
import * as store from "./storage.js?v=37";
import { el, fmtDate, todayIso } from "./utils.js?v=37";

const EV = PLAN.evening || { sessions: [], materials: [] };

/** 回IDから回を引く */
export function sessionById(id) {
  return (EV.sessions || []).find((s) => s.id === id) || null;
}

/** 済ボタン（main.js の click で拾う） */
export function doneButton(ss) {
  const on = store.isEveningDone(ss.id);
  return el("button", {
    class: `ev-done${on ? " on" : ""}`,
    text: on ? "✓ 済" : "済にする",
    attrs: { type: "button", "data-ev-id": ss.id, "aria-pressed": on ? "true" : "false" },
  });
}

/** 教材ごとに、済の回がカバーした単位の数 */
export function materialProgress() {
  const covered = {};
  for (const v of Object.values(store.getState().evening || {})) {
    if (!v || !v.m) continue;
    const set = (covered[v.m] ||= new Set());
    for (let u = v.u0; u <= v.u1; u++) set.add(u);
  }
  return (EV.materials || []).map((m) => {
    const ss = (EV.sessions || []).filter((s) => s.mat === m.key);
    return {
      ...m,
      done: covered[m.key]?.size || 0,
      from: ss[0]?.date || null,
      to: ss.at(-1)?.date || null,
      sessions: ss,
    };
  });
}

/** 今日までの予定の回数と、そのうち済の回数（from〜to を渡すとその間だけ） */
export function countUpTo(today = todayIso(), from = null, to = null) {
  const due = (EV.sessions || []).filter(
    (s) => s.date <= today && (!from || s.date >= from) && (!to || s.date <= to)
  );
  return { due: due.length, done: due.filter((s) => store.isEveningDone(s.id)).length };
}

/** 見直しの案内（1/28）。まだ先なら「あと何日」、当日・過ぎたら判定の材料を出す */
export function reviewBox(today = todayIso()) {
  const r = EV.review;
  if (!r) return null;
  const c = countUpTo("9999-12-31", r.from, r.to);
  const days = Math.round((Date.parse(r.date) - Date.parse(today)) / 86400000);
  const when =
    days > 0 ? `あと${days}日` : days === 0 ? "★今日です" : `${fmtDate(r.date)}に済み（過ぎました）`;
  return el("div", {
    class: `ev-review${days <= 0 ? " due" : ""}`,
    children: [
      el("strong", { text: `見直し ${fmtDate(r.date)}（木）：${r.title}（${when}）` }),
      el("p", { text: r.rule }),
      el("p", {
        class: "muted",
        text: `${fmtDate(r.from)}〜${fmtDate(r.to)}の済：${c.done}回／${c.due}回`,
      }),
    ],
  });
}

export function renderEvening(root) {
  root.replaceChildren();
  const today = todayIso();
  const slotNow = [...(EV.slots || [])].reverse().find((s) => today >= s.from) || (EV.slots || [])[0];
  const c = countUpTo(today);
  const left = (EV.sessions || []).length - c.due;

  root.appendChild(el("h2", { text: "夜の枠" }));
  root.appendChild(
    el("p", {
      class: "muted",
      text:
        `${EV.weekdays.join("・")} ${slotNow ? slotNow.time : EV.time}（${slotNow ? slotNow.minutes : EV.minutes}分）。` +
        "やった回は「済にする」を押してください。朝の達成率・日次ログには数えません（ルール16）。" +
        (EV.leftover ? `6/27までに入りきらない独習JSの続き（${EV.leftover}回ぶん）は7月以降です。` : ""),
    })
  );
  root.appendChild(reviewBox(today));

  // ---- 全体 ----
  const late = c.due - c.done;
  root.appendChild(
    el("div", {
      class: "ev-total",
      children: [
        el("p", {
          children: [
            el("strong", { text: `済 ${c.done}回 ／ 今日までの予定 ${c.due}回` }),
            el("span", {
              class: "muted",
              text: late > 0 ? `（${late}回ぶん遅れ。予定の日付はずらしません）` : "（予定どおり）",
            }),
          ],
        }),
        el("p", { class: "muted", text: `この先の予定 ${left}回（〜${fmtDate((EV.sessions || []).at(-1)?.date || today)}）` }),
      ],
    })
  );

  // ---- 教材ごと ----
  const mats = materialProgress().filter((m) => m.sessions.length);
  root.appendChild(el("h3", { text: "教材ごとの進み具合" }));
  root.appendChild(
    el("div", {
      class: "ev-mats",
      children: mats.map((m) => {
        const ratio = m.units ? m.done / m.units : 0;
        const fill = el("span", { class: "ev-fill" });
        fill.style.width = `${Math.round(ratio * 100)}%`;
        const isNow = m.from <= today && today <= m.to;
        return el("div", {
          class: `ev-mat${isNow ? " now" : ""}`,
          attrs: { "data-mat": m.key },
          children: [
            el("div", {
              class: "ev-mat-head",
              children: [
                el("strong", { text: m.title }),
                el("span", { class: "muted", text: ` ${m.src}・${fmtDate(m.from)}〜${fmtDate(m.to)}・${m.sessions.length}回` }),
              ],
            }),
            el("div", { class: "ev-bar", children: [fill] }),
            el("span", { class: "ev-pct", text: `${Math.round(ratio * 100)}%` }),
          ],
        });
      }),
    })
  );

  // ---- 回の一覧（教材ごとに折りたたみ。今の教材だけ開く） ----
  root.appendChild(el("h3", { text: "回の一覧" }));
  for (const m of mats) {
    const isNow = m.from <= today && today <= m.to;
    const det = el("details", {
      class: "ev-group",
      attrs: { "data-mat": m.key },
      children: [
        el("summary", {
          text: `${m.title}（${m.sessions.filter((s) => store.isEveningDone(s.id)).length}/${m.sessions.length}回 済）`,
        }),
        el("ul", {
          class: "ev-list",
          children: m.sessions.map((ss) => {
            const done = store.isEveningDone(ss.id);
            const past = ss.date < today && !done;
            return el("li", {
              class: `ev-item${done ? " done" : ""}${past ? " late" : ""}${ss.date === today ? " today" : ""}`,
              children: [
                doneButton(ss),
                el("span", { class: "ev-date", text: `${fmtDate(ss.date)}（${ss.wd}）` }),
                el("span", { class: "ev-no muted", text: `第${ss.no}回・${ss.slot}分` }),
                el("span", { class: "ev-what", text: ss.what.join(" ／ ") }),
              ],
            });
          }),
        }),
      ],
    });
    if (isNow || (m.from > today && m === mats.find((x) => x.from > today) && !mats.some((x) => x.from <= today && today <= x.to)))
      det.open = true;
    root.appendChild(det);
  }
}
