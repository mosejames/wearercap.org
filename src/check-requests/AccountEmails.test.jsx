// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { beforeEach, expect, it, vi } from "vitest";
import AccountEmails from "./AccountEmails.jsx";
import * as api from "./api.js";
vi.mock("./api.js", () => ({
  loadAccountEmails: vi.fn(),
  addAccountEmail: vi.fn(),
  removeUnusedAccount: vi.fn(),
}));
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const member = {
  contact: "+14045550123",
  name: "Test Member",
  role: "secretary",
  user_id: "u1",
  sign_in_email: null,
  email_verified: false,
  pending_email: null,
};
const neverSignedIn = { ...member, contact: "+14045550124", name: "New Member", user_id: null };
const emailEntry = { ...member, contact: "shared@example.test", name: "Shared Inbox" };
async function mount(onError = vi.fn()) {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  await act(async () => root.render(<AccountEmails onError={onError} />));
  const set = (selector, value) => {
    const el = host.querySelector(selector);
    const proto = el.tagName === "SELECT" ? HTMLSelectElement : HTMLInputElement;
    Object.getOwnPropertyDescriptor(proto.prototype, "value").set.call(el, value);
    el.dispatchEvent(new Event(el.tagName === "SELECT" ? "change" : "input", { bubbles: true }));
  };
  const click = (label) =>
    act(async () =>
      [...host.querySelectorAll("button")].find((b) => b.textContent === label).click(),
    );
  const fill = async (email) => {
    await act(async () => {
      set("select", member.contact);
      set("input[type=email]", email);
    });
    await act(async () =>
      host.querySelector("form").dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })),
    );
  };
  return { host, onError, click, fill, done: () => act(async () => root.unmount()) };
}
beforeEach(() => {
  vi.clearAllMocks();
  api.loadAccountEmails.mockResolvedValue([member, neverSignedIn, emailEntry]);
});
it("offers only cellphone accounts that have signed in and have no email", async () => {
  const view = await mount();
  const options = [...view.host.querySelectorAll("option")].map((o) => o.value);
  expect(options).toEqual(["", member.contact]);
  expect(view.host.textContent).toContain("Has not signed in with this cellphone yet");
  expect(view.host.textContent).not.toContain("Shared Inbox");
  await view.done();
});
it("names the person and address before anything is sent", async () => {
  api.addAccountEmail.mockResolvedValue({ saved: true, notice: "sent" });
  const view = await mount();
  await view.fill(" Member@Example.test ");
  expect(api.addAccountEmail).not.toHaveBeenCalled();
  expect(view.host.textContent).toContain("member@example.test");
  expect(view.host.textContent).toContain("Test Member (secretary, +14045550123)");
  await view.click("Yes, add this email");
  expect(api.addAccountEmail).toHaveBeenCalledWith(member.contact, "member@example.test");
  expect(view.host.textContent).toContain("They were texted about the change.");
  await view.done();
});
it("says so when the text to the owner did not send", async () => {
  api.addAccountEmail.mockResolvedValue({ saved: true, notice: "failed" });
  const view = await mount();
  await view.fill("member@example.test");
  await view.click("Yes, add this email");
  expect(view.host.textContent).toContain("let them know yourself");
  await view.done();
});
it("offers removal only for an unused sign-up, as its own step", async () => {
  const conflict = Object.assign(new Error("held"), { holder: { unused: true } });
  api.addAccountEmail.mockRejectedValueOnce(conflict);
  api.removeUnusedAccount.mockResolvedValue({ removed: true });
  const view = await mount();
  await view.fill("member@example.test");
  await view.click("Yes, add this email");
  expect(view.onError).toHaveBeenCalledWith("held");
  expect(api.removeUnusedAccount).not.toHaveBeenCalled();
  await view.click("Remove the unused sign-up");
  expect(api.removeUnusedAccount).toHaveBeenCalledWith("member@example.test");
  expect(api.addAccountEmail).toHaveBeenCalledTimes(1);
  await view.done();
});
it("does not offer removal when the address belongs to a used account", async () => {
  api.addAccountEmail.mockRejectedValueOnce(
    Object.assign(new Error("used"), { holder: { unused: false } }),
  );
  const view = await mount();
  await view.fill("member@example.test");
  await view.click("Yes, add this email");
  expect(view.host.textContent).not.toContain("Remove the unused sign-up");
  await view.done();
});
