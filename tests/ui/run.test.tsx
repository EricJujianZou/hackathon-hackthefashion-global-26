// @vitest-environment jsdom
// Run screen (`/runs/[id]`), demo steps 2 to 4: the lineup, live stages and the CSV export.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { RunScreen } from "@/components/run/RunScreen";
import { apiError, copy, mockFetch, mockUmami } from "./helpers";
import { catalogExample, runExample } from "./contract";

const nav = vi.hoisted(() => ({ search: new URLSearchParams() }));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn() }),
  useSearchParams: () => nav.search,
}));

const RUN_ID = runExample.id;

beforeEach(() => {
  nav.search = new URLSearchParams();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function serve(run = runExample) {
  return mockFetch((url) => {
    if (url.pathname === "/api/catalog") return { status: 200, body: catalogExample };
    if (url.pathname === `/api/runs/${RUN_ID}`) return { status: 200, body: run };
    return { status: 404, body: apiError("not_found", "This run does not exist or has expired.") };
  });
}

describe("Run", () => {
  it("shows the lineup sorted by verdict with icon and word on every finished product", async () => {
    serve();
    const { container } = render(<RunScreen id={RUN_ID} />);

    await screen.findByRole("heading", { level: 1 });
    const slots = [...container.querySelectorAll<HTMLElement>(".lineup > li")];
    expect(slots.map((slot) => slot.dataset.product)).toEqual(["weekender", "sunday-dot", "harbour-tee"]);

    const ready = within(slots[0]);
    expect(ready.getByText("Ready")).toBeTruthy();
    expect(slots[0].querySelector("[data-verdict] svg")).toBeTruthy();
    expect(ready.getByText(/AI-made/)).toBeTruthy();
    expect(ready.getByText(/21\.4 s/)).toBeTruthy();
    expect(within(slots[1]).getByText("Fix image")).toBeTruthy();

    const trying = within(slots[2]);
    expect(trying.getByText("Trying on")).toBeTruthy();
    expect(trying.getByText(/^\d+ s$/)).toBeTruthy();
    expect(slots[2].querySelector(".bar.is-active")).toBeTruthy();

    const link = within(slots[1]).getByRole("link");
    expect(link.getAttribute("href")).toBe(`/runs/${RUN_ID}?p=sunday-dot`);
  });

  it("offers the CSV export once a product is done and tracks the download", async () => {
    const umami = mockUmami();
    serve();
    const user = userEvent.setup();
    render(<RunScreen id={RUN_ID} />);

    const csv = await screen.findByRole("link", { name: "Download CSV" });
    expect(csv.getAttribute("href")).toBe(`/api/runs/${RUN_ID}/export.csv`);
    expect(csv.hasAttribute("download")).toBe(true);
    csv.addEventListener("click", (event) => event.preventDefault());
    await user.click(csv);
    expect(umami).toHaveBeenCalledWith("export_downloaded", undefined);
  });

  it("shows a failed product with its message and a retry that costs a credit", async () => {
    const run = copy(runExample);
    const tee = run.products[2];
    tee.stage = "failed";
    tee.failureMessage = "Clothsy could not read this photo.";
    tee.attempts[0].status = "failed";
    tee.retry = { kind: "tryon", costsCredit: true };
    serve(run);
    const { container } = render(<RunScreen id={RUN_ID} />);

    expect(await screen.findByText("Clothsy could not read this photo.")).toBeTruthy();
    const slot = container.querySelector<HTMLElement>('[data-product="harbour-tee"]')!;
    const retry = within(slot).getByRole("button", { name: /Try again/ });
    expect(retry.textContent).toContain("1 credit");
  });

  it("shortens a failed try-on to two lines on the slot and keeps the full message for screen readers", async () => {
    const run = copy(runExample);
    const tee = run.products[2];
    tee.stage = "failed";
    tee.failureMessage = "That try-on did not finish. Your credit has been returned.";
    tee.attempts[0].status = "failed";
    tee.retry = { kind: "tryon", costsCredit: true };
    serve(run);
    const { container } = render(<RunScreen id={RUN_ID} />);

    const shown = await screen.findByText("Try-on failed. Credit returned.");
    expect(shown.getAttribute("aria-hidden")).toBe("true");
    const full = screen.getByText("That try-on did not finish. Your credit has been returned.");
    expect(full.className).toBe("visually-hidden");
    const slot = container.querySelector<HTMLElement>('[data-product="harbour-tee"]')!;
    expect(slot.contains(shown) && slot.contains(full)).toBe(true);
  });

  it("marks the recorded run and hides retries from visitors", async () => {
    const run = copy(runExample);
    run.pinned = true;
    run.editable = false;
    run.status = "done";
    run.products[2].stage = "failed";
    run.products[2].failureMessage = "Clothsy could not read this photo.";
    run.products[2].retry = { kind: "tryon", costsCredit: true };
    serve(run);
    render(<RunScreen id={RUN_ID} />);

    expect(await screen.findByText("Recorded run")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Try again/ })).toBeNull();
  });

  it("shows progress while the run loads", () => {
    mockFetch(() => new Promise(() => {}));
    render(<RunScreen id={RUN_ID} />);

    expect(screen.getByRole("status").textContent).toContain("Loading");
  });

  it("shows the not_found message with a way back", async () => {
    mockFetch((url) =>
      url.pathname === "/api/catalog"
        ? { status: 200, body: catalogExample }
        : { status: 404, body: apiError("not_found", "This run does not exist or has expired.") },
    );
    render(<RunScreen id="run_gone" />);

    expect(await screen.findByText("This run does not exist or has expired.")).toBeTruthy();
    await waitFor(() =>
      expect(screen.getByRole("link", { name: "Back to the catalogue" }).getAttribute("href")).toBe("/"),
    );
  });
});
