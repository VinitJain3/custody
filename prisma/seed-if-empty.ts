/** For hosting: load the demo data on the first deploy only, so later deploys keep what people did. */
import { seed } from "../src/server/seed";
import { db } from "../src/server/db";
db.setting.count().then((n) => (n ? console.log("Data already there.") : seed())).catch((e) => { console.error(e); process.exit(1); }).finally(() => db.$disconnect());
