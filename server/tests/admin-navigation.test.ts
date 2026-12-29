import assert from "node:assert/strict";
import test from "node:test";
import { setImmediate } from "node:timers/promises";

/** 只模拟入口用到的元素，按需派发事件。延迟请求故意忽略取消信号，覆盖已经在途的响应。 */
class ElementStub extends EventTarget {
  hidden = false;
  value = "";
  textContent = "";
  innerHTML = "";
  nextPage?: ElementStub;

  querySelectorAll(selector: string) {
    return selector.includes("data-off") && this.nextPage ? [this.nextPage] : [];
  }
  hasAttribute() { return false; }
  getAttribute(name: string) { return name === "data-off" ? "20" : "tiezi_fb_off"; }
  click() { this.dispatchEvent(new Event("click")); }
}

test("后台只允许当前登录和当前页面更新内容及会话", async (t) => {
  const elements = new Map<string, ElementStub>();
  function element(id: string) {
    if (!elements.has(id)) elements.set(id, new ElementStub());
    return elements.get(id)!;
  }
  const session = new Map([["tiezi_admin_token", "initial"]]);
  const win = new EventTarget();
  const location = { hash: "#/overview" };
  function navigate(hash: string) {
    location.hash = hash;
    win.dispatchEvent(new Event("hashchange"));
  }
  const globals = {
    document: { getElementById: element, querySelectorAll: () => [] },
    window: win, location,
    sessionStorage: {
      getItem: session.get.bind(session), setItem: session.set.bind(session), removeItem: session.delete.bind(session),
    },
  };
  for (const [name, value] of Object.entries(globals)) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { value, configurable: true });
    t.after(() => {
      if (previous) Object.defineProperty(globalThis, name, previous);
      else Reflect.deleteProperty(globalThis, name);
    });
  }
  const pending: { url: string; reply: (res: Response) => void }[] = [];
  t.mock.method(globalThis, "fetch", (url: string) => new Promise<Response>((reply) => pending.push({ url, reply })));
  async function respond(index: number, body: object, status = 200) {
    pending[index].reply(Response.json(body, { status }));
    await setImmediate();
  }

  require("../public/admin/js/app.js");
  const content = element("content");
  navigate("#/ai");
  await respond(1, { talk: { total: 25 } });
  await respond(0, { cards: {}, trend: {} });
  assert.equal(element("page-title").textContent, "AI成本与备份");
  assert.match(content.innerHTML, /聊着写次数/);

  const next = content.nextPage = new ElementStub();
  navigate("#/feedback");
  await respond(2, { total: 30, items: [] });
  next.click();
  assert.match(pending[3].url, /offset=20/);
  navigate("#/entries/12");
  await respond(4, { title: "训练详情" });
  await respond(3, { total: 1, items: [] });
  assert.equal(pending.length, 5);
  assert.match(content.innerHTML, /训练详情/);

  navigate("#/wx");
  element("logout-btn").click();
  location.hash = "#/overview";
  element("token-input").value = "first";
  element("login-btn").click();
  element("token-input").value = "second";
  element("login-btn").click();
  await respond(7, { ok: true });
  await respond(6, { ok: true });
  await respond(5, {}, 401);
  assert.equal(session.get("tiezi_admin_token"), "second");
  assert.equal(element("shell").hidden, false);
  assert.equal(pending.length, 9);
  await respond(8, {}, 401);
  assert.equal(session.has("tiezi_admin_token"), false);
  assert.equal(element("login-view").hidden, false);
});
