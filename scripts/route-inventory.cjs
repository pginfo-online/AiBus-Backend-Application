// Enumerate the Express registration graph locally without listening on a port.
const express = require("express");
const routes = new Map();
function record(router) {
  const stack = [];
  routes.set(router, stack);
  const use = router.use;
  router.use = function (path, ...handlers) {
    if (typeof path === "string")
      for (const handler of handlers)
        if (routes.has(handler)) stack.push({ path, handler });
    return use.call(this, path, ...handlers);
  };
  const route = router.route;
  router.route = function (path) {
    const r = route.call(this, path);
    stack.push({ path, route: r });
    return r;
  };
  return router;
}
const original = express.Router;
express.Router = new Proxy(original, {
  apply(target, self, args) {
    return record(Reflect.apply(target, self, args));
  },
  construct(target, args) {
    return record(Reflect.construct(target, args));
  },
});
// Inspect the same Zod middleware as the server. Controllers may have additional validation.
const validation = require("../dist/app/middleware/validation");
const validate = validation.validate;
const schemas = new WeakMap();
validation.validate = function (input) {
  const handler = validate(input);
  schemas.set(handler, input);
  return handler;
};
const details = {};
const modules = [
  "health",
  "auth",
  "users",
  "cities",
  "search",
  "seats",
  "holds",
  "bookings",
  "payments",
  "cancellations",
  "tickets",
  "coupons",
  "support",
  "agents",
  "admin",
];
const seen = new Set();
function walk(router, prefix) {
  for (const { path, handler, route } of routes.get(router) || []) {
    const name = (prefix + path).replace(/\/$/, "");
    if (handler) walk(handler, name);
    else
      for (const method of Object.keys(route.methods)) {
        const key = method.toUpperCase() + " " + name;
        seen.add(key);
        if (process.argv.includes("--schemas")) {
          details[key] = {};
          for (const layer of route.stack) {
            const schema = schemas.get(layer.handle);
            for (const [part, value] of Object.entries(schema || {})) {
              details[key][part] = require("zod").toJSONSchema(value, {
                io: "input",
                unrepresentable: "any",
              });
            }
          }
        }
      }
  }
}
for (const name of modules) {
  const router = require(
    "../dist/modules/" + name + "/" + name + ".routes",
  ).default;
  walk(router, (name === "health" ? "/api/" : "/api/v1/") + name);
}
process.stdout.write(
  process.argv.includes("--schemas")
    ? JSON.stringify(details)
    : [...seen].sort().join("\n") + "\n",
  () => process.exit(0),
);
