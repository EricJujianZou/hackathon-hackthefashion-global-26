import { beforeEach, describe, expect, it } from "vitest";
import { GET } from "@/app/api/runs/[id]/export.csv/route";
import { csvField } from "@/lib/server/export";
import { VISITOR_A, VISITOR_B, insertAttempt, insertModel, insertProduct, insertRun, params, pickFor, request, setupEnv } from "./helpers";

const MODEL = "mdl_AAAAAAAAAAAA";
const RUN = "run_7Kq2Xw9pLm4z";
const HEADER = "product_id,product_name,switch_on,verdict,reason,tryon_photo_url,photo_kind,category,tryon_title,tryon_seconds,attempts";

beforeEach(() => {
  setupEnv();
  insertModel(MODEL, VISITOR_A);
  insertRun(RUN, MODEL, VISITOR_A);
});

function exportRun(id = RUN, visitor = VISITOR_A) {
  return GET(request("GET", `/api/runs/${id}/export.csv`, { visitor }), params({ id }));
}

describe("GET /api/runs/{id}/export.csv", () => {
  it("sends the header and one row per product in request order", async () => {
    const pick = {
      ...pickFor("weekender", ["weekender-2", "weekender-1"], { "weekender-1": "flat_lay", "weekender-2": "ghost_mannequin", "weekender-3": "close_up" }),
      tryonTitle: "Navy and white striped cotton long-sleeve shirt",
    };
    insertProduct(RUN, "weekender", { stage: "done", pick, enabled: true });
    insertAttempt(RUN, "weekender", 1, "weekender-2", { verdict: "ready", elapsedMs: 21_400 });
    insertProduct(RUN, "harbour-tee", { position: 1, stage: "done", pick: pickFor("harbour-tee", ["harbour-tee-3"]) });
    insertAttempt(RUN, "harbour-tee", 1, "harbour-tee-3", { verdict: "leave_off", reason: "The wave graphic moved, to the sleeve", elapsedMs: 23_300 });
    insertProduct(RUN, "ridge-jeans", { position: 2, stage: "trying", pick: pickFor("ridge-jeans", ["ridge-jeans-1"]) });
    insertAttempt(RUN, "ridge-jeans", 1, "ridge-jeans-1", { status: "pending", elapsedMs: null });

    const res = await exportRun();
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("text/csv; charset=utf-8");
    expect(res.headers.get("content-disposition")).toBe(`attachment; filename="preflight-${RUN}.csv"`);
    const text = await res.text();
    const lines = text.split("\r\n");
    expect(lines[0]).toBe(HEADER);
    expect(lines[1]).toBe(
      "weekender,The Weekender,yes,ready,,https://preflight.test/catalog/weekender-2.jpg,ghost_mannequin,top,Navy and white striped cotton long-sleeve shirt,21.4,1",
    );
    expect(lines[2]).toMatch(/^harbour-tee,[^,]+,no,leave_off,"The wave graphic moved, to the sleeve",https:\/\/preflight\.test\/catalog\/harbour-tee-3\.jpg,on_model,top,/);
    expect(lines[2].endsWith(",23.3,1")).toBe(true);
    // unfinished product: empty verdict, switch_on "no"
    expect(lines[3].split(",").slice(0, 5)).toEqual(["ridge-jeans", expect.any(String), "no", "", ""]);
    expect(lines[4]).toBe("");
    expect(lines).toHaveLength(5);
  });

  it("quotes commas, quotes and line breaks and guards formulas", () => {
    expect(csvField("plain")).toBe("plain");
    expect(csvField("a, b")).toBe('"a, b"');
    expect(csvField('say "hi"')).toBe('"say ""hi"""');
    expect(csvField("two\nlines")).toBe('"two\nlines"');
    expect(csvField("=SUM(A1)")).toBe("'=SUM(A1)");
    expect(csvField(null)).toBe("");
  });

  it("gives another visitor 404", async () => {
    const res = await exportRun(RUN, VISITOR_B);
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: { code: "not_found", message: "This run does not exist or has expired." } });
  });
});
