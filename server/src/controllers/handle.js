// Controllers stay thin: read what the request carries, call a service, send back its result.
// Express 5 forwards errors from async handlers to the error handler, so no try/catch is needed.
export const handle = (fn) => async (req, res) => res.json(await fn(req));
