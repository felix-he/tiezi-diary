/**
 * MOCK_WX_OPENID：开发环境固定 mock 身份。
 *
 * 开发者工具「清缓存」会重置 installId，mock 登录每次都变成新用户，历史记录留不住。
 * 配了 MOCK_WX_OPENID 后，mock 登录忽略客户端 installId，始终是同一个 openid。
 *
 * 单测里这个变量会被清掉（见 config.ts 的 isolateDbForTests），
 * 所以这里显式设置 / 还原，测的就是「配置生效时」的行为。
 */
process.env.MOCK_WX = "1";

import assert from "assert";
import test from "node:test";
import { mockOpenidFromCode } from "../src/auth";
import { config } from "../src/config";

test("未配置 MOCK_WX_OPENID 时按 installId / code 派生", () => {
  delete process.env.MOCK_WX_OPENID;
  assert.equal(config.mockWxOpenid, "");
  const a = mockOpenidFromCode("code-a", "inst-aaa");
  const b = mockOpenidFromCode("code-b", "inst-bbb");
  assert.match(a, /^mock_[0-9a-f]{16}$/);
  assert.match(b, /^mock_[0-9a-f]{16}$/);
  assert.notEqual(a, b, "不同 installId 应派生不同 openid");
  // 同一个 installId 必须稳定。
  assert.equal(mockOpenidFromCode("code-x", "inst-aaa"), a);
  // 没有 installId 时退回到 code。
  assert.equal(mockOpenidFromCode("same-code"), mockOpenidFromCode("same-code"));
});

test("配置 MOCK_WX_OPENID 后忽略 installId 与 code", () => {
  process.env.MOCK_WX_OPENID = "mock_fixed_identity";
  try {
    assert.equal(config.mockWxOpenid, "mock_fixed_identity");
    assert.equal(mockOpenidFromCode("code-a", "inst-aaa"), "mock_fixed_identity");
    assert.equal(mockOpenidFromCode("code-b", "inst-bbb"), "mock_fixed_identity");
    assert.equal(mockOpenidFromCode("code-c"), "mock_fixed_identity");
  } finally {
    delete process.env.MOCK_WX_OPENID;
  }
});

test("配置后清缓存换 installId 仍是同一个人", () => {
  process.env.MOCK_WX_OPENID = "mock_example_user";
  try {
    const before = mockOpenidFromCode("wx-code-1", "inst-cache-1");
    const after = mockOpenidFromCode("wx-code-2", "inst-cache-2");
    assert.equal(before, after);
    assert.equal(before, "mock_example_user");
  } finally {
    delete process.env.MOCK_WX_OPENID;
  }
});

test("单测环境不继承开发机的 MOCK_WX_OPENID", () => {
  // config.ts 的 isolateDbForTests 会清掉它，否则依赖 installId 隔离的旧用例会挂。
  assert.equal(process.env.MOCK_WX_OPENID, undefined);
});
