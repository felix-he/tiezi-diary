import assert from "assert";
import test from "node:test";
import { config } from "../src/config";


test("DEEPSEEK_* 默认基址与模型名", () => {
  const savedBase = process.env.DEEPSEEK_BASE_URL;
  const savedModel = process.env.DEEPSEEK_MODEL;
  delete process.env.DEEPSEEK_BASE_URL;
  delete process.env.DEEPSEEK_MODEL;
  try {
    assert.equal(config.deepseekBaseUrl, "https://api.deepseek.com");
    assert.equal(config.deepseekModel, "deepseek-flash");
  } finally {
    if (savedBase === undefined) delete process.env.DEEPSEEK_BASE_URL;
    else process.env.DEEPSEEK_BASE_URL = savedBase;
    if (savedModel === undefined) delete process.env.DEEPSEEK_MODEL;
    else process.env.DEEPSEEK_MODEL = savedModel;
  }
});
