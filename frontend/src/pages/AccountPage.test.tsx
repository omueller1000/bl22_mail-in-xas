import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import type { User } from "../api/client";
import { json, meResponse, mockApi, TEST_USER } from "../test/mockApi";
import { renderWithProviders } from "../test/render";
import { AccountPage } from "./AccountPage";

function setup(user: User) {
  let current = user;
  const fetchMock = mockApi({
    "GET /auth/me": () => json(meResponse({ status: "authenticated", user: current })),
    "PUT /users/me/notifications": async (request) => {
      const change = await request.clone().json();
      current = { ...current, notifications: { ...current.notifications, ...change } };
      return json(current);
    },
  });
  renderWithProviders(<AccountPage />);
  return fetchMock;
}

describe("AccountPage", () => {
  it("users switch the emails about their frames, saved immediately", async () => {
    const fetchMock = setup(TEST_USER);
    const owner = await screen.findByRole("switch", { name: /Emails about my frames/ });
    expect(owner).toBeChecked();
    // Staff emails are for Operators and Admins only.
    expect(screen.queryByRole("switch", { name: /Staff emails/ })).not.toBeInTheDocument();

    await userEvent.click(owner);
    await waitFor(async () => {
      const put = fetchMock.mock.calls.map(([r]) => r).find((r) => r.method === "PUT")!;
      expect(await put.clone().json()).toEqual({ owner: false });
    });
    await waitFor(() => expect(owner).not.toBeChecked());
  });

  it("operators also switch the staff emails", async () => {
    const fetchMock = setup({ ...TEST_USER, role: "operator" });
    const staff = await screen.findByRole("switch", { name: /Staff emails/ });
    expect(staff).toBeChecked();
    await userEvent.click(staff);
    await waitFor(async () => {
      const put = fetchMock.mock.calls.map(([r]) => r).find((r) => r.method === "PUT")!;
      expect(await put.clone().json()).toEqual({ staff: false });
    });
    await waitFor(() => expect(staff).not.toBeChecked());
    expect(screen.getByRole("switch", { name: /Emails about my frames/ })).toBeChecked();
  });
});
