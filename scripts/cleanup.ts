import { cleanup } from "../src/server/files";
import { client } from "../src/server/model";
async function run() {
  do {
    try {
      await cleanup();
    } catch (e) {
      console.error(e);
      if (!process.argv.includes("--watch")) throw e;
    }
    if (!process.argv.includes("--watch")) break;
    await new Promise((resolve) => setTimeout(resolve, 60000));
  } while (true);
}
run()
  .catch(() => {
    process.exitCode = 1;
  })
  .finally(() => client.close());
