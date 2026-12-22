/** 运行时 env 出口。development → env.local.ts（无则 env.example.ts）；production → env.pro.ts。 */
export { env, hasApiBase, type AppEnv } from "@app-env";
