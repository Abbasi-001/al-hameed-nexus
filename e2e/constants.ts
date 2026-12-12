/** Throw-away values for the isolated E2E server only (its database and files are deleted afterwards). Never used anywhere else. */
export const E2E_PORT = 3200;
export const E2E_BASE = `http://127.0.0.1:${E2E_PORT}`;
export const SETUP_KEY = "e2e-setup-key-not-a-secret";
export const ADMIN = { name: "E2E Administrator", username: "e2eadmin", email: "e2e.admin@example.test", password: "E2e-Test-Passw0rd!x" };
export const STATE_FILE = "e2e/.auth/admin.json";export const ADMIN2 = { name: "E2E Second Admin", username: "e2eadmin2", email: "e2e.admin2@example.test", password: "E2e-Second-Passw0rd!x" };
export const STAFF = { name: "E2E Site Engineer", username: "e2estaff", email: "e2e.staff@example.test", phone: "0301-7776665", password: "E2e-Staff-Passw0rd!x" };
export const STATE_FILE_2 = "e2e/.auth/admin2.json";
export const STATE_FILE_STAFF = "e2e/.auth/staff.json";
export const ORIGIN = E2E_BASE;
export const TINY_PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
