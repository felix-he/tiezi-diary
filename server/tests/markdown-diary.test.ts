/** Markdown 快照在任何修订中保留用户确认的正文。 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { inferJournalListTitle, MARKDOWN_DIARY_MAX_LENGTH, validateJournalSnapshot } from "../src/markdown-diary";

test("preserves Markdown exactly and accepts a complete replacement of references", () => {
  const markdown = "# 今天\r\n\r\n做了 4 组  \n";
  const changed = validateJournalSnapshot({ markdown, sourceMessageIds: [], photoRefs: [] });
  assert.equal(changed.markdown, markdown);
  assert.deepEqual(changed.sourceMessageIds, []);
  assert.deepEqual(changed.photoRefs, []);
});

test("rejects duplicate sources, path references and oversized Markdown", () => {
  assert.throws(() => validateJournalSnapshot({ markdown: "x".repeat(MARKDOWN_DIARY_MAX_LENGTH + 1), sourceMessageIds: [], photoRefs: [] }));
  assert.throws(() => validateJournalSnapshot({ markdown: "  ", sourceMessageIds: [], photoRefs: [] }));
  assert.throws(() => validateJournalSnapshot({ markdown: "# 日记", sourceMessageIds: ["1", "1"], photoRefs: [] }));
  assert.throws(() => validateJournalSnapshot({ markdown: "# 日记", sourceMessageIds: [], photoRefs: ["/uploads/1/../secret.jpg"] }));
});

test("accepts Markdown that includes inferred mood without extra fields", () => {
  const markdown = "# 我做了训练\n\n练完感觉挺充实的。";
  const snapshot = validateJournalSnapshot({ markdown, sourceMessageIds: ["1"], photoRefs: [] });
  assert.equal(snapshot.markdown, markdown);
});

test("legacy snapshots without title still validate", () => {
  const markdown = "今天练了划船机和坐姿高位下拉。";
  const snapshot = validateJournalSnapshot({ markdown, sourceMessageIds: [], photoRefs: [] });
  assert.equal(snapshot.title, undefined);
  assert.equal(snapshot.markdown, markdown);
});

test("new drafts can require a non-empty title", () => {
  assert.throws(() => validateJournalSnapshot(
    { markdown: "今天练了划船机。", sourceMessageIds: [], photoRefs: [] },
    { requireTitle: true },
  ));
  const snapshot = validateJournalSnapshot(
    { markdown: "今天练了划船机。", title: " 划船加下拉 ", sourceMessageIds: [], photoRefs: [] },
    { requireTitle: true },
  );
  assert.equal(snapshot.title, " 划船加下拉 ");
});

test("inferJournalListTitle shortens first sentence for list display", () => {
  assert.equal(inferJournalListTitle("今天练了划船机和坐姿高位下拉。"), "今天练了划船机和坐姿高位下拉");
  assert.equal(inferJournalListTitle("今天带闺女去游乐区玩了会儿。"), "今天带闺女去游乐区玩了会儿");
  assert.equal(inferJournalListTitle("  \n\n"), "");
});