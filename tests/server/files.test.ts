import { beforeEach, describe, expect, it } from "vitest";
import { GET } from "@/app/api/files/[...path]/route";
import {
  BASE,
  VISITOR_A,
  VISITOR_B,
  cookieHeader,
  insertAttempt,
  insertModel,
  insertProduct,
  insertRun,
  jpeg,
  params,
  png,
  setupEnv,
} from "./helpers";

const MODEL = "mdl_AAAAAAAAAAAA";
const RUN = "run_ffffffffffff";
const PINNED = "run_Pn4dRc2026aa";
let personBytes: Buffer;
let resultBytes: Buffer;

beforeEach(async () => {
  setupEnv();
  personBytes = await jpeg(60, 90);
  resultBytes = await png(60, 90);
  insertModel(MODEL, VISITOR_A, { file: personBytes });
  insertModel("house", null, { file: personBytes });
  insertRun(RUN, MODEL, VISITOR_A);
  insertProduct(RUN, "weekender", { stage: "done" });
  insertAttempt(RUN, "weekender", 1, "weekender-1", { resultFile: `results/${RUN}/weekender-1.png`, resultBytes });
  insertRun(PINNED, "house", VISITOR_B, { owner: true, pinned: true, finished: true });
  insertProduct(PINNED, "weekender", { stage: "done" });
  insertAttempt(PINNED, "weekender", 1, "weekender-1", { resultFile: `results/${PINNED}/weekender-1.png`, resultBytes });
});

/** Calls the route the way Next.js does: decoded path segments plus the raw URL. */
function get(rawPath: string, visitor = VISITOR_A) {
  const segments = rawPath.split("/").map((s) => {
    try {
      return decodeURIComponent(s);
    } catch {
      return s;
    }
  });
  const req = new Request(`${BASE}/api/files/${rawPath}`, { headers: { cookie: cookieHeader({ visitor }) } });
  return GET(req, params({ path: segments }));
}

async function expectNotFound(res: Response) {
  expect(res.status).toBe(404);
  expect(await res.json()).toEqual({ error: { code: "not_found", message: "File not found." } });
}

describe("GET /api/files/{path}", () => {
  it("serves the visitor's own photo and result byte for byte", async () => {
    const photo = await get(`models/${MODEL}.jpg`);
    expect(photo.status).toBe(200);
    expect(photo.headers.get("content-type")).toBe("image/jpeg");
    expect(photo.headers.get("cache-control")).toBe("private, max-age=86400, immutable");
    expect(Buffer.from(await photo.arrayBuffer()).equals(personBytes)).toBe(true);

    const result = await get(`results/${RUN}/weekender-1.png`);
    expect(result.status).toBe(200);
    expect(result.headers.get("content-type")).toBe("image/png");
    expect(Buffer.from(await result.arrayBuffer()).equals(resultBytes)).toBe(true);
  });

  it("serves the house model and the pinned run's results to anyone", async () => {
    expect((await get("models/house.jpg", VISITOR_B)).status).toBe(200);
    expect((await get(`results/${PINNED}/weekender-1.png`, VISITOR_A)).status).toBe(200);
  });

  it("gives 404 for another visitor's photo and results", async () => {
    await expectNotFound(await get(`models/${MODEL}.jpg`, VISITOR_B));
    await expectNotFound(await get(`results/${RUN}/weekender-1.png`, VISITOR_B));
  });

  it("gives 404 for .., encoded slashes, unknown folders and unknown files", async () => {
    await expectNotFound(await get("models/../app.db"));
    await expectNotFound(await get("..%2Fapp.db"));
    await expectNotFound(await get(`results%2F${RUN}%2Fweekender-1.png`));
    await expectNotFound(await get(`results/${RUN}%5Cweekender-1.png`));
    await expectNotFound(await get("app.db"));
    await expectNotFound(await get("secrets/house.jpg"));
    await expectNotFound(await get(`results/${RUN}/weekender-2.png`));
    await expectNotFound(await get(`results/${RUN}/weekender-1.jpg`));
    await expectNotFound(await get("models/mdl_UNKNOWNunkno.jpg"));
    await expectNotFound(await get(`models//${MODEL}.jpg`));
  });
});
