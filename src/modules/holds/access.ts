export function mayCheckout(
  owner: string | null,
  caller: string | undefined,
  localId: boolean,
): boolean {
  return owner ? owner === caller : localId;
}

export function mayReuseHold(
  owner: string | null,
  caller: string | undefined,
  context: unknown,
  hash: string,
): boolean {
  if (!owner || owner !== caller || !context || typeof context !== "object")
    return false;
  return "requestHash" in context && context.requestHash === hash;
}
