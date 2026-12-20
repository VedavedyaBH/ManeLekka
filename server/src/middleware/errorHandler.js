// Last middleware: turns thrown errors into JSON.
// Errors made with fail() carry a status and a safe message. Anything else is logged and hidden.
export function errorHandler(err, req, res, next) {
    if (!err.status) console.error(err.message);
    res.status(err.status || 400).json({
        error: err.status ? err.message : "Check the details and try again",
    });
}
