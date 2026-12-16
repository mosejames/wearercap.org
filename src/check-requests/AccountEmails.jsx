import React, { useCallback, useEffect, useState } from "react";
import {
  addAccountEmail,
  loadAccountEmails,
  removeUnusedAccount,
} from "./api.js";

const status = (a) =>
  !a.user_id
    ? "Has not signed in with this cellphone yet"
    : a.sign_in_email
      ? `${a.sign_in_email} (${a.email_verified ? "verified" : "added, not used yet"})`
      : a.pending_email
        ? `${a.pending_email} (waiting on their confirmation)`
        : "No sign-in email";

export default function AccountEmails({ onError }) {
  const [accounts, setAccounts] = useState(null),
    [contact, setContact] = useState(""),
    [email, setEmail] = useState(""),
    [review, setReview] = useState(false),
    [blocked, setBlocked] = useState(null),
    [busy, setBusy] = useState(false),
    [notice, setNotice] = useState("");
  const refresh = useCallback(async () => {
    try {
      setAccounts(await loadAccountEmails());
    } catch (e) {
      onError(e.message);
    }
  }, [onError]);
  useEffect(() => {
    refresh();
  }, [refresh]);
  const phones = (accounts || []).filter((a) => a.contact.startsWith("+"));
  const target = phones.find((a) => a.contact === contact);
  const address = email.trim().toLowerCase();
  const reset = () => {
    setReview(false);
    setBlocked(null);
  };
  async function run(work) {
    setBusy(true);
    onError("");
    setNotice("");
    try {
      await work();
    } catch (e) {
      setReview(false);
      setBlocked(e.holder?.unused ? e.holder : null);
      onError(e.message);
    } finally {
      setBusy(false);
    }
  }
  const add = () =>
    run(async () => {
      const result = await addAccountEmail(contact, address);
      setNotice(
        result.unchanged
          ? `${target.name} already has ${address} on this account.`
          : `Added. ${target.name} can now choose email at sign-in and enter ${address}. ` +
              (result.notice === "sent"
                ? "They were texted about the change."
                : "The text telling them about it did not send, so let them know yourself."),
      );
      setEmail("");
      setContact("");
      reset();
      await refresh();
    });
  const clear = () =>
    run(async () => {
      await removeUnusedAccount(address);
      setBlocked(null);
      setNotice(
        "The unused sign-up was removed. Review and add the email again.",
      );
    });
  return (
    <section className="form-card admin-panel">
      <h2>Sign-in emails</h2>
      <p className="muted">
        Add an email to a board member&rsquo;s existing cellphone account. An
        emailed code then opens that same account, with the same access.
        Whoever receives mail at the address can sign in as that person, so
        confirm the address with them first. They are texted when you add it,
        and every change is recorded.
      </p>
      {!accounts ? (
        <p className="muted">Loading accounts…</p>
      ) : (
        <ul className="inline-list">
          {phones.map((a) => (
            <li key={a.contact}>
              {a.name} • {a.contact} • {status(a)}
            </li>
          ))}
        </ul>
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          setBlocked(null);
          setReview(true);
        }}
      >
        <div className="fields">
          <label className="field">
            <span>Board member</span>
            <select
              required
              value={contact}
              disabled={busy || review}
              onChange={(e) => setContact(e.target.value)}
            >
              <option value="">Choose a person</option>
              {phones
                .filter((a) => a.user_id && !a.sign_in_email && !a.pending_email)
                .map((a) => (
                  <option key={a.contact} value={a.contact}>
                    {a.name} ({a.contact})
                  </option>
                ))}
            </select>
          </label>
          <label className="field">
            <span>Email to add</span>
            <input
              type="email"
              required
              maxLength={254}
              value={email}
              disabled={busy || review}
              onChange={(e) => setEmail(e.target.value)}
            />
          </label>
        </div>
        {!review && !blocked && (
          <div className="actions">
            <button className="secondary" disabled={busy}>
              Review
            </button>
          </div>
        )}
      </form>
      {review && target && (
        <div role="group" aria-label="Confirm sign-in email">
          <p>
            Add <strong>{address}</strong> as a sign-in email for{" "}
            <strong>{target.name}</strong> ({target.role}, {target.contact})?
          </p>
          <div className="actions">
            <button type="button" className="primary" disabled={busy} onClick={add}>
              {busy ? "Adding…" : "Yes, add this email"}
            </button>
            <button type="button" className="text-button" disabled={busy} onClick={reset}>
              Cancel
            </button>
          </div>
        </div>
      )}
      {blocked && (
        <div role="group" aria-label="Unused sign-up">
          <p>
            <strong>{address}</strong> is held by a separate sign-up that was
            never verified, never signed in, and has no records. Removing it
            deletes that empty account for good and frees the address.
          </p>
          <div className="actions">
            <button type="button" className="secondary" disabled={busy} onClick={clear}>
              {busy ? "Removing…" : "Remove the unused sign-up"}
            </button>
            <button type="button" className="text-button" disabled={busy} onClick={reset}>
              Cancel
            </button>
          </div>
        </div>
      )}
      {notice && <p role="status">{notice}</p>}
    </section>
  );
}
