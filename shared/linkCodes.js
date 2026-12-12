export const linkCodeAlphabet = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export const linkCodePattern = "[" + linkCodeAlphabet + "]{4}";
const pattern = new RegExp("^" + linkCodePattern + "$", "i");
export const isLinkCode = value => pattern.test(value);
