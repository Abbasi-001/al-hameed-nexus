import { z } from "zod";
import type { PrismaClient, Role } from "@/generated/prisma/client";
import { assertCan, ForbiddenError } from "@/lib/rbac";
import { audit } from "@/lib/audit";
import { db as defaultDb } from "@/lib/db";
import { removeStored, saveImage } from "@/lib/storage";

interface Actor { id: string }

/** A user changes only their own picture. The file is checked by its bytes (PNG/JPEG/WebP, 2 MB) and stored privately. */
export async function setMyAvatar(actor: Actor, bytes: Uint8Array, client: PrismaClient = defaultDb): Promise<string> {
  const rel = await saveImage(bytes, "avatars");
  const prev = await client.user.findUnique({ where: { id: actor.id }, select: { avatarPath: true } });
  await client.user.update({ where: { id: actor.id }, data: { avatarPath: rel } });
  await removeStored(prev?.avatarPath);
  await audit({ userId: actor.id, action: "user.avatar_changed", entity: "User", entityId: actor.id }, client);
  return rel;
}

export async function removeMyAvatar(actor: Actor, client: PrismaClient = defaultDb): Promise<void> {
  const prev = await client.user.findUnique({ where: { id: actor.id }, select: { avatarPath: true } });
  if (!prev?.avatarPath) return;
  await client.user.update({ where: { id: actor.id }, data: { avatarPath: null } });
  await removeStored(prev.avatarPath);
  await audit({ userId: actor.id, action: "user.avatar_removed", entity: "User", entityId: actor.id }, client);
}

const phoneField = z.string().trim().max(30, "Phone number is too long").regex(/^[0-9+()\-\s]*$/, "Use digits, spaces, + ( ) and - only");
export const profileSchema = z.object({
  name: z.string().trim().min(2, "Enter your full name").max(80, "Keep the name under 80 characters"),
  phone: phoneField.optional().transform((v) => (v ? v : null)),
});

/** An employee edits their own display name and phone. Position, department and code stay with the administrator. */
export async function updateMyProfile(actor: Actor & { role: Role }, raw: unknown, client: PrismaClient = defaultDb) {
  assertCan(actor.role, "profile.edit.own");
  const d = profileSchema.parse(raw);
  const me = await client.user.findUnique({ where: { id: actor.id }, select: { status: true, name: true, employeeOf: { select: { id: true, phone: true } } } });
  if (!me || me.status !== "ACTIVE") throw new ForbiddenError();
  if (me.name === d.name && (me.employeeOf?.phone ?? null) === d.phone) return { name: d.name, phone: d.phone };
  await client.$transaction(async (tx) => {
    await tx.user.update({ where: { id: actor.id }, data: { name: d.name } });
    if (me.employeeOf) await tx.employee.update({ where: { id: me.employeeOf.id }, data: { name: d.name, phone: d.phone } });
    await audit({ userId: actor.id, action: "user.profile_changed", entity: "User", entityId: actor.id, metadata: { nameChanged: me.name !== d.name, phoneChanged: (me.employeeOf?.phone ?? null) !== d.phone } }, tx);
  });
  return { name: d.name, phone: d.phone };
}
