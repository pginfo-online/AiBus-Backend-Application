"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.mayCheckout = mayCheckout;
exports.mayReuseHold = mayReuseHold;
function mayCheckout(owner, caller, localId) {
    return owner ? owner === caller : localId;
}
function mayReuseHold(owner, caller, context, hash) {
    if (!owner || owner !== caller || !context || typeof context !== "object")
        return false;
    return "requestHash" in context && context.requestHash === hash;
}
//# sourceMappingURL=access.js.map