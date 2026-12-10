import { getAddress, isAddress } from "viem";
import { z } from "zod";
import { toBaseUnits } from "@/lib/money";

export const addressSchema = z
  .string()
  .trim()
  .refine((v) => isAddress(v, { strict: false }), "Enter a valid 0x wallet address (42 characters).")
  .transform((v) => getAddress(v));

export const amountSchema = z
  .string()
  .trim()
  .transform((v, ctx) => {
    try {
      const b = toBaseUnits(v);
      if (b <= 0n) throw new Error("Amount must be greater than zero.");
      return b;
    } catch (e) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: (e as Error).message });
      return z.NEVER;
    }
  });

const optionalText = z.string().trim().max(500).optional().transform((v) => (v ? v : undefined));

export const supplierInput = z.object({
  name: z.string().trim().min(1, "Business name is required.").max(200),
  reference: optionalText,
  contactName: optionalText,
  contactEmail: z.string().trim().email("Enter a valid email.").optional().or(z.literal("")).transform((v) => v || undefined),
  country: z.string().trim().min(2, "Country is required.").max(100),
  walletAddress: z.string().trim().optional().transform((v) => v || undefined),
  walletNote: optionalText,
});

export const invoiceInput = z.object({
  supplierId: z.string().uuid("Choose a supplier."),
  reference: z.string().trim().min(1, "Invoice reference is required.").max(64),
  description: optionalText,
  amount: amountSchema,
  dueDate: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD.").optional().or(z.literal("")).transform((v) => v || undefined),
  documentName: optionalText,
});

export function firstIssue(e: z.ZodError): string {
  return e.issues[0]?.message ?? "Invalid input.";
}
