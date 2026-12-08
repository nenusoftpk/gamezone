import bcrypt from "bcryptjs";
import { NextResponse } from "next/server";
import Superadmin from "@/lib/models/Superadmin";
import { connectToDatabase } from "@/lib/mongodb";
import { createSuperadminToken, getSuperadminAuthSecret, setSuperadminCookie } from "@/lib/superadmin-token";

export const runtime = "nodejs";

const unavailable = () => NextResponse.json(
  { error: "Superadmin authentication is unavailable. Check MongoDB and server configuration." },
  { status: 503 },
);

async function removeLegacyUniqueRoleIndex() {
  let indexes;
  try {
    indexes = await Superadmin.collection.indexes();
  } catch (error) {
    if (error?.code === 26) return;
    throw error;
  }
  const index = indexes.find((item) => item.unique && Object.keys(item.key || {}).length === 1 && item.key.role === 1);
  if (!index) return;
  try {
    await Superadmin.collection.dropIndex(index.name);
  } catch (error) {
    if (error?.code !== 27) throw error;
  }
}

export async function POST(request) {
  let credentials;
  try {
    credentials = await request.json();
  } catch {
    return NextResponse.json({ error: "Enter a valid username and password." }, { status: 400 });
  }
  if (typeof credentials?.username !== "string" || typeof credentials?.password !== "string") {
    return NextResponse.json({ error: "Enter a valid username and password." }, { status: 400 });
  }

  try {
    const secret = getSuperadminAuthSecret();
    await connectToDatabase();
    await removeLegacyUniqueRoleIndex();
    const username = credentials.username.trim().toLowerCase();
    let account = await Superadmin.findOne({ role: "superadmin", username });

    if (!account) {
      const bootstrapAccounts = [
        {
          username: (process.env.SUPERADMIN_USERNAME || "superadmin").trim().toLowerCase(),
          password: process.env.SUPERADMIN_PASSWORD,
          passwordVariable: "SUPERADMIN_PASSWORD",
        },
        {
          username: (process.env.SUPERADMIN_USERNAME2 || "").trim().toLowerCase(),
          password: process.env.SUPERADMIN_PASSWORD2,
          passwordVariable: "SUPERADMIN_PASSWORD2",
        },
      ];
      const bootstrap = bootstrapAccounts.find((item) => item.username && item.username === username);
      if (bootstrap) {
        if (!bootstrap.password || bootstrap.password.length < 8) {
          return NextResponse.json(
            { error: `For first-time sign-in, set ${bootstrap.passwordVariable} to at least 8 characters in the server environment, then restart or redeploy the app.` },
            { status: 503 },
          );
        }
        const passwordHash = await bcrypt.hash(bootstrap.password, 12);
        if (!await bcrypt.compare(credentials.password, passwordHash)) {
          return NextResponse.json({ error: "Username or password is incorrect." }, { status: 401 });
        }
        try {
          account = await Superadmin.create({
            username: bootstrap.username,
            passwordHash,
            name: "Platform Team",
            role: "superadmin",
          });
        } catch (error) {
          if (error?.code !== 11000) throw error;
          account = await Superadmin.findOne({ role: "superadmin", username });
          if (!account) throw error;
      }
      }
    }

    if (!account || !await bcrypt.compare(credentials.password, account.passwordHash)) {
      return NextResponse.json({ error: "Username or password is incorrect." }, { status: 401 });
    }

    const token = await createSuperadminToken(account._id.toString(), secret);
    const response = NextResponse.json({
      account: { id: account._id.toString(), role: "superadmin", name: account.name, active: true },
    });
    setSuperadminCookie(response, token, request);
    return response;
  } catch (error) {
    console.error("Superadmin login failed:", error?.name || "UnknownError");
    return unavailable();
  }
}
