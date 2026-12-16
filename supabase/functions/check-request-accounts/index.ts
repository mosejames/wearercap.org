// Check requests: manager-only account tools.
//
// Adds a sign-in email to a board member's existing cellphone account so an
// emailed code opens the same account, with the same role. Deploy with JWT
// verification on. The service role key never leaves this function.
//
// The email is attached unverified. It becomes a verified email the first
// time its owner completes an emailed sign-in code, so this function never
// vouches for a mailbox it has not seen proof of.
import { createClient } from "npm:@supabase/supabase-js@2.110.7";

const URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const ALLOWED_ORIGINS = new Set([
  "https://wearercap.org",
  "https://www.wearercap.org",
]);
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const admin = createClient(URL, SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

type Account = {
  contact: string;
  name: string;
  role: string;
  user_id: string | null;
  sign_in_email: string | null;
  email_verified: boolean;
  pending_email: string | null;
  last_sign_in_at: string | null;
};
type Holder = {
  user_id: string;
  holds_as: "email" | "pending_change";
  verified: boolean;
  has_signed_in: boolean;
  has_phone: boolean;
  created_at: string;
  data_rows: number;
  unused: boolean;
};
class Refusal extends Error {
  constructor(
    message: string,
    public status = 400,
    public extra: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

function reply(body: unknown, status: number, origin: string) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers":
        "authorization, apikey, content-type, x-client-info",
      "Vary": "Origin",
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

// Mirrors cr_private.email(): the verified cellphone wins, then a verified email.
function contactOf(user: {
  phone?: string | null;
  phone_confirmed_at?: string | null;
  email?: string | null;
  email_confirmed_at?: string | null;
}) {
  if (user.phone_confirmed_at && user.phone) {
    return "+" + user.phone.replace(/^\+/, "");
  }
  if (user.email_confirmed_at && user.email) return user.email.toLowerCase();
  return null;
}

async function accounts(): Promise<Account[]> {
  const { data, error } = await admin.rpc("cr_admin_accounts");
  if (error) throw error;
  return data ?? [];
}

async function holderOf(email: string): Promise<Holder | null> {
  const { data, error } = await admin.rpc("cr_admin_email_holder", {
    p_email: email,
  });
  if (error) throw error;
  return data ?? null;
}

// What the manager is allowed to learn about another account: its state,
// never who it belongs to.
const describe = (h: Holder) => ({
  verified: h.verified,
  has_signed_in: h.has_signed_in,
  has_phone: h.has_phone,
  created_at: h.created_at,
  unused: h.unused,
});

async function textOwner(to: string, body: string) {
  const sid = Deno.env.get("TWILIO_ACCOUNT_SID") || "";
  const token = Deno.env.get("TWILIO_AUTH_TOKEN") || "";
  const from = Deno.env.get("TWILIO_FROM") || "";
  const service = Deno.env.get("TWILIO_MESSAGING_SERVICE_SID") || "";
  if (!sid || !token || !(from || service)) return "failed";
  const form = new URLSearchParams({ To: to, Body: body });
  if (service) form.set("MessagingServiceSid", service);
  else form.set("From", from);
  try {
    const sent = await fetch(
      `https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`,
      {
        method: "POST",
        headers: {
          Authorization: "Basic " + btoa(`${sid}:${token}`),
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: form,
      },
    );
    return sent.ok ? "sent" : "failed";
  } catch {
    return "failed";
  }
}

async function addEmail(
  actor: { id: string; contact: string; name: string },
  input: Record<string, unknown>,
) {
  const contact = String(input.contact || "");
  const email = String(input.email || "").trim().toLowerCase();
  if (!EMAIL.test(email) || email.length > 254) {
    throw new Refusal("Enter a valid email address.");
  }
  const target = (await accounts()).find((a) => a.contact === contact);
  if (!target || !contact.startsWith("+")) {
    throw new Refusal("Choose a cellphone entry from Board access.");
  }
  if (!target.user_id) {
    throw new Refusal(
      `${target.name} has not signed in with this cellphone yet. They need to sign in once by text before an email can be added.`,
    );
  }
  if (target.sign_in_email === email) {
    return { saved: true, unchanged: true, verified: target.email_verified };
  }
  if (target.sign_in_email || target.pending_email) {
    throw new Refusal(
      `${target.name} already has a sign-in email on this account. They can change it themselves under Account & backup sign-in.`,
      409,
    );
  }
  const holder = await holderOf(email);
  if (holder && holder.user_id !== target.user_id) {
    throw new Refusal(
      holder.unused
        ? "This address is held by an unused sign-up that was never verified and never signed in. Remove that unused sign-up first, then add the email."
        : "This address already belongs to another account that has been used. Accounts are not merged here.",
      409,
      { holder: describe(holder) },
    );
  }
  // No email_confirm: the address stays unverified until its owner completes
  // an emailed code.
  const { error } = await admin.auth.admin.updateUserById(target.user_id, {
    email,
  });
  if (error) throw error;
  const notice = await textOwner(
    target.contact,
    `RCAP check requests: ${actor.name} added ${email} as a sign-in email for your account. You can now sign in with a code sent to that email. If you did not expect this, reply to the RCAP board right away.`,
  );
  const { error: logError } = await admin.from("cr_account_changes").insert({
    action: "email_added",
    actor_id: actor.id,
    actor_contact: actor.contact,
    actor_name: actor.name,
    target_user_id: target.user_id,
    target_contact: target.contact,
    target_name: target.name,
    email,
    notice,
  });
  if (logError) console.error("audit_failed", logError.message);
  return { saved: true, notice, logged: !logError };
}

async function removeUnused(
  actor: { id: string; contact: string; name: string },
  input: Record<string, unknown>,
) {
  const email = String(input.email || "").trim().toLowerCase();
  if (!EMAIL.test(email)) throw new Refusal("Enter a valid email address.");
  // Re-checked here, at the moment of deletion, not trusted from the browser.
  const holder = await holderOf(email);
  if (!holder) return { removed: false, missing: true };
  if (!holder.unused) {
    throw new Refusal(
      "That account has been verified, signed in to, or has records. It will not be removed here.",
      409,
      { holder: describe(holder) },
    );
  }
  // Written first so a removal can never happen without a record.
  const { error: logError } = await admin.from("cr_account_changes").insert({
    action: "unused_account_removed",
    actor_id: actor.id,
    actor_contact: actor.contact,
    actor_name: actor.name,
    target_user_id: holder.user_id,
    email,
    detail: describe(holder),
  });
  if (logError) throw logError;
  const { error } = await admin.auth.admin.deleteUser(holder.user_id);
  if (error) throw error;
  return { removed: true };
}

Deno.serve(async (req) => {
  const origin = req.headers.get("Origin") ?? "";
  if (!ALLOWED_ORIGINS.has(origin)) {
    return new Response(null, { status: 403 });
  }
  if (req.method === "OPTIONS") return reply({}, 200, origin);
  if (req.method !== "POST") {
    return reply({ error: "Method not allowed." }, 405, origin);
  }
  try {
    const token = (req.headers.get("Authorization") || "").replace(
      /^Bearer\s+/i,
      "",
    );
    const { data: session, error: sessionError } = await admin.auth.getUser(
      token,
    );
    if (sessionError || !session?.user) {
      throw new Refusal("Sign in again.", 401);
    }
    const contact = contactOf(session.user);
    const { data: me } = contact
      ? await admin.from("cr_staff").select("name,role").eq("email", contact)
        .maybeSingle()
      : { data: null };
    if (me?.role !== "manager") {
      throw new Refusal("Manager access is required.", 403);
    }
    const actor = { id: session.user.id, contact: contact!, name: me.name };
    const input = await req.json().catch(() => ({}));
    if (input.action === "list") {
      return reply({ accounts: await accounts() }, 200, origin);
    }
    if (input.action === "add_email") {
      return reply(await addEmail(actor, input), 200, origin);
    }
    if (input.action === "remove_unused") {
      return reply(await removeUnused(actor, input), 200, origin);
    }
    throw new Refusal("Unknown action.");
  } catch (error) {
    if (error instanceof Refusal) {
      return reply(
        { error: error.message, ...error.extra },
        error.status,
        origin,
      );
    }
    const message = error instanceof Error ? error.message : "unknown";
    console.error("account_tool_failed", message);
    return reply(
      {
        error: /already|registered|exists/i.test(message)
          ? "That email already belongs to another account."
          : "That did not go through. Nothing was changed.",
      },
      500,
      origin,
    );
  }
});
