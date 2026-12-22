/** Markdown 快照在任何修订中保留用户确认的正文。 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { hasGroundedJournalSubjectivity, MARKDOWN_DIARY_MAX_LENGTH, validateJournalSnapshot } from "../src/markdown-diary";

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

test("checks new feelings against verbatim user sources and preserves wording already in the edited draft", () => {
  const feeling = "练完感觉挺充实的";
  const snapshot = { markdown: "# 我做了训练\n\n" + feeling + "。", photoRefs: [], sourceMessageIds: ["1"] };
  assert.equal(hasGroundedJournalSubjectivity(snapshot, [], ["全部都是4组"]), false);
  assert.equal(hasGroundedJournalSubjectivity(snapshot, [feeling], ["全部都是4组"]), false);
  assert.equal(hasGroundedJournalSubjectivity(snapshot, [feeling], ["全部都是4组。" + feeling + "。"]), true);
  assert.equal(hasGroundedJournalSubjectivity(snapshot, [], [], { ...snapshot, markdown: feeling + "。" }), true);
  assert.equal(hasGroundedJournalSubjectivity({ ...snapshot, markdown: snapshot.markdown + "也很开心。" },
    [feeling], [feeling]), false);
});
