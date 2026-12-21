import { app } from "./app";
import { db, env, log, store, demo } from "./core/config";
async function start() {
  await db.$connect();
  const server = app.listen(env.PORT, demo ? "127.0.0.1" : "0.0.0.0", () =>
    log.info({ port: env.PORT, demo }, "Chat API listening"),
  );
  function shutdown() {
    server.close(async () => {
      await Promise.all([db.$disconnect(), store.terminate()]);
    });
  }
  process.once("SIGTERM", shutdown);
  process.once("SIGINT", shutdown);
}
start().catch((err) => {
  log.fatal({ err }, "Startup failed");
  process.exitCode = 1;
});
