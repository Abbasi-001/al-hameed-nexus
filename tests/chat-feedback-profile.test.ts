import { beforeAll, describe, expect, it } from "vitest";
import { db, makeUser, uniq } from "./helpers";
import { createEmployee } from "@/server/employees";
import { CHAT_MAX_FILE, adminThreads, deleteMessage, listMessages, parseThread, sendMessage, chatFile } from "@/server/chat";
import { listReports, myReports, submitReport, updateReport } from "@/server/feedback";
import { updateMyProfile } from "@/server/profile";
import { ForbiddenError } from "@/lib/rbac";
import { hasBlueTick } from "@/lib/verified";

type Emp = { id: string; role: "EMPLOYEE" };
let admin: { id: string; role: "SUPER_ADMIN" };
const emp = async (): Promise<Emp> => ({ id: (await makeUser("EMPLOYEE")).id, role: "EMPLOYEE" });
beforeAll(async () => { admin = { id: (await makeUser("SUPER_ADMIN")).id, role: "SUPER_ADMIN" }; });

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0, 0x1f, 0x15, 0xc4, 0x89]);

describe("team chat", () => {
  it("everyone active can send text and read the room; the text is trimmed", async () => {
    const a = await emp(), b = await emp();
    const m = await sendMessage(a, { body: "  salam team  " }, db);
    expect(m.body).toBe("salam team");
    expect((await listMessages(b, db)).some((x) => x.id === m.id)).toBe(true);
    expect((await listMessages(admin, db)).some((x) => x.id === m.id)).toBe(true);
  });

  it("refuses empty messages, over-long text, and clients", async () => {
    const a = await emp();
    await expect(sendMessage(a, { body: "   " }, db)).rejects.toThrow();
    await expect(sendMessage(a, { body: "x".repeat(2001) }, db)).rejects.toThrow();
    const c = await makeUser("CLIENT");
    await expect(sendMessage({ id: c.id, role: "CLIENT" }, { body: "hi" }, db)).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("accepts an allowed file by its content, refuses disguised or oversized files", async () => {
    const a = await emp();
    const ok = await sendMessage(a, { body: "", file: { bytes: PNG, name: "site.png" } }, db);
    expect(ok.file?.isImage).toBe(true);
    expect((await chatFile(a, ok.id, db)).path).toMatch(/^chat\//);
    await expect(sendMessage(a, { body: "", file: { bytes: new TextEncoder().encode("<script>alert(1)</script>"), name: "evil.png" } }, db)).rejects.toThrow(/Allowed files/);
    await expect(sendMessage(a, { body: "", file: { bytes: new Uint8Array(CHAT_MAX_FILE + 1).fill(1), name: "big.pdf" } }, db)).rejects.toThrow(/4 MB/);
  });

  it("authors delete their own; others cannot; an administrator can; the file is removed and it is audited", async () => {
    const a = await emp(), b = await emp();
    const m = await sendMessage(a, { body: "mine", file: { bytes: PNG, name: "p.png" } }, db);
    await expect(deleteMessage(b, m.id, db)).rejects.toBeInstanceOf(ForbiddenError);
    await deleteMessage(admin, m.id, db);
    const row = await db.chatMessage.findUniqueOrThrow({ where: { id: m.id } });
    expect(row.deletedAt).not.toBeNull();
    expect(row.body).toBe("");
    expect(row.filePath).toBeNull();
    await expect(chatFile(a, m.id, db)).rejects.toThrow();
    expect(await db.auditEvent.count({ where: { entityId: m.id, action: "chat.moderate_delete" } })).toBe(1);
    const own = await sendMessage(b, { body: "bye" }, db);
    await deleteMessage(b, own.id, db);
    await deleteMessage(b, own.id, db); // second delete is harmless
    expect((await listMessages(a, db)).find((x) => x.id === own.id)?.deleted).toBe(true);
  });
});

describe("private conversation with the administrators", () => {
  it("an employee writes to the admins; every admin sees it and is told; the reply reaches only that employee", async () => {
    const a = await emp(), b = await emp();
    const admin2 = { id: (await makeUser("SUPER_ADMIN")).id, role: "SUPER_ADMIN" as const };
    const m = await sendMessage(a, { body: "Sir, I need leave next week", thread: a.id }, db);
    expect((await listMessages(admin, db, a.id)).some((x) => x.id === m.id)).toBe(true);
    expect((await listMessages(admin2, db, a.id)).some((x) => x.id === m.id)).toBe(true);
    expect((await listMessages(a, db)).some((x) => x.id === m.id)).toBe(false); // not in the team room
    expect(await db.notification.count({ where: { kind: "chat.private", audience: "SUPER_ADMIN", link: `/dashboard/chat?with=${a.id}` } })).toBeGreaterThan(0);
    const reply = await sendMessage(admin2, { body: "Approved, apply in Attendance", thread: a.id }, db);
    expect((await listMessages(a, db, a.id)).map((x) => x.id)).toEqual(expect.arrayContaining([m.id, reply.id]));
    expect(await db.notification.count({ where: { userId: a.id, kind: "chat.private" } })).toBe(1);
    expect(await db.notification.count({ where: { userId: b.id, kind: "chat.private" } })).toBe(0);
    const list = await adminThreads(admin, db);
    expect(list.find((p) => p.id === a.id)?.lastAt).not.toBeNull();
  });

  it("an employee can never open or write into another employee's private conversation or its files", async () => {
    const a = await emp(), b = await emp();
    const m = await sendMessage(a, { body: "", file: { bytes: PNG, name: "private.png" }, thread: a.id }, db);
    await expect(listMessages(b, db, a.id)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(sendMessage(b, { body: "let me in", thread: a.id }, db)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(chatFile(b, m.id, db)).rejects.toThrow(/not found/);
    expect((await chatFile(admin, m.id, db)).name).toBe("private.png");
    await expect(adminThreads(a, db)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(listMessages(admin, db, admin.id)).rejects.toThrow(/not found/); // only employees have a private conversation
    expect(parseThread("../../etc")).toBeNull();
    expect(parseThread(undefined)).toBeNull();
  });
});

describe("employee reports (bugs and change requests)", () => {
  it("an employee sends a report; the administrators are told; the page path is cleaned", async () => {
    const e = await emp();
    const r = await submitReport(e, { kind: "BUG", message: "  The salary page is slow  ", page: "/portal?tab=salary&token=secret" }, db);
    expect(r.message).toBe("The salary page is slow");
    expect(r.page).toBe("/portal");
    expect(await db.notification.count({ where: { kind: "feedback.new", audience: "SUPER_ADMIN" } })).toBeGreaterThan(0);
    expect((await myReports(e, 8, db))[0]?.id).toBe(r.id);
    const evil = await submitReport(e, { kind: "CHANGE", message: "Please add a dark mode", page: "https://evil.example/x" }, db);
    expect(evil.page).toBeNull();
  });

  it("refuses short or long messages and other roles", async () => {
    const e = await emp();
    await expect(submitReport(e, { kind: "BUG", message: "no" }, db)).rejects.toThrow();
    await expect(submitReport(e, { kind: "BUG", message: "x".repeat(2001) }, db)).rejects.toThrow();
    await expect(submitReport(e, { kind: "OTHER", message: "something odd here" }, db)).rejects.toThrow();
    await expect(submitReport({ id: (await makeUser("CLIENT")).id, role: "CLIENT" }, { kind: "BUG", message: "clients cannot report here" }, db)).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("only administrators list and update; the reply reaches the author; every change is audited", async () => {
    const e = await emp();
    const r = await submitReport(e, { kind: "CHANGE", message: "Please make the text bigger" }, db);
    await expect(listReports(e, undefined, db)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(updateReport(e, r.id, { status: "DONE" }, db)).rejects.toBeInstanceOf(ForbiddenError);
    const before = await listReports(admin, "OPEN", db);
    expect(before.rows.some((x) => x.id === r.id)).toBe(true);
    await updateReport(admin, r.id, { status: "IN_PROGRESS", note: "Working on it" }, db);
    await updateReport(admin, r.id, { status: "IN_PROGRESS", note: "Working on it" }, db); // no change, no second notice
    expect(await db.notification.count({ where: { userId: e.id, kind: "feedback.update" } })).toBe(1);
    const mine = (await myReports(e, 8, db)).find((x) => x.id === r.id)!;
    expect(mine.status).toBe("IN_PROGRESS");
    expect(mine.adminNote).toBe("Working on it");
    expect(await db.auditEvent.count({ where: { entityId: r.id, action: "feedback.update" } })).toBe(1);
    await expect(updateReport(admin, r.id, { status: "NOPE" }, db)).rejects.toThrow();
    await expect(updateReport(admin, "missing-id", { status: "DONE" }, db)).rejects.toThrow(/not found/);
  });
});

describe("employee profile", () => {
  it("an employee edits their own name and phone; the employee record follows; it is audited", async () => {
    const u = await makeUser("EMPLOYEE");
    const e = await createEmployee(admin, { name: uniq("Old") }, db);
    await db.employee.update({ where: { id: e.id }, data: { userId: u.id } });
    const me = { id: u.id, role: "EMPLOYEE" as const };
    await updateMyProfile(me, { name: "  Ali Raza  ", phone: "+92 300 1234567" }, db);
    expect((await db.user.findUniqueOrThrow({ where: { id: u.id } })).name).toBe("Ali Raza");
    const emp2 = await db.employee.findUniqueOrThrow({ where: { id: e.id } });
    expect(emp2.name).toBe("Ali Raza");
    expect(emp2.phone).toBe("+92 300 1234567");
    expect(await db.auditEvent.count({ where: { userId: u.id, action: "user.profile_changed" } })).toBe(1);
    await updateMyProfile(me, { name: "Ali Raza", phone: "+92 300 1234567" }, db); // nothing changed, nothing logged
    expect(await db.auditEvent.count({ where: { userId: u.id, action: "user.profile_changed" } })).toBe(1);
  });

  it("an administrator can edit their own name too", async () => {
    const u = await makeUser("SUPER_ADMIN");
    await updateMyProfile({ id: u.id, role: "SUPER_ADMIN" }, { name: "Abdul Rahman Abbasi" }, db);
    expect((await db.user.findUniqueOrThrow({ where: { id: u.id } })).name).toBe("Abdul Rahman Abbasi");
  });

  it("refuses bad names and phone numbers, and other roles", async () => {
    const me = await emp();
    await expect(updateMyProfile(me, { name: "A" }, db)).rejects.toThrow();
    await expect(updateMyProfile(me, { name: "Ali Raza", phone: "call me <script>" }, db)).rejects.toThrow();
    await expect(updateMyProfile({ id: (await makeUser("CLIENT")).id, role: "CLIENT" }, { name: "Ali Raza" }, db)).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe("blue tick for administrators", () => {
  it("every administrator has the tick; others only after an approved purchase", () => {
    expect(hasBlueTick({ role: "SUPER_ADMIN" })).toBe(true);
    expect(hasBlueTick({ role: "SUPER_ADMIN", verifiedAt: null })).toBe(true);
    expect(hasBlueTick({ role: "EMPLOYEE" })).toBe(false);
    expect(hasBlueTick({ role: "EMPLOYEE", verifiedAt: null })).toBe(false);
    expect(hasBlueTick({ role: "EMPLOYEE", verifiedAt: new Date() })).toBe(true);
    expect(hasBlueTick({ role: "CLIENT", verifiedAt: new Date() })).toBe(true);
  });

  it("an administrator's chat message carries the tick, an ordinary employee's does not", async () => {
    const a = await emp();
    const mine = await sendMessage(a, { body: "from employee" }, db);
    const theirs = await sendMessage(admin, { body: "from admin" }, db);
    const list = await listMessages(admin, db);
    expect(list.find((m) => m.id === mine.id)?.author.verified).toBe(false);
    expect(list.find((m) => m.id === theirs.id)?.author.verified).toBe(true);
  });
});
