import "server-only";
import { ApiFailure, failureResponse } from "./errors";
import { type Visitor, getVisitor, withCookies } from "./visitor";

// Shared wrapper for every route under app/api: reads the visitor cookies, turns a thrown
// ApiFailure into its contract error body, and sets pf_visitor (and pf_owner) on the response.

export interface Handled {
  res: Response;
  setOwner?: boolean;
}

export async function handle(req: Request, fn: (visitor: Visitor) => Promise<Response | Handled>): Promise<Response> {
  const visitor = getVisitor(req);
  let res: Response;
  let setOwner = false;
  try {
    const out = await fn(visitor);
    if (out instanceof Response) res = out;
    else {
      res = out.res;
      setOwner = !!out.setOwner;
    }
  } catch (err) {
    res = failureResponse(err);
  }
  if (!res.headers.has("Cache-Control")) res.headers.set("Cache-Control", "no-store");
  return withCookies(res, visitor, { setOwner });
}

/** Reads a JSON body. An empty body gives `emptyValue`; anything unreadable throws the given 400. */
export async function readJson(req: Request, badRequest: ApiFailure, emptyValue: unknown = undefined): Promise<unknown> {
  let text: string;
  try {
    text = await req.text();
  } catch {
    throw badRequest;
  }
  if (text.trim() === "") {
    if (emptyValue === undefined) throw badRequest;
    return emptyValue;
  }
  try {
    return JSON.parse(text);
  } catch {
    throw badRequest;
  }
}

export function json(body: unknown, status = 200, headers?: HeadersInit): Response {
  return Response.json(body, { status, headers });
}
