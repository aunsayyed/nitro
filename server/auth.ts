import bcrypt from "bcryptjs";
import { storage } from "./storage";
import { ALL_PERMISSIONS } from "@shared/schema";

const ALL_PERMISSION_KEYS = ALL_PERMISSIONS.map(p => p.key);

export async function seedAdminUser() {
  const adminEmail = "a.sayyed@nitroautotransport.com";
  const existing = await storage.getStaffUserByEmail(adminEmail);
  if (!existing) {
    const hash = await bcrypt.hash("Weber1021996!", 10);
    await storage.createStaffUser({
      email: adminEmail,
      passwordHash: hash,
      name: "A. Sayyed",
      role: "admin",
      permissions: ALL_PERMISSION_KEYS,
    });
    console.log("Admin user seeded:", adminEmail);
  } else {
    const hasAllPermissions = ALL_PERMISSION_KEYS.every(k => existing.permissions?.includes(k));
    if (!hasAllPermissions) {
      await storage.updateStaffUser(existing.id, { permissions: ALL_PERMISSION_KEYS });
      console.log("Admin user permissions updated:", adminEmail);
    }
  }
}

export async function verifyPassword(plaintext: string, hash: string): Promise<boolean> {
  return bcrypt.compare(plaintext, hash);
}

export async function hashPassword(plaintext: string): Promise<string> {
  return bcrypt.hash(plaintext, 10);
}
