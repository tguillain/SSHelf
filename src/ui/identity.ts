const identities = new WeakMap<object, number>();
let count = 0;

/** A key per object: a new request is drawn anew, and never reuses the buttons of the last one. */
export const identityOf = (value: object) => {
  let identity = identities.get(value);
  if (identity === undefined) {
    identity = count += 1;
    identities.set(value, identity);
  }
  return identity;
};
