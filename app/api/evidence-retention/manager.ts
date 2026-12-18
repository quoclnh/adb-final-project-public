import {
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";
import { NextResponse } from "next/server";
const session = "__Host-cw-review",
  challenge = "__Host-cw-challenge";
const flags = {
  httpOnly: true,
  secure: true,
  sameSite: "lax" as const,
  path: "/",
};
function config() {
  const origin = (process.env.CAREWAY_SITE_ORIGIN || "").replace(/\/$/, "");
  const client_id = process.env.CAREWAY_GH_CLIENT_ID || "";
  const secret = process.env.CAREWAY_GH_CLIENT_SECRET || "";
  const ids = (process.env.CAREWAY_MANAGER_IDS || "")
    .split(",")
    .map((x) => x.trim())
    .filter((x) => /^\d+$/.test(x));
  return {
    origin,
    client_id,
    secret,
    ids,
    ready:
      /^https:\/\/[a-z0-9.-]+$/.test(origin) &&
      client_id &&
      secret &&
      ids.length,
  };
}
function value(r: Request, name: string) {
  return (
    r.headers
      .get("cookie")
      ?.split(/;\s*/)
      .find((x) => x.startsWith(name + "="))
      ?.slice(name.length + 1) || ""
  );
}
function sign(s: string) {
  const c = config();
  return createHmac("sha256", c.secret)
    .update("retention:" + c.origin + ":" + s)
    .digest("hex");
}
export function manager(r: Request) {
  if (r.headers.get("content-type")?.split(";")[0] !== "application/json")
    return;
  const host = r.headers.get("host")?.toLowerCase(),
    origin = r.headers.get("origin");
  if (
    process.env.NODE_ENV === "development" &&
    host &&
    /^(localhost|127[.]0[.]0[.]1|\[::1\])(:[0-9]+)?$/.test(host) &&
    origin === "http://" + host
  )
    return "Jing-Li Chen (Manager)";
  const c = config();
  if (!c.ready || origin !== c.origin) return;
  const [id, end, sig] = value(r, session).split(".");
  if (
    !c.ids.includes(id) ||
    !/^\d+$/.test(end) ||
    Number(end) <= Date.now() ||
    !/^[a-f0-9]{64}$/.test(sig || "")
  )
    return;
  if (timingSafeEqual(Buffer.from(sig), Buffer.from(sign(id + "." + end))))
    return "GitHub #" + id + " (Manager)";
}
export async function login(r: Request) {
  const { origin, client_id, secret, ids, ready } = config();
  const text = (s: string, status = 403) =>
    new NextResponse(s, {
      status,
      headers: {
        "Cache-Control": "no-store",
        "Content-Type": "text/plain",
        "Referrer-Policy": "no-referrer",
      },
    });
  if (!ready)
    return text(
      "Configure CAREWAY_SITE_ORIGIN, CAREWAY_MANAGER_IDS, CAREWAY_GH_CLIENT_ID and CAREWAY_GH_CLIENT_SECRET on Netlify and redeploy.",
      503,
    );
  const redirect_uri = origin + "/api/evidence-retention";
  const params = new URL(r.url).searchParams;
  if (params.has("error")) return text("Sign-in cancelled.");
  if (!params.has("code")) {
    const state = randomBytes(32).toString("hex"),
      verifier = randomBytes(32).toString("hex");
    const query = new URLSearchParams({
      client_id,
      redirect_uri,
      state,
      code_challenge: createHash("sha256").update(verifier).digest("base64url"),
      code_challenge_method: "S256",
    });
    const response = NextResponse.redirect(
      "https://github.com/login/oauth/authorize?" + query,
    );
    response.headers.set("Cache-Control", "no-store");
    response.cookies.set(challenge, state + "." + verifier, {
      ...flags,
      maxAge: 600,
    });
    return response;
  }
  const [state, code_verifier] = value(r, challenge).split(".");
  if (!state || !code_verifier || params.get("state") !== state)
    return text("Restart sign-in from the configured site.");
  try {
    const token = await fetch("https://github.com/login/oauth/access_token", {
      method: "POST",
      cache: "no-store",
      headers: { Accept: "application/json" },
      body: new URLSearchParams({
        client_id,
        client_secret: secret,
        code: params.get("code")!,
        redirect_uri,
        code_verifier,
      }),
    });
    const { access_token } = await token.json();
    if (!token.ok || !access_token)
      return text("GitHub sign-in failed. Check the OAuth settings.");
    const user = await fetch("https://api.github.com/user", {
      cache: "no-store",
      headers: {
        Authorization: "Bearer " + access_token,
        "User-Agent": "Careway",
      },
    });
    if (!user.ok) return text("Could not check GitHub account.");
    const id = String((await user.json()).id);
    if (!ids.includes(id))
      return text(
        "This GitHub account is not an approved manager. Your numeric ID is " +
          id,
      );
    const body = id + "." + (Date.now() + 1800000);
    const response = text(
      "Signed in. Close this tab and click Retry in Careway.",
      200,
    );
    response.cookies.set(session, body + "." + sign(body), {
      ...flags,
      maxAge: 1800,
    });
    response.cookies.set(challenge, "", { ...flags, maxAge: 0 });
    return response;
  } catch {
    return text("Could not connect to GitHub. Try again.", 502);
  }
}
