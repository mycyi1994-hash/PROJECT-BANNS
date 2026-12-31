import { fileURLToPath } from "node:url";
import { mkdirSync } from "node:fs";
import { Db, Sealer } from "./db";

// Prints one-time invite codes for the multi-user server. Only their hashes are stored.
const partner = process.argv.includes("--partner");
const dir = partner
  ? process.env.BANNS_PARTNER_DIR || fileURLToPath(new URL("../data/partner/", import.meta.url))
  : process.env.WATCH_DATA_DIR || fileURLToPath(new URL("../data/", import.meta.url));
mkdirSync(dir, { recursive: true, mode: 0o700 });
const db = new Db(dir + "/banns.sqlite", new Sealer(process.env.BANNS_DATA_KEY));
const [what = "1", uses = "50"] = process.argv.slice(2).filter((x) => x !== "--partner");
if (what === "off") db.closeShared();
else if (what === "master") console.log(db.sharedInvite(Number(uses)));
else for (let i = Math.min(20, Math.max(1, Number(what) || 1)); i > 0; i--) console.log(db.invite());
db.close();
