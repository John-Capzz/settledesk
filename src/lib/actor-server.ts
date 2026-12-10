import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import type { Actor } from "./actor";
import { db } from "./database/db";
import { createSession, endSession, sessionActor, SESSION_DAYS } from "@/features/auth/service";

export const SESSION_COOKIE = "sd_session";

/** The signed-in person, or null. Cached per request. */
export const sessionUser = cache(async (): Promise<Actor | null> => {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  return sessionActor(await db(), token);
});

/** The signed-in person; sends anyone signed out to the login page. */
export async function currentActor(): Promise<Actor> {
  const a = await sessionUser();
  if (!a) redirect("/login");
  return a;
}

/** Finance staff only (operator, approver). Suppliers are sent to their portal. */
export async function payerActor(): Promise<Actor> {
  const a = await currentActor();
  if (a.role === "supplier") redirect("/portal");
  return a;
}

export async function startSession(profileId: string) {
  const { token, expires } = await createSession(await db(), profileId);
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production" && !process.env.INSECURE_COOKIES,
    path: "/", expires, maxAge: SESSION_DAYS * 86400,
  });
}

export async function stopSession() {
  const jar = await cookies();
  await endSession(await db(), jar.get(SESSION_COOKIE)?.value);
  jar.delete(SESSION_COOKIE);
}
