import type { AccountType } from "@/generated/prisma/client";

/** Starter chart of accounts (structure only, no company figures). Editable by the admin later. */
export const DEFAULT_ACCOUNTS: { code: string; name: string; type: AccountType; isCash?: boolean }[] = [
  { code: "1000", name: "Cash in Hand", type: "ASSET", isCash: true },
  { code: "1010", name: "Bank Account", type: "ASSET", isCash: true },
  { code: "1100", name: "Accounts Receivable", type: "ASSET" },
  { code: "1200", name: "Inventory - Materials", type: "ASSET" },
  { code: "2000", name: "Accounts Payable", type: "LIABILITY" },
  { code: "2100", name: "Client Advances", type: "LIABILITY" },
  { code: "3000", name: "Owner's Equity", type: "EQUITY" },
  { code: "4000", name: "Contract Income", type: "INCOME" },
  { code: "4100", name: "Other Income", type: "INCOME" },
  { code: "5000", name: "Material Purchases", type: "EXPENSE" },
  { code: "5100", name: "Labour", type: "EXPENSE" },
  { code: "5200", name: "Salaries", type: "EXPENSE" },
  { code: "5300", name: "Transportation", type: "EXPENSE" },
  { code: "5400", name: "Equipment", type: "EXPENSE" },
  { code: "5500", name: "Site Expenses", type: "EXPENSE" },
  { code: "5600", name: "Administrative Expenses", type: "EXPENSE" },
];
