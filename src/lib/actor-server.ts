import "server-only";
import { cookies } from "next/headers";
import { DEMO_ACTORS, type Actor } from "./actor";

export const ACTOR_COOKIE = "sd_actor";

export async function currentActor(): Promise<Actor> {
  const id = (await cookies()).get(ACTOR_COOKIE)?.value;
  return DEMO_ACTORS.find((a) => a.id === id) ?? DEMO_ACTORS[0]!;
}
