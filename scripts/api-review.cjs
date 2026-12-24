// Combine a route-smoke TSV run with registration-time request contracts.
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const assert = require("node:assert/strict");
const routes = JSON.parse(
  execFileSync(process.execPath, ["scripts/route-inventory.cjs", "--schemas"], {
    encoding: "utf8",
    maxBuffer: 10 * 1024 * 1024,
  }),
);
const rows = fs.readFileSync(process.argv[2], "utf8").trim().split("\n");
assert.equal(rows.length, Object.keys(routes).length);
const seen = new Set();
console.log("# Backend HTTP coverage\n");
console.log(
  "Each row shows one smoke request. Admin reads used a local super admin. Other requests omitted credentials and used empty bodies or test identifiers. A rejection proves only that particular boundary. Successful lifecycle tests are listed in [Production review](ProductionReview.md).\n",
);
console.log(
  "The input column lists fields captured from shared Zod middleware. A question mark means optional. A dash means the middleware supplied no fields. Controllers can validate additional inputs. The response column lists observed data keys, an error code or a media type. It omits values. Aliases reuse the same handlers.\n",
);
console.log(
  "| Method and path | Middleware fields | Caller | HTTP | Response |\n|---|---|---|---:|---|",
);
for (const row of rows) {
  const [key, caller, status, output] = row.split("\t");
  assert(routes[key] && !seen.has(key));
  seen.add(key);
  const fields = Object.entries(routes[key])
    .map(([part, schema]) => {
      const names = Object.keys(schema.properties ?? {}).map(
        (k) => k + (schema.required?.includes(k) ? "" : "?"),
      );
      return part + " (" + names.join(", ") + ")";
    })
    .join("<br>");
  console.log(
    [
      "",
      " `" + key + "` ",
      fields || "—",
      caller,
      status,
      output.replaceAll(",", ", ").replaceAll("|", "\\|"),
      "",
    ].join("|"),
  );
}
