// node --experimental-strip-types --import ./scripts/lib/site-data.mjs <script>
// lets a script import src/data/*.ts. See site-data-hooks.mjs.
import { register } from "node:module";
register("./site-data-hooks.mjs", import.meta.url);
