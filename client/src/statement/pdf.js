// Reads the text of a PDF statement in the browser with pdf.js. The file and its password never leave the
// device: only the rows the person approves are sent to the server, as ordinary entries.
// pdf.js is loaded on first use, so the rest of the app doesn't carry it.

/** A wrong or missing PDF password; `retry` is true when one was given and it was wrong. */
export class NeedsPassword extends Error {
    constructor(retry) {
        super(retry ? "That password didn't open the file. Try again." : "This statement is locked with a password.");
        this.retry = retry;
    }
}

/**
 * Returns the positioned text pieces of every page: [{str, x, y, w, page}].
 * Throws NeedsPassword when the file is locked and `password` is missing or wrong.
 */
export async function pdfText(file, password) {
    const pdfjs = await import("pdfjs-dist");
    const worker = await import("pdfjs-dist/build/pdf.worker.min.mjs?url");
    pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
    const data = new Uint8Array(await file.arrayBuffer());
    const task = pdfjs.getDocument({
        data,
        password: password || undefined,
        isEvalSupported: false, // never compile code found in a file
        enableXfa: false,
        disableFontFace: true, // only text is needed, no fonts get installed
        stopAtErrors: false,
    });
    let doc;
    try {
        doc = await task.promise;
    } catch (e) {
        task.destroy(); // stops the worker
        if (e?.name === "PasswordException") throw new NeedsPassword(!!password);
        throw new Error("Couldn't read this file. Check that it is a PDF statement.");
    }
    try {
        if (doc.numPages > 60) throw new Error("That statement is too long. Pick one with up to 60 pages.");
        const items = [];
        for (let p = 1; p <= doc.numPages; p++) {
            const page = await doc.getPage(p);
            const content = await page.getTextContent();
            for (const it of content.items)
                if ("str" in it) items.push({ str: it.str, x: it.transform[4], y: it.transform[5], w: it.width, page: p });
            page.cleanup();
        }
        return items;
    } finally {
        task.destroy(); // frees the document and stops the worker
    }
}
