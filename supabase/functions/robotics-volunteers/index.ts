import { createClient } from "npm:@supabase/supabase-js@2.110.7";

const URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const EVENT_DATE = "2026-12-05";
const GOAL = 15;
const ORGANIZER_EMAIL = "hello@wearercap.org";
const ALLOWED_ORIGINS = new Set(["https://wearercap.org", "https://www.wearercap.org"]);
const corsHeaders = {
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Vary": "Origin",
};
const admin = createClient(URL, SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

function reply(body: unknown, status = 200, origin = "https://wearercap.org") {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders,
      "Access-Control-Allow-Origin": origin,
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

async function volunteerCount() {
  const { count, error } = await admin
    .from("robotics_volunteer_signups")
    .select("id", { count: "exact", head: true })
    .eq("event_date", EVENT_DATE)
    .eq("confirmed", true);
  if (error) throw error;
  return count ?? 0;
}

Deno.serve(async (req) => {
  const origin = req.headers.get("Origin") ?? "";
  if (req.method === "OPTIONS") {
    if (!ALLOWED_ORIGINS.has(origin)) return new Response(null, { status: 403 });
    return reply({}, 200, origin);
  }
  if (!ALLOWED_ORIGINS.has(origin)) return reply({ error: "Origin not allowed." }, 403);

  if (req.method === "GET") {
    try {
      const confirmed = await volunteerCount();
      return reply({ goal: GOAL, confirmed, remaining: Math.max(0, GOAL - confirmed) }, 200, origin);
    } catch (error) {
      console.error("count_failed", error instanceof Error ? error.message : "unknown");
      return reply({ error: "The volunteer count is temporarily unavailable." }, 503, origin);
    }
  }
  if (req.method !== "POST") {
    return reply({ error: "Method not allowed." }, 405, origin);
  }

  try {
    const body = await req.json();
    // Quietly ignore obvious automated form fills.
    if (typeof body?.website === "string" && body.website.trim()) {
      const confirmed = await volunteerCount();
      return reply({ ok: true, goal: GOAL, confirmed, remaining: Math.max(0, GOAL - confirmed) }, 200, origin);
    }

    const full_name = typeof body?.name === "string" ? body.name.trim() : "";
    const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
    const phone = typeof body?.phone === "string" ? body.phone.trim() : "";
    const availability = body?.availability;
    const wherever_needed = body?.wherever_needed === true;
    const validAvailability = ["morning", "midday", "afternoon", "flexible", "full_day"].includes(availability);

    if (full_name.length < 1 || full_name.length > 80 ||
        email.length < 5 || email.length > 254 ||
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
        phone.length > 40 || !validAvailability) {
      return reply({ error: "Please check your name, email, and availability." }, 400, origin);
    }

    const { data: existing, error: lookupError } = await admin
      .from("robotics_volunteer_signups")
      .select("id")
      .eq("event_date", EVENT_DATE)
      .eq("email", email)
      .maybeSingle();
    if (lookupError) throw lookupError;

    const confirmedBefore = await volunteerCount();
    if (!existing && confirmedBefore >= GOAL) {
      return reply({ error: "We have reached our volunteer goal.", goal: GOAL, confirmed: confirmedBefore, remaining: 0 }, 409, origin);
    }

    const now = new Date().toISOString();
    const { error: saveError } = await admin
      .from("robotics_volunteer_signups")
      .upsert({
        event_date: EVENT_DATE,
        full_name,
        email,
        phone,
        availability,
        wherever_needed,
        confirmed: true,
        updated_at: now,
      }, { onConflict: "event_date,email" });
    if (saveError) throw saveError;

    const confirmed = await volunteerCount();
    return reply({
      ok: true,
      alreadySignedUp: Boolean(existing),
      goal: GOAL,
      confirmed,
      remaining: Math.max(0, GOAL - confirmed),
      organizerEmail: ORGANIZER_EMAIL,
    }, 200, origin);
  } catch (error) {
    console.error("signup_failed", error instanceof Error ? error.message : "unknown");
    return reply({ error: "We couldn't save your signup just now. Please try again." }, 500, origin);
  }
});
