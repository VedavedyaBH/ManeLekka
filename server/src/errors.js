// Throw an error that the error handler turns into an HTTP response with this status and message.
export const fail = (status, message) => {
    throw Object.assign(new Error(message), { status });
};
