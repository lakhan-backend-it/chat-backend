import { randomUUID } from "node:crypto";
import { RequestHandler, ErrorRequestHandler } from "express";
import { ZodError } from "zod";
import { log } from "./config";
import { HttpError } from "./http";
export const requestLog: RequestHandler = (req, res, next) => {
  const requestId = randomUUID();
  res.set({ "X-Request-Id": requestId, "Cache-Control": "no-store" });
  const start = performance.now();
  res.once("finish", () =>
    log.info(
      {
        requestId,
        method: req.method,
        route: req.route?.path,
        status: res.statusCode,
        durationMs: Math.round((performance.now() - start) * 100) / 100,
      },
      "HTTP request",
    ),
  );
  next();
};
function classify(err: unknown) {
  if (err instanceof HttpError) return err;
  if (err instanceof ZodError || err instanceof URIError)
    return new HttpError("INVALID_REQUEST");
  if (err instanceof Error && "type" in err) {
    if (err.type === "entity.too.large")
      return new HttpError("PAYLOAD_TOO_LARGE");
    if (
      err.type === "charset.unsupported" ||
      err.type === "encoding.unsupported"
    )
      return new HttpError("UNSUPPORTED_MEDIA");
    if (err.type === "entity.parse.failed")
      return new HttpError("INVALID_REQUEST");
  }
  if (
    err instanceof Error &&
    "code" in err &&
    [4, 14, "P1001", "P2024"].some((code) => code === err.code)
  )
    return new HttpError("DEPENDENCY_UNAVAILABLE");
  return new HttpError("INTERNAL_ERROR");
}
export const handleError: ErrorRequestHandler = (
  err: unknown,
  _req,
  res,
  next,
) => {
  if (res.headersSent) return next(err);
  const { status, code } = classify(err);
  const requestId = res.getHeader("X-Request-Id");
  if (status >= 500)
    log.error(
      { requestId, code, type: err instanceof Error ? err.name : "unknown" },
      "Request failed",
    );
  const issues =
    err instanceof ZodError
      ? err.issues.map(({ path, code }) => ({ path, code }))
      : undefined;
  res.status(status).json({ error: code, requestId, issues });
};
