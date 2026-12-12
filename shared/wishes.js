// Match the native textarea maxlength, which counts UTF-16 code units.
export const maxWishLength = 2000;
export const validWish = wish => typeof wish === "string" && wish.length <= maxWishLength &&
  !!wish.trim() && !/[\uD800-\uDFFF]/u.test(wish);
