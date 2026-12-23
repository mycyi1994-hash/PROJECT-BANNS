/**
 * The code in an invite link (/#invite=…). It sits after the #, so it never reaches the server's logs,
 * and is taken out of the address at once so that it is not copied along with it.
 */
const code = typeof location === "undefined" ? null : new URLSearchParams(location.hash.slice(1)).get("invite");
export const invited = code && /^[\w-]{8,40}$/.test(code) ? code : undefined;
if (code !== null) history.replaceState(history.state, "", location.pathname + location.search);
