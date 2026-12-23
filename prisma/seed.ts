import { seed } from "../src/server/seed";
import { db } from "../src/server/db";
seed().then(() => console.log("Seeded demo data.")).catch((e) => { console.error(e); process.exit(1); }).finally(() => db.$disconnect());
