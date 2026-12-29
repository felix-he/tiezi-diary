import assert from "node:assert/strict";
import test from "node:test";

const fmt = require("../public/admin/js/format.js");
const { yuanText, yuanFromNanos, yuanNumber, yuanInputValue } = fmt;

test("后台金额去掉浮点尾差，最多保留六位小数并去掉末尾零", () => {
  const cases: [unknown, string][] = [
    [0.2 + 0.1, "¥0.3"],
    ["0.30000000000000004", "¥0.3"],
    [0.3 - 0.1, "¥0.2"],
    [0.19999999999999998, "¥0.2"],
    [0, "¥0"],
    [12, "¥12"],
    ["1.230000", "¥1.23"],
    [0.000001, "¥0.000001"],
    [0.000002, "¥0.000002"],
    [0.001234, "¥0.001234"],
    [0.123456, "¥0.123456"],
    [0.1234567, "¥0.123457"],
    [-0.30000000000000004, "¥-0.3"],
    [-0.0000001, "¥0"],
  ];
  for (const [input, expected] of cases) assert.equal(yuanText(input), expected, String(input));
  for (const nanos of [0, 1000, 5000, 8000, 1234000, 100000000, 300000000, 123456789]) {
    assert.equal(yuanText(nanos / 1e9), yuanText(null, nanos));
    assert.equal(yuanNumber(nanos / 1e9), yuanFromNanos(nanos));
  }
  assert.equal(yuanText(null), "—");
  assert.equal(yuanText(""), "—");
  assert.equal(yuanText(null, ""), "—");
  assert.equal(yuanText(undefined, 0), "¥0");
  assert.equal(yuanText("bad"), "—");
  assert.equal(yuanText(Infinity, 200000), "¥0.0002");
  assert.equal(yuanText(NaN), "—");
});

test("金额编辑框只清理浮点误差，不改变原有的高精度额度", () => {
  assert.equal(yuanInputValue(0.1 + 0.2), "0.3");
  assert.equal(yuanInputValue(0), "0");
  assert.equal(yuanInputValue(""), "");
  assert.equal(yuanInputValue(null), "");
  assert.equal(yuanInputValue(0.00000012), 0.00000012);
  assert.equal(yuanInputValue(1.2345678), 1.2345678);
  assert.equal(yuanInputValue("bad"), "bad");
});

function contentStub() {
  return {
    innerHTML: "",
    querySelectorAll: () => [],
    querySelector: () => null,
  };
}

test("成本账本按天和按用户的合计与行费用使用统一格式", async () => {
  const g = globalThis as any;
  const prev = Object.getOwnPropertyDescriptor(globalThis, "sessionStorage");
  const session = new Map<string, string>();
  Object.defineProperty(globalThis, "sessionStorage", {
    configurable: true,
    value: { getItem: (k: string) => session.get(k) ?? null, setItem: (k: string, v: string) => session.set(k, v) },
  });
  try {
    const { renderAiCost } = require("../public/admin/js/ops.js");
    for (const group of ["day", "user"]) {
      session.set("tiezi_cost_group", group);
      const content = contentStub();
      await renderAiCost({
        content,
        reload: () => {},
        api: async () => ({
          totalYuan: 0.30000000000000004,
          items: [
            { day: "2026-12-29", costYuan: 0.19999999999999998 },
            { day: "2026-12-28", costYuan: 0.000001 },
            { day: "2026-12-27", costNanos: 3000 },
          ],
        }),
      });
      assert.match(content.innerHTML, />¥0\.3</);
      assert.match(content.innerHTML, />¥0\.2</);
      assert.match(content.innerHTML, />¥0\.000001</);
      assert.match(content.innerHTML, />¥0\.000003</);
      assert.doesNotMatch(content.innerHTML, /0000000000|9999999999/);
    }
  } finally {
    if (prev) Object.defineProperty(globalThis, "sessionStorage", prev);
    else delete g.sessionStorage;
  }
});

test("后台金额不绕过公共格式函数直接拼接", () => {
  const fs = require("node:fs");
  const path = require("node:path");
  const dir = path.resolve(__dirname, "../public/admin/js");
  for (const file of fs.readdirSync(dir)) {
    if (!file.endsWith(".js") || file === "format.js") continue;
    const source = fs.readFileSync(path.join(dir, file), "utf8");
    assert.equal(source.includes("¥${"), false, file);
  }
});
