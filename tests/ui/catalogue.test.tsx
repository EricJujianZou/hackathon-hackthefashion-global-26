// @vitest-environment jsdom
// Catalogue screen (`/`), demo step 1: model, products, consent, upload and Run check.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { CatalogueScreen } from "@/components/catalogue/CatalogueScreen";
import { apiError, calls, copy, mockFetch, mockUmami } from "./helpers";
import { catalogExample, createModelExample, createRunExample } from "./contract";

const nav = vi.hoisted(() => ({ push: vi.fn() }));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: nav.push, replace: vi.fn(), prefetch: vi.fn(), back: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

beforeEach(() => {
  nav.push.mockReset();
  window.history.replaceState(null, "", "/");
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Catalogue", () => {
  it("shows the contract products and the house model, and starts a run", async () => {
    const umami = mockUmami();
    const fetchMock = mockFetch((url, method) => {
      if (method === "GET" && url.pathname === "/api/catalog") return { status: 200, body: catalogExample };
      if (method === "POST" && url.pathname === "/api/runs") return { status: 201, body: createRunExample };
      return { status: 404, body: apiError("not_found", "Not found.") };
    });
    const user = userEvent.setup();
    const { container } = render(<CatalogueScreen />);

    await screen.findByRole("heading", { level: 1, name: "Check every try-on before your shoppers see it" });
    const tiles = await screen.findAllByRole("button", { pressed: true });
    expect(tiles).toHaveLength(catalogExample.products.length);
    expect(within(tiles[0]).getByText("The Weekender")).toBeTruthy();
    expect(screen.getByRole("img", { name: "Reference model" }).getAttribute("src")).toBe(
      "/api/files/models/house.jpg",
    );
    expect(container.querySelector('[data-product="sunday-dot"] img')?.getAttribute("src")).toBe(
      "/catalog/sunday-dot-1.jpg",
    );

    await user.click(screen.getByRole("button", { name: "Run check" }));

    await waitFor(() => expect(nav.push).toHaveBeenCalledWith("/runs/run_7Kq2Xw9pLm4z"));
    const post = fetchMock.mock.calls.find(([input]) => String(input) === "/api/runs");
    expect(JSON.parse(String(post?.[1]?.body))).toEqual({
      modelId: "house",
      productIds: ["weekender", "sunday-dot"],
    });
    expect(umami).toHaveBeenCalledWith("run_check_clicked", { products: 2 });
  });

  it("sends only the included products and disables Run check when none are left", async () => {
    const fetchMock = mockFetch((url, method) => {
      if (method === "GET") return { status: 200, body: catalogExample };
      return { status: 201, body: createRunExample };
    });
    const user = userEvent.setup();
    render(<CatalogueScreen />);

    const weekender = await screen.findByRole("button", { name: "The Weekender" });
    await user.click(weekender);
    expect(weekender.getAttribute("aria-pressed")).toBe("false");

    await user.click(screen.getByRole("button", { name: "Run check" }));
    await waitFor(() => expect(nav.push).toHaveBeenCalled());
    const post = fetchMock.mock.calls.find(([input]) => String(input) === "/api/runs");
    expect(JSON.parse(String(post?.[1]?.body)).productIds).toEqual(["sunday-dot"]);

    await user.click(screen.getByRole("button", { name: "Sunday Dot Dress" }));
    expect(screen.getByRole("button", { name: "Run check" }).hasAttribute("disabled")).toBe(true);
  });

  it("passes the owner token to the API and removes it from the address bar", async () => {
    window.history.replaceState(null, "", "/?owner=tok123");
    const fetchMock = mockFetch(() => ({ status: 200, body: catalogExample }));
    render(<CatalogueScreen />);

    await screen.findByRole("button", { name: "Run check" });
    expect(calls(fetchMock)[0]).toBe("GET /api/catalog?owner=tok123");
    expect(window.location.search).toBe("");
  });

  it("keeps the upload locked until consent and shows the photo_rejected message", async () => {
    const umami = mockUmami();
    mockFetch((url, method) => {
      if (method === "GET") return { status: 200, body: catalogExample };
      return {
        status: 422,
        body: apiError("photo_rejected", "Use a clear photo of one adult facing the camera, head to hips in frame."),
      };
    });
    const user = userEvent.setup();
    const { container } = render(<CatalogueScreen />);

    await user.click(await screen.findByRole("button", { name: "Use my photo" }));
    const consent = screen.getByRole("checkbox", { name: "I am the adult in this photo and agree to try-ons." });
    const file = container.querySelector<HTMLInputElement>('input[type="file"]')!;
    expect(file.disabled).toBe(true);

    await user.click(consent);
    expect(file.disabled).toBe(false);

    await user.upload(file, new File(["x"], "garment-only.jpg", { type: "image/jpeg" }));
    expect(
      await screen.findByText("Use a clear photo of one adult facing the camera, head to hips in frame."),
    ).toBeTruthy();
    expect(umami).toHaveBeenCalledWith("photo_rejected", undefined);
  });

  it("shows the uploaded visitor photo after a 201", async () => {
    const umami = mockUmami();
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    mockFetch(async (url, method) => {
      if (method === "GET") return { status: 200, body: catalogExample };
      await gate;
      return { status: 201, body: createModelExample };
    });
    const user = userEvent.setup();
    const { container } = render(<CatalogueScreen />);

    await user.click(await screen.findByRole("button", { name: "Use my photo" }));
    await user.click(screen.getByRole("checkbox"));
    await user.upload(
      container.querySelector<HTMLInputElement>('input[type="file"]')!,
      new File(["x"], "me.jpg", { type: "image/jpeg" }),
    );

    expect(await screen.findByText("Checking photo")).toBeTruthy();
    release();
    await waitFor(() =>
      expect(screen.getByRole("img", { name: "Reference model" }).getAttribute("src")).toBe(
        createModelExample.model.url,
      ),
    );
    expect(umami).toHaveBeenCalledWith("model_uploaded", undefined);
  });

  it("shows progress while the catalogue loads", async () => {
    mockFetch(() => new Promise(() => {}));
    render(<CatalogueScreen />);

    expect(screen.getByRole("status").textContent).toContain("Loading");
    expect(screen.queryByRole("button", { name: "Run check" })).toBeNull();
  });

  it("shows the contract error message and a retry when the catalogue fails", async () => {
    let fail = true;
    mockFetch(() =>
      fail
        ? { status: 500, body: apiError("server_error", "Something broke on our side. Try again in a minute.") }
        : { status: 200, body: catalogExample },
    );
    const user = userEvent.setup();
    render(<CatalogueScreen />);

    expect(await screen.findByText("Something broke on our side. Try again in a minute.")).toBeTruthy();
    fail = false;
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("button", { name: "Run check" })).toBeTruthy();
  });

  it("offers the recorded run when live try-ons are paused", async () => {
    const paused = copy(catalogExample);
    paused.live = { allowed: false, remaining: 0, owner: false, reason: "credits_low" };
    const umami = mockUmami();
    mockFetch(() => ({ status: 200, body: paused }));
    const user = userEvent.setup();
    render(<CatalogueScreen />);

    const link = await screen.findByRole("link", { name: "Open recorded run" });
    expect(link.getAttribute("href")).toBe("/runs/run_Pn4dRc2026aa");
    expect(screen.getByText("Live try-ons are paused.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Run check" })).toBeNull();
    await user.click(link);
    expect(umami).toHaveBeenCalledWith("recorded_run_opened", undefined);
  });

  it("shows the server-rendered grid at once and holds the button's place while the allowance loads", async () => {
    let answer: (value: { status: number; body: unknown }) => void = () => {};
    mockFetch(() => new Promise((resolve) => (answer = resolve)));
    const { products, houseModel, pinnedRunId } = catalogExample;
    render(<CatalogueScreen initial={{ products, houseModel, pinnedRunId }} />);

    // Products and the house model are on the first render, before the fetch answers.
    expect(screen.getAllByRole("button", { pressed: true })).toHaveLength(products.length);
    expect(screen.getByRole("img", { name: "Reference model" })).toBeTruthy();
    const wait = screen.getByRole("status");
    expect(wait.className).toBe("action-wait");
    expect(wait.textContent).toContain("Loading");
    expect(screen.queryByRole("button", { name: "Run check" })).toBeNull();

    answer({ status: 200, body: catalogExample });
    expect(await screen.findByRole("button", { name: "Run check" })).toBeTruthy();
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.getAllByRole("button", { pressed: true })).toHaveLength(products.length);
  });

  it("keeps the server-rendered grid and offers a retry when the allowance fails", async () => {
    let fail = true;
    mockFetch(() =>
      fail
        ? { status: 500, body: apiError("server_error", "Something broke on our side. Try again in a minute.") }
        : { status: 200, body: catalogExample },
    );
    const user = userEvent.setup();
    const { products, houseModel, pinnedRunId } = catalogExample;
    render(<CatalogueScreen initial={{ products, houseModel, pinnedRunId }} />);

    expect(await screen.findByText("Something broke on our side. Try again in a minute.")).toBeTruthy();
    expect(screen.getAllByRole("button", { pressed: true })).toHaveLength(products.length);
    fail = false;
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("button", { name: "Run check" })).toBeTruthy();
  });
});
