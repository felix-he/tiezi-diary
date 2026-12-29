# 计费渠道适配器

业务层只通过 `BillingGateway` 的 `authorizeUsage` / `settleUsage` / `releaseUsage` 使用额度。

后续接入微信支付或兑换码时：

1. 在本目录新增适配器文件。
2. 支付或兑换成功后调用 `grantEntitlement(...)` 发放勤练或体验包。
3. 不要改日记回合、模型调用或小程序限额展示逻辑。
