// @vitest-environment jsdom
// Product detail (`/runs/[id]?p=<productId>`), demo steps 4 and 5: garment next to
// result, six attribute checks, retry with its credit cost, and the switch-on toggle.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { RunScreen } from "@/components/run/RunScreen";
import type { Run } from "@/lib/types";
import { apiError, calls, copy, mockFetch, mockUmami, type MockReply } from "./helpers";
import { catalogExample, retryExample, runExample, updateExample } from "./contract";

const nav = vi.hoisted(() => ({ search: new URLSearchParams() }));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn() }),
  useSearchParams: () => nav.search,
}));

const RUN_ID = runExample.id;
const BASE = `/api/runs/${RUN_ID}/products`;

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function open(productId: string) {
  nav.search = new URLSearchParams({ p: productId });
}

function serve(run: Run = runExample, extra?: (url: URL, method: string) => MockReply | null) {
  return mockFetch((url, method) => {
    const answer = extra?.(url, method);
    if (answer) return answer;
    if (url.pathname === "/api/catalog") return { status: 200, body: catalogExample };
    if (url.pathname === `/api/runs/${RUN_ID}`) return { status: 200, body: run };
    return { status: 404, body: apiError("not_found", "This run does not exist or has expired.") };
  });
}

describe("Product detail", () => {
  beforeEach(() => open("sunday-dot"));

  it("shows the garment beside the result with the six attribute checks in order", async () => {
    serve();
    const { container } = render(<RunScreen id={RUN_ID} />);

    expect(await screen.findByRole("heading", { level: 1, name: "Sunday Dot Dress" })).toBeTruthy();
    const cols = container.querySelector<HTMLElement>(".detail-cols")!;
    const images = [...cols.querySelectorAll<HTMLImageElement>(".detail-col > .well img")];
    expect(images.map((img) => img.getAttribute("src"))).toEqual([
      "/catalog/sunday-dot-1.jpg",
      "/api/files/results/run_7Kq2Xw9pLm4z/sunday-dot-1.jpg",
    ]);
    expect(screen.getByText(/AI-made try-on preview/)).toBeTruthy();

    const rows = [...container.querySelectorAll<HTMLElement>(".attrs > li")];
    expect(rows).toHaveLength(6);
    expect(rows.map((row) => row.querySelector(".attr-name")?.firstChild?.textContent)).toEqual([
      "Colour",
      "Pattern",
      "Neckline",
      "Sleeves",
      "Length",
      "Details",
    ]);
    expect(rows[1].classList.contains("is-mismatch")).toBe(true);
    expect(within(rows[1]).getByText("White dots missing")).toBeTruthy();

    expect(screen.getByText("Fix image")).toBeTruthy();
    expect(screen.getByText("Dots came out as a plain black dress")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Back to the lineup" }).getAttribute("href")).toBe(`/runs/${RUN_ID}`);
  });

  it("names each photo thumbnail starting with the words it shows", async () => {
    serve();
    const { container } = render(<RunScreen id={RUN_ID} />);

    await screen.findByRole("heading", { level: 1, name: "Sunday Dot Dress" });
    const thumbs = [...container.querySelectorAll<HTMLButtonElement>(".thumb-btn")];
    expect(thumbs.map((thumb) => thumb.getAttribute("aria-label"))).toEqual([
      "Main, Picked, Sunday Dot Dress, ghost mannequin photo",
      "Sunday Dot Dress, photo 2",
    ]);
    // The shown words keep a space between them, so the name contains them in order.
    expect(thumbs[0].textContent).toBe("Main Picked");
    expect(thumbs[1].textContent).toBe("");
    expect(screen.getByRole("button", { name: /^Main, Picked, / }).getAttribute("aria-pressed")).toBe("true");
  });

  it("retries with the next photo, shows its credit cost and tracks the click", async () => {
    const umami = mockUmami();
    const fetchMock = serve(runExample, (url, method) =>
      method === "POST" && url.pathname === `${BASE}/sunday-dot/retry` ? { status: 202, body: retryExample } : null,
    );
    const user = userEvent.setup();
    render(<RunScreen id={RUN_ID} />);

    const retry = await screen.findByRole("button", { name: "Try next photo" });
    expect(retry.parentElement?.textContent).toContain("1 credit");
    await user.click(retry);

    await waitFor(() => expect(calls(fetchMock)).toContain(`POST ${BASE}/sunday-dot/retry`));
    expect(umami).toHaveBeenCalledWith("retry_clicked", { kind: "next_image" });
  });

  it("shows the contract message when a retry is refused", async () => {
    serve(runExample, (url, method) =>
      method === "POST"
        ? { status: 409, body: apiError("no_image_left", "Every photo of this product has been tried.") }
        : null,
    );
    const user = userEvent.setup();
    render(<RunScreen id={RUN_ID} />);

    await user.click(await screen.findByRole("button", { name: "Try next photo" }));
    expect(await screen.findByText("Every photo of this product has been tried.")).toBeTruthy();
  });

  it("switches a ready product off and tracks the toggle", async () => {
    open("weekender");
    const umami = mockUmami();
    const turnedOff = copy(updateExample);
    turnedOff.product = { ...copy(runExample.products[0]), enabled: false };
    const fetchMock = serve(runExample, (url, method) =>
      method === "PATCH" && url.pathname === `${BASE}/weekender` ? { status: 200, body: turnedOff } : null,
    );
    const user = userEvent.setup();
    render(<RunScreen id={RUN_ID} />);

    const toggle = await screen.findByRole("switch", { name: "Switch on" });
    expect(toggle.getAttribute("aria-checked")).toBe("true");
    expect(screen.queryByRole("button", { name: /Try/ })).toBeNull();

    await user.click(toggle);
    await waitFor(() => expect(toggle.getAttribute("aria-checked")).toBe("false"));
    const patch = fetchMock.mock.calls.find(([, init]) => init?.method === "PATCH");
    expect(JSON.parse(String(patch?.[1]?.body))).toEqual({ enabled: false });
    expect(umami).toHaveBeenCalledWith("product_toggled", { enabled: false });
  });

  it("shows no retry and no switch to a visitor on the recorded run", async () => {
    const pinned = copy(runExample);
    pinned.pinned = true;
    pinned.editable = false;
    serve(pinned);
    render(<RunScreen id={RUN_ID} />);

    await screen.findByRole("heading", { level: 1, name: "Sunday Dot Dress" });
    expect(screen.queryByRole("button", { name: "Try next photo" })).toBeNull();
    expect(screen.queryByRole("switch")).toBeNull();
  });

  it("shows the stage and live seconds while the try-on is running", async () => {
    open("harbour-tee");
    serve();
    const { container } = render(<RunScreen id={RUN_ID} />);

    await screen.findByRole("heading", { level: 1, name: "Harbour Tee" });
    expect(screen.getByText("Trying on")).toBeTruthy();
    expect(container.querySelector(".stage-line .mono")?.textContent).toMatch(/^\d+ s$/);
    expect(container.querySelector(".result-col .bar.is-active")).toBeTruthy();
    expect(screen.getByText("Off-white cotton crew-neck T-shirt with a printed red wave graphic")).toBeTruthy();
  });
});
