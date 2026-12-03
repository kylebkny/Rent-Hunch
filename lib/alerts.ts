import "server-only";

/**
 * Plain-text email to Kyle through Resend (the resios.co account; the
 * sender domain is already verified there). Returns false, never throws,
 * when the key or recipient isn't configured or the send fails.
 */
export async function sendAlertEmail(subject: string, text: string): Promise<boolean> {
  const key = process.env.RESEND_API_KEY;
  const to = process.env.ALERT_EMAIL;
  if (!key || !to) {
    console.warn("[alerts] RESEND_API_KEY or ALERT_EMAIL not set; skipping:", subject);
    return false;
  }
  const from = process.env.ALERT_FROM || "What's the Rent <noreply@resios.co>";
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from, to: to.split(",").map((s) => s.trim()), subject, text }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) {
      console.error("[alerts] Resend rejected the email", res.status, await res.text());
      return false;
    }
    return true;
  } catch (e) {
    console.error("[alerts] Resend request failed", e);
    return false;
  }
}
