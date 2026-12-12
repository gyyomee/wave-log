import test from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";
import { readFileSync } from "node:fs";

test("notebook hides composers by default and keeps goal/practice order and independent visibility controls", async () => {
  const server = await createServer({
    server: { middlewareMode: true, watch: null, hmr: false, ws: false },
    appType: "custom",
  });
  try {
    const { default: Notes } = await server.ssrLoadModule(
      "/src/notes/SurfNotes.jsx",
    );
    const html = renderToStaticMarkup(
      React.createElement(Notes, { userId: "fixture" }),
    );
    for (const text of [
      "나의 서핑 노트",
      "서핑하면서 배운 점과 앞으로 해보고 싶은 것들을 기록해요.",
      "달성 목표",
      "앞으로 이루고 싶은 서핑 목표를 기록해요.",
      "연습 포인트",
      "받은 피드백과 다음 서핑에서 신경 쓸 점을 기록해요.",
      'aria-label="메모 추가"',
      'aria-label="목표 추가"',
    ])
      assert.ok(html.includes(text), text);
    assert.equal((html.match(/<textarea/g) || []).length, 0);
    assert.equal((html.match(/<form/g) || []).length, 0);
    assert.equal((html.match(/aria-expanded="false"/g) || []).length, 2);
    assert.equal((html.match(/>\+ 추가<\/button>/g) || []).length, 2);
    assert.doesNotMatch(
      html,
      /<select|draggable|분류|나의 목표|연습 노트|다음에 기억할 것|이루고 싶은 것|기억할 메모/,
    );
    assert.deepEqual(
      [...html.matchAll(/<h3 id="note-heading-([^"]+)">([^<]+)<\/h3>/g)].map(
        (match) => [match[1], match[2]],
      ),
      [
        ["goal", "달성 목표"],
        ["practice", "연습 포인트"],
      ],
    );
    assert.match(html, /aria-label="달성 목표 완료된 항목 보기"/);
    assert.match(html, /aria-label="연습 포인트 완료된 항목 보기"/);
    assert.ok(html.indexOf("목표 추가") < html.indexOf("메모 추가"));
    assert.match(html, /class="sr-only" role="status"/);
  } finally {
    await server.close();
  }
});
test("compact practice rows retain multiline text and expose completion plus a closed actions menu", async () => {
  const server = await createServer({
    server: { middlewareMode: true, watch: null, hmr: false, ws: false },
    appType: "custom",
  });
  try {
    const { NoteList } = await server.ssrLoadModule("/src/notes/SurfNotes.jsx");
    const row = {
      id: "p",
      category: "practice",
      content: "첫 줄\n\n둘째 줄 <script>",
      created_at: "2026-12-10T00:00:00Z",
      is_completed: false,
    };
    const before = JSON.stringify(row);
    const html = renderToStaticMarkup(
      React.createElement(NoteList, { rows: [row] }),
    );
    assert.match(html, /첫 줄\n\n둘째 줄 &lt;script&gt;/);
    assert.match(html, /aria-label="노트 더보기"/);
    assert.match(html, /aria-haspopup="menu"/);
    assert.match(html, /aria-expanded="false"/);
    assert.doesNotMatch(html, />수정<\/button>|>삭제<\/button>|note-footer/);
    assert.doesNotMatch(html, /type="checkbox"/);
    assert.match(html, /aria-label="연습 완료"/);
    assert.match(html, />완료<\/button>/);
    const edit = renderToStaticMarkup(
      React.createElement(NoteList, {
        rows: [row],
        edit: { id: "p", content: row.content },
        busy: true,
      }),
    );
    assert.match(edit, /<textarea[^>]*disabled/);
    assert.match(edit, /저장 중/);
    assert.match(edit, /취소/);
    assert.match(edit, /aria-label="연습 완료"/);
    assert.equal(JSON.stringify(row), before);
  } finally {
    await server.close();
  }
});
test("completion status and actions remain present independently of content editing for both categories", async () => {
  const server = await createServer({
    server: { middlewareMode: true, watch: null, hmr: false, ws: false },
    appType: "custom",
  });
  try {
    const { NoteList } = await server.ssrLoadModule("/src/notes/SurfNotes.jsx");
    for (const category of ["goal", "practice"])
      for (const is_completed of [false, true]) {
        const row = {
          id: category,
          category,
          is_completed,
          content: "원본 내용",
          created_at: "2026-12-10T00:00:00Z",
        };
        const action = is_completed
          ? category === "goal"
            ? "다시 진행"
            : "다시 연습"
          : category === "goal"
            ? "달성 완료"
            : "연습 완료";
        for (const editing of [false, true]) {
          const html = renderToStaticMarkup(
            React.createElement(NoteList, {
              rows: [row],
              edit: editing ? { id: category, content: "미저장 수정" } : null,
            }),
          );
          assert.ok(html.includes(action));
          assert.ok(
            html.includes(
              is_completed
                ? category === "goal"
                  ? "달성됨"
                  : "완료됨"
                : "진행 중",
            ),
          );
          if (editing) assert.match(html, /미저장 수정/);
          assert.doesNotMatch(html, /type="checkbox"/);
        }
      }
  } finally {
    await server.close();
  }
});
test("notebook layout preserves the bounded shell and switches from stacked sections to two desktop columns", () => {
  const css = readFileSync("src/notes/notes.css", "utf8"),
    parent = readFileSync("src/journal/journal.css", "utf8");
  assert.match(
    css,
    /\.note-sections\s*\{[^}]*grid-template-columns: minmax\(0,1fr\)/,
  );
  assert.match(
    css,
    /@media\(min-width: 900px\)[\s\S]*grid-template-columns: repeat\(2,minmax\(0,1fr\)\)/,
  );
  assert.match(parent, /\.journal-shell\s*\{[^}]*max-width: 1120px/);
  assert.match(parent, /\.mypage-menu\s*\{[^}]*width: 100%/);
  assert.doesNotMatch(css, /\border\s*:/);
});
test("goal checklist retains completed goals, accessible descriptions and active-before-completed order", async () => {
  const server = await createServer({
    server: { middlewareMode: true, watch: null, hmr: false, ws: false },
    appType: "custom",
  });
  try {
    const { NoteList } = await server.ssrLoadModule("/src/notes/SurfNotes.jsx");
    const { sortNotes } = await server.ssrLoadModule("/src/notes/noteModel.js");
    const rows = sortNotes(
      [
        {
          id: "done",
          category: "goal",
          content: "완료한 목표",
          created_at: "2026-12-10T00:00Z",
          is_completed: true,
        },
        {
          id: "active",
          category: "goal",
          content: "진행하는 목표",
          created_at: "2026-12-09T00:00Z",
          is_completed: false,
        },
      ],
      "goal",
    );
    const html = renderToStaticMarkup(React.createElement(NoteList, { rows }));
    assert.doesNotMatch(html, /type="checkbox"/);
    assert.match(html, /달성 완료/);
    assert.match(html, /다시 진행/);
    assert.match(html, /달성됨/);
    assert.match(html, /aria-label="달성 완료" aria-describedby="note-content-active"/);
    assert.match(html, /goal-note completed/);
    assert.ok(html.indexOf("진행하는 목표") < html.indexOf("완료한 목표"));
    let selected;
    const tree = NoteList({
      rows: [rows[0]],
      onComplete: (row) => {
        selected = row;
      },
    });
    const item = tree.props.children[0],
      completion = item.props.children[2];
    completion.props.onClick();
    assert.equal(selected.id, "active");
  } finally {
    await server.close();
  }
});
test("many compact rows retain full text and completion state with no visible edit/delete controls by default", async () => {
  const server = await createServer({server:{middlewareMode:true,watch:null,hmr:false,ws:false},appType:"custom"});
  try {
    const {NoteList} = await server.ssrLoadModule("/src/notes/SurfNotes.jsx");
    const rows = Array.from({length:100},(_,i)=>({
      id:"n"+i,category:i%2?"practice":"goal",is_completed:i%3===0,
      content:"노트 "+i+"\n"+"긴내용".repeat(30),created_at:"2026-12-12T00:00:00Z",
    }));
    const before=JSON.stringify(rows);
    const html=renderToStaticMarkup(React.createElement(NoteList,{rows}));
    assert.equal((html.match(/<li /g)||[]).length,100);
    assert.equal((html.match(/aria-haspopup="menu"/g)||[]).length,100);
    assert.doesNotMatch(html,/role="menuitem"|note-footer|<textarea/);
    assert.equal((html.match(/class="note-completion"/g)||[]).length,100);
    for(const row of rows)assert.ok(html.includes(row.content));
    assert.equal(JSON.stringify(rows),before);
    const css=readFileSync("src/notes/notes.css","utf8");
    assert.match(css,/border-bottom: 1px solid var\(--border\)/);
    assert.match(css,/white-space: pre-wrap/);
    assert.match(css,/overflow-wrap: anywhere/);
    assert.match(css,/min-height: 44px/);
    assert.doesNotMatch(css,/line-clamp|text-overflow: ellipsis/);
  } finally { await server.close(); }
});
